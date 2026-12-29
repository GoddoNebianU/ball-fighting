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
    decks: [],
    state: { gates: [], coils: [], drop: null },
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

test("rooftop stick tracks projected ground targets through camera turns and clears its own parapet", () => {
  const player = { ...me, z: 300 };
  const map: GameMap = {
    width: 12000,
    height: 7680,
    season: "strait",
    decks: [],
    state: { gates: [], coils: [], drop: null },
    roads: [],
    houses: [
      {
        id: "roof",
        style: "apartments",
        width: 280,
        height: 200,
        x: 0,
        y: 0,
        roofHeight: 300,
        integrity: [100, 100, 100, 100],
      },
    ],
    obstacles: [{ kind: "wall", x: 135, y: 0, width: 10, height: 200 }],
  };
  for (const yaw of [0, 1.1, Math.PI, -2.1]) {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const enemy = {
        ...target,
        x: 360 * Math.cos(a),
        y: 360 * Math.sin(a),
        z: 0,
      };
      const point = screenPoint(enemy.x, enemy.y, 0, yaw);
      const angle = Math.atan2(point.y - project(0, 300), point.x);
      const shot = resolveAim(
        map,
        { ...snapshot, players: [player, enemy] },
        player,
        player,
        angle,
        true,
        0,
        0,
        4,
        yaw,
      );
      expect(shot.locked).toBe(true);
      expect(shot.distance * shot.slope).toBeCloseTo(-300);
      expect(Math.cos(shot.aim - a)).toBeCloseTo(1);
      const free = resolveAim(
        map,
        { ...snapshot, players: [player] },
        player,
        player,
        a,
        true,
        0,
        0,
        2,
        yaw,
      );
      expect(free.locked).toBe(false);
      expect(free.slope).toBeLessThan(0);
    }
  }
  const lock = (x: number, z: number) =>
    resolveAim(
      map,
      { ...snapshot, players: [player, { ...target, x, y: 0, z }] },
      player,
      player,
      0,
      true,
      0,
      0,
      4,
    );
  expect(lock(80, 0).locked).toBe(false);
  expect(lock(80, 300).slope).toBe(0);
  map.obstacles.push({ kind: "wall", x: 250, y: 0, width: 15, height: 100 });
  expect(lock(360, 0).locked).toBe(false);
});

test("both lob slots clear walls and respect the selected touch distance", () => {
  const map: GameMap = {
    width: 2700,
    height: 1600,
    season: "strait",
    decks: [],
    state: { gates: [], coils: [], drop: null },
    roads: [],
    houses: [],
    obstacles: [{ kind: "wall", x: 260, y: 0, width: 16, height: 200 }],
  };
  const near = { ...target, id: "near", x: 120, y: 0, z: 0 };
  const far = { ...target, id: "far", x: 460, y: 0, z: 0 };
  const scene = { ...snapshot, players: [me, near, far] };
  for (const index of [6, 9]) {
    const result = resolveAim(map, scene, me, me, 0, true, 0, 0, index, 0, 450);
    expect(result.locked).toBe(true);
    expect(result.distance).toBe(460);
    expect(
      resolveAim(map, scene, me, me, 0, true, 0, 0, index, 0, 650).locked,
    ).toBe(false);
    const pointer = resolveAim(map, scene, me, me, 0, false, 460, -16.8, index);
    expect(pointer.distance).toBe(460);
  }
  expect(
    resolveAim(map, { ...scene, players: [me, far] }, me, me, 0, true, 0, 0, 11)
      .locked,
  ).toBe(false);
});

test("a hidden walker loses aim assist until firing or losing the pine", () => {
  const pine = { kind: "pine" as const, x: 400, y: 75, width: 58, height: 58 };
  const map: GameMap = {
    season: "delta",
    state: { gates: [], drop: null, coils: [] },
    decks: [],
    roads: [],
    width: 3200,
    height: 2100,
    obstacles: [pine],
    houses: [],
  };
  const enemy: PlayerSnapshot = {
    ...target,
    x: 400,
    y: 0,
    z: 0,
    state: "walk",
  };
  const s = { ...snapshot, players: [me, enemy] };
  const lock = () => resolveAim(map, s, me, me, 0, true, 0, 0, 4).locked;
  expect(lock()).toBe(false);
  enemy.state = "attack";
  expect(lock()).toBe(true);
  enemy.state = "idle";
  map.obstacles = [];
  expect(lock()).toBe(true);
});
