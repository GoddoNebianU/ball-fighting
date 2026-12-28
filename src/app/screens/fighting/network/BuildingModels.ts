import type { Vec2, HouseDef } from "@shared/sim/types";
import { cutaway } from "./aim3d";

import { steel, brass, type SetOrigin, type DrawPart } from "./BattleParts";
export class BuildingModels {
  private readonly collapses = new Map<string, number>();
  constructor(
    private readonly at: SetOrigin,
    private readonly part: DrawPart,
    private readonly clock: { readonly value: number },
  ) {}
  clear() {
    this.collapses.clear();
  }
  public collapse(id: string, section: number) {
    this.collapses.set(id + "/" + section, this.clock.value);
  }
  // Fracture one bay into slabs and small fragments. Each storey loses support
  // after the one beneath it. The final rubble is seeded by the bay, including on reconnect.
  private rubble(h: HouseDef, i: number, x: number, y: number) {
    const b = this.part,
      key = h.id + "/" + i;
    const t = this.clock.value - (this.collapses.get(key) ?? -10);
    const hash = (k: number) => {
      const value = Math.sin(k * 92.7 + h.x + h.y + i * 17) * 27314;
      return value - Math.floor(value);
    };
    for (let level = 1; level <= Math.ceil(h.roofHeight / 60); level++) {
      const age = Math.max(0, t - 0.085 * level);
      const height = Math.min(h.roofHeight, 60 * level);
      for (let j = 0; j < 5; j++) {
        const seed = j + level * 7;
        const roll = hash(seed) - 0.5;
        const floor = 4 + hash(seed + 53) * 7;
        const impact = Math.sqrt((2 * (height - floor)) / 770);
        const fall = Math.min(age, impact);
        const z = Math.max(floor, height - 385 * fall * fall);
        const dx = ((j % 3) - 1) * 41 + roll * 45 * fall,
          dy = ((j % 2) - 0.5) * 46 + (hash(seed + 11) - 0.5) * 65 * fall;
        b(
          j === 2 ? 0x575755 : 0x90877a,
          x + dx,
          y + dy,
          z,
          43,
          42,
          7,
          "box",
          roll * fall * 2.2,
          roll * fall * 0.9,
        );
      }
    }
    for (let j = 0; j < 32; j++) {
      const r = hash(j + 7),
        a = hash(j + 12) * 6.283,
        age = Math.max(0, t - r * 0.24);
      const launch = 90 * r,
        initial = 12 + hash(j + 25) * h.roofHeight * 0.62;
      const dur = (launch + Math.sqrt(launch * launch + 1540 * initial)) / 770;
      const flight = Math.min(age, dur),
        range = ((28 + hash(j) * 60) * flight) / dur;
      const z = initial + launch * flight - 385 * flight * flight;
      b(
        j % 4 === 1 ? 0x794f3a : 0x675f58,
        x + Math.cos(a) * range,
        y + Math.sin(a) * range * 0.72,
        5 + z,
        12 + 15 * r,
        10 + r * 8,
        10 + r * 8,
        "rock",
        a + flight * 8,
        flight * 5,
      );
    }
    if (t < 2.7)
      for (let j = 0; j < 18; j++) {
        const age = t - hash(j) * 0.8;
        if (age <= 0 || age >= 1.9) continue;
        const size = (40 + hash(j + 6) * 88) * Math.sin((age * Math.PI) / 1.9);
        b(
          0xb3a18b,
          x + Math.cos(j * 2) * age * 59,
          y + Math.sin(j * 2) * age * 46,
          14 + age * (30 + hash(j + 2) * 65),
          size,
          size,
          size * 0.82,
          "dust",
        );
      }
    else this.collapses.delete(key);
  }
  draw(angle: number, h: HouseDef, p: Vec2, z: number, looted: boolean) {
    this.at(h.x, h.y);
    const b = this.part,
      top = h.roofHeight,
      inside = cutaway(h, p, z, angle);
    const id = Number(h.id.split("-")[1]),
      kind = h.style;
    const accent = [0x669f99, 0xd58e7e, 0x819bc0, 0xd6a46a][id % 4];
    b(0x9e998c, 0, 0, 0.5, 313, 229, 2);
    b(0x706557, 0, 0, 2, 254, 176, 2);
    if (inside && !looted && h.integrity.some(Boolean)) {
      b(0x99602f, 0, 0, 18, 50, 37, 30, "panel");
      for (const x of [-16, 16]) b(brass, x, 0, 19, 6, 39, 32);
    }
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 ? 1 : -1,
        sy = i < 2 ? -1 : 1,
        x = 70 * sx,
        y = 50 * sy,
        hp = h.integrity[i];
      if (!hp) {
        this.rubble(h, i, x, y);
        continue;
      }
      if (inside) continue;
      const wall =
        hp < 40
          ? 0x675e55
          : kind === "clinic"
            ? 0xe9eae0
            : kind === "warehouse"
              ? 0xaacaca
              : [0xe4d6ba, 0xe3c4b4, 0xbdd4e0, 0xe4ca9d][id % 4];
      b(wall, x, y, (top + 54) / 2, 140, 100, top - 54);
      b(0x625f59, x, sy * 102, 55, 142, 6, 6);
      // Broken partitions expose floor slabs, doorways and bent reinforcement.
      for (const across of [true, false]) {
        if (h.integrity[i ^ (across ? 1 : 2)]) continue;
        const face = (
          color: number,
          u: number,
          v: number,
          z: number,
          w: number,
          d: number,
          height: number,
          tilt = 0,
        ) =>
          b(
            color,
            across ? -sx * v : x + u,
            across ? y + u : -sy * v,
            z,
            w,
            d,
            height,
            "box",
            across ? Math.PI / 2 : 0,
            tilt,
          );
        for (let level = 54; level < top; level += 60) {
          face(0x57504a, 0, 1, level + 26, across ? 99 : 139, 3, 51);
          face(0x252421, 16, 4, level + 19, 28, 4, 38);
          face(0x998e7a, -24, 4, level + 23, 13, 6, 46);
          face(0x81796a, 0, 4, level, across ? 99 : 139, 13, 8);
          for (let k = -2; k <= 2; k++) {
            face(0x4c4239, k * 18, 14, level, 2, 14 + k * 3, 2);
            face(
              0x797367,
              k * 18,
              9,
              level + 4,
              14,
              11,
              8,
              Math.sin(level + k),
            );
          }
        }
      }
      // Recessed windows, mullions and projecting sills on all four faces.
      for (let floor = 1; floor < top / 60; floor++) {
        const base = floor * 60,
          glazing = kind === "warehouse" ? 17 : 31;
        if (kind === "cottage") break;
        b(0xfff2d5, x, y, base + 56, 143, 104, 5);
        for (let k = 0; k < 2; k++) {
          const paneX = x + (k ? 31 : -31);
          const broken = hp < 80 && (i + floor + k) % 2 === 0;
          const glass = broken
            ? 0x131817
            : (id + k + i * 3 + floor) % 7 === 2
              ? 0xe6cb8d
              : 0x7797a4;
          b(0x536569, paneX, sy * 101, base + 27, 42, 5, glazing + 4);
          b(
            glass,
            paneX,
            sy * 104,
            base + 27,
            36,
            2,
            glazing,
            broken ? "box" : "glass",
          );
          b(0xd6d3c4, paneX, sy * 105, base + 25 - glazing / 2, 46, 9, 3);
          if (!broken) b(0x566569, paneX, sy * 106, base + 27, 2, 2, glazing);
          if (broken)
            b(0x61594f, paneX, sy * 108, base + 25, 32, 2, 4, "box", 0, 0.55);
        }
        b(0x536569, sx * 141, y, base + 27, 5, 39, 34);
        b(0x7797a4, sx * 144, y, base + 28, 2, 33, 28, "glass");
        b(0xd6d3c4, sx * 145, y, base + 12, 9, 43, 3);
        b(0x566569, sx * 146, y, base + 28, 2, 2, 28);
      }
      b(hp < 50 ? 0x494846 : 0xbcbcb4, x, y, top, 140, 100, 4);
      b(accent, x, sy * 98, top + 6, 141, 6, 11);
      b(accent, sx * 138, y, top + 6, 6, 99, 11);
      if (kind !== "cottage" && kind !== "garage" && kind !== "warehouse") {
        for (const offset of [-34, 34])
          b(0x99998e, x + offset, y, top + 2.2, 1.4, 94, 0.4);
        if (i === 0 && kind !== "clinic") {
          b(0x717978, x, y, top + 4, 66, 36, 4);
          b(0xd4d3c8, x, y, top + 12, 60, 30, 14);
          for (const dx of [-15, 15]) {
            b(0x515c5d, x + dx, y, top + 20, 24, 24, 2, "round");
            for (let j = -2; j <= 2; j++)
              b(
                0xa9b1ac,
                x + dx + j * 4,
                y,
                top + 21,
                1.5,
                21 - Math.abs(j) * 3,
                1,
              );
          }
          b(0x878a80, x - 45, y, top + 5, 32, 5, 5);
        }
      }
      if (hp < 100) {
        for (let k = 0; k < Math.ceil((100 - hp) / 12); k++) {
          const dx = x - 26 + k * 7,
            dy = y + Math.sin(k * 4) * 7;
          b(
            0x292722,
            dx,
            dy,
            top + 2.7,
            17,
            2.6,
            1,
            "box",
            k % 2 ? 0.86 : -0.86,
          );
          b(
            0x302621,
            dx,
            sy * 105,
            top - 13 - k * 7,
            18,
            3,
            3,
            "box",
            0,
            k % 2 ? 0.75 : -0.75,
          );
        }
        if (hp < 60) {
          b(0x3c3632, x + 12, y - 13, top + 3, 42, 36, 2, "rock");
          for (let r = 0; r < 7; r++)
            b(
              0x5c544a,
              x + 12 + Math.cos(r) * 21,
              y - 13 + Math.sin(r) * 17,
              top + 6,
              10,
              9,
              7,
              "rock",
              r,
            );
        }
      }
      // Different rooflines and functional details identify districts at play scale.
      if (kind === "cottage") {
        for (let j = 0; j < 8; j++)
          b(
            j % 2 ? 0xb3745f : 0xc78b72,
            x + 8.6 * (j - 3.5) * 2,
            y,
            top + 12,
            103,
            17.3,
            6,
            "box",
            Math.PI / 2,
            -sy * 0.16,
          );
        if (i === 0) {
          b(0x764734, x, y, top + 25, 22, 19, 41);
          b(steel, x, y, top + 46, 25, 22, 4);
        }
      } else if (kind === "warehouse" || kind === "garage") {
        for (let j = 0; j < 11; j++)
          b(0xa3b1b3, x - 62 + j * 12.4, y, top + 4, 10, 99, 4);
        if (i < 2) {
          b(0x324647, x, y, top + 9, 92, 40, 8);
          for (let j = -3; j <= 3; j++)
            b(0x9fa49c, x + j * 14, y, top + 14, 3, 42, 3);
        }
        if (kind === "garage" && i === 1) {
          b(brass, x, y, top + 18, 56, 9, 5, "box", -0.64);
          for (const side of [-1, 1])
            b(
              brass,
              x + side * 23,
              y - side * 17,
              top + 18,
              19,
              19,
              4,
              "round",
            );
        }
      } else if (kind === "clinic") {
        b(0xd3d4c6, x, y, top + 3, 136, 96, 3);
        for (const turn of [0, Math.PI / 2])
          b(0x117a63, x, y, top + 6, 58, 16, 3, "box", turn);
      }
      if (kind === "market" || kind === "garage" || kind === "clinic") {
        for (let j = 0; j < (i === 3 ? 3 : 7); j++)
          b(
            j % 2 ? 0xdacea6 : accent,
            x - 60 + j * 20,
            sy * 116,
            58,
            20,
            34,
            6,
            "box",
            Math.PI / 2,
            sy * 0.2,
          );
        b(accent, x, sy * 108, 100, 111, 5, 11);
      }
      if (i === 3) {
        for (const sign of [-1, 1])
          b(brass, 85 + sign * 19, 111, top / 2, 5, 5, top + 36, "round");
        for (let r = 12; r <= top + 10; r += 17)
          b(0xfac055, 85, 111, r, 36, 5, 4);
        b(brass, 85, 85, top + 17, 43, 6, 3);
      }
    }
  }
  // Keep fixed scenery at the start of each instance buffer. The padded
  // culling bounds cover camera movement until the next rebuild.
}
