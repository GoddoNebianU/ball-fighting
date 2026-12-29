/**
 * 武器目录：服务端权威模拟与客户端 HUD / 预测共用。
 * 索引即协议中的 weaponIndex。
 */

import catalog from "./weaponCatalog.json";
import { ARENA } from "./config";

export type WeaponKind = "melee" | "projectile";

export interface WeaponDef {
  readonly index: number;
  readonly name: string;
  readonly targeting?: "lob" | "field";
  readonly chargeMs?: number;
  readonly autoRelease?: boolean;
  readonly impulse?: number;
  readonly teleport?: boolean;
  readonly placementRange?: number;
  readonly cursorPlacement?: boolean;
  readonly kind: WeaponKind;
  readonly damage: number;
  /** 近战：攻击距离；远程：子弹最大飞行距离 */
  readonly range: number;
  readonly cooldownMs: number;
  /** 攻击动作/枪口特效持续时间 */
  readonly durationMs: number;
  readonly knockback: number;
  readonly projectileSpeed: number;
  readonly spreadDeg: number;
  readonly projectileColor: number;
  /** Infinity 表示无限弹药 */
  readonly maxAmmo: number;
  /** 0 表示不能换弹（打空后只能等复活/新回合） */
  readonly reloadMs: number;
  /** AI 偏好的交战距离 */
  readonly preferredRange: number;
  /** Mounted vehicle weapon; never selectable as a personal weapon. */
  readonly vehicleOnly?: boolean;
  readonly manaCost?: number;
}

export const RANGER = 6;
export const BERSERKER = 7;
export const WARDEN = 8;
export const DRUID = 9;
export const TEMPEST = 10;
export const LONG_BOW = 15;
export const FAN_BOW = 16;
export const VAULT_BOW = 17;
export const HEW = 18;
export const HURL_AXE = 19;
export const BLOOD_RITE = 20;
export const MAUL = 21;
export const SEAL = 22;
export const OATH = 23;
export const THORN = 24;
export const VINE = 25;
export const BLOOM = 26;
export const SPARK = 27;
export const STORM_LINE = 28;
export const FIRE_WALL = 30;
export const BURNOUT = 31;
export const BLINK = 32;
export const RECALL = 33;
export const DRAW = 34;
export const SNARE = 35;
export const EXECUTE = 36;
export const BREACH = 37;
export const PIN = 38;
export const AEGIS = 39;
export const COMMAND = 40;
export const DRAIN = 41;
export const CHAIN = 42;
export const WINGMEN = 44,
  METEOR = 45;
export const DISCHARGE = 43;
export const STORM_RING = 29;
export const SHURIKEN = 12,
  SHADOW_THRUST = 13,
  WHIRLWIND = 14;
const NINJA_WEAPONS = [
  SHURIKEN,
  SHADOW_THRUST,
  WHIRLWIND,
  BLINK,
  RECALL,
] as const;
export const NINJA = 5;
export const FIRE_MAGE = 4;
export const FIREBALL = 9;
export const MAGIC_MISSILE = 10;
export const FIRE_BOLT = 11;
const SPELLS = [
  FIREBALL,
  MAGIC_MISSILE,
  FIRE_BOLT,
  FIRE_WALL,
  BURNOUT,
  METEOR,
] as const;
const MAX_MANA = 100;
export const WEAPONS: readonly WeaponDef[] = catalog.map((row, index) => {
  if (
    row.index !== index ||
    (row.kind !== "melee" && row.kind !== "projectile") ||
    (row.targeting !== undefined &&
      row.targeting !== "field" &&
      row.targeting !== "lob")
  )
    throw new Error("Invalid weapon definition at " + index);
  return {
    ...row,
    kind: row.kind,
    targeting: row.targeting,
    maxAmmo: row.manaCost ? MAX_MANA : (row.maxAmmo ?? Infinity),
  };
});

/** Standard weapons selectable by players (excludes the vehicle-mounted cannon). */
const STANDARD = [1, 2, 3, 4, 5, 6, WINGMEN] as const;
const kits: Readonly<Record<number, readonly number[]>> = {
  [FIRE_MAGE]: SPELLS,
  [NINJA]: NINJA_WEAPONS,
  [RANGER]: [LONG_BOW, FAN_BOW, VAULT_BOW, DRAW, SNARE],
  [BERSERKER]: [HEW, HURL_AXE, BLOOD_RITE, EXECUTE, BREACH],
  [WARDEN]: [MAUL, SEAL, OATH, PIN, AEGIS],
  [DRUID]: [THORN, VINE, BLOOM, COMMAND, DRAIN],
  [TEMPEST]: [SPARK, STORM_LINE, STORM_RING, CHAIN, DISCHARGE],
};
export function loadout(skin: number): readonly number[] {
  return kits[skin] ?? STANDARD;
}
export function weaponOwner(index: number) {
  for (const [key, ids] of Object.entries(kits))
    if (ids.includes(index)) return Number(key);
  return 0;
}
// Budget for a missed shot. Use base stats only: temporary buffs, remaining
// ammo and current HP must never change the gesture during a fight.
const LONG_RECOVERY_MS = 1500;
const COSTLY_FRACTION = 1 / 3;

export function requiresRelease(w: WeaponDef): boolean {
  // The first stick movement cannot specify a point or a hold duration.
  if (w.targeting || w.chargeMs || w.teleport) return true;
  // Push velocity decays at 9/s. Confirm a dash that takes more than
  // half a second of walking to undo.
  if (Math.abs(w.impulse ?? 0) / 9 > ARENA.playerSpeed * 0.5) return true;

  // Count only the initial commitment, not optional channel ticks.
  if ((w.manaCost ?? 0) / MAX_MANA >= COSTLY_FRACTION) return true;
  if (w.cooldownMs >= LONG_RECOVERY_MS) return true;
  if (!w.manaCost && Number.isFinite(w.maxAmmo)) {
    if (!w.reloadMs) return true;
    if (w.reloadMs / w.maxAmmo >= LONG_RECOVERY_MS / 2) return true;
  }

  // Compare lateral spread to a player's radius at the intended distance.
  // A fast shot can be corrected and close-range swings tolerate aim error.
  const deviation = Math.tan((w.spreadDeg * Math.PI) / 180) * w.preferredRange;
  return (
    w.cooldownMs >= 900 &&
    w.damage >= ARENA.maxHealth * COSTLY_FRACTION &&
    w.preferredRange > ARENA.playerRadius * 10 &&
    deviation <= ARENA.playerRadius
  );
}

export function releaseWeapon(index: number) {
  const weapon = WEAPONS[index];
  return !!weapon && requiresRelease(weapon);
}
export function placesField(index: number) {
  return WEAPONS[index]?.targeting === "field";
}
export function isLob(index: number) {
  return WEAPONS[index]?.targeting === "lob";
}
export const VEHICLE_RAM_WEAPON_INDEX = 8;
const WEAPON_COUNT = WEAPONS.length;

/** 联机对局默认武器：手枪，保证进场即可射击。 */
export const DEFAULT_WEAPON_INDEX = 2;

export function getWeapon(index: number): WeaponDef {
  const normalized = Math.max(
    0,
    Math.min(WEAPON_COUNT - 1, Math.trunc(index) || 0),
  );
  return WEAPONS[normalized];
}

/** Horizontal distance from muzzle to impact, in world units. */
export function playerHitDamage(index: number, travel: number): number {
  if (index === LONG_BOW && travel >= 350) return getWeapon(index).damage * 1.6;
  return index === 4 && travel < 200 ? 46 : getWeapon(index).damage;
}

export function grenadeFlightMs(range: number): number {
  const weapon = getWeapon(6);
  return (
    860 +
    (Math.max(50, Math.min(range, weapon.range)) * 1000) /
      weapon.projectileSpeed
  );
}
