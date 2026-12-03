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
