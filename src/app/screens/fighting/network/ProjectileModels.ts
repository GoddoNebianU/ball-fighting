import {
  LONG_BOW,
  VAULT_BOW,
  HURL_AXE,
  THORN,
  SPARK,
  SHURIKEN,
  RECALL,
  FIREBALL,
  MAGIC_MISSILE,
  getWeapon,
  FIRE_BOLT,
} from "@shared/sim/weapons";
import type { GameSnapshot } from "@shared/sim/types";
import type { DrawPart } from "./BattleParts";
type Shot = GameSnapshot["bullets"][number];
export function projectileYaw(v: Shot, time: number) {
  const spin =
    v.weaponIndex === HURL_AXE
      ? 0.026
      : v.weaponIndex === SHURIKEN || v.weaponIndex === RECALL
        ? 0.028
        : 0;
  return Math.atan2(v.vy, v.vx) + time * spin;
}
export function drawProjectile(v: Shot, time: number, b: DrawPart) {
  if (!v.vx && !v.vy) {
    if (v.weaponIndex === FIRE_BOLT) {
      const h = 5 * Math.sin(time * 0.006);
      b(0xffb536, 0, 0, -20, 38, 38, 7, "ring");
      b(0x38bfff, 0, 0, h, 21, 21, 29, "rock", time * 0.004);
      b(0xfff4ab, 0, 0, h + 8, 12, 12, 13, "rock");
      return;
    }
    if (v.weaponIndex !== SHURIKEN) b(0x98eeff, 0, 0, 0, 43, 43, 14, "ring");
  }
  if (v.ownerId.startsWith("wild-")) {
    b(0x812541, -5, 0, 0, 29, 13, 13, "ball");
    b(0xffb659, 4, 0, 0, 15, 10, 10, "rock");
    for (const side of [-1, 1])
      b(0xfde1a9, -8, side * 6, 0, 17, 4, 5, "ball", -side * 0.56);
    return;
  }
  const weapon = getWeapon(v.weaponIndex);
  if (v.weaponIndex >= LONG_BOW && v.weaponIndex <= VAULT_BOW) {
    b(0xffde98, 0, 0, 0, 42, 3, 3, "panel");
    b(weapon.projectileColor, 20, 0, 0, 13, 9, 7, "rock");
    for (const s of [-1, 1])
      b(0x54bf71, -17, s * 3, 0, 12, 4, 3, "panel", s * 0.4);
  } else if (v.weaponIndex === HURL_AXE) {
    b(0x794931, 0, 0, 0, 35, 6, 7, "panel");
    b(0xffaf85, 14, 0, 0, 14, 26, 9, "rock");
  } else if (v.weaponIndex === THORN) {
    b(0x427536, 0, 0, 0, 32, 7, 8, "rock");
    for (const side of [-1, 1])
      b(0xbce75a, -7, side * 5, 0, 16, 5, 5, "ball", side * 0.55);
  } else if (v.weaponIndex === SPARK) {
    b(weapon.projectileColor, 0, 0, 0, 26, 14, 13, "rock", time * 0.012);
    b(0xfff9de, 0, 0, 5, 12, 8, 6, "ball");
  } else if (v.weaponIndex === SHURIKEN || v.weaponIndex === RECALL) {
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      b(
        weapon.projectileColor,
        7 * Math.cos(a),
        7 * Math.sin(a),
        0,
        16,
        6,
        4,
        "panel",
        a + 0.45,
      );
    }
    b(0x302843, 0, 0, 2, 8, 8, 4, "round");
  } else if (weapon.manaCost) {
    const size = v.weaponIndex === FIREBALL ? 28 : 14;
    b(
      weapon.projectileColor,
      -size * 0.72,
      0,
      0,
      size * 2,
      size * 0.62,
      size * 0.62,
      "ball",
    );
    b(weapon.projectileColor, 0, 0, 0, size, size, size, "ball");
    b(
      v.weaponIndex === MAGIC_MISSILE ? 0xc9faff : 0xffe980,
      size * 0.18,
      0,
      size * 0.26,
      size * 0.8,
      size * 0.8,
      size * 0.8,
      "ball",
    );
  } else b(weapon.projectileColor, 0, 0, 0, 26, 6, 6, "ball");
}
