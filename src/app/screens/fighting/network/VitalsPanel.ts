import { VEHICLE_SPECS, VEHICLE_WEAPON_INDEX } from "@shared/sim/vehicles";
import { getWeapon } from "@shared/sim/weapons";
import type {
  GameSnapshot,
  PlayerSnapshot,
  VehicleSnapshot,
} from "@shared/sim/types";
import { t, weaponShortName, type TranslationKey } from "../../../i18n";
import { element } from "../../../ui/dom";

function line(node: HTMLElement, text: string) {
  if (node.textContent !== text) node.textContent = text;
}
function meter(node: HTMLElement, ratio: number) {
  const width = Math.max(0, Math.min(100, Math.round(ratio * 100))) + "%";
  if (node.style.width !== width) node.style.width = width;
}

export class VitalsPanel {
  readonly root = element("div", "match-vitals");
  readonly wallet = element("button", "match-wallet");
  private hp = element("strong");
  private level = element("small");
  private health = element("i", "health");
  private weapon = element("span");
  private ammo = element("b");
  private progress = element("i", "progress");
  private vehicle = element("div", "vehicle");
  private durability = element("i", "durability");
  private fuel = element("i", "fuel");
  private buffs = element("div", "buffs");
  private modules = element("div", "modules");
  constructor() {
    const body = element("div", "vitals-body");
    const bar = element("div", "health-track");
    bar.append(this.health);
    body.append(
      this.hp,
      this.level,
      bar,
      this.weapon,
      this.ammo,
      this.progress,
    );
    this.root.append(
      body,
      this.wallet,
      this.vehicle,
      this.durability,
      this.fuel,
      this.buffs,
      this.modules,
    );
  }

  sync(
    p: PlayerSnapshot,
    s: GameSnapshot,
    v: VehicleSnapshot | null,
    now: number,
  ) {
    const ratio = p.health / Math.max(1, p.maxHealth);
    line(this.hp, Math.ceil(p.health) + " / " + p.maxHealth);
    line(
      this.level,
      "Lv." + (p.level + p.vitalityLevel + p.offense.rank + p.defense.rank),
    );
    meter(this.health, ratio);
    this.health.classList.toggle("low", ratio <= 0.25);
    this.health.classList.toggle("hurt", ratio > 0.25 && ratio <= 0.5);
    const rig = p.vehicleSeat === "driver" ? v?.equipment : null;
    const tank = p.vehicleKind === "tank" && p.vehicleSeat === "driver";
    const index = tank ? VEHICLE_WEAPON_INDEX : p.weaponIndex;
    const def = getWeapon(index);
    const reload = !tank && !rig && p.reloading;
    const left = Math.max(0, (p.reloadEndAt ?? now) - now);
    const mana = !rig && !!def.manaCost;
    const cooldown = rig ? Math.max(0, rig.ready - s.serverTime) : 0;
    line(
      this.weapon,
      rig
        ? t("rig.action") +
            (rig.cargo && rig.active > s.serverTime ? " ×" + rig.cargo : "")
        : reload
          ? t("hud.loading")
          : weaponShortName(index),
    );
    line(
      this.ammo,
      rig
        ? cooldown
          ? (cooldown / 1000).toFixed(1) + "s"
          : "✓"
        : reload
          ? (Math.ceil(left / 100) / 10).toFixed(1) + "s"
          : mana
            ? t("mage.mana", { n: Math.floor(p.ammo) })
            : tank || p.ammo === -1 || !Number.isFinite(def.maxAmmo)
              ? "∞"
              : p.ammo + "/" + def.maxAmmo,
    );
    this.ammo.classList.toggle("mana", mana);
    this.ammo.classList.toggle(
      "low",
      !rig &&
        !tank &&
        !reload &&
        (mana ? p.ammo < (def.manaCost ?? 0) : p.ammo === 0),
    );
    this.progress.classList.toggle("mana", mana);
    meter(
      this.progress,
      mana
        ? p.ammo / def.maxAmmo
        : reload
          ? 1 - left / Math.max(1, def.reloadMs)
          : 0,
    );
    const seconds = Math.ceil((p.buffUntil - s.serverTime) / 1000);
    line(
      this.buffs,
      [
        seconds > 0 && p.buff !== "none"
          ? t(`shop.${p.buff}.name`) + " " + seconds + "s"
          : "",
        p.shield ? t("hud.shield", { n: p.shield }) : "",
        p.frenzy ? t("hud.frenzy", { n: p.frenzy }) : "",
        p.barrage ? t("hud.barrage", { n: p.barrage }) : "",
        p.storm ? t("hud.storm", { n: p.storm }) : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
    line(
      this.modules,
      [p.offense, p.defense]
        .map((slot) => {
          if (slot.module === "empty") return "";
          const cd = Math.ceil((slot.readyAt - now) / 1000);
          return (
            t(`shop.${slot.module}.name`) +
            " " +
            slot.rank +
            (cd > 0 ? " " + cd + "s" : "")
          );
        })
        .filter(Boolean)
        .join(" · "),
    );
    this.updateVehicle(p, v, s.serverTime);
  }
  private updateVehicle(
    p: PlayerSnapshot,
    v: VehicleSnapshot | null,
    now: number,
  ) {
    if (this.durability.hidden !== !v) this.durability.hidden = !v;
    const hideFuel = v?.kind !== "heli";
    if (this.fuel.hidden !== hideFuel) this.fuel.hidden = hideFuel;
    if (!v) {
      line(this.vehicle, "");
      return;
    }
    const spec = VEHICLE_SPECS[v.kind];
    const ratio = v.health / Math.max(1, v.maxHealth);
    meter(this.durability, ratio);
    this.durability.classList.toggle("low", ratio <= 0.25);
    const name = t(
      (v.equipment
        ? `shop.${v.equipment.id}.name`
        : `vehicle.${v.kind}`) as TranslationKey,
    );
    const cd = v.ramReadyAt - now;
    let state: string;
    if (v.kind === "heli") {
      meter(this.fuel, p.vehicleFuel);
      this.fuel.classList.toggle("low", p.vehicleFuel <= 0.25);
      state = t("hud.fuel", {
        seconds: Math.max(
          0,
          p.vehicleFuel * VEHICLE_SPECS.heli.flightSeconds,
        ).toFixed(1),
      });
    } else if (v.service > 0) {
      state =
        t("vehicle.fix") +
        " " +
        (v.service < 100 ? Math.ceil(3 - v.service * 0.03) + "s" : "+");
    } else {
      state =
        t("vehicle.ram") +
        " " +
        (cd > 0
          ? (cd / 1000).toFixed(1) + "s"
          : Math.abs(v.speed) >= spec.ramMinSpeed
            ? "✓"
            : "–");
    }
    line(this.vehicle, name + " " + Math.round(ratio * 100) + "% · " + state);
  }
}
