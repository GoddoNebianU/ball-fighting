import type { MonsterSnapshot } from "@shared/sim/types";
import type { DrawPart } from "./BattleParts";

const bone = 0xffe2ab,
  ink = 0x191126,
  flesh = 0x982746,
  blood = 0xe93a49,
  ivory = 0xfff1ca,
  brass = 0xbb7c37;
const sides = [-1, 1];
const tau = Math.PI * 2;
type Joint = [number, number, number];

// A bone runs along local X. A tapered tip instead uses the cone's local Z.
function link(
  b: DrawPart,
  color: number,
  a: Joint,
  d: Joint,
  r: number,
  tip = false,
) {
  const x = d[0] - a[0],
    y = d[1] - a[1],
    z = d[2] - a[2];
  const length = Math.hypot(x, y, z) + (tip ? 0 : r * 0.5);
  b(
    color,
    (a[0] + d[0]) / 2,
    (a[1] + d[1]) / 2,
    (a[2] + d[2]) / 2,
    tip ? r : length,
    r,
    tip ? length : r,
    tip ? "cone" : "ball",
    Math.atan2(y, x),
    Math.atan2(z, Math.hypot(x, y)) - (tip ? Math.PI / 2 : 0),
  );
}

function eye(
  b: DrawPart,
  x: number,
  y: number,
  z: number,
  r: number,
  color: number,
) {
  b(ink, x, y, z, r * 2.5, r * 2.76, r * 1.9, "ball");
  b(
    0x771524,
    x + r * 0.28,
    y,
    z + r * 0.4,
    r * 1.85,
    r * 2.55,
    r * 1.54,
    "ball",
  );
  b(
    color,
    x + r * 0.42,
    y,
    z + r * 0.69,
    r * 1.28,
    r * 2.12,
    r * 1.18,
    "ball",
    y > 0 ? -0.38 : 0.38,
  );
  b(ink, x + r * 0.61, y, z + r * 0.98, r * 1.25, r * 0.33, r * 1.06, "ball");
  b(
    ivory,
    x + r * 0.73,
    y - r * 0.29,
    z + r * 1.25,
    r * 0.23,
    r * 0.23,
    r * 0.23,
    "ball",
  );
}

function mouth(b: DrawPart, x: number, z: number, r: number, open: number) {
  b(flesh, x, 0, z, 2.36 * r, 2.36 * r, 0.85 * r, "ball");
  b(ink, x, 0, z + 0.26 * r, 1.97 * r, 1.97 * r, 0.6 * r, "ball");
  b(0x73142e, x, 0, z + 0.49 * r, r, r, 0.28 * r, "ball");
  b(ink, x, 0, z + 0.6 * r, 0.54 * r, 0.54 * r, 0.16 * r, "ball");
  for (let i = 0; i < 17; i++) {
    const a = (tau * i) / 17,
      u = Math.cos(a),
      v = Math.sin(a);
    const reach =
      r * (0.29 + 0.23 * open + 0.2 * (i % 2) + 0.07 * Math.sin(i * 4));
    link(
      b,
      bone,
      [x + r * u, r * v, z + 0.32 * r],
      [x + reach * u, reach * v, z + (0.78 + 0.2 * Math.cos(i * 3)) * r],
      0.23 * r,
      true,
    );
  }
}

export function drawWild(b: DrawPart, m: MonsterSnapshot, time: number) {
  const c = m.cast,
    rest = c?.kind === "exposed";
  const progress = c
    ? Math.max(0, Math.min(1, (time - c.start) / (c.due - c.start)))
    : 0;
  const wind = c && !rest ? progress : 0;
  const t = time * 0.005 + m.id.length,
    breathe = Math.sin(t);
  const iris = rest ? 0x69ffe0 : c ? 0xff351c : 0xff9732;
  const h = rest ? -9 : 0;
  switch (m.kind) {
    case "pallmoth": {
      const z = 48 + 5 * breathe + h;
      const flap = rest ? -18 : Math.sin(t * 2.6) * 12 + wind * 16;
      for (const s of sides) {
        for (let j = 0; j < 3; j++) {
          const x = 6 - 15 * j,
            y = s * (37 - 6 * j),
            a = s * (1.27 + j * 0.58);
          b(
            0x261635,
            x,
            y,
            z + flap,
            76 - 11 * j,
            35 - 5 * j,
            9,
            "ball",
            a,
            flap / 37,
          );
          b(
            j === 0 ? 0xa64b80 : 0x613661,
            x,
            y,
            z + flap + 3,
            67 - 11 * j,
            27 - 5 * j,
            6,
            "ball",
            a,
            flap / 37,
          );
          link(
            b,
            ivory,
            [4, s * 6, z + 4],
            [x + Math.cos(a) * 28, y + Math.sin(a) * 28, z + flap * 1.72 + 6],
            3,
          );
        }
        eye(b, 9, s * 40, z + flap + 6, 10, iris);
        for (let i = 0; i < 4; i++) {
          const x = -10 - i * 9;
          link(
            b,
            0x2c1126,
            [x, 32 * s, z + flap],
            [x - 7, (58 - 4 * i) * s, z + 1.6 * flap],
            9,
            true,
          );
          b(0xf5ab95, x, 36 * s, z + flap + 5, 6, 4, 4, "ball");
        }
        link(b, bone, [12, s * 6, z], [38, s * 24, z + 23], 4, true);
        link(
          b,
          0xd78b92,
          [-22, s * 20, z],
          [-55, s * 40, z - 26 + flap],
          9,
          true,
        );
      }
      for (let j = 0; j < 5; j++)
        b(
          j % 2 ? bone : ink,
          7 - j * 9,
          0,
          z - j * 1.5,
          19,
          25 - j * 3,
          24 - j * 3,
          "ball",
        );
      b(ivory, 15, 0, z, 27, 28, 28, "rock");
      eye(b, 24, 0, z + 7, 9, iris);
      break;
    }
    case "splitjaw": {
      const gape = rest ? 24 : 8 + 17 * wind;
      const z = 26 + h - 9 * wind;
      b(0x482335, -9, 0, z, 74, 50, 42, "ball");
      for (let j = 0; j < 5; j++) {
        const x = -36 + j * 10;
        b(
          j % 2 ? 0x75313c : 0x552235,
          x,
          0,
          z + 14,
          19,
          47 + j * 2,
          23,
          "rock",
          0,
          -0.35,
        );
        link(b, bone, [x, 0, z + 20], [x - 13, 0, z + 34 + j * 2], 10, true);
      }
      for (const s of sides) {
        for (const x of [-25, 8]) {
          const knee: Joint = [x - 9, 34 * s, z + 6];
          link(b, flesh, [x, 14 * s, z], knee, 17);
          link(
            b,
            ivory,
            knee,
            [x + 10 + 5 * Math.sin(t * 2 + x) * s, 43 * s, 1],
            13,
            true,
          );
        }
        b(blood, 32, s * gape, z, 58, 20, 24, "ball", s * gape * 0.018);
        b(
          bone,
          30,
          s * (gape + 6),
          z + 7,
          57,
          12,
          20,
          "rock",
          s * gape * 0.018,
        );
        for (let j = 0; j < 5; j++)
          link(
            b,
            ivory,
            [20 + 8 * j, s * (gape - 3), z + 9],
            [23 + 8 * j, s * (gape - 15), z + 19 - j],
            6,
            true,
          );
        eye(b, 10, 19 * s, z + 18, 7, iris);
        link(b, 0x32182b, [16, s * 11, z + 26], [-8, s * 32, z + 37], 11, true);
        link(
          b,
          bone,
          [31, s * (gape + 7), z + 2],
          [50, s * (gape + 20), z + 11],
          10,
          true,
        );
      }
      break;
    }
    case "widow": {
      b(0x291938, -21, 0, 36 + h, 51, 45, 59, "ball");
      for (const s of sides) {
        b(blood, -20, s * 5, 64 + h, 22, 9, 5, "ball", s * 0.7);
        for (let j = 0; j < 4; j++) {
          const x = j * 10 - 17,
            y = 34 + (j % 2) * 9;
          const knee: Joint = [
            x * 2,
            s * y,
            42 + wind * 15 + 7 * Math.sin(t * 2 + j * 3 + s) + h,
          ];
          link(b, 0x48213a, [x, s * 9, 22 + h], knee, 9);
          b(bone, ...knee, 10, 10, 10, "rock");
          link(b, ink, knee, [x * 2.8, s * (y + 14), 1], 9, true);
        }
        link(b, bone, [21, s * 10, 21 + h], [37, s * 6, 4], 8, true);
      }
      b(0x682942, 10, 0, 24 + h, 36, 36, 33, "ball");
      for (const s of sides)
        for (let j = 0; j < 3; j++)
          eye(b, 24 - 6 * j, s * (5 + 5 * j), 31 + 3 * j + h, 6 - j, iris);
      break;
    }
    case "dredger": {
      const z = 26 + h;
      b(0x351b25, 0, 0, z, 68, 50, 45, "panel");
      b(ink, 6, 0, z + 19, 56, 41, 12, "panel");
      b(blood, 5, 0, z + 25, 50, 31, 7, "ball");
      const a = rest ? 0.15 : 0.68 + 0.65 * wind + 0.07 * breathe;
      b(
        0x623132,
        -31 + 31 * Math.cos(a),
        0,
        z + 22 + 31 * Math.sin(a),
        67,
        51,
        9,
        "panel",
        0,
        a,
      );
      for (const s of sides) {
        b(brass, s * 24, 0, z, 7, 54, 49, "panel");
        for (let j = 0; j < 6; j++)
          b(
            bone,
            8 * j - 16,
            s * 18,
            z + 30,
            7,
            7,
            15 + (j % 2) * 7,
            "cone",
            0,
            0.13,
          );
      }
      eye(b, -7, 0, z + 32, 11, iris);
      for (let j = 0; j < 7; j++)
        b(
          j % 2 ? brass : 0x574454,
          15 + j * 7,
          0,
          z + 29 - 16 * Math.sin(j * 0.48) * (1 - wind),
          12,
          8,
          8,
          "rock",
        );
      link(b, bone, [57, 0, z + 26], [63, 0, z + 46], 12);
      link(b, bone, [63, 0, z + 46], [47, 0, z + 40], 10, true);
      break;
    }
    case "bonecrab": {
      b(flesh, -8, 0, 23 + h, 53, 65, 39, "ball");
      for (const s of sides) {
        for (let j = 0; j < 3; j++) {
          const knee: Joint = [
            -28 + j * 13,
            s * (39 + j * 4),
            22 + h + 6 * Math.sin(t * 2 + j),
          ];
          link(b, 0x8b4439, [-10, s * 14, 22 + h], knee, 12);
          link(b, bone, knee, [knee[0] - 9, s * (50 + j * 5), 0], 10, true);
        }
        const y = s * (rest ? 46 : 31 + wind * 16);
        b(0x98332c, 28, y, 26 + h, 40, 26, 31, "rock");
        for (const k of sides)
          link(
            b,
            ivory,
            [36, y + k * 8, 28 + h],
            [64, y + k * (3 + 12 * wind), 33 + h],
            17,
            true,
          );
        eye(b, 0, s * 13, 52 + h, 8, iris);
      }
      for (let j = -3; j <= 3; j++) {
        const a = j * 0.38;
        b(
          j % 2 ? bone : 0xbba589,
          (rest ? -19 : 26) * Math.cos(a),
          31 * Math.sin(a),
          33 + h,
          18,
          16,
          43,
          "rock",
          a,
          rest ? 1.2 : -0.19,
        );
      }
      break;
    }
    case "lantern": {
      const z = 66 + 7 * breathe + h;
      for (let i = 0; i < 10; i++) {
        const a = (i * tau) / 10,
          u = Math.cos(a),
          v = Math.sin(a);
        link(
          b,
          i % 2 ? 0x293b42 : 0x395456,
          [u * 18, v * 18, z - 5],
          [u * 30 - 12 + 7 * breathe, v * 30, 3 + 9 * (i % 3)],
          16,
          true,
        );
        if (i % 2 === 0)
          link(b, brass, [u * 27, v * 27, z], [u * 14, v * 14, z + 38], 6);
      }
      b(0x395456, 0, 0, z, 58, 59, 59, "ball");
      eye(b, 16, 0, z + 6, rest ? 7 : 18 + 6 * wind, iris);
      b(brass, 0, 0, z + 29, 42, 42, 10, "round");
      b(ink, 0, 0, z + 40, 33, 33, 22, "cone");
      for (let i = -3; i <= 3; i++) {
        const y = i * 5;
        link(
          b,
          0xaa937c,
          [20, y, z - 9],
          [24, y, z - 35 - 6 * (i % 2)],
          5,
          true,
        );
        link(
          b,
          0x170e1e,
          [10, y, z + 19],
          [32, y, z + 14 + Math.abs(i) * 2],
          6,
          true,
        );
      }
      break;
    }
    case "lamprey": {
      let joint: Joint = [19, 0, 23 + h];
      for (let i = 1; i <= 12; i++) {
        const r = 35 - i * 2;
        const next: Joint = [
          19 - i * 7,
          Math.sin(t * 2 - i * 0.48) * i * 1.8,
          23 + Math.sin(i * 0.57) * 7 + h,
        ];
        link(b, i % 2 ? 0x1a4043 : 0x35766f, joint, next, r);
        b(0x31736c, ...next, r * 0.83, r * 0.83, r * 0.83, "ball");
        if (i % 2)
          link(
            b,
            bone,
            next,
            [next[0] - 10, next[1], next[2] + r * 0.8],
            6,
            true,
          );
        joint = next;
      }
      mouth(b, 25, 32 + h, 22, wind);
      for (const s of sides)
        link(b, 0x57b9ab, [4, s * 8, 19 + h], [-18, s * 37, 31 + h], 15, true);
      break;
    }
    case "puffcap": {
      for (let i = 0; i < 7; i++) {
        const a = (i * tau) / 7;
        link(
          b,
          0x614238,
          [0, 0, 21],
          [Math.cos(a) * 42, Math.sin(a) * 42, 1],
          19,
          true,
        );
      }
      b(bone, 0, 0, 24 + h, 31, 31, 52, "round");
      for (const s of sides) {
        const r = 43 + 8 * wind + 3 * breathe;
        b(0x552440, 0, s * 14, 47 + h, r + 9, r, 47, "ball");
        b(0xb15567, 0, s * 15, 54 + h, r, r - 2, 40, "ball");
        for (let i = 0; i < 5; i++) {
          const a = (i * tau) / 5;
          b(
            0xd3e765,
            Math.cos(a) * 16,
            s * 15 + Math.sin(a) * 14,
            69 + h + 3 * Math.sin(t + i),
            10,
            10,
            12,
            "ball",
          );
        }
      }
      mouth(b, 0, 68 + h, 14, wind);
      break;
    }
    case "knell": {
      const z = 49 + 6 * breathe + h;
      const hot = m.health <= m.maxHealth / 2;
      for (let j = 0; j < 10; j++) {
        const a = (j * tau) / 10 + t * 0.085,
          u = Math.cos(a),
          v = Math.sin(a),
          r = 80 + wind * 16;
        const knee: Joint = [
          u * r,
          v * r,
          z + 17 * Math.sin(t + j) + 16 * wind,
        ];
        link(b, 0x442140, [u * 33, v * 33, z], knee, 21);
        link(b, bone, knee, [u * (r + 15), v * (r + 15), 3], 14, true);
      }
      b(0x2c1e37, 0, 0, z + 44, 103, 103, 118, "ball");
      for (let j = 0; j < 6; j++) {
        const r = 134 - j * 9;
        b(
          j === 0 || j === 4 ? brass : 0x53354a,
          0,
          0,
          z + j * 10,
          r,
          r,
          12,
          "round",
        );
      }
      for (let i = 0; i < 12; i++) {
        const a = (i * tau) / 12,
          u = Math.cos(a),
          v = Math.sin(a);
        link(
          b,
          i % 2 ? bone : brass,
          [u * 56, v * 56, z + 10],
          [u * 38, v * 38, z + 79],
          8,
        );
        link(
          b,
          ivory,
          [u * 58, v * 58, z],
          [u * 62, v * 62, z - 26 - 8 * (i % 2)],
          11,
          true,
        );
        if (i % 2 === 0) eye(b, u * 43, v * 43, z + 62, 11, iris);
      }
      for (let i = 0; i < 9; i++) {
        const a = (i * tau) / 9,
          u = Math.cos(a),
          v = Math.sin(a);
        link(
          b,
          i % 2 ? bone : brass,
          [u * 31, v * 31, z + 79],
          [u * 53, v * 53, z + 117 + 8 * Math.sin(i * 3)],
          13,
          true,
        );
      }
      b(hot ? blood : brass, 0, 0, z + 88, 78, 78, 17, "round");
      mouth(b, 0, z + 94, 36, wind);
      break;
    }
    case "hydra": {
      b(0x1c343d, -12, 0, 33 + h, 120, 133, 68, "rock");
      for (const s of sides)
        for (let j = 0; j < 4; j++) {
          const x = -62 + j * 22;
          link(
            b,
            0x31736c,
            [x, 31 * s, 23 + h],
            [x - 24, s * (73 + 7 * Math.sin(t + j)), 3],
            32,
            true,
          );
          link(
            b,
            bone,
            [x, 25 * s, 39 + h],
            [x - 20, 55 * s, 58 + h],
            12,
            true,
          );
        }
      for (let i = -1; i <= 1; i++) {
        const lunge =
          c?.kind === "maul"
            ? Math.max(0, 1 - Math.abs(time - c.due - (i + 1) * 380) / 230)
            : 0;
        let joint: Joint = [-24, i * 29, 38 + h];
        for (let j = 1; j <= 6; j++) {
          const next: Joint = [
            -24 + 10 * j - 21 * Math.sin(j * 0.6) + j * lunge * 11,
            i * (29 + j * 7) + 6 * Math.sin(t + i + j * 0.4),
            38 +
              h +
              j * (18 - 4 * Math.abs(i) - 12 * lunge) +
              7 * Math.sin(t + i),
          ];
          link(b, j % 2 ? 0x28615b : 0x1a4246, joint, next, 37 - j);
          link(b, bone, next, [next[0] - 25, next[1], next[2] + 14], 11, true);
          joint = next;
        }
        const [x, y, z] = joint;
        b(0x478775, x, y, z, 53, 43, 45, "rock");
        b(ink, x + 20, y, z - 6, 47, 32, 23, "ball");
        b(0x692739, x + 20, y, z - 13 - 6 * lunge, 46, 28, 13, "ball");
        b(bone, x + 19, y, z + 6, 49, 38, 18, "rock");
        for (const s of sides) {
          link(
            b,
            bone,
            [x, y + s * 11, z + 9],
            [x - 26, y + s * 31, z + 29],
            12,
            true,
          );
          link(
            b,
            ivory,
            [x + 34, y + s * 12, z + 6],
            [x + 38, y + s * 11, z - 21],
            9,
            true,
          );
          eye(b, x + 8, y + s * 14, z + 12, 8, iris);
          link(
            b,
            0x162630,
            [x + 17, y + s * 6, z + 22],
            [x - 13, y + s * 28, z + 27],
            9,
            true,
          );
          for (let j = 0; j < 4; j++)
            link(
              b,
              ivory,
              [x + 9 + 6 * j, y + s * 14, z + 3],
              [x + 12 + 6 * j, y + s * 15, z - 9 - 3 * (j % 2)],
              5,
              true,
            );
        }
      }
      break;
    }
  }
}
