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

import type { HouseDef, GameMap, PlayerSnapshot } from "./types";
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

// Rebuild only movable barriers. The remaining obstacles already reflect all
// earlier building and cover destruction, even after a late join.
export function applyFieldChange(
  map: GameMap,
  state: GameMap["state"],
): GameMap {
  // A map fixes the order and shape of its gates. Drop and coil events
  // change the HUD only and must not invalidate the terrain cache.
  if (
    map.state.gates.length === state.gates.length &&
    state.gates.every(
      (gate, i) => !!gate.openUntil === !!map.state.gates[i].openUntil,
    )
  )
    return { ...map, state };
  const obstacles = map.obstacles.filter((o) => o.kind !== "lift");
  for (const gate of state.gates)
    if (!gate.openUntil) obstacles.push(gate.barrier);
  return { ...map, state, obstacles };
}

/** Mirror World::concealed for rendering and aim assist. Blind shots can still hit. */
export function concealed(
  map: GameMap | null,
  me: PlayerSnapshot,
  target: PlayerSnapshot,
) {
  return (
    me.id !== target.id &&
    (!me.team || me.team !== target.team) &&
    Math.hypot(me.x - target.x, me.y - target.y) > 225 &&
    inBrush(map, target)
  );
}
export function inBrush(map: GameMap | null, target: PlayerSnapshot) {
  return (
    !target.vehicleKind &&
    target.z <= 0 &&
    (target.state === "idle" || target.state === "walk") &&
    !!map?.obstacles.some(
      (o) =>
        o.kind === "pine" && Math.hypot(o.x - target.x, o.y - target.y) < 95,
    )
  );
}

export function roofCable(h: HouseDef, houses: HouseDef[]) {
  const low = houses.find((q) => q.x === h.x && q.roofHeight < h.roofHeight);
  if (!low) return;
  const anchor = (q: HouseDef) => ({
    x: q.x - 75,
    y: q.y - Math.sign(q.y) * 47,
    z: q.roofHeight,
  });
  const start = anchor(h),
    end = anchor(low);
  if (
    h.integrity[sectionAt(h, start.x, start.y)] &&
    low.integrity[sectionAt(low, end.x, end.y)]
  )
    return { start, end };
}
