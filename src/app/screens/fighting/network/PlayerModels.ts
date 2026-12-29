import type { Shape } from "./BattleParts";
import type { PlayerSnapshot } from "@shared/sim/types";
import {
  FIRE_MAGE,
  NINJA,
  RANGER,
  BERSERKER,
  WARDEN,
  DRUID,
  TEMPEST,
  WINGMEN,
  HEW,
  BLOOD_RITE,
  BREACH,
  EXECUTE,
  MAUL,
  PIN,
  AEGIS,
  VINE,
  SHURIKEN,
  SHADOW_THRUST,
  WHIRLWIND,
  getWeapon,
} from "@shared/sim/weapons";

import { steel, rubber, olive, brass, type ModelBrush } from "./BattleParts";
export function drawPlayer(
  brush: ModelBrush,
  angle: number,
  p: PlayerSnapshot,
  local: boolean,
  time: number,
) {
  const aim = brush.yaw,
    dir = aim - angle;
  const phase = time * 0.015 + (p.color % 29);
  const walking = p.state === "walk";
  const pulse = walking
    ? Math.sin(phase) * 0.105
    : Math.sin(phase * 0.22) * 0.024;
  const squash =
    p.state === "hit" ? 0.78 : p.state === "block" ? 0.84 : 1 + pulse;
  const radius = p.vehicleKind && p.vehicleKind !== "horse" ? 16 : 27;
  const width = radius / Math.sqrt(squash),
    height = radius * squash;
  const lift = walking ? Math.max(0, Math.sin(phase)) * 6 : 0;
  const mid = height * 0.86 + lift + 4;
  const color = p.state === "hit" ? 0xff8268 : p.color;
  const b = (
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
    shape: Shape = "box",
    turn = 0,
    tilt = 0,
  ) =>
    brush.part(
      color,
      x * 0.8,
      y * 0.8,
      z * 0.8,
      w * 0.8,
      d * 0.8,
      h * 0.8,
      shape,
      turn,
      tilt,
    );
  brush.yaw = angle;
  b(color, 0, 0, mid, width * 2, width * 2, height * 2, "jelly");
  // Position features on the hemisphere facing the camera.
  const face = (
    tint: number,
    u: number,
    v: number,
    r: number,
    w: number,
    d: number,
    h: number,
    shape: Shape = "ball",
  ) =>
    b(
      tint,
      u * width,
      (0.6 * r - 0.8 * v) * width,
      mid + (0.8 * r + 0.6 * v) * height,
      w * radius,
      d * radius,
      h * radius,
      shape,
    );
  for (const side of [-1, 1]) {
    const blink = (time + p.color) % 3850 < 105;
    const u = side * 0.324 + Math.cos(dir) * 0.085,
      v = 0.025 - Math.sin(dir) * 0.06;
    if (blink) {
      face(0x16212a, u, v, 0.971, 0.33, 0.08, 0.09);
      continue;
    }
    // A single rounded eye and catchlight keep the silhouette clean at phone scale.
    face(0x223041, u, v, 0.96, 0.33, 0.37, 0.45);
    face(0xfffdf6, u - 0.045, v + 0.065, 1.14, 0.1, 0.1, 0.1);
    if (p.skin !== NINJA)
      face(0xe99299, side * 0.55, -0.29, 0.84, 0.31, 0.14, 0.16);
  }
  if (p.skin === NINJA) {
    face(0x212445, 0, -0.41, 0.82, 1.78, 0.89, 0.78);
    face(0xf14356, 0, 0.4, 0.83, 1.96, 0.33, 0.56);
    face(0xffdf88, 0, 0.4, 1.1, 0.28, 0.28, 0.16);
    face(0xf14356, -1, 0.56, 0.14, 0.95, 0.24, 0.24);
    face(0xc82a4b, -1, 0.28, 0.14, 0.73, 0.23, 0.24);
  } else
    for (let i = -2; i <= 2; i++)
      face(
        0x542a2b,
        0.082 * i,
        -0.435 + 0.021 * i * i,
        0.918,
        0.115,
        0.1,
        0.098,
      );
  face(0xfffbee, -0.22, 0.64, 0.746, 0.23, 0.12, 0.14);
  face(0xfffbee, -0.42, 0.52, 0.741, 0.085, 0.085, 0.09);
  if (p.buff && p.buff !== "none" && p.buffUntil > time) {
    const tint = { haste: 0x45efe9, bless: 0xffd451, stoneskin: 0xa3b6d9 }[
      p.buff
    ];
    b(tint, 0, 0, 5, 80, 80, 28, "ring");
    for (let i = 0; i < 3; i++) {
      const a = time * 0.003 + (i * 2 * Math.PI) / 3;
      b(tint, Math.cos(a) * 38, Math.sin(a) * 38, 11, 8, 8, 12, "rock", a);
    }
  }
  if (local || p.shield > 0 || p.protectedUntil > time)
    b(local ? 0xffdf77 : 0x77ccff, 0, 0, 6, 65, 65, 45, "ring");
  if (p.skin === FIRE_MAGE) {
    const brim = mid + height * 0.89;
    b(
      0x39315c,
      0,
      -width * 0.58,
      brim,
      width * 2.62,
      width * 2.05,
      height * 0.16,
      "round",
    );
    b(
      0x665095,
      0,
      -width * 0.58,
      brim + height * 0.1,
      width * 2.46,
      width * 1.98,
      height * 0.12,
      "round",
    );
    b(
      0x54408b,
      -width * 0.14,
      -width * 0.58,
      brim + height * 0.79,
      width * 1.7,
      width * 1.58,
      height * 1.62,
      "cone",
      0,
      0.2,
    );
    b(
      0xffa32b,
      0,
      -width * 0.58,
      brim + height * 0.24,
      width * 1.53,
      width * 1.41,
      height * 0.19,
      "round",
    );
    b(0xffdb66, 0, width * 0.24, brim + height * 0.28, 10, 7, 10, "rock");
    b(
      0x6756aa,
      -width * 0.18,
      -width * 0.58,
      brim + height * 1.63,
      width * 0.55,
      width * 0.42,
      height * 0.58,
      "cone",
      0,
      -1.15,
    );
  }
  // Readable silhouettes even when the weapon is hidden by a turret.
  if (p.skin === RANGER) {
    face(0x225843, 0, 0.65, 0.47, 2.14, 0.88, 1.33);
    face(0xffd166, -0.69, 1.06, 0.45, 0.43, 0.48, 0.96, "cone");
  } else if (p.skin === BERSERKER) {
    for (const side of [-1, 1])
      face(0xffdda3, side * 0.84, 0.72, 0.3, 0.64, 0.85, 1.21, "cone");
    face(0x833636, 0, 0.91, 0.25, 0.58, 1.1, 1.14, "cone");
  } else if (p.skin === WARDEN) {
    b(
      0x334970,
      0,
      -7,
      mid + height * 0.74,
      width * 2.14,
      width * 1.9,
      14,
      "round",
    );
    b(brass, 0, -4, mid + height * 0.96, 9, width * 1.94, 16, "panel");
  } else if (p.skin === DRUID) {
    for (const side of [-1, 1]) {
      b(
        0x775034,
        side * width * 0.64,
        -10,
        mid + height * 0.96,
        6,
        7,
        31,
        "panel",
        0,
        -side * 0.34,
      );
      face(0x357643, side * 0.45, 0.68, 0.6, 0.99, 0.69, 0.43);
    }
    face(0xffdf77, 0, 0.7, 0.87, 0.56, 0.51, 0.51);
  } else if (p.skin === TEMPEST) {
    for (const side of [-1, 0, 1])
      face(
        side ? 0x4b378b : 0x99ffff,
        side * 0.63,
        0.84,
        0.41,
        0.69,
        0.76,
        side ? 1.1 : 1.52,
        "cone",
      );
  }
  brush.yaw = aim;
  if (p.vehicleKind === "tank") return;
  if (p.weaponIndex === WINGMEN) {
    const b = brush.part;
    for (const side of [-1, 1]) {
      const theta = time * 0.0024;
      const x = side * 62 * Math.cos(theta - aim),
        y = side * 62 * Math.sin(theta - aim);
      b(steel, x, y, 50, 29, 20, 14, "rock");
      b(0xd8dfe5, x - 3, y, 56, 17, 11, 6, "panel");
      b(0x1c3846, x + 9, y, 48, 14, 10, 10, "round");
      b(0xf49a41, x - 13, y, 51, 5, 10, 6);
      for (const side of [-1, 1]) {
        b(0x303e44, x, y + side * 11, 51, 5, 12, 4);
        b(steel, x, y + side * 14, 55, 27, 27, 4, "ring");
      }
      b(0x52efff, x + 10, y, 50, 11, 10, 9, "ball");
      for (const rotor of [-1, 1]) {
        b(rubber, x, y + rotor * 14, 53, 10, 10, 6, "round");
        b(
          0xa7ecff,
          x,
          y + rotor * 14,
          58,
          28,
          4,
          2,
          "panel",
          time * 0.03 * rotor,
        );
      }
    }
    b(steel, 29, 0, mid, 22, 16, 10);
    return;
  }
  if (p.swing) {
    const b = brush.part;
    const { weapon, angle, reach, back, width: r } = p.swing;
    const axe = [HEW, BLOOD_RITE, BREACH, EXECUTE].includes(weapon);
    const hammer = weapon === MAUL || weapon === PIN;
    if (weapon === MAUL || weapon === EXECUTE) {
      const tint = weapon === MAUL ? 0xffdc5b : 0xff643f;
      b(tint, 0, 0, 5, reach * 2, reach * 2, 9, "ring");
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        b(
          tint,
          reach * Math.cos(a),
          reach * Math.sin(a),
          10,
          12,
          8,
          20,
          "rock",
          a,
        );
      }
    }
    if (weapon === PIN || weapon === AEGIS) {
      brush.yaw = angle;
      b(0x3856a4, reach, 0, 32, 14, 70, 57, "panel");
      b(0xffcc66, reach + 8, 0, 32, 6, 14, 52, "panel");
      b(0xffcc66, reach + 8, 0, 37, 6, 48, 10, "panel");
      return;
    }
    const draw = (a: number, len: number) => {
      if (len <= 22) return;
      brush.yaw = a;
      const z = 30,
        l = len - 22,
        center = 22 + l / 2;
      b(0xffdbad, 22, 0, z, 14, 14, 15, "ball");
      if (weapon === VINE) {
        b(0x458639, center, 0, z, l, r * 2, 7, "panel");
        for (let j = 30; j < len; j += 18)
          b(0xbdea63, j, 0, z + 4, 10, 6, 5, "rock", j);
        b(0x94d746, len, 0, z, 2 * r, 2 * r, 10, "ball");
      } else if (axe || hammer) {
        b(0x683d24, center, 0, z, l, 8, 9, "panel");
        for (let k = 34; k < Math.min(64, len); k += 6)
          b(0xaa7846, k, 0, z, 3, 9, 10, "panel", 0.2);
        b(0x423838, len - 12, 0, z, 12, 11, 11, "panel");
        b(brass, 30, 0, z, 7, 11, 11, "round");
        if (axe) {
          for (const side of [-1, 1]) {
            b(
              0x5d4245,
              len - 4,
              side * r * 0.52,
              z,
              2 * r,
              1.12 * r,
              12,
              "rock",
              side * 0.29,
            );
            b(
              weapon === BLOOD_RITE ? 0xff6840 : 0xfff2df,
              len - 2,
              side * r,
              z + 1,
              2 * r,
              5,
              9,
              "panel",
              side * 0.23,
            );
          }
        } else if (hammer) {
          b(0x455975, len, 0, z, 2 * r, 2 * r, 22, "panel");
          for (const side of [-1, 1])
            b(0xbecfe2, len, side * (r - 2), z, 2 * r, 5, 24, "panel");
          b(brass, len, 0, z + 12, 2 * r, 6, 3);
          b(brass, len, 0, z + 12, 6, 2 * r, 3);
        } else {
          b(0x42659f, len, 0, z, 2 * r, 2 * r, 34, "round");
          b(brass, len, 0, z + 18, 2 * r, 6, 4);
          b(brass, len, 0, z + 18, 6, 2 * r, 4);
        }
      } else {
        b(0x312347, 28, 0, z, 15, 9, 9, "panel");
        b(brass, 34, 0, z, 5, 23, 9, "panel");
        if (len > 34) {
          b(0x92c9e3, (len + 34) / 2, 0, z, len - 34, 2 * r, 6, "panel");
          b(0xffffff, (len + 34) / 2, -r + 1, z + 3, len - 34, 3, 2, "panel");
          b(0xf8ffff, len, 0, z, 2 * r, 2 * r, 6, "rock");
        }
      }
    };
    draw(angle, reach);
    draw(angle + Math.PI, back);
    return;
  }
  if (p.skin >= RANGER && p.skin <= TEMPEST) {
    const active = p.state === "attack",
      reach = active ? 49 : 35;
    const tint = getWeapon(p.weaponIndex).projectileColor;
    if (p.skin === RANGER) {
      for (const side of [-1, 1]) {
        b(0x774b2a, reach - 6, side * 15, mid, 6, 34, 6, "panel", side * 0.42);
        b(
          0xffe5af,
          reach - 16,
          side * 15,
          mid,
          2,
          31,
          2,
          "panel",
          -side * 0.16,
        );
      }
      b(tint, reach, 0, mid + 2, 46, 3, 3, "panel");
      b(0xfff7c2, reach + 21, 0, mid + 2, 10, 9, 5, "rock");
    } else if (p.skin === BERSERKER) {
      b(0x743420, reach - 7, 9, mid, 54, 6, 7, "panel");
      for (const s of [-1, 1])
        b(
          p.health < p.maxHealth / 2 ? 0xff4433 : 0xd6c2af,
          reach + 12,
          9 + s * 10,
          mid,
          23,
          17,
          10,
          "rock",
          s * 0.3,
        );
    } else if (p.skin === WARDEN) {
      b(0x89562d, reach - 8, 15, mid, 43, 6, 6, "panel");
      b(steel, reach + 9, 15, mid, 17, 29, 19, "panel");
      b(brass, reach + 9, 15, mid + 9, 10, 24, 4);
      b(
        p.shield ? 0x76ceff : 0x364868,
        27,
        -17,
        mid,
        9,
        29,
        37,
        "panel",
        -0.38,
      );
      b(brass, 32, -18, mid, 6, 13, 13, "rock");
    } else {
      b(
        p.skin === DRUID ? 0x754127 : 0x373052,
        reach - 10,
        9,
        mid,
        45,
        6,
        7,
        "panel",
        0,
        0.38,
      );
      for (const side of [-1, 1])
        b(
          p.skin === DRUID ? 0x39974f : 0x6647ad,
          reach + 9,
          9 + side * 9,
          mid + 9,
          25,
          8,
          8,
          "panel",
          side * 0.5,
        );
      b(
        tint,
        reach + 14,
        9,
        mid + 13,
        16,
        16,
        active ? 25 : 18,
        p.skin === DRUID ? "ball" : "rock",
        time * 0.005,
      );
    }
    return;
  }
  if (p.skin === FIRE_MAGE) {
    const glow = getWeapon(p.weaponIndex).projectileColor;
    const reach = p.state === "attack" ? 47 : 42;
    b(0x804729, reach - 17, 10, mid + 1, 42, 6, 6, "panel", 0, 0.3);
    b(0xf5bb43, reach, 10, mid + 7, 9, 13, 13, "panel");
    b(glow, reach + 8, 10, mid + 10, 18, 16, 21, "rock");
    b(0xfff6ad, reach + 10, 10, mid + 16, 8, 8, 10, "ball");
    return;
  }
  if (p.skin === NINJA) {
    if (p.state === "block" && !p.vehicleKind && p.weaponIndex !== SHURIKEN) {
      for (const side of [-1, 1]) {
        b(0xe5fdff, 29, side * 9, mid + 2, 6, 54, 6, "panel", side * 0.58);
        b(0xf3b43a, 19, side * 29, mid, 10, 12, 9, "panel");
      }
      for (let i = -4; i <= 4; i++) {
        const a = (i * Math.PI) / 12;
        b(
          0x72edff,
          44 * Math.cos(a),
          44 * Math.sin(a),
          mid,
          3,
          11,
          4,
          "panel",
          a,
        );
      }
      return;
    }
    const attacking = p.state === "attack";
    const tint = getWeapon(p.weaponIndex).projectileColor;
    if (p.weaponIndex === SHURIKEN) {
      brush.yaw += attacking ? time * 0.024 : 0;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        b(
          tint,
          32 + 7 * Math.cos(a),
          12 + 7 * Math.sin(a),
          mid,
          17,
          6,
          4,
          "panel",
          a + 0.42,
        );
      }
      b(0x212445, 32, 12, mid + 2, 9, 9, 5, "round");
    } else if (p.weaponIndex === SHADOW_THRUST) {
      const x = attacking ? 49 : 27;
      b(0x372747, x, 10, mid, 25, 7, 7, "panel");
      b(brass, x + 10, 10, mid, 5, 17, 8);
      b(tint, x + 31, 10, mid, 40, 9, 5, "panel");
      b(0xfffaff, x + 36, 8, mid + 3, 33, 3, 2, "panel");
    } else if (p.weaponIndex === WHIRLWIND) {
      for (const side of [-1, 1]) {
        b(0x302843, 0, side * 31, mid, 27, 7, 6, "panel");
        b(tint, side * 17, side * 37, mid, 28, 8, 5, "panel", 0.52);
        b(0xf4fffa, side * 27, side * 38, mid + 2, 17, 4, 4, "panel", -0.45);
      }
    }
    return;
  }
  const w = p.weaponIndex,
    l = [0, 42, 22, 45, 61, 51, 32][w];
  const z = mid + 3,
    y = 9,
    x = radius * 0.78 - (p.state === "attack" ? 3 : 0);
  b(0x272c29, x + l / 2, y, z, l, 7, 8, "panel");
  b(0x474944, x + 7, y, z + 3, 18, 10, 7, "panel");
  b(0x171e1d, x + l - 1, y, z, 7, 9, 10, "panel");
  if (w !== 5) {
    b(0x2a322e, x + 7, y, z - 6, 8, 8, 17, "panel", 0, -0.22);
    if (w !== 2)
      b(w === 1 ? 0x8e5630 : steel, x - 6, y, z, 22, 11, 13, "panel");
    if (w === 3 || w === 4) {
      for (let j = 0; j < 5; j++)
        b(0x75817c, x + 14 + j * 4, y, z + 5, 2, 9, 2);
    }
    b(0x111517, x + l + 3, y, z, 2, 6, 6, "panel");
  }
  if (w === 4) {
    b(0x171b1b, x + 16, y, z + 9, 23, 8, 8, "panel");
    b(0x608697, x + 28, y, z + 9, 3, 6, 6);
  }
  if (w === 1) {
    b(0x784527, x + 17, y, z, 19, 12, 9, "panel");
    b(steel, x + 32, y + 5, z, 19, 5, 6);
  }
  if (w === 3) b(rubber, x + 16, y, z - 4, 11, 14, 17, "panel");
  if (w === 6) b(olive, x + 19, y, z, 23, 16, 17, "panel");
  if (w === 5) {
    b(brass, x + 7, y, z, 4, 17, 14);
    b(0xe0e3e5, x + 30, y, z + 1, 43, 7, 8);
  }
  if (p.state === "attack" && w !== 5)
    b(0xffb338, x + 6 + l, y, z, 18, 11, 12, "rock", time);
  if (p.state === "block") b(0x687f85, 32, 0, 30, 7, 53, 50, "panel");
}
