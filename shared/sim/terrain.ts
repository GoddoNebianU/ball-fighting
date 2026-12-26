// Mirrored in backend/src/sim/terrain.rs.
function fade(t: number) {
  const u = Math.max(0, Math.min(1, t));
  return 1 - u * u * (3 - 2 * u);
}
export function elevation(x: number, y: number): number {
  x = Math.abs(x);
  return (
    40 *
    fade((800 - x) / 245) *
    fade((x - 1100) / 95) *
    fade((Math.abs(y) - 430) / 290)
  );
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
