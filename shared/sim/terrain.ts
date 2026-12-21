// [center x, center y, radii x/y, summit fraction, height]. Mirror backend/src/sim/terrain.rs.
const hills = [
  [1360, -760, 110, 390, 0.16, 104],
  [1370, 815, 90, 380, 0.15, 83],
  [2140, -680, 394, 205, 0.12, 89],
  [2720, 0, 430, 160, 0.12, 24],
  [2990, 0, 335, 302, 0.15, 62],
  [3000, 970, 601, 594, 0.72, 96],
  [3200, -870, 575, 638, 0.16, 244],
  [3410, -1140, 288, 395, 0.12, 137],
  [2100, -3240, 713, 597, 0.15, 370],
  [1450, -3370, 770, 445, 0.18, 178],
  [630, -2720, 310, 470, 0.07, 155],
  [2720, 3190, 860, 602, 0.24, 327],
  [3650, 3140, 570, 600, 0.28, 188],
  [4650, -2760, 602, 568, 0.16, 324],
  [5110, -1990, 540, 702, 0.15, 225],
  [4690, 2740, 477, 493, 0.15, 178],
  [5220, 1630, 436, 218, 0.07, 115],
  [5520, 354, 397, 342, 0.1, 118],
  [890, 3120, 472, 510, 0.04, 158],
];
function fade(t: number) {
  const u = Math.max(0, Math.min(1, t));
  return 1 - u * u * (3 - 2 * u);
}
export function elevation(x: number, y: number): number {
  if (x < 0) {
    x = -x;
    y = -y;
  }
  if (x < 300) return 0;
  let z =
    40 *
    fade((800 - x) / 245) *
    fade((x - 1100) / 95) *
    fade((Math.abs(y) - 430) / 290);
  for (const [cx, cy, rx, ry, flat, height] of hills) {
    if (Math.abs(x - cx) >= rx || Math.abs(y - cy) >= ry) continue;
    const d = Math.hypot(
      (x - cx) / rx,
      cy === 0 ? Math.max(0, Math.abs(y) - 118) / (ry - 118) : (y - cy) / ry,
    );
    z += height * fade((d - flat) / (1 - flat));
  }
  return z;
}
export function stride(x: number, y: number, dx: number, dy: number) {
  const rise = elevation(x + dx * 12, y + dy * 12) - elevation(x, y);
  return Math.max(0.38, Math.min(1.12, 1 - rise / 19));
}

import type { HouseDef, GameMap } from "./types";
export const sectionAt = (h: HouseDef, x: number, y: number) =>
  Number(x >= h.x) + 2 * Number(y >= h.y);
export function applyBuildingDamage(map: GameMap, h: HouseDef): GameMap {
  const houses = map.houses.map((prev) => (prev.id === h.id ? h : prev));
  const obstacles = h.integrity.includes(0)
    ? map.obstacles.filter(
        (o) =>
          o.kind !== "wall" ||
          Math.abs(o.x - h.x) > h.width / 2 ||
          Math.abs(o.y - h.y) > h.height / 2 ||
          h.integrity[sectionAt(h, o.x, o.y)] > 0,
      )
    : map.obstacles;
  return { ...map, houses, obstacles };
}
