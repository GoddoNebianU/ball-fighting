import { describe, expect, test } from "bun:test";

import { ARENA } from "./config";
import {
  clampToArena,
  normalizeMoveInput,
  resolveObstacles,
  stepMovement,
  stepVehicleMotion,
  type VehicleMotionState,
} from "./movement";
import { createEmptyInput, type MoveInput } from "./types";
import { VEHICLE_SPECS } from "./vehicles";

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

test("a heavy impulse slides along a wall without tunneling through it", () => {
  const p = resolveObstacles(-100, 0, 200, 80, 25, [
    { kind: "wall", x: 0, y: 0, width: 16, height: 300 },
  ]);
  expect(p.x).toBeLessThanOrEqual(-33);
  expect(p.y).toBeCloseTo(80);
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

describe("stepVehicleMotion", () => {
  const idle = (): VehicleMotionState => ({
    x: 0,
    y: 0,
    heading: 0,
    speed: 0,
    turnRate: 0,
  });

  const tangentRight = (state: VehicleMotionState) => {
    const angle = state.heading + Math.PI / 2;
    return input({ moveX: Math.cos(angle), moveY: Math.sin(angle) });
  };

  test("accelerates forward when the stick points along the chassis", () => {
    let state = idle();
    for (let i = 0; i < 60; i += 1) {
      state = stepVehicleMotion(
        state.x,
        state.y,
        state.heading,
        state.speed,
        state.turnRate,
        input({ moveX: 1 }),
        1 / 60,
        "buggy",
      );
    }
    const buggy = VEHICLE_SPECS.buggy;

    expect(state.speed).toBeGreaterThan(300);
    expect(state.speed).toBeLessThanOrEqual(buggy.maxForwardSpeed);
    expect(state.x).toBeGreaterThan(100);
    expect(state.y).toBe(0);
    expect(state.heading).toBe(0);
  });

  test("partial stick magnitude accelerates slower but does not cap top speed", () => {
    let state = idle();
    for (let i = 0; i < 180; i += 1) {
      state = stepVehicleMotion(
        state.x,
        state.y,
        state.heading,
        state.speed,
        state.turnRate,
        input({ moveX: 0.5 }),
        1 / 60,
        "buggy",
      );
    }
    expect(state.speed).toBeCloseTo(VEHICLE_SPECS.buggy.maxForwardSpeed, 4);
  });

  test("drives only along its heading and never strafes sideways", () => {
    let state = idle();
    state.heading = Math.PI / 2;
    for (let i = 0; i < 30; i += 1) {
      state = stepVehicleMotion(
        state.x,
        state.y,
        state.heading,
        state.speed,
        state.turnRate,
        input({ moveY: 1 }),
        1 / 60,
        "horse",
      );
    }
    expect(state.y).toBeGreaterThan(30);
    expect(state.x).toBeCloseTo(0, 9);
  });

  test("sideways stick steers the chassis toward the desired direction without strafing", () => {
    let state: VehicleMotionState = {
      x: 0,
      y: 0,
      heading: 0,
      speed: 120,
      turnRate: 0,
    };
    const first = stepVehicleMotion(
      state.x,
      state.y,
      state.heading,
      state.speed,
      state.turnRate,
      input({ moveY: 1 }),
      1 / 60,
      "horse",
    );
    expect(first.turnRate).toBeGreaterThan(0);
    expect(first.x).toBeGreaterThan(0);
    expect(Math.abs(first.y)).toBeLessThan(0.05);
    expect(first.speed).toBeLessThan(120);

    state = first;
    for (let i = 0; i < 180; i += 1) {
      state = stepVehicleMotion(
        state.x,
        state.y,
        state.heading,
        state.speed,
        state.turnRate,
        input({ moveY: 1 }),
        1 / 60,
        "horse",
      );
    }
    expect(state.heading).toBeCloseTo(Math.PI / 2, 2);
    expect(state.y).toBeGreaterThan(100);
  });

  test("joystick direction is decomposed into throttle and steering relative to heading", () => {
    const state = stepVehicleMotion(
      0,
      0,
      0,
      0,
      0,
      input({ moveX: 1, moveY: -1 }),
      0.1,
      "horse",
    );
    expect(state.speed).toBeGreaterThan(0);
    expect(state.heading).toBeLessThan(0);
    expect(state.x).toBeGreaterThan(0);
  });

  test("heli can yaw in place with angular acceleration", () => {
    let state = idle();
    const first = stepVehicleMotion(
      state.x,
      state.y,
      state.heading,
      state.speed,
      state.turnRate,
      tangentRight(state),
      1 / 60,
      "heli",
    );
    expect(first.turnRate).toBeGreaterThan(0);
    expect(first.turnRate).toBeLessThan(VEHICLE_SPECS.heli.maxTurnRate);
    expect(Math.abs(first.x)).toBeLessThan(1e-9);
    expect(Math.abs(first.y)).toBeLessThan(1e-9);

    state = first;
    for (let i = 0; i < 120; i += 1) {
      state = stepVehicleMotion(
        state.x,
        state.y,
        state.heading,
        state.speed,
        state.turnRate,
        tangentRight(state),
        1 / 60,
        "heli",
      );
    }
    expect(state.turnRate).toBeCloseTo(VEHICLE_SPECS.heli.maxTurnRate, 6);
    expect(Math.abs(state.heading)).toBeGreaterThan(1);
    expect(Math.abs(state.x)).toBeLessThan(1e-9);
    expect(Math.abs(state.y)).toBeLessThan(1e-9);
  });

  test("tank pivots slowly while stationary", () => {
    let state = idle();
    for (let i = 0; i < 120; i += 1) {
      state = stepVehicleMotion(
        state.x,
        state.y,
        state.heading,
        state.speed,
        state.turnRate,
        tangentRight(state),
        1 / 60,
        "tank",
      );
    }
    expect(state.turnRate).toBeCloseTo(
      VEHICLE_SPECS.tank.maxTurnRate * VEHICLE_SPECS.tank.minSteerFactor,
      6,
    );
    expect(state.speed).toBeCloseTo(0, 9);
  });

  test("reverse steering inverts the yaw direction", () => {
    const state = stepVehicleMotion(
      0,
      0,
      0,
      -150,
      0,
      input({ moveY: 1 }),
      0.1,
      "buggy",
    );

    expect(state.turnRate).toBeLessThan(0);
  });

  test("cover slows and stops a ground vehicle while heli flies over it", () => {
    const wall = { x: 100, y: 0, width: 40, height: 300 };
    let state: VehicleMotionState = {
      x: 0,
      y: 0,
      heading: 0,
      speed: 300,
      turnRate: 0,
    };
    for (let i = 0; i < 20; i += 1) {
      state = stepVehicleMotion(
        state.x,
        state.y,
        state.heading,
        state.speed,
        state.turnRate,
        input({ moveX: 1 }),
        1 / 60,
        "buggy",
        [wall],
      );
    }
    const halfSpan = VEHICLE_SPECS.buggy.bodyRadius;
    expect(state.x).toBeLessThanOrEqual(100 - 20 - halfSpan + 1e-6);
    expect(state.speed).toBeLessThan(50);

    const heli = stepVehicleMotion(
      0,
      0,
      0,
      300,
      0,
      input({ moveX: 1 }),
      0.1,
      "heli",
      [wall],
    );
    expect(heli.x).toBeGreaterThan(30);
  });

  test("clamps to arena with the vehicle body radius and caps delta time", () => {
    const short = stepVehicleMotion(
      ARENA.width / 2,
      0,
      0,
      300,
      0,
      input({ moveX: 1 }),
      0.1,
      "heli",
    );
    const long = stepVehicleMotion(
      ARENA.width / 2,
      0,
      0,
      300,
      0,
      input({ moveX: 1 }),
      5,
      "heli",
    );

    expect(short.x).toBeCloseTo(
      ARENA.width / 2 - VEHICLE_SPECS.heli.bodyRadius,
      6,
    );
    expect(long.x).toBeCloseTo(short.x, 6);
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

test("katana increases walking speed and still respects blocking", () => {
  const move = input({ moveX: 1, weaponIndex: 5 });
  expect(stepMovement(0, 0, move, 0.1).x).toBeCloseTo(24.15);
  expect(stepMovement(0, 0, move, 0.1, { blocking: true }).x).toBeCloseTo(
    12.075,
  );
});

test("specialist speed limits apply during forward and reverse prediction", () => {
  for (const sign of [-1, 1]) {
    const drive = input({ moveX: sign });
    const loaded = stepVehicleMotion(
      0,
      0,
      0,
      180 * sign,
      0,
      drive,
      0.05,
      "buggy",
      [],
      140,
    );
    expect(loaded.speed).toBe(sign * 140);
    expect(loaded.x).toBeCloseTo(sign * 7);
    const parked = stepVehicleMotion(
      0,
      0,
      0,
      loaded.speed,
      0,
      drive,
      0.05,
      "buggy",
      [],
      0,
    );
    expect(parked.x).toBe(0);
  }
});

import { ICE, VINES, surfaceAt } from "./fields";

test("ground fields expire and the most recent surface wins", () => {
  const point = { x: 0, y: 0 };
  const ice = { origin: point, target: point, kind: ICE, start: 0, due: 4000 };
  const fields = [ice, { ...ice, kind: VINES, due: 2500 }];
  expect(surfaceAt(fields, 155, 0, 1800)).toBe(VINES);
  expect(surfaceAt(fields, 156, 0, 1800)).toBe(0);
  expect(surfaceAt(fields, 0, 0, 2500)).toBe(ICE);
  expect(surfaceAt(fields, 0, 0, 4000)).toBe(0);
  expect(
    stepMovement(0, 0, input({ moveX: 1 }), 0.1, { surface: VINES, speed: 100 })
      .x,
  ).toBeCloseTo(3.5);
  expect(
    stepMovement(0, 0, input({ moveX: -1 }), 0.1, {
      surface: ICE,
      velocity: { x: 100, y: 0 },
      speed: 100,
    }).x,
  ).toBeCloseTo(5.73);
});

test("the handbrake pivots a buggy without creeping forward", () => {
  const v = stepVehicleMotion(
    0,
    0,
    0,
    120,
    0,
    input({ moveX: 1, moveY: 1, block: true }),
    0.1,
    "buggy",
  );
  expect(v).toMatchObject({ x: 0, y: 0, speed: 0 });
  expect(v.heading).toBeCloseTo(0.16);
});

test("a wall stops the nose first but leaves room for the flank", () => {
  const wall = { kind: "wall", x: 50, y: 0, width: 4, height: 200 } as const;
  const drive = (angle: number) =>
    stepVehicleMotion(
      0,
      0,
      angle,
      150,
      0,
      input({ moveX: Math.cos(angle), moveY: Math.sin(angle) }),
      1 / 60,
      "buggy",
      [wall],
    );
  expect(drive(0).speed).toBe(0);
  expect(drive(Math.PI / 2).y).toBeGreaterThan(2);
});
