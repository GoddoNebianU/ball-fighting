import { Container, Graphics, Text } from "pixi.js";
import type {
  GameSnapshot,
  PlayerSnapshot,
  VehicleSnapshot,
} from "@shared/sim/types";
import { VEHICLE_SPECS, VEHICLE_WEAPON_INDEX } from "@shared/sim/vehicles";
import { getWeapon } from "@shared/sim/weapons";

import { i18n, t, weaponName, type TranslationKey } from "../../../i18n";
import {
  INK,
  PAPER,
  PAPER_DIM,
  RED_BRIGHT,
  YELLOW,
  drawSurface,
  healthColor,
} from "../../../ui/theme";
import { makeText, makeDisplay } from "./hudText";
import { VITALS_W, VEHICLE_H, PERKS_H } from "./hudLayout";
/** Ink fills sit at partial opacity so the arena stays readable behind them. */
const PANEL_FILL_ALPHA = 0.76;
const VITALS_H = 78;
const VITALS_PAD = 12;
const VITALS_BAR_W = VITALS_W - VITALS_PAD * 2;
const HP_SEGMENTS = 10;

interface VitalsFrame {
  local: PlayerSnapshot | null;
  vehicle: VehicleSnapshot | null;
  snapshot: GameSnapshot | null;
  estimatedServerTime: number;
}
export class VitalsPanel extends Container {
  private vitalsHeight = VITALS_H;
  private readonly vitalsBg = new Graphics();
  private readonly hpFill = new Graphics();
  private hpValue!: Text;
  private perks!: Text;
  private readonly modules = makeText("", 14, 0xffcf65, "800");
  private walletText!: Text;
  private weaponText!: Text;
  private ammoText!: Text;
  private readonly reloadFill = new Graphics();
  private vehicleText!: Text;
  private readonly vehicleBar = new Graphics();
  private readonly fuelBar = new Graphics();
  private lastHpRatio = -1;
  private lastVehicleHealth = -1;
  private lastVehicleFuel = -1;
  private reloadVisible = false;
  private lastMana = -1;

  constructor(private readonly onResize: () => void) {
    super();
    this.buildVitals();
  }
  public reset() {
    this.sync({
      snapshot: null,
      local: null,
      vehicle: null,
      estimatedServerTime: 0,
    });
  }
  get panelHeight() {
    return this.vitalsHeight;
  }
  private drawVitalsBackground(): void {
    drawSurface(this.vitalsBg, VITALS_W, this.vitalsHeight, {
      fill: INK,
      border: INK,
      radius: 9,
      shadow: false,
      shadowOffset: 5,
      inner: false,
      alpha: PANEL_FILL_ALPHA,
    });
  }

  private buildVitals(): void {
    this.drawVitalsBackground();
    this.hpFill.position.set(VITALS_PAD, 0);
    this.hpValue = makeDisplay("- / -", 22, PAPER);
    this.hpValue.position.set(VITALS_PAD, 5);

    this.perks = makeText("", 14, 0xadffff, "800");
    this.perks.x = VITALS_PAD;
    this.modules.x = VITALS_PAD;
    this.walletText = makeText("", 14, YELLOW, "700");
    this.walletText.anchor.set(1, 0);
    this.walletText.position.set(VITALS_W - VITALS_PAD, 9);

    this.weaponText = makeText("-", 15, PAPER_DIM, "700");
    this.weaponText.position.set(VITALS_PAD, 49);

    this.ammoText = makeDisplay("--", 22, YELLOW);
    this.ammoText.anchor.set(1, 0);
    this.ammoText.position.set(VITALS_W - VITALS_PAD, 45);

    this.reloadFill.position.set(VITALS_PAD, 70);

    this.vehicleText = makeText("", 13, PAPER_DIM, "700");
    this.vehicleText.position.set(VITALS_PAD, 76);

    this.vehicleBar.position.set(VITALS_PAD, 95);
    this.fuelBar.position.set(VITALS_PAD, 102);

    this.addChild(
      this.vitalsBg,
      this.hpFill,
      this.hpValue,
      this.perks,
      this.modules,
      this.walletText,
      this.weaponText,
      this.ammoText,
      this.reloadFill,
      this.vehicleText,
      this.vehicleBar,
      this.fuelBar,
    );
  }

  private updateVehicle(
    local: PlayerSnapshot | null,
    vehicle: VehicleSnapshot | null,
    now = 0,
  ): void {
    const kind = vehicle?.kind ?? local?.vehicleKind ?? null;
    const baseHeight = vehicle ? VEHICLE_H : VITALS_H;
    const height =
      baseHeight +
      (this.perks.text ? PERKS_H : 0) +
      (this.modules.text ? PERKS_H : 0);
    this.modules.y = baseHeight - 1 + (this.perks.text ? PERKS_H : 0);
    this.perks.y = baseHeight - 1;
    if (height !== this.vitalsHeight) {
      this.vitalsHeight = height;
      this.drawVitalsBackground();
      this.onResize();
    }
    if (!local || !kind || !vehicle) {
      if (this.vehicleText.text !== "") {
        this.vehicleText.text = "";
      }
      if (this.lastVehicleHealth !== -1) {
        this.lastVehicleHealth = -1;
        this.vehicleBar.clear();
      }
      if (this.lastVehicleFuel !== -1) {
        this.lastVehicleFuel = -1;
        this.fuelBar.clear();
      }
      this.vehicleBar.visible = false;
      this.fuelBar.visible = false;
      return;
    }
    const isHeli = kind === "heli";
    const durability = Math.max(
      0,
      Math.min(1, vehicle.health / Math.max(1, vehicle.maxHealth)),
    );
    let text = vehicle.equipment
      ? t(`shop.${vehicle.equipment.id}.name` as TranslationKey)
      : t(`vehicle.${kind}` as TranslationKey);
    text += "  ·  " + Math.round(durability * 100) + "%";
    if (isHeli) {
      const seconds = Math.max(
        0,
        local.vehicleFuel * VEHICLE_SPECS.heli.flightSeconds,
      );
      text += "  ·  " + t("hud.fuel", { seconds: seconds.toFixed(1) });
    } else if (vehicle.service > 0)
      text +=
        " · " +
        t("vehicle.fix") +
        " " +
        (vehicle.service < 100
          ? Math.ceil(3 - vehicle.service * 0.03) + "s"
          : "+");
    else {
      const cd = vehicle.ramReadyAt - now;
      const armed = Math.abs(vehicle.speed) >= VEHICLE_SPECS[kind].ramMinSpeed;
      text +=
        " · " +
        t("vehicle.ram") +
        " " +
        (cd > 0 ? (cd / 1000).toFixed(1) + "s" : armed ? "✓" : "–");
    }
    if (text !== this.vehicleText.text) {
      this.vehicleText.text = text;
      this.vehicleText.scale.set(
        Math.min(
          1,
          VITALS_BAR_W / Math.max(1, this.vehicleText.getLocalBounds().width),
        ),
      );
    }
    if (Math.abs(durability - this.lastVehicleHealth) > 0.002) {
      this.lastVehicleHealth = durability;
      this.vehicleBar.clear();
      this.vehicleBar
        .rect(0, 0, VITALS_BAR_W * durability, 4)
        .fill({ color: healthColor(durability) });
    }
    this.vehicleBar.visible = true;
    if (isHeli) {
      const fuel = Math.max(0, Math.min(1, local.vehicleFuel));
      if (Math.abs(fuel - this.lastVehicleFuel) > 0.002) {
        this.lastVehicleFuel = fuel;
        this.fuelBar.clear();
        this.fuelBar
          .rect(0, 0, VITALS_BAR_W * fuel, 4)
          .fill({ color: fuel > 0.25 ? YELLOW : RED_BRIGHT });
      }
      this.fuelBar.visible = true;
    } else {
      if (this.lastVehicleFuel !== -1) {
        this.lastVehicleFuel = -1;
        this.fuelBar.clear();
      }
      this.fuelBar.visible = false;
    }
  }

  private setPerkLine(line: Text, value: string) {
    if (line.text === value) return;
    line.text = value;
    line.scale.set(
      Math.min(1, VITALS_BAR_W / Math.max(1, line.getLocalBounds().width)),
    );
  }

  public sync(frame: VitalsFrame): void {
    const { local } = frame;
    if (!local) {
      this.setHpText("- / -");
      if (this.lastHpRatio !== -1) {
        this.lastHpRatio = -1;
        this.hpFill.clear();
      }
      this.perks.text = "";
      this.modules.text = "";
      this.setWalletText("");
      this.setWeaponLabel("-");
      this.setAmmoText("--");
      this.lastMana = -1;
      this.reloadFill.clear();
      this.updateVehicle(null, null);
      return;
    }

    const ratio = Math.max(
      0,
      Math.min(1, local.health / Math.max(1, local.maxHealth)),
    );
    this.setHpText(`${Math.ceil(local.health)} / ${local.maxHealth}`);
    if (ratio !== this.lastHpRatio) {
      this.lastHpRatio = ratio;
      this.drawHp(ratio);
    }
    this.setWalletText(
      local.gold +
        (i18n.language === "zh" ? " 金币" : " gold") +
        "  ·  Lv." +
        (local.level +
          local.vitalityLevel +
          local.offense.rank +
          local.defense.rank),
    );

    const seconds = Math.ceil(
      (local.buffUntil - (frame.snapshot?.serverTime ?? 0)) / 1000,
    );
    const perkText = [
      seconds > 0 && local.buff !== "none"
        ? t(`shop.${local.buff}.name`) + " " + seconds + "s"
        : "",
      local.shield ? t("hud.shield", { n: local.shield }) : "",
      local.frenzy ? t("hud.frenzy", { n: local.frenzy }) : "",
      local.barrage ? t("hud.barrage", { n: local.barrage }) : "",
      local.storm ? t("hud.storm", { n: local.storm }) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const moduleText = [local.offense, local.defense]
      .map((slot) => {
        if (slot.module === "empty") return "";
        const cd = Math.ceil((slot.readyAt - frame.estimatedServerTime) / 1000);
        return (
          t(`shop.${slot.module}.name`) +
          " " +
          slot.rank +
          (cd > 0 ? " (" + cd + "s)" : "")
        );
      })
      .filter(Boolean)
      .join(" · ");
    this.setPerkLine(this.perks, perkText);
    this.setPerkLine(this.modules, moduleText);
    const rig = frame.vehicle?.equipment;
    if (rig && local.vehicleSeat === "driver") {
      const remaining = Math.max(
        0,
        rig.ready - (frame.snapshot?.serverTime ?? 0),
      );
      this.setWeaponLabel(
        t("rig.action") +
          (rig.cargo && rig.active > (frame.snapshot?.serverTime ?? 0)
            ? " ×" + rig.cargo
            : ""),
      );
      this.setAmmoText(
        remaining > 0 ? (remaining / 1000).toFixed(1) + "s" : "✓",
      );
      this.reloadVisible = false;
      this.reloadFill.clear();
      this.updateVehicle(local, frame.vehicle, frame.snapshot?.serverTime);
      return;
    }
    const tankDriver =
      local.vehicleKind === "tank" && local.vehicleSeat === "driver";
    const shownWeaponIndex = tankDriver
      ? VEHICLE_WEAPON_INDEX
      : local.weaponIndex;
    const def = getWeapon(shownWeaponIndex);
    const reloading = local.reloading && !tankDriver && !local.isDead;
    const left = Math.max(
      0,
      (local.reloadEndAt ?? frame.estimatedServerTime) -
        frame.estimatedServerTime,
    );
    this.setWeaponLabel(
      reloading ? t("hud.loading") : weaponName(shownWeaponIndex),
    );
    this.setAmmoText(
      reloading
        ? (Math.ceil(left / 100) / 10).toFixed(1) + "s"
        : def.manaCost
          ? t("mage.mana", { n: Math.floor(local.ammo) })
          : tankDriver ||
              local.ammo === -1 ||
              def.maxAmmo === Number.POSITIVE_INFINITY
            ? "∞"
            : local.ammo + "/" + def.maxAmmo,
    );

    if (!def.manaCost) this.lastMana = -1;

    if (def.manaCost) {
      this.reloadVisible = true;
      const mana = Math.floor(local.ammo);
      if (mana !== this.lastMana) {
        this.lastMana = mana;
        this.reloadFill.clear();
        if (mana > 0)
          this.reloadFill
            .rect(0, 0, VITALS_BAR_W * (mana / def.maxAmmo), 4)
            .fill(0x62caff);
      }
      this.ammoText.style.fill = mana >= def.manaCost ? 0x88ddff : RED_BRIGHT;
    } else if (reloading) {
      const progress = 1 - Math.min(1, left / Math.max(1, def.reloadMs));
      this.reloadVisible = true;
      this.reloadFill
        .clear()
        .roundRect(0, 0, VITALS_BAR_W, 7, 3)
        .fill(0x465663);
      if (progress > 0)
        this.reloadFill
          .roundRect(0, 0, VITALS_BAR_W * progress, 7, 3)
          .fill(YELLOW);
    } else if (this.reloadVisible) {
      this.reloadVisible = false;
      this.reloadFill.clear();
    }
    this.updateVehicle(local, frame.vehicle, frame.snapshot?.serverTime);
  }

  /** 分段血条：纸色段，低血量转红。 */
  private drawHp(ratio: number): void {
    const g = this.hpFill;
    g.clear();
    if (ratio <= 0.001) return;

    const gap = 2;
    const segmentW = (VITALS_BAR_W - gap * (HP_SEGMENTS - 1)) / HP_SEGMENTS;
    const filled = Math.max(1, Math.ceil(ratio * HP_SEGMENTS));
    const color = healthColor(ratio);
    for (let i = 0; i < HP_SEGMENTS; i += 1) {
      g.rect(i * (segmentW + gap), 34, segmentW, 8).fill({
        color: i < filled ? color : INK,
        alpha: i < filled ? 1 : 0.45,
      });
      if (i >= filled) {
        g.rect(i * (segmentW + gap), 34, segmentW, 8).stroke({
          width: 1,
          color: PAPER,
          alpha: 0.16,
        });
      }
    }
  }

  private setHpText(value: string): void {
    if (value === this.hpValue.text) return;
    this.hpValue.text = value;
  }

  private setWalletText(value: string): void {
    if (value === this.walletText.text) return;
    this.walletText.text = value;
    this.walletText.scale.set(
      Math.min(1, 126 / Math.max(1, this.walletText.getLocalBounds().width)),
    );
  }

  private setAmmoText(value: string): void {
    if (value === this.ammoText.text) return;
    this.ammoText.text = value;
    this.ammoText.style.fill = value.startsWith("0/") ? RED_BRIGHT : YELLOW;
  }

  private setWeaponLabel(value: string): void {
    if (value === this.weaponText.text) return;
    this.weaponText.text = value;
  }
}
