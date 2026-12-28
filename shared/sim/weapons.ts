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
export const WELL = 30;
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
export const NINJA_WEAPONS = [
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
export const SPELLS = [
  FIREBALL,
  MAGIC_MISSILE,
  FIRE_BOLT,
  WELL,
  BURNOUT,
  METEOR,
] as const;
export const MAX_MANA = 100;
function technique(
  index: number,
  name: string,
  damage: number,
  range: number,
  cooldownMs: number,
  knockback: number,
  projectileColor: number,
  manaCost: number,
): WeaponDef {
  return {
    index,
    name,
    shortName: name,
    kind: "melee",
    damage,
    range,
    cooldownMs,
    durationMs: 230,
    knockback,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor,
    maxAmmo: manaCost ? MAX_MANA : Infinity,
    manaCost: manaCost || undefined,
    reloadMs: 0,
    preferredRange: range * 0.6,
  };
}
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
    name: "Cinder",
    shortName: "Cinder",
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
  {
    index: SHURIKEN,
    name: "手里剑",
    shortName: "手里剑",
    kind: "projectile",
    damage: 16,
    range: 560,
    cooldownMs: 470,
    durationMs: 165,
    knockback: 105,
    projectileSpeed: 870,
    spreadDeg: 12,
    projectileColor: 0x85e8ff,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 310,
  },
  {
    index: SHADOW_THRUST,
    name: "影刺",
    shortName: "影刺",
    kind: "melee",
    damage: 58,
    range: 175,
    cooldownMs: 700,
    durationMs: 235,
    knockback: 325,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xb69aff,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 88,
  },
  {
    index: WHIRLWIND,
    name: "回旋刃",
    shortName: "回旋刃",
    kind: "melee",
    damage: 44,
    range: 122,
    cooldownMs: 1050,
    durationMs: 380,
    knockback: 1340,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0x59ffe2,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 88,
  },
  {
    index: LONG_BOW,
    name: "Longbow",
    shortName: "Longbow",
    kind: "projectile",
    damage: 35,
    range: 1080,
    cooldownMs: 630,
    durationMs: 185,
    knockback: 351,
    projectileSpeed: 1020,
    spreadDeg: 0,
    projectileColor: 0xa6ef94,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 540,
  },
  {
    index: FAN_BOW,
    name: "Splitshot",
    shortName: "Splitshot",
    kind: "projectile",
    damage: 14,
    range: 465,
    cooldownMs: 860,
    durationMs: 200,
    knockback: 109,
    projectileSpeed: 820,
    spreadDeg: 21,
    projectileColor: 0xa6ef94,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 232,
  },
  {
    index: VAULT_BOW,
    name: "Backstep",
    shortName: "Backstep",
    kind: "projectile",
    damage: 28,
    range: 680,
    cooldownMs: 1120,
    durationMs: 240,
    knockback: 422,
    projectileSpeed: 900,
    spreadDeg: 0,
    projectileColor: 0xa6ef94,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 340,
  },
  {
    index: HEW,
    name: "Cleave",
    shortName: "Cleave",
    kind: "melee",
    damage: 41,
    range: 141,
    cooldownMs: 550,
    durationMs: 265,
    knockback: 364,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xff895e,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 70,
  },
  {
    index: HURL_AXE,
    name: "Grapnel Axe",
    shortName: "Grapnel Axe",
    kind: "projectile",
    damage: 31,
    range: 565,
    cooldownMs: 650,
    durationMs: 195,
    knockback: 434,
    projectileSpeed: 740,
    spreadDeg: 0,
    projectileColor: 0xff895e,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 282,
  },
  {
    index: BLOOD_RITE,
    name: "Blood Rite",
    shortName: "Blood Rite",
    kind: "melee",
    damage: 57,
    range: 168,
    cooldownMs: 1100,
    durationMs: 385,
    knockback: 756,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xff895e,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 84,
  },
  {
    index: MAUL,
    name: "Maul",
    shortName: "Maul",
    kind: "melee",
    damage: 34,
    range: 135,
    cooldownMs: 595,
    durationMs: 240,
    knockback: 618,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xffda78,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 67,
  },
  {
    index: SEAL,
    name: "Atonement",
    shortName: "Atonement",
    kind: "melee",
    damage: 12,
    range: 640,
    cooldownMs: 390,
    durationMs: 220,
    knockback: 703,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xffda78,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 320,
  },
  {
    index: OATH,
    name: "Oath",
    shortName: "Oath",
    kind: "melee",
    damage: 24,
    range: 270,
    cooldownMs: 580,
    durationMs: 350,
    knockback: 111,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xffda78,
    maxAmmo: MAX_MANA,
    reloadMs: 0,
    preferredRange: 135,
    manaCost: 65,
  },
  {
    index: THORN,
    name: "Seedthorn",
    shortName: "Seedthorn",
    kind: "projectile",
    damage: 18,
    range: 670,
    cooldownMs: 310,
    durationMs: 150,
    knockback: 126,
    projectileSpeed: 835,
    spreadDeg: 0,
    projectileColor: 0x78ffae,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 335,
  },
  {
    index: VINE,
    name: "Vine Lash",
    shortName: "Vine Lash",
    kind: "melee",
    damage: 32,
    range: 248,
    cooldownMs: 740,
    durationMs: 230,
    knockback: 940,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0x78ffae,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 124,
  },
  {
    index: BLOOM,
    name: "Bloom",
    shortName: "Bloom",
    kind: "melee",
    damage: 0,
    range: 300,
    cooldownMs: 600,
    durationMs: 400,
    knockback: 112,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0x78ffae,
    maxAmmo: MAX_MANA,
    reloadMs: 0,
    preferredRange: 150,
    manaCost: 70,
  },
  {
    index: SPARK,
    name: "Bank Shot",
    shortName: "Bank Shot",
    kind: "projectile",
    damage: 22,
    range: 665,
    cooldownMs: 410,
    durationMs: 170,
    knockback: 252,
    projectileSpeed: 920,
    spreadDeg: 0,
    projectileColor: 0xada3ff,
    maxAmmo: Infinity,
    reloadMs: 0,
    preferredRange: 332,
  },
  {
    index: STORM_LINE,
    name: "Storm Line",
    shortName: "Storm Line",
    kind: "melee",
    damage: 66,
    range: 540,
    cooldownMs: 900,
    durationMs: 250,
    knockback: 541,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xada3ff,
    maxAmmo: MAX_MANA,
    reloadMs: 0,
    preferredRange: 270,
    manaCost: 32,
  },
  {
    index: STORM_RING,
    name: "Frost Lock",
    shortName: "Frost Lock",
    kind: "melee",
    damage: 82,
    range: 182,
    cooldownMs: 920,
    durationMs: 390,
    knockback: 826,
    projectileSpeed: 0,
    spreadDeg: 0,
    projectileColor: 0xada3ff,
    maxAmmo: MAX_MANA,
    reloadMs: 0,
    preferredRange: 91,
    manaCost: 60,
  },
  technique(WELL, "Gravity Well", 24, 420, 1050, 1051, 0xff8944, 40),
  technique(BURNOUT, "Burnout", 18, 580, 1350, 383.5, 0xff8944, 15),
  technique(BLINK, "Shadow Cut", 48, 240, 1150, 386.5, 0x8aeaff, 0),
  technique(RECALL, "Recall", 29, 700, 520, 389.5, 0x8aeaff, 0),
  technique(DRAW, "Pierce", 22, 950, 720, 392.5, 0xbbee62, 0),
  technique(SNARE, "Trip Mine", 71, 235, 1400, 395.5, 0xbbee62, 0),
  technique(EXECUTE, "Reap", 26, 128, 1250, 398.5, 0xff6153, 0),
  technique(BREACH, "Breach", 32, 160, 1070, 401.5, 0xff6153, 0),
  technique(PIN, "Rebuke", 26, 148, 920, 1425, 0xffdf74, 0),
  technique(AEGIS, "Intercept", 20, 195, 1120, 793, 0xffdf74, 20),
  technique(COMMAND, "Trample", 50, 176, 860, 842, 0x86e253, 0),
  technique(DRAIN, "Leech", 23, 340, 750, 413.5, 0x86e253, 0),
  technique(CHAIN, "Chain", 38, 390, 970, 416.5, 0xa987ff, 30),
  technique(DISCHARGE, "Discharge", 19, 325, 320, 419.5, 0xa987ff, 0),
  {
    ...technique(WINGMEN, "Wingmen", 14, 725, 515, 205.5, 0x6ff4ff, 0),
    kind: "projectile",
    projectileSpeed: 860,
  },
  technique(METEOR, "Meteor", 112, 540, 480, 1201.5, 0xff6718, 55),
];

/** Standard weapons selectable by players (excludes the vehicle-mounted cannon). */
const STANDARD = [1, 2, 3, 4, 5, 6, WINGMEN] as const;
// Contiguous base weapon IDs 1–6. Wingmen have a separate ID after the class kits.
export const PLAYER_WEAPON_COUNT = 6;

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
// Only sustained attacks and immediate follow-ups fire as soon as the stick moves.
const continuous = new Set([
  2,
  3,
  5,
  FIRE_BOLT,
  SHURIKEN,
  HEW,
  MAUL,
  RECALL,
  DISCHARGE,
  WINGMEN,
]);
export function releaseWeapon(index: number) {
  return index > 0 && !continuous.has(index);
}
export function placesField(index: number) {
  return index === METEOR || index === STORM_RING || index === SNARE;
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
