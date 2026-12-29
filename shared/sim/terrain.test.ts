import { expect, test } from "bun:test";
import { applyFieldChange, roofCable } from "./terrain";
import type { GameMap, HouseDef } from "./types";
test("bridge transitions are idempotent and do not revive broken cover", () => {
  const barrier = {
    kind: "lift" as const,
    x: 0,
    y: -450,
    width: 72,
    height: 152,
  };
  const state = { gates: [{ barrier, openUntil: 0 }], drop: null, coils: [] };
  const map: GameMap = {
    season: "strait",
    width: 3200,
    height: 2100,
    roads: [],
    decks: [],
    state,
    obstacles: [barrier],
    houses: [],
  };
  const open = applyFieldChange(map, {
    ...state,
    gates: [{ barrier, openUntil: 12000 }],
  });
  expect(open.obstacles).toEqual([]);
  const changed = applyFieldChange(open, {
    ...open.state,
    drop: { kind: "supplies", x: 0, y: 850, landsAt: 5000, expiresAt: 19000 },
  });
  expect(changed.obstacles).toBe(open.obstacles);
  expect(changed.state.drop?.landsAt).toBe(5000);
  expect(
    applyFieldChange(applyFieldChange(open, state), state).obstacles,
  ).toEqual([barrier]);
});
test("a cable only joins supported roof sections", () => {
  const high: HouseDef = {
    id: "a",
    x: 900,
    y: -340,
    width: 280,
    height: 200,
    roofHeight: 240,
    style: "apartments",
    integrity: [100, 100, 100, 100],
  };
  const low: HouseDef = {
    ...high,
    id: "b",
    y: 340,
    roofHeight: 120,
    integrity: [100, 100, 100, 100],
  };
  const houses = [high, low];
  expect(roofCable(high, houses)?.end.y).toBe(293);
  expect(roofCable(low, houses)).toBeUndefined();
  low.integrity[0] = 0;
  expect(roofCable(high, houses)).toBeUndefined();
});
