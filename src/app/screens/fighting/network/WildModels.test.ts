import { expect, test } from "bun:test";
import type { MonsterSnapshot } from "@shared/sim/types";
import { CAMPS, WILD_MOVES, wildRadius } from "@shared/sim/wildlife";
import type { DrawPart } from "./BattleParts";
import { drawWild } from "./WildModels";
import { drawWildWarning } from "./WildWarnings";

const creature: MonsterSnapshot = {
  id: "wild-0",
  kind: "pallmoth",
  ranged: true,
  health: 80,
  maxHealth: 100,
  x: 10,
  y: 20,
  aim: 0,
};

test("ten camp species have distinct model geometry even without tint", () => {
  const silhouettes = new Set<string>();
  for (const kind of CAMPS.flat()) {
    const parts: unknown[] = [];
    drawWild(
      (_tint, ...geometry) => parts.push(geometry),
      { ...creature, kind },
      100,
    );
    expect(parts.length).toBeGreaterThan(0);
    silhouettes.add(JSON.stringify(parts));
  }
  expect(silhouettes.size).toBe(10);
});

test("every cast produces finite geometry, including at zero range", () => {
  for (const kind of WILD_MOVES) {
    let count = 0;
    const draw: DrawPart = (_color, ...geometry) => {
      count++;
      for (const value of geometry)
        if (typeof value === "number" && !Number.isFinite(value))
          throw new Error(kind);
    };
    const cast = {
      kind,
      origin: { x: 0, y: 0 },
      target: { x: 0, y: 0 },
      start: 0,
      due: 500,
    };
    drawWildWarning({ ...creature, cast }, 250, () => {}, draw);
    expect(count, kind).toBeGreaterThan(0);
  }
});

test("boss ring and charge preview use the damage boundaries", () => {
  const cast = {
    origin: { x: 0, y: 0 },
    target: { x: 180, y: 0 },
    start: 0,
    due: 500,
  };
  const rings: number[] = [],
    sides: number[] = [];
  const draw: DrawPart = (_color, _x, y, _z, width, _depth, _height, shape) => {
    if (shape === "ring") rings.push(width / 2);
    if (shape === "panel" && width === 180) sides.push(y);
  };
  drawWildWarning(
    { ...creature, kind: "knell", cast: { ...cast, kind: "toll" } },
    250,
    () => {},
    draw,
  );
  expect(rings.slice(0, 2)).toEqual([310, 112]);
  drawWildWarning(
    { ...creature, kind: "splitjaw", cast: { ...cast, kind: "charge" } },
    250,
    () => {},
    draw,
  );
  const radius = wildRadius("splitjaw") + 20;
  expect(sides).toEqual([-radius, radius]);
});
