import type { GameMap } from "@shared/sim/types";
import {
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
