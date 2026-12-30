import { CAMP_RESPAWN, ELITE_RESPAWN } from "@shared/sim/wildlife";
import type { GameMap } from "@shared/sim/types";
import {
  WINDUP,
  FLAME,
  SEED,
  NODE,
  ORDER,
  BOND,
  LEECH,
  BURN,
  GUARD,
  FIELD_RADIUS,
  ICE,
  VINES,
  FROST_LOCK,
  type Fields,
} from "@shared/sim/fields";
import { landingHeight, arcHeight } from "./aim3d";
import type { DrawPart, SetOrigin } from "./BattleParts";

function drawField(b: DrawPart, kind: number, t: number, time: number) {
  const vines = kind === VINES,
    charged = kind === FROST_LOCK;
  const color = vines ? 0x37824b : charged ? 0x3574cd : 0x76d7e9;
  const highlight = vines ? 0xa6dc60 : 0xeaffff;
  const diameter = FIELD_RADIUS * 2;
  b(color, 0, 0, 4, diameter, diameter, 10, "ring");
  b(highlight, 0, 0, 6, diameter * (1 - t), diameter * (1 - t), 7, "ring");
  const growth = Math.min(1, t * 10, (1 - t) * 6);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + (charged ? time * 0.002 : 0);
    const x = Math.cos(a),
      y = Math.sin(a);
    if (charged) {
      const z = 45 + Math.sin(time * 0.006 + i) * 24;
      b(0x9aeaff, 140 * x, 140 * y, z, 10, 10, 52, "rock", a, 0.36);
      b(0xffffff, 134 * x, 134 * y, z + 21, 8, 8, 32, "rock", a, -0.44);
      continue;
    }
    b(color, 68 * x, 68 * y, 5, 132 * growth, 8, 7, "panel", a);
    for (const side of [-1, 1]) {
      const turn = a + side * (vines ? 0.96 : 0.7);
      const u = 83 * x + 22 * Math.cos(turn),
        v = 83 * y + 22 * Math.sin(turn);
      b(
        highlight,
        u,
        v,
        8,
        52 * growth,
        vines ? 21 : 5,
        vines ? 16 : 5,
        vines ? "ball" : "panel",
        turn,
      );
      if (vines) b(0x236143, u, v, 12, 10, 10, 32 * growth, "cone");
    }
  }
}
export function drawStrikes(
  map: GameMap,
  strikes: Fields,
  time: number,
  at: SetOrigin,
  b: DrawPart,
) {
  for (const v of strikes) {
    const t = Math.min(1, Math.max(0, (time - v.start) / (v.due - v.start)));
    const end = landingHeight(map, v.target);
    at(v.target.x, v.target.y, 0, end, 0);
    if (v.kind === CAMP_RESPAWN || v.kind === ELITE_RESPAWN) {
      if (v.due - time < 3000) {
        const size = v.kind === ELITE_RESPAWN ? 154 : 75;
        b(0x9551cb, 0, 0, 4, size, size, 7, "ring");
        const d = (size * (v.due - time)) / 3000;
        if (d > 0) b(0xffcf73, 0, 0, 6, d, d, 6, "ring");
      }
      continue;
    }
    if (v.kind >= FLAME) {
      drawEffect(b, v, t, time);
      continue;
    }
    if (v.kind === ICE || v.kind === VINES || v.kind === FROST_LOCK) {
      drawField(b, v.kind, t, time);
      continue;
    }
    if (v.kind === 8) {
      const drop = 620 * (1 - t * t);
      b(0xff5a16, 0, 0, drop + 48, 94, 94, 94, "ball");
      b(0xffda66, 0, 0, drop + 83, 75, 75, 92, "ball");
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + time * 0.004;
        b(
          0xff973c,
          37 * Math.cos(a),
          37 * Math.sin(a),
          drop + 90 + i * 6,
          19,
          19,
          120,
          "cone",
        );
      }
      b(0xff4731, 0, 0, 4, 310, 310, 12, "ring");
      b(0xffd340, 0, 0, 6, 310 * (1 - t), 310 * (1 - t), 12, "ring");
      continue;
    }
    if (v.kind === 7) {
      b(0x454445, 0, 0, 6, 31, 31, 11, "round");
      b(t < 0.05 ? 0xffb932 : 0xf3493b, 0, 0, 14, 12, 12, 7, "ball");
      b(0xeaa354, 0, 0, 3, 170, 170, 7, "ring");
      continue;
    }
    b(0xff5437, 0, 0, 8, 310, 310, 95, "ring");
    if (v.kind === 2 || v.kind === 3 || v.kind === 5) continue;
    const start = landingHeight(map, v.origin) + 32;
    const x = (v.origin.x - v.target.x) * (1 - t),
      y = (v.origin.y - v.target.y) * (1 - t);
    const z =
      (start - end) * (1 - t) +
      4 * arcHeight(map, v.origin, v.target) * t * (1 - t);
    if (v.kind === 4) {
      b(0xf79751, x, y, z, 32, 32, 32, "ball");
      b(0xffe5a8, x, y, z + 7, 23, 23, 23, "ball");
    } else b(0x495259, x, y, z, 18, 18, 18, "ball");
  }
}

function drawEffect(b: DrawPart, v: Fields[number], t: number, time: number) {
  const { kind, origin, target } = v;
  const beat = Math.sin(time * 0.008);
  if (kind === WINDUP) {
    const x = origin.x - target.x,
      y = origin.y - target.y,
      a = Math.atan2(y, x);
    const length = Math.hypot(x, y);
    for (let i = 1; i <= 5; i++) {
      const d = i / 6;
      b(0xff9046, x * d, y * d, 6, length / 9, 6 + t * 9, 6, "panel", a);
    }
    b(0xffdb62, 0, 0, 6, 42, 42, 6, "ring");
    return;
  }
  if (kind === FLAME) {
    b(0xff4d19, 0, 0, 3, 140, 140, 8, "ring");
    b(0xffb822, 0, 0, 4, 140 * (1 - t), 140 * (1 - t), 5, "ring");
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + target.x * 0.08,
        x = Math.cos(a) * 41,
        y = Math.sin(a) * 41;
      const phase = time * 0.014 + i * 4 + target.y;
      const h = 32 + 15 * Math.sin(phase);
      b(0xe64611, x, y, 8, 33, 29, 14, "ball");
      b(0xff8123, x, y, h / 2 + 3, 24, 24, h, "cone", a, 0.38);
      b(0xffe169, x + 5, y + 7, h / 3 + 5, 18, 16, h * 0.67, "cone", a, -0.32);
      const u = (phase / (2 * Math.PI)) % 1;
      const rise = u < 0 ? u + 1 : u;
      b(
        0xffcd47,
        x + 8 * beat,
        y,
        22 + rise * 43,
        6 - 4 * rise,
        6 - 4 * rise,
        8 - 4 * rise,
        "rock",
      );
    }
    return;
  }
  if (kind === BOND || kind === GUARD) {
    const x = origin.x - target.x,
      y = origin.y - target.y,
      a = Math.atan2(y, x);
    if (kind === GUARD) {
      b(0x3765ae, 0, 0, 39, 15, 112, 72, "panel", a);
      b(0xffca54, 0, 0, 39, 18, 15, 74, "panel", a);
      b(0xffca54, 0, 0, 45, 18, 106, 11, "panel", a);
    } else {
      b(0xffbc38, x / 2, y / 2, 26, Math.hypot(x, y), 6, 6, "panel", a);
      const u = (time % 700) / 700;
      b(0xfffaaf, x * u, y * u, 26, 15, 15, 15, "ball");
    }
  } else if (kind === NODE) {
    b(0x44368e, 0, 0, 17, 22, 22, 38, "rock");
    b(0x66edff, 0, 0, 42 + beat * 6, 16, 16, 24, "rock", 0, 0.5);
    b(0xd6ffff, 0, 0, 30, 42, 42, 5, "ring");
  } else if (kind === SEED || kind === ORDER || kind === LEECH) {
    const z = kind === LEECH ? 60 : 10;
    for (const side of [-1, 1])
      b(
        0x5cbf45,
        side * 10,
        0,
        z + 6,
        27,
        12,
        12,
        "ball",
        side * 0.45,
        side * 0.6,
      );
    b(
      kind === ORDER ? 0xffcc32 : 0xdcff76,
      0,
      0,
      z + 13 + beat * 2,
      13,
      13,
      18,
      "ball",
    );
  } else if (kind >= BURN && kind < BURN + 3) {
    for (let i = 0; i <= kind - BURN; i++) {
      const x = (i - (kind - BURN) / 2) * 16;
      b(0xff5416, x, 0, 70, 16, 16, 28 + beat * 6, "cone");
      b(0xffce52, x, 0, 66, 10, 10, 18, "ball");
    }
  }
  const color =
    kind === NODE
      ? 0x77ecff
      : kind >= BURN || kind === BOND
        ? 0xffb53e
        : 0x91ec5c;
  const d = (kind === SEED || kind === ORDER ? 50 : 78) * (1 - t);
  b(color, 0, 0, 5, d, d, 6, "ring");
}
