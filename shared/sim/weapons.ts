/**
 * 武器目录：服务端权威模拟与客户端 HUD / 预测共用。
 * 索引即协议中的 weaponIndex。
 */

export type WeaponKind = "melee" | "projectile";

export interface WeaponDef {
  readonly index: number;
  readonly name: string;
  readonly shortName: string;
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

export const FIRE_MAGE = 4;
export const FIREBALL = 9;
export const MAGIC_MISSILE = 10;
export const FIRE_BOLT = 11;
export const SPELLS = [FIREBALL, MAGIC_MISSILE, FIRE_BOLT] as const;
export const MAX_MANA = 100;
export const WEAPONS: readonly WeaponDef[] = [
  {
    index: 0,
    name: "Monster",
    shortName: "Monster",
    kind: "melee",
    damage: 12,
    range: 82,
    cooldownMs: 420,
    durationMs: 260,
    knockback: 450,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xffe066,
    maxAmmo: Number.POSITIVE_INFINITY,
    reloadMs: 0,
    preferredRange: 55,
  },
  {
    index: 1,
    name: "Shotgun",
    shortName: "Shotgun",
    kind: "projectile",
    damage: 9,
    range: 390,
    cooldownMs: 900,
    durationMs: 180,
    knockback: 144,
    projectileSpeed: 575,
    spreadDeg: 13,
    projectileColor: 0xff9955,
    maxAmmo: 5,
    reloadMs: 2150,
    preferredRange: 115,
  },
  {
    index: 2,
    name: "Pistol",
    shortName: "Pistol",
    kind: "projectile",
    damage: 18,
    range: 640,
    cooldownMs: 360,
    durationMs: 150,
    knockback: 495,
    projectileSpeed: 525,
    spreadDeg: 3.25,
    projectileColor: 0xfff2a8,
    maxAmmo: 12,
    reloadMs: 1250,
    preferredRange: 280,
  },
  {
    index: 3,
    name: "Machine gun",
    shortName: "MG",
    kind: "projectile",
    damage: 5,
    range: 620,
    cooldownMs: 105,
    durationMs: 60,
    knockback: 165,
    projectileSpeed: 700,
    spreadDeg: 6,
    projectileColor: 0xffd166,
    maxAmmo: 30,
    reloadMs: 1900,
    preferredRange: 300,
  },
  {
    index: 4,
    name: "Sniper",
    shortName: "Sniper",
    kind: "projectile",
    damage: 72,
    range: 1100,
    cooldownMs: 2350,
    durationMs: 700,
    knockback: 1680,
    projectileSpeed: 1300,
    spreadDeg: 0.55,
    projectileColor: 0x9fe8ff,
    maxAmmo: 3,
    reloadMs: 3600,
    preferredRange: 360,
  },
  {
    index: 5,
    name: "Katana",
    shortName: "Katana",
    kind: "melee",
    damage: 34,
    range: 130,
    cooldownMs: 490,
    durationMs: 300,
    knockback: 270,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xe0f0ff,
    maxAmmo: Number.POSITIVE_INFINITY,
    reloadMs: 0,
    preferredRange: 95,
  },
  {
    index: 6,
    name: "Grenade launcher",
    shortName: "GL",
    kind: "projectile",
    damage: 82,
    range: 800,
    cooldownMs: 1800,
    durationMs: 300,
    knockback: 1080,
    projectileSpeed: 1000,
    spreadDeg: 0,
    projectileColor: 0xff8b33,
    maxAmmo: 2,
    reloadMs: 3000,
    preferredRange: 380,
  },
  {
    index: 7,
    name: "Tank cannon",
    shortName: "Cannon",
    kind: "projectile",
    damage: 80,
    range: 960,
    cooldownMs: 2300,
    durationMs: 420,
    knockback: 1620,
    projectileSpeed: 900,
    spreadDeg: 1.1,
    projectileColor: 0xff5a33,
    maxAmmo: Number.POSITIVE_INFINITY,
    reloadMs: 0,
    preferredRange: 400,
    vehicleOnly: true,
  },
  {
    index: 8,
    name: "Vehicle ram",
    shortName: "Ram",
    kind: "projectile",
    damage: 26,
    range: 0,
    cooldownMs: 750,
    durationMs: 180,
    knockback: 1260,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xffb347,
    maxAmmo: Number.POSITIVE_INFINITY,
    reloadMs: 0,
    preferredRange: 0,
    vehicleOnly: true,
  },
  {
    index: 9,
    name: "Fireball",
    shortName: "Fireball",
    kind: "projectile",
    damage: 85,
    range: 760,
    cooldownMs: 1500,
    durationMs: 180,
    knockback: 960,
    projectileSpeed: 500,
    spreadDeg: 0,
    projectileColor: 0xff5c24,
    maxAmmo: MAX_MANA,
    reloadMs: 0,
    preferredRange: 400,
    manaCost: 35,
  },
  {
    index: 10,
    name: "Magic Missile",
    shortName: "Magic Missile",
    kind: "projectile",
    damage: 15,
    range: 700,
    cooldownMs: 1100,
    durationMs: 180,
    knockback: 114,
    projectileSpeed: 650,
    spreadDeg: 0,
    projectileColor: 0xba83ff,
    maxAmmo: MAX_MANA,
    reloadMs: 0,
    preferredRange: 400,
    manaCost: 24,
  },
  {
    index: 11,
    name: "Fire Bolt",
    shortName: "Fire Bolt",
    kind: "projectile",
    damage: 21,
    range: 780,
    cooldownMs: 360,
    durationMs: 180,
    knockback: 225,
    projectileSpeed: 790,
    spreadDeg: 0,
    projectileColor: 0xff962e,
    maxAmmo: MAX_MANA,
    reloadMs: 0,
    preferredRange: 400,
    manaCost: 6,
  },
];

/** Standard weapons selectable by players (excludes the vehicle-mounted cannon). */
const STANDARD = [1, 2, 3, 4, 5, 6] as const;
export const PLAYER_WEAPON_COUNT = STANDARD.length;

/** UI slots are one-based. Network inputs always carry the resolved catalog ID. */
export function loadout(mage: boolean): readonly number[] {
  return mage ? SPELLS : STANDARD;
}
export function isLob(index: number) {
  return index === 6 || index === FIREBALL;
}
export const VEHICLE_RAM_WEAPON_INDEX = 8;
export const WEAPON_COUNT = WEAPONS.length;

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
