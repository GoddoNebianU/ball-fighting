import {
  createElement,
  Crosshair,
  HeartPulse,
  Shield,
  ShieldCheck,
  ShieldPlus,
  Users,
  ChevronsRight,
  Zap,
  Flame,
  Swords,
  Target,
  Bomb,
  Sparkles,
  Wind,
  Truck,
  Car,
  Footprints,
  Plane,
  Hammer,
  Disc,
  ShieldHalf,
  Store,
  Coins,
} from "lucide";
import type { NetworkClient } from "../../../multiplayer/NetworkClient";
import {
  SHOP_ITEMS,
  fieldShop,
  canOrder,
  quote,
  nearShop,
  type ShopItemDef,
  type ShoppingPlan,
} from "@shared/sim/shop";
import type { GameSnapshot, PlayerSnapshot } from "@shared/sim/types";
import { VEHICLE_SPECS } from "@shared/sim/vehicles";
import { button, element } from "../../../ui/dom";
import { gameAudio } from "../../../audio/gameAudio";
import { i18n, t } from "../../../i18n";

const tabs = ["offense", "defense", "skills", "rides"] as const;
const icons = {
  buggy: Car,
  horse: Footprints,
  heli: Plane,
  tank: Target,
  rigHammer: Hammer,
  rigRail: Zap,
  rigFlame: Flame,
  rigMortar: Bomb,
  rigSaw: Disc,
  rigShield: ShieldHalf,
  siphon: Swords,
  siege: Crosshair,
  pursuit: ChevronsRight,
  guard: ShieldCheck,
  rescue: ShieldPlus,
  relay: Users,
  damage: Target,
  vitality: HeartPulse,
  shield: Shield,
  frenzy: Flame,
  barrage: Bomb,
  storm: Zap,
  bless: Sparkles,
  stoneskin: Shield,
  haste: Wind,
};
function group(item: ShopItemDef) {
  if (item.vehicle) return "rides";
  if (item.id === "damage") return "offense";
  if (item.id === "vitality") return "defense";
  return item.socket ?? "skills";
}

function makeRow(item: ShopItemDef, buy: () => void) {
  const root = element("div", "shop-item");
  root.dataset.group = group(item);
  root.dataset.item = item.id;
  const icon = element("span", "shop-icon");
  icon.append(
    createElement(icons[item.id as keyof typeof icons] ?? Truck, {
      "aria-hidden": "true",
    }),
  );
  const info = element("div", "shop-item-info");
  const name = element("strong");
  const status = element("span", "shop-item-status");
  const desc = element("small");
  info.append(name, status, desc);
  const action = button("", buy);
  const price = element("b");
  const label = element("span");
  action.append(price, label);
  root.append(icon, info, action);
  return { item, root, action, name, desc, status, price, label };
}

export class ShopPanel {
  private readonly dialog = element("dialog", "match-menu shop-menu");
  private readonly list = element("div", "shop-list");
  private readonly filter = element("select", "shop-filter");
  private readonly gold = element("b");
  private readonly income = element("small");
  private readonly title = element("strong");
  private readonly hint = element("div", "shop-hint");
  private readonly closeButton = button("×", () => this.close(), "shop-close");
  private readonly tabs = tabs.map((tab) =>
    button("", () => {
      this.selected = tab;
      this.refresh();
      this.list.scrollTop = 0;
      gameAudio.play("click");
    }),
  );
  private selected: (typeof tabs)[number] = "offense";
  private readonly rows = SHOP_ITEMS.map((item) =>
    makeRow(item, () => this.order(item)),
  );
  private readonly unsubscribers: Array<() => void> = [];
  private readonly completion = Promise.withResolvers<void>();
  public readonly closed = this.completion.promise;
  private finished = false;
  private pendingUntil = 0;

  constructor(
    private readonly client: NetworkClient,
    private readonly plan: ShoppingPlan,
  ) {
    const root = element("div");
    const head = element("div", "shop-head");
    const wallet = element("div", "shop-gold");
    wallet.append(createElement(Coins, { width: 18 }), this.gold, this.income);
    head.append(createElement(Store), this.title, wallet, this.closeButton);
    const nav = element("div", "shop-tabs");
    nav.append(...this.tabs);
    this.list.append(...this.rows.map((row) => row.root));
    root.append(head, nav, this.hint, this.filter, this.list);
    this.dialog.append(root);
    this.filter.onchange = () => {
      this.refresh();
      this.list.scrollTop = 0;
    };
    this.dialog.addEventListener("click", (event) => {
      if (event.target === this.dialog) this.close();
    });
    this.dialog.addEventListener("keydown", (e) => {
      if (e.code === "KeyF" && !e.repeat) this.close();
    });
    this.dialog.addEventListener("close", () => this.close());
    this.unsubscribers.push(
      client.on("game:snapshot", () => this.refresh()),
      client.on("game:over", () => this.close()),
      client.on("room:closed", () => this.close()),
      i18n.onLanguageChange(() => {
        this.applyLabels();
        this.refresh();
      }),
    );
  }

  public open(): void {
    document.body.append(this.dialog);
    if (this.plan.item) this.selected = group(this.plan.item);
    const p = this.local();
    if (
      !this.plan.item &&
      p?.vehicleSeat === "driver" &&
      p.vehicleKind === "buggy" &&
      this.client.snapshot?.vehicles.some(
        (v) => v.driverId === p.id && !v.equipment,
      )
    )
      this.selected = "rides";
    this.applyLabels();
    if (this.selected === "rides" && p?.vehicleKind === "buggy")
      this.filter.selectedIndex = 2;
    this.refresh();
    if (this.finished) return;
    this.dialog.showModal();
    this.closeButton.focus({ preventScroll: true });
  }

  public close(): void {
    if (this.finished) return;
    this.finished = true;
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    if (this.dialog.open) this.dialog.close();
    this.dialog.remove();
    this.completion.resolve();
  }

  private applyLabels(): void {
    this.dialog.setAttribute("aria-label", t("shop.title"));
    this.closeButton.setAttribute("aria-label", t("common.done"));
    this.tabs.forEach((tab, i) => {
      tab.textContent = t(`shop.${tabs[i]}`);
    });
    const index = this.filter.selectedIndex;
    this.filter.setAttribute("aria-label", t("shop.rides"));
    this.filter.replaceChildren(
      ...t("shop.categories")
        .split("|")
        .map((name) => new Option(name)),
    );
    this.filter.selectedIndex = Math.max(0, index);
    for (const row of this.rows) {
      row.name.textContent = t(`shop.${row.item.id}.name`);
      row.desc.textContent = t(`shop.${row.item.id}.desc`);
    }
  }

  private local(): PlayerSnapshot | undefined {
    return this.client.snapshot?.players.find(
      (p) => p.id === this.client.playerId,
    );
  }

  private order(item: ShopItemDef) {
    const p = this.local(),
      s = this.client.snapshot;
    if (!p || !s || p.isDead || this.pendingUntil > performance.now()) return;
    const q = quote(item, p, s);
    gameAudio.play("click");
    if (this.plan.item === item || !canOrder(item, p, s) || q.cost > p.gold) {
      this.plan.toggle(item, p, s);
    } else if (!q.full && !q.blocked) {
      this.pendingUntil = performance.now() + 350;
      this.client.buyShopItem(q.order);
    }
    this.refresh();
  }

  private hintText(s: GameSnapshot, remote: boolean, field: boolean) {
    const item = this.plan.item;
    if (item)
      return (
        t("shop.reserved", { name: t(`shop.${item.id}.name`) }) +
        " · " +
        t(
          item.vehicle || s.mode !== "zombie"
            ? "shop.remote"
            : "shop.remoteWave",
        )
      );
    if (this.selected === "rides")
      return t(
        this.local()?.vehicleKind ? "shop.serviceHint" : "shop.ridesHint",
      );
    if (remote)
      return t(s.mode === "zombie" ? "shop.remoteWave" : "shop.remote");
    if (field) return t("shop.field");
    return t(this.selected === "skills" ? "shop.supplyHint" : "shop.slot");
  }

  private refresh(): void {
    if (this.finished) return;
    const s = this.client.snapshot,
      p = this.local();
    if (!p || p.isDead || !s || s.status !== "playing") {
      this.close();
      return;
    }
    const stall = p.z <= 0 && nearShop(p, s.shops);
    const field = p.z <= 0 && fieldShop(s);
    const remote = !stall && (!field || this.selected === "rides");
    this.title.textContent = t(remote ? "shop.reserve" : "shop.title");
    this.gold.textContent = t("shop.gold", { gold: p.gold });
    this.income.textContent = t("shop.next", {
      n: Math.ceil((20000 - (s.serverTime % 20000)) / 1000),
    });
    this.tabs.forEach((tab, i) =>
      tab.setAttribute("aria-pressed", String(this.selected === tabs[i])),
    );
    this.filter.hidden = this.selected !== "rides";
    this.hint.textContent = this.hintText(s, remote, field && !stall);
    for (const row of this.rows) {
      const { item, root, status, price, label, action } = row;
      const category = this.filter.selectedIndex;
      root.hidden =
        group(item) !== this.selected ||
        (item.id === "barrage" && p.skin !== 0) ||
        (!!item.vehicle &&
          category > 0 &&
          (item.id.startsWith("rig") ? 2 : 1) !== category);
      if (root.hidden) continue;
      const q = quote(item, p, s);
      const cd = Math.max(
        0,
        Math.ceil(
          ((q.waitUntil
            ? q.waitUntil
            : q.equipped && item.socket
              ? p[item.socket].readyAt
              : 0) -
            s.serverTime) /
            1000,
        ),
      );
      const cancel = item === this.plan.item;
      const reserve = remote || q.cost > p.gold;
      const tags = [];
      if (item.vehicle) {
        const spec = VEHICLE_SPECS[item.vehicle];
        const hp = spec.maxHealth + (item.armor ?? 0);
        const seats = item.seats ?? spec.seats;
        tags.push(t("shop.spec", { hp, seats }));
        if (q.refit) tags.push(t("shop.credit"));
      }
      if (q.equipped) tags.push(t("shop.active"));
      else if (q.swap) tags.push(t("shop.swap"));
      else if (
        !item.socket &&
        !item.maxLevel &&
        p.buff !== "none" &&
        !item.vehicle
      )
        tags.push(t("buff.replace"));
      if (item.socket && q.count) tags.push("Lv." + q.count);
      if (!item.socket && item.maxLevel)
        tags.push(q.count + "/" + item.maxLevel);
      if (cd && item.socket) tags.push(cd + "s");
      if (!q.full && !q.blocked && q.cost > p.gold)
        tags.push(t("shop.need", { n: q.cost - p.gold }));
      status.textContent = tags.join(" · ");
      root.classList.toggle("equipped", q.equipped);
      root.classList.toggle("reserved", cancel);
      price.textContent =
        q.full || q.blocked ? "" : t("shop.gold", { gold: q.cost });
      if (cancel) label.textContent = t("shop.cancel");
      else if (q.occupied) label.textContent = t("shop.seatBusy");
      else if (q.blocked) label.textContent = t("shop.needExitVehicle");
      else if (q.full)
        label.textContent = t(q.active ? "shop.active" : "shop.maxed");
      else if (cd && q.waitUntil) label.textContent = cd + "s";
      else if (reserve) label.textContent = t("shop.reserve");
      else if (q.refit) label.textContent = t("shop.refit");
      else if (q.swap) label.textContent = t("shop.swap");
      else label.textContent = t(q.equipped ? "shop.raise" : "shop.buy");
      action.classList.toggle("reserve", reserve && !cancel);
      action.disabled =
        this.pendingUntil > performance.now() ||
        (!cancel && (q.full || q.blocked || (q.waitUntil > 0 && cd > 0)));
      action.setAttribute(
        "aria-label",
        [label.textContent, row.name.textContent, price.textContent].join(" "),
      );
    }
  }
}
