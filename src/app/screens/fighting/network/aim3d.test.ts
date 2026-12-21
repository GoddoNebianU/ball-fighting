import { expect, test } from "bun:test";
import {
  project,
  resolveAim,
  screenPoint,
  groundPoint,
  cutaway,
} from "./aim3d";
import type { GameMap, GameSnapshot, PlayerSnapshot } from "@shared/sim/types";
const me = {
  id: "me",
  team: 1,
  x: 0,
  y: 0,
  z: 0,
  connected: true,
  protectedUntil: 0,
} as PlayerSnapshot;
const target = { ...me, id: "enemy", team: 2, x: 450, y: 34, z: 240 };
const snapshot = {
  players: [
    me,
    { ...me, id: "ally", x: 33 },
    { ...target, id: "far", x: 600, y: 0 },
    { ...target, id: "dead", x: 222, isDead: true },
    target,
  ],
  monsters: [],
  serverTime: 15,
} as unknown as GameSnapshot;

test("touch chooses nearest live enemy in weapon cone and ignores allies", () => {
  const shot = resolveAim(null, snapshot, me, me, 0, true, 0, 0, 4);
  expect(shot.locked).toBe(true);
  expect(shot.aim).toBeCloseTo(Math.atan2(34, 450));
  expect(shot.slope * shot.distance).toBeCloseTo(240);
  expect(resolveAim(null, snapshot, me, me, 0, true, 0, 0, 1).locked).toBe(
    false,
  );
  expect(resolveAim(null, snapshot, me, me, 0.4, true, 0, 0, 4).locked).toBe(
    false,
  );
});
test("touch respects cover while water allows shots", () => {
  const map: GameMap = {
    width: 12000,
    height: 7680,
    season: "strait",
    houses: [],
    roads: [],
    obstacles: [{ kind: "rock", x: 36, y: 0, width: 20, height: 180 }],
  };
  expect(resolveAim(map, snapshot, me, me, 0, true, 0, 0, 4).locked).toBe(
    false,
  );
  map.obstacles[0].kind = "sea";
  expect(resolveAim(map, snapshot, me, me, 0, true, 0, 0, 4).locked).toBe(true);
});
test("mouse projection passes through pointer on elevated targets without snapping", () => {
  const y = project(target.y, 272);
  const shot = resolveAim(null, snapshot, me, me, 0, false, 457, y, 4);
  expect(Math.cos(shot.aim) * shot.distance).toBeCloseTo(457);
  expect(
    project(
      Math.sin(shot.aim) * shot.distance,
      shot.distance * shot.slope + 32,
    ),
  ).toBeCloseTo(y);
});

test("rotating the view preserves elevated pointer hits and reverses foreground occlusion", () => {
  for (const yaw of [0, 1.14, Math.PI / 2, Math.PI, -2.95]) {
    const pixel = screenPoint(target.x, target.y, target.z + 32, yaw);
    const ground = groundPoint(pixel.x, pixel.y, target.z + 32, yaw);
    expect(ground.x).toBeCloseTo(target.x);
    expect(ground.y).toBeCloseTo(target.y);
    const shot = resolveAim(
      null,
      snapshot,
      me,
      me,
      0,
      false,
      pixel.x,
      pixel.y,
      4,
      yaw,
    );
    expect(Math.cos(shot.aim) * shot.distance).toBeCloseTo(target.x);
    expect(Math.sin(shot.aim) * shot.distance).toBeCloseTo(target.y);
    expect(shot.slope * shot.distance).toBeCloseTo(240);
  }
  const h = {
    x: 0,
    y: 205,
    width: 280,
    height: 200,
    roofHeight: 240,
  } as GameMap["houses"][number];
  expect(cutaway(h, me, 0, 0)).toBe(true);
  expect(cutaway(h, me, 0, Math.PI)).toBe(false);
});
