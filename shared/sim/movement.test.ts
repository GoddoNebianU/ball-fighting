import { describe, expect, test } from "bun:test";

import { ARENA } from "./config";
import { clampToArena, normalizeMoveInput, stepMovement } from "./movement";
import { createEmptyInput, type MoveInput } from "./types";

function input(overrides: Partial<MoveInput> = {}): MoveInput {
  return { ...createEmptyInput(), ...overrides };
}

describe("normalizeMoveInput", () => {
  test("normalizes diagonal movement to unit length", () => {
    const direction = normalizeMoveInput(1, 1);

    expect(Math.hypot(direction.x, direction.y)).toBeCloseTo(1, 10);
    expect(direction.x).toBeCloseTo(Math.SQRT1_2, 10);
    expect(direction.y).toBeCloseTo(Math.SQRT1_2, 10);
  });

  test("clamps axes and treats non-finite values as zero", () => {
    const direction = normalizeMoveInput(Number.POSITIVE_INFINITY, Number.NaN);

    expect(direction).toEqual({ x: 0, y: 0 });
  });
});

describe("stepMovement", () => {
  test("buggy speed matches the server and still respects cover", () => {
    const move = input({ moveX: 1 });
    expect(
      stepMovement(0, 0, move, 0.1, { vehicleKind: "buggy" }).x,
    ).toBeCloseTo(ARENA.playerSpeed * 0.1 * 1.85);
    expect(
      stepMovement(0, 0, move, 0.1, {
        vehicleKind: "buggy",
        obstacles: [{ x: 55, y: 0, width: 10, height: 80 }],
      }).x,
    ).toBe(0);
  });

  test("helicopter flies over obstacles while respecting the arena edge", () => {
    const move = input({ moveX: 1 });
    expect(
      stepMovement(0, 0, move, 0.1, {
        vehicleKind: "heli",
        obstacles: [{ x: 5, y: 0, width: 40, height: 300 }],
      }).x,
    ).toBeCloseTo(ARENA.playerSpeed * 0.1 * 2);
    expect(
      stepMovement(ARENA.width / 2, 0, move, 0.1, { vehicleKind: "heli" }).x,
    ).toBeCloseTo(ARENA.width / 2 - ARENA.playerRadius, 6);
  });
  test("moves at player speed for a 100ms step", () => {
    const next = stepMovement(0, 0, input({ moveX: 1 }), 0.1);

    expect(next.x).toBeCloseTo(ARENA.playerSpeed * 0.1, 6);
    expect(next.y).toBe(0);
  });

  test("caps delta time so a long frame cannot teleport the player", () => {
    const shortStep = stepMovement(0, 0, input({ moveX: 1 }), 0.1);
    const longStep = stepMovement(0, 0, input({ moveX: 1 }), 5);

    expect(longStep.x).toBeCloseTo(shortStep.x, 6);
  });

  test("halves movement speed while blocking", () => {
    const normal = stepMovement(0, 0, input({ moveX: 1 }), 0.1);
    const blocking = stepMovement(0, 0, input({ moveX: 1 }), 0.1, {
      blocking: true,
    });

    expect(blocking.x).toBeCloseTo(normal.x / 2, 6);
  });

  test("keeps the player inside the arena bounds", () => {
    const next = stepMovement(ARENA.width / 2, 0, input({ moveX: 1 }), 0.1);

    expect(next.x).toBeCloseTo(ARENA.width / 2 - ARENA.playerRadius, 6);
  });

  test("clampToArena keeps both axes within the playable area", () => {
    const clamped = clampToArena(
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    );

    expect(clamped.x).toBeCloseTo(ARENA.width / 2 - ARENA.playerRadius, 6);
    expect(clamped.y).toBeCloseTo(-ARENA.height / 2 + ARENA.playerRadius, 6);
  });
});

describe("obstacle collision", () => {
  const wall = { x: 100, y: 0, width: 40, height: 300 };

  test("stops before a wall", () => {
    let x = 0;
    let y = 0;
    for (let step = 0; step < 40; step += 1) {
      const next = stepMovement(x, y, input({ moveX: 1 }), 0.1, {
        obstacles: [wall],
      });
      x = next.x;
      y = next.y;
    }

    expect(x).toBeLessThanOrEqual(
      wall.x - wall.width / 2 - ARENA.playerRadius + 1e-6,
    );
    expect(x).toBeGreaterThan(40);
    expect(y).toBe(0);
  });

  test("slides along a wall when moving diagonally", () => {
    let x = 0;
    let y = 0;
    for (let step = 0; step < 10; step += 1) {
      const next = stepMovement(x, y, input({ moveX: 1, moveY: 1 }), 0.1, {
        obstacles: [wall],
      });
      x = next.x;
      y = next.y;
    }

    expect(x).toBeLessThanOrEqual(
      wall.x - wall.width / 2 - ARENA.playerRadius + 1e-6,
    );
    expect(y).toBeGreaterThan(100);
  });
});
