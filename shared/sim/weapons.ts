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
  readonly projectileColor: number;
  /** Infinity 表示无限弹药 */
  readonly maxAmmo: number;
  /** 0 表示不能换弹（打空后只能等复活/新回合） */
  readonly reloadMs: number;
  /** AI 偏好的交战距离 */
  readonly preferredRange: number;
}

export const WEAPONS: readonly WeaponDef[] = [
  {
    index: 0,
    name: "Light punch",
    shortName: "Punch",
    kind: "melee",
    damage: 15,
    range: 78,
    cooldownMs: 700,
    durationMs: 300,
    knockback: 190,
    projectileSpeed: 0,
    projectileColor: 0xffe066,
    maxAmmo: Number.POSITIVE_INFINITY,
    reloadMs: 0,
    preferredRange: 55,
  },
  {
    index: 1,
    name: "Heavy punch",
    shortName: "Heavy",
    kind: "melee",
    damage: 28,
    range: 90,
    cooldownMs: 1600,
    durationMs: 500,
    knockback: 340,
    projectileSpeed: 0,
    projectileColor: 0xff9955,
    maxAmmo: Number.POSITIVE_INFINITY,
    reloadMs: 0,
    preferredRange: 65,
  },
  {
    index: 2,
    name: "Pistol",
    shortName: "Pistol",
    kind: "projectile",
    damage: 15,
    range: 620,
    cooldownMs: 520,
    durationMs: 150,
    knockback: 70,
    projectileSpeed: 900,
    projectileColor: 0xfff2a8,
    maxAmmo: 12,
    reloadMs: 1300,
    preferredRange: 280,
  },
  {
    index: 3,
    name: "Machine gun",
    shortName: "MG",
    kind: "projectile",
    damage: 3,
    range: 640,
    cooldownMs: 95,
    durationMs: 60,
    knockback: 24,
    projectileSpeed: 1100,
    projectileColor: 0xffd166,
    maxAmmo: 30,
    reloadMs: 2000,
    preferredRange: 330,
  },
  {
    index: 4,
    name: "Sniper",
    shortName: "Sniper",
    kind: "projectile",
    damage: 50,
    range: 1100,
    cooldownMs: 4200,
    durationMs: 800,
    knockback: 320,
    projectileSpeed: 2000,
    projectileColor: 0x9fe8ff,
    maxAmmo: 3,
    reloadMs: 4200,
    preferredRange: 360,
  },
  {
    index: 5,
    name: "Katana",
    shortName: "Katana",
    kind: "melee",
    damage: 42,
    range: 116,
    cooldownMs: 1050,
    durationMs: 320,
    knockback: 160,
    projectileSpeed: 0,
    projectileColor: 0xe0f0ff,
    maxAmmo: Number.POSITIVE_INFINITY,
    reloadMs: 0,
    preferredRange: 90,
  },
  {
    index: 6,
    name: "Grenade launcher",
    shortName: "GL",
    kind: "projectile",
    damage: 55,
    range: 760,
    cooldownMs: 1800,
    durationMs: 300,
    knockback: 260,
    projectileSpeed: 520,
    projectileColor: 0xff8b33,
    maxAmmo: 2,
    reloadMs: 3200,
    preferredRange: 380,
  },
];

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
