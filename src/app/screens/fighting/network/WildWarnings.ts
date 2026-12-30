import type { MonsterSnapshot } from "@shared/sim/types";
import { wildRadius } from "@shared/sim/wildlife";
import type { DrawPart, SetOrigin } from "./BattleParts";

const danger = 0xff3d20,
  fuse = 0xffc24a,
  safe = 0x5ff3c5;
export function drawWildWarning(
  m: MonsterSnapshot,
  time: number,
  at: SetOrigin,
  b: DrawPart,
) {
  const c = m.cast;
  if (!c) return;
  const { origin: a, target: d, kind } = c;
  const t = Math.min(1, Math.max(0, (time - c.start) / (c.due - c.start)));
  const ring = (r: number, color = danger) =>
    b(color, 0, 0, 7, 2 * r, 2 * r, 10, "ring");
  const lane = (len: number, width: number) => {
    for (const side of [-1, 1]) {
      const y = side * width;
      b(danger, len / 2, y, 6, len, 4, 5, "panel");
    }
    b(fuse, len * t, 0, 8, 5, width * 2, 6, "panel");
  };
  const dx = d.x - a.x,
    dy = d.y - a.y,
    len = Math.hypot(dx, dy);
  at(a.x, a.y, Math.atan2(dy, dx));
  switch (kind) {
    case "exposed":
      at(m.x, m.y);
      ring(wildRadius(m.kind) + 14, safe);
      break;
    case "volley":
      for (const angle of [-0.31, 0, 0.31]) {
        for (let j = 1; j < 8; j++)
          b(
            j / 8 <= t ? fuse : danger,
            Math.cos(angle) * j * 52,
            Math.sin(angle) * j * 52,
            8,
            32,
            5,
            5,
            "panel",
            angle,
          );
      }
      break;
    case "charge":
    case "rush":
    case "hook":
      lane(len, kind === "hook" ? 26 : 58);
      if (kind === "hook") b(0xffeac3, len * t, 0, 21, 22, 22, 25, "rock");
      break;
    case "weave":
    case "wire":
      for (const x of [0, len]) b(0xffdda3, x, 0, 21, 14, 14, 42, "cone");
      b(kind === "wire" ? danger : fuse, len / 2, 0, 15, len, 5, 6, "panel");
      for (let j = 0; j < 8; j++)
        b(
          0xfff2da,
          (len * (j + 0.5)) / 8,
          0,
          14,
          4,
          kind === "wire" ? 35 : 12 * t,
          4,
          "panel",
          j % 2 ? 0.42 : -0.42,
        );
      break;
    case "siphon":
    case "drain":
      ring(270, fuse);
      b(kind === "drain" ? 0xb12a49 : fuse, len / 2, 0, 31, len, 6, 6, "panel");
      b(0xff7f69, len * (1 - ((t * 4) % 1)), 0, 32, 16, 16, 16, "ball");
      break;
    case "cleave":
      for (let j = -10; j <= 10; j++) {
        const angle = j * 0.125;
        b(
          danger,
          155 * Math.cos(angle),
          155 * Math.sin(angle),
          7,
          21,
          6,
          6,
          "panel",
          angle + Math.PI / 2,
        );
        if (Math.abs(j) === 10)
          b(
            danger,
            77 * Math.cos(angle),
            77 * Math.sin(angle),
            7,
            155,
            4,
            4,
            "panel",
            angle,
          );
        b(
          fuse,
          155 * t * Math.cos(angle),
          155 * t * Math.sin(angle),
          8,
          14 * t,
          4,
          4,
          "panel",
          angle + Math.PI / 2,
        );
      }
      break;
    case "gaze":
    case "toll":
    case "echo": {
      const outer = kind === "toll" ? 310 : kind === "echo" ? 112 : 350;
      const inner = kind === "toll" ? 112 : 0;
      ring(outer);
      if (inner) ring(inner, safe);
      ring(outer - (outer - inner) * t, fuse);
      for (let j = 0; j < 16; j++) {
        const u = (j * Math.PI) / 8;
        b(
          danger,
          (outer - 12) * Math.cos(u),
          (outer - 12) * Math.sin(u),
          8,
          22,
          6,
          6,
          "panel",
          u,
        );
      }
      break;
    }
    case "sow":
    case "cloud":
      at(d.x, d.y);
      ring(96);
      if (kind === "sow") ring(96 * t, fuse);
      else
        for (let j = 0; j < 16; j++) {
          const u = j * 2.4;
          b(
            j % 2 ? 0xb5cb31 : 0x77652c,
            Math.cos(u) * j * 5.5,
            Math.sin(u) * j * 5.5,
            10 + ((time * 0.03 + j * 16) % 35),
            17,
            17,
            21,
            "rock",
          );
        }
      break;
    case "maul":
      for (let j = 0; j < 3; j++) {
        const left = c.due + 380 * j - time;
        if (left < -160) continue;
        at(
          d.x + (j - 1) * 106 * Math.cos(m.aim),
          d.y + (j - 1) * 106 * Math.sin(m.aim),
        );
        ring(82, left < 0 ? fuse : danger);
        if (left > 0) ring(76 * Math.min(1, left / 840), fuse);
        else
          for (let k = 0; k < 8; k++)
            b(
              0xffdfac,
              54 * Math.cos(k * 0.785),
              54 * Math.sin(k * 0.785),
              35,
              22,
              22,
              85,
              "cone",
            );
      }
      break;
  }
}
