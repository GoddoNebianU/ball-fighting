import { rayRectDistance } from "@shared/sim/geometry";
import { screenPoint } from "./aim3d";
import { roofCable } from "@shared/sim/terrain";
import { avatar, skins } from "../../../ui/Characters";
import { isTouchDevice } from "../../../utils/device";
import { NINJA, FIRE_MAGE, loadout, getWeapon } from "@shared/sim/weapons";
import {
  nearShop as inShopRange,
  fieldShop,
  quote,
  type ShoppingPlan,
} from "@shared/sim/shop";
import { element } from "../../../ui/dom";
import type {
  GameMap,
  GameSnapshot,
  PlayerSnapshot,
  Vec2,
  VehicleSnapshot,
} from "@shared/sim/types";
import { VEHICLE_SPECS } from "@shared/sim/vehicles";
import {
  techniqueTip,
  i18n,
  localizedPlayerName,
  t,
  weaponName,
  weaponShortName,
} from "../../../i18n";
import type { NetworkInputController } from "./NetworkInputController";
import { VitalsPanel } from "./VitalsPanel";
import { hudLayout } from "./hudLayout";
import { Coins, createElement } from "lucide";
import "./match.css";

function label(zh: string, en: string) {
  return i18n.language === "zh" ? zh : en;
}
function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  parent: HTMLElement,
  cls: string,
) {
  const el = element(tag, cls);
  parent.append(el);
  return el;
}
function set(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

/** Transient match UI. Server snapshots determine which interactions are offered. */
export class MatchPanel {
  private root = node("div", document.body, "match-panel");
  private toggle = node("button", this.root, "match-toggle");
  private board = node("div", this.root, "match-board");
  private readonly touch = isTouchDevice();
  private slots = node("div", this.root, "match-slots");
  private slotButtons = loadout(0).map((_, i) => {
    const button = node("button", this.slots, "");
    set(node("b", button, ""), String(i + 1));
    const name = node("span", button, "");
    const price = node("small", button, "");
    button.onclick = () => this.input.setWeaponIndex(i + 1);
    return { button, name, price };
  });
  private picker = node("div", this.root, "match-slots respawning");
  private respawnTime = node("strong", this.picker, "respawn-time");
  private characters = skins.map(({ id, name }, i) => {
    const button = node("button", this.picker, "");
    set(node("b", button, ""), String(i + 1));
    button.append(avatar(id));
    const label = node("span", button, "");
    button.onclick = () => this.input.chooseRespawnCharacter(id);
    return { button, id, label, name };
  });
  private slotState = "";
  private actions = node("div", this.root, "match-actions");
  private use = node("button", this.actions, "");
  private vitals = new VitalsPanel();
  private buy = this.vitals.wallet;
  private readonly bearing = node("span", this.buy, "shop-bearing");
  private readonly caption = node("span", this.buy, "");
  private readonly observer: ResizeObserver;
  private abort = new AbortController();
  private open = false;
  private lastRows = "";
  constructor(
    private input: NetworkInputController,
    onMenu: () => void,
    private onShop: () => void,
    private plan: ShoppingPlan,
    onVitalsResize: (height: number) => void,
  ) {
    this.observer = new ResizeObserver(([entry]) =>
      onVitalsResize(entry.contentRect.height),
    );
    this.observer.observe(this.vitals.root);
    this.root.append(this.vitals.root);
    this.root.classList.toggle("touch", this.touch);
    this.buy.prepend(
      createElement(Coins, { width: 15, height: 15, "aria-hidden": "true" }),
    );
    this.layout();
    this.root.hidden = true;
    this.board.hidden = true;
    this.toggle.onclick = () => {
      if (!this.dismissRank()) onMenu();
    };
    this.toggle.setAttribute("aria-haspopup", "dialog");
    this.board.setAttribute("role", "region");
    const options = { signal: this.abort.signal };
    window.addEventListener(
      "keydown",
      (e) => {
        if (
          e.code !== "Tab" ||
          e.altKey ||
          e.ctrlKey ||
          e.defaultPrevented ||
          this.root.hidden ||
          document.querySelector("dialog[open], .bf-modal-backdrop")
        )
          return;
        e.preventDefault();
        this.open = true;
      },
      options,
    );
    window.addEventListener(
      "keyup",
      (e) => {
        if (e.code === "Tab") this.open = false;
      },
      options,
    );
    window.addEventListener("blur", () => (this.open = false), options);
    this.use.onpointerdown = (e) => {
      e.preventDefault();
      this.use.setPointerCapture(e.pointerId);
      this.input.action("KeyE", true);
    };
    this.use.onlostpointercapture = () => this.input.action("KeyE", false);
    this.bearing.textContent = "➜";
    this.bearing.setAttribute("aria-hidden", "true");
    this.buy.onclick = () => {
      if (!this.buy.disabled) this.onShop();
    };
  }
  layout() {
    const style = getComputedStyle(this.root);
    const slots = hudLayout(innerWidth, innerHeight, this.touch, {
      top: parseFloat(style.paddingTop),
      left: parseFloat(style.paddingLeft),
      bottom: parseFloat(style.paddingBottom),
      right: parseFloat(style.paddingRight),
    });
    const { vitalsX, vitalsY, vitalsWidth, menuX, timerY, compact } = slots;
    this.root.classList.toggle("compact", compact);
    Object.assign(this.vitals.root.style, {
      left: vitalsX + "px",
      top: vitalsY + "px",
      width: vitalsWidth + "px",
    });
    Object.assign(this.toggle.style, {
      left: menuX + "px",
      top: timerY + "px",
    });
    return slots;
  }
  get rankVisible() {
    return this.open;
  }
  showRank() {
    this.open = true;
  }
  dismissRank() {
    const wasOpen = this.open;
    this.open = false;
    return wasOpen;
  }
  destroy() {
    this.observer.disconnect();
    this.abort.abort();
    this.root.remove();
  }
  update(
    s: GameSnapshot | null,
    p: PlayerSnapshot | undefined,
    paused: boolean,
    room: string,
    map: GameMap | null = null,
    now = s?.serverTime ?? 0,
    vehicle: VehicleSnapshot | null = null,
  ) {
    this.root.hidden = paused;
    set(this.toggle, "☰");
    this.toggle.hidden = this.open;
    const labelText = t("touch.menu");
    if (this.toggle.getAttribute("aria-label") !== labelText)
      this.toggle.setAttribute("aria-label", labelText);
    if (!s || !p || this.root.hidden || s.status !== "playing") {
      this.vitals.root.hidden =
        this.picker.hidden =
        this.slots.hidden =
        this.actions.hidden =
        this.board.hidden =
          true;
      this.open = false;
      return;
    }
    this.board.hidden = !this.open;
    this.vitals.root.hidden = p.isDead || this.open;
    if (!this.vitals.root.hidden) this.vitals.sync(p, s, vehicle, now);
    this.picker.hidden = !p.isDead || this.open;
    if (!this.picker.hidden) {
      const selected = this.input.requestedCharacter ?? p.skin;
      const pending = selected !== p.skin;
      const seconds = Math.max(0, (p.respawnAt - now) / 1000);
      const countdown =
        seconds > 0
          ? t("hud.respawnIn", { seconds: seconds.toFixed(1) })
          : t("hud.respawning");
      set(
        this.respawnTime,
        pending ? countdown + " · " + t("hud.switching") : countdown,
      );
      for (const { button, id, label, name } of this.characters) {
        set(label, t(name));
        button.setAttribute("aria-pressed", String(selected === id));
      }
    }
    this.slots.hidden =
      this.touch ||
      p.isDead ||
      this.open ||
      (p.vehicleSeat === "driver" &&
        (p.vehicleKind === "tank" ||
          s.vehicles.some((v) => v.driverId === p.id && v.equipment)));
    if (!this.slots.hidden) {
      const mage = p.skin === FIRE_MAGE;
      const ids = loadout(p.skin);
      const state = [
        i18n.language,
        p.skin,
        p.weaponIndex,
        Math.floor(p.ammo),
        p.isDead,
      ].join("/");
      if (state !== this.slotState) {
        this.slotState = state;
        this.slots.setAttribute("role", "group");
        this.slots.setAttribute("aria-label", t("help.weapons"));
        const tips = ["mage.fireball", "mage.missile", "mage.bolt"] as const;
        this.slotButtons.forEach(({ button, name, price }, i) => {
          const id = ids[i];
          button.hidden = id === undefined;
          if (button.hidden) return;
          const cost = getWeapon(id).manaCost;
          set(name, weaponShortName(id));
          price.hidden = !cost;
          if (cost) set(price, t("mage.mana", { n: cost }));
          button.title =
            id >= 30
              ? techniqueTip(id)
              : p.skin === NINJA
                ? t((["ninja.star", "ninja.thrust", "ninja.spin"] as const)[i])
                : mage
                  ? t(tips[i])
                  : weaponName(id);
          button.setAttribute("aria-pressed", String(id === p.weaponIndex));
          button.classList.toggle(
            "depleted",
            !p.isDead && !!cost && p.ammo < cost,
          );
        });
      }
    }
    this.actions.hidden = p.isDead || this.open;
    if (this.open) this.rank(s, p, room);
    if (this.actions.hidden) return;
    const near = (v: Vec2, r: number) => Math.hypot(p.x - v.x, p.y - v.y) <= r;
    const inVehicle = p.vehicleKind !== null;
    const usableVehicle =
      p.z <= 0 && !inVehicle
        ? s.vehicles
            .filter(
              (v) =>
                near(v, 80) &&
                !map?.obstacles.some((o) => {
                  const d = Math.hypot(v.x - p.x, v.y - p.y);
                  return (
                    d > 0 &&
                    (rayRectDistance(
                      p.x,
                      p.y,
                      (v.x - p.x) / d,
                      (v.y - p.y) / d,
                      o,
                      1,
                    ) ?? Infinity) <= d
                  );
                }) &&
                (v.driverId === null ||
                  (VEHICLE_SPECS[v.kind].seats > 1 &&
                    (!v.equipment || v.equipment.id === "rigShield") &&
                    (!p.team ||
                      s.players.some(
                        (q) => q.id === v.driverId && q.team === p.team,
                      )) &&
                    v.passengerId === null &&
                    v.driverId !== p.id)) &&
                (v.kind !== "heli" ||
                  (v.driverId
                    ? Math.abs(v.speed) <= 20 && v.fuel > 0
                    : v.fuel >= 0.999)),
            )
            .sort(
              (a, b) =>
                Math.hypot(p.x - a.x, p.y - a.y) -
                Math.hypot(p.x - b.x, p.y - b.y),
            )[0]
        : undefined;
    const car = inVehicle || usableVehicle !== undefined;
    const ladder =
      !inVehicle &&
      map?.houses.some(
        (h) =>
          h.integrity[3] > 0 &&
          (p.z > 0 ? p.z === h.roofHeight : p.y > h.y + 100) &&
          Math.hypot(p.x - h.x - 85, p.y - h.y - (p.z > 0 ? 59 : 135)) <=
            (p.z > 0 ? 65 : 62),
      );
    const searchableHouse =
      p.z <= 0 && !inVehicle && !usableVehicle
        ? map?.houses.find(
            (house) =>
              house.integrity.some(Boolean) &&
              !s.searchedHouses.includes(house.id) &&
              Math.abs(p.x - house.x) <= house.width / 2 - 8 &&
              Math.abs(p.y - house.y) <= house.height / 2 - 8,
          )
        : undefined;
    const nearShop = p.z <= 0 && inShopRange(p, s.shops);
    const gate =
      !inVehicle &&
      p.z <= 0 &&
      map?.state.gates.some(
        (g) =>
          !g.openUntil &&
          Math.hypot(Math.abs(p.x) - 146, p.y - g.barrier.y) <= 65,
      );
    const repair =
      !inVehicle &&
      p.z <= 0 &&
      s.defense.nextWaveAt > s.serverTime &&
      map?.state.coils.some((c) => !c.ready && near(c, 83));
    const zip =
      !inVehicle &&
      p.z > 0 &&
      map?.houses.some((h) => {
        if (h.roofHeight !== p.z) return false;
        const cable = roofCable(h, map.houses);
        return cable && near(cable.start, 58);
      });
    this.use.hidden =
      !zip && !ladder && !car && !searchableHouse && !gate && !repair;
    const trading = nearShop || (p.z <= 0 && fieldShop(s));
    if (!this.use.hidden) {
      let text = inVehicle
        ? label("下车", "Exit")
        : usableVehicle?.driverId !== null &&
            usableVehicle?.driverId !== undefined
          ? label("乘坐", "Ride")
          : usableVehicle
            ? label("驾驶", "Drive")
            : label("搜刮", "Loot");
      if (ladder) text = t(p.z > 0 ? "hud.descend" : "hud.climb");
      if (zip) text = t("hud.zipline");
      if (gate) text = t("hud.lowerBridge");
      if (repair) text = t("hud.repair");
      set(this.use, this.touch ? text : "E  " + text);
    }
    const planned = this.plan.item;
    const ready = nearShop || (trading && !planned?.vehicle);
    const price = planned ? quote(planned, p, s).cost : 0;
    const title = planned
      ? t("shop.reserved", { name: t(`shop.${planned.id}.name`) }) +
        (price > p.gold ? " · " + t("shop.need", { n: price - p.gold }) : "")
      : t(trading ? "shop.title" : "shop.reserve");
    const hint = (this.touch ? "" : "F · ") + title;
    if (this.buy.title !== hint) {
      this.buy.title = hint;
      this.buy.setAttribute("aria-label", hint);
    }
    this.buy.classList.toggle("planned", !!planned);
    this.buy.classList.toggle("trading", ready);
    set(this.caption, String(p.gold));
    const showBearing = !!planned && !ready && s.shops.length > 0;
    if (this.bearing.hidden !== !showBearing)
      this.bearing.hidden = !showBearing;
    if (showBearing) {
      const gap = (v: Vec2) => Math.hypot(p.x - v.x, p.y - v.y);
      const shop = s.shops.reduce((a, b) => (gap(a) < gap(b) ? a : b));
      const dir = screenPoint(shop.x - p.x, shop.y - p.y, 0, this.input.yaw);
      this.bearing.style.transform = `rotate(${Math.atan2(dir.y, dir.x)}rad)`;
    }
  }
  private rank(s: GameSnapshot, me: PlayerSnapshot, room: string) {
    const sorted = [...s.players].sort(
      (a, b) =>
        b.kills - a.kills ||
        a.deaths - b.deaths ||
        b.gold - a.gold ||
        a.name.localeCompare(b.name),
    );
    const rows = sorted.map((p, i) => [
      String(i + 1),
      localizedPlayerName(p.name),
      String(p.kills),
      String(p.deaths),
      String(p.gold),
      s.mode === "zombie" ? String(p.level) : p.bounty ? "+" + p.bounty : "–",
    ]);
    const key = JSON.stringify([
      room,
      i18n.language,
      rows,
      sorted.map((p) => [p.id, p.team, p.isDead]),
    ]);
    if (key === this.lastRows) return;
    this.lastRows = key;
    this.board.replaceChildren();
    this.board.setAttribute("aria-label", t("hud.scoreboard"));
    const header = node("div", this.board, "board-head");
    set(node("strong", header, ""), room);
    const close = node("button", header, "");
    close.setAttribute("aria-label", t("overlay.resume"));
    set(close, "×");
    close.onclick = () => this.dismissRank();
    const table = node("table", this.board, "");
    const head = node("tr", table, "");
    for (const name of [
      "#",
      label("玩家", "Player"),
      label("击杀", "Kills"),
      label("阵亡", "Deaths"),
      label("金币", "Gold"),
      s.mode === "zombie" ? t("shop.damage.name") : t("shop.bounty"),
    ])
      set(node("th", head, ""), name);
    for (const [i, values] of rows.entries()) {
      const player = sorted[i];
      const tr = node("tr", table, player === me ? "mine" : "");
      tr.dataset.team = String(player.team);
      if (player.isDead) tr.classList.add("fallen");
      for (const val of values) set(node("td", tr, ""), val);
    }
  }
}
