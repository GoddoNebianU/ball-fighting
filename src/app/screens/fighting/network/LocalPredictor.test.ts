import { expect, test } from "bun:test";

import {
  createEmptyInput,
  type PlayerSnapshot,
  type VehicleSnapshot,
} from "@shared/sim/types";
import { VEHICLE_SPECS } from "@shared/sim/vehicles";
import { LocalPredictor } from "./LocalPredictor";

function snapshot(overrides: Partial<PlayerSnapshot> = {}): PlayerSnapshot {
  return {
    z: 0,
    id: "p1",
    name: "Player",
    color: 0,
    isAI: false,
    connected: true,
    isHost: true,
    x: 0,
    y: 0,
    aim: 0,
    health: 200,
    maxHealth: 200,
    weaponIndex: 0,
    ammo: -1,
    reloading: false,
    protectedUntil: 0,
    isDead: false,
    respawnAt: 0,
    kills: 0,
    deaths: 0,
    team: 0,
    level: 0,
    gold: 0,
    driving: false,
    skin: 0,
    state: "idle",
    lastProcessedSeq: 0,
    vitalityLevel: 0,
    bounty: 0,
    shieldReadyAt: 0,
    vehicleReadyAt: 0,
    offense: { module: "empty", rank: 0, readyAt: 0 },
    defense: { module: "empty", rank: 0, readyAt: 0 },
    shield: 0,
    frenzy: 0,
    barrage: 0,
    storm: 0,
    buff: "none",
    buffUntil: 0,
    vehicleKind: null,
    vehicleSeat: null,
    vehicleFuel: 0,
    ...overrides,
  };
}

test("soft-corrects small prediction errors instead of snapping", () => {
  const predictor = new LocalPredictor();
  predictor.sync(snapshot());
  predictor.step({ ...createEmptyInput(), moveX: 1 }, 1 / 60, 1);
  const before = predictor.getPosition();

  predictor.sync(snapshot({ x: 5, lastProcessedSeq: 1 }));
  expect(predictor.getPosition().x).toBeCloseTo(before.x, 5);

  predictor.decay(1 / 60);
  const partial = predictor.getPosition().x;
  expect(partial).toBeGreaterThan(before.x);
  expect(partial).toBeLessThan(5);

  for (let i = 0; i < 120; i += 1) predictor.decay(1 / 60);
  expect(predictor.getPosition().x).toBeCloseTo(5, 3);
});

test("still snaps on large disagreements and death", () => {
  const predictor = new LocalPredictor();
  predictor.sync(snapshot());
  predictor.step({ ...createEmptyInput(), moveX: 1 }, 1 / 60, 1);
  predictor.sync(snapshot({ x: 900, lastProcessedSeq: 2 }));
  expect(predictor.getPosition().x).toBeCloseTo(900, 5);

  predictor.sync(snapshot({ x: 100, y: 50, isDead: true }));
  expect(predictor.getPosition()).toEqual({ x: 100, y: 50 });
});

test("replays unacknowledged inputs from the server baseline", () => {
  const predictor = new LocalPredictor();
  predictor.sync(snapshot());
  for (let seq = 1; seq <= 3; seq += 1) {
    predictor.step({ ...createEmptyInput(), moveX: 1 }, 1 / 60, seq);
  }
  // Server has only applied seq 1 and is two steps behind the prediction.
  predictor.sync(snapshot({ x: 3.5, lastProcessedSeq: 1 }));
  const position = predictor.getPosition();
  expect(position.x).toBeCloseTo(3.5 + (210 / 60) * 2, 5);
});

function vehicleSnapshot(
  overrides: Partial<VehicleSnapshot> = {},
): VehicleSnapshot {
  return {
    id: "v1",
    kind: "buggy",
    x: 0,
    y: 0,
    aim: 0,
    speed: 0,
    turnRate: 0,
    fuel: 1,
    health: 100,
    maxHealth: 100,
    ramReadyAt: 0,
    service: 0,
    driverId: "p1",
    passengerId: null,
    ...overrides,
  };
}

function drivenSnapshot(
  overrides: Partial<PlayerSnapshot> = {},
): PlayerSnapshot {
  return snapshot({
    driving: true,
    vehicleKind: "buggy",
    vehicleSeat: "driver",
    ...overrides,
  });
}

test("driver follows joystick direction along its heading while player aim stays separate", () => {
  const predictor = new LocalPredictor();
  predictor.sync(
    drivenSnapshot({ x: 10, y: 20, aim: 0.4 }),
    vehicleSnapshot({ x: 10, y: 20, aim: Math.PI / 2 }),
  );
  expect(predictor.getHeading()).toBeCloseTo(Math.PI / 2, 5);
  expect(predictor.getAim()).toBeCloseTo(0.4, 5);

  // Heading is down/south (PI/2): push the stick down to move forward.
  predictor.step(
    { ...createEmptyInput(), moveX: 0, moveY: 1, aim: 1.1 },
    1 / 60,
    1,
  );
  const position = predictor.getPosition();
  expect(position.x).toBeCloseTo(10, 4);
  expect(position.y).toBeGreaterThan(20);
  expect(predictor.getHeading()).toBeCloseTo(Math.PI / 2, 5);
  expect(predictor.getAim()).toBeCloseTo(1.1, 5);
});

test("sideways joystick starts turning the chassis without strafing", () => {
  const predictor = new LocalPredictor();
  predictor.sync(
    drivenSnapshot({ x: 10, y: 20 }),
    vehicleSnapshot({ x: 10, y: 20, aim: 0, speed: 0 }),
  );
  predictor.step(
    { ...createEmptyInput(), moveX: 0, moveY: 1, aim: 0 },
    1 / 60,
    1,
  );
  const position = predictor.getPosition();
  expect(position.x).toBeCloseTo(10, 5);
  expect(position.y).toBeCloseTo(20, 5);
  expect(predictor.getHeading()).toBeGreaterThan(0);
});

test("yaw rate accelerates and steering reverses when backing up", () => {
  const spec = VEHICLE_SPECS.buggy;
  const dt = 1 / 500;

  const forward = new LocalPredictor();
  forward.sync(
    drivenSnapshot(),
    vehicleSnapshot({ speed: spec.maxForwardSpeed }),
  );
  const steer = {
    ...createEmptyInput(),
    moveX: 0,
    moveY: 1,
  };
  forward.step(steer, dt, 1);
  const heading1 = forward.getHeading();
  forward.step(steer, dt, 2);
  const heading2 = forward.getHeading();
  const firstDelta = heading1;
  const secondDelta = heading2 - heading1;
  expect(firstDelta).toBeGreaterThan(0);
  expect(secondDelta).toBeGreaterThan(firstDelta);

  const reverse = new LocalPredictor();
  reverse.sync(
    drivenSnapshot(),
    vehicleSnapshot({ speed: -spec.maxReverseSpeed }),
  );
  reverse.step({ ...createEmptyInput(), moveX: 0, moveY: 1 }, dt, 1);
  expect(reverse.getHeading()).toBeLessThan(0);
});

test("driver snapshots seed heading and speed, and unacked inputs replay", () => {
  const predictor = new LocalPredictor();
  const dt = 1 / 60;
  const base = vehicleSnapshot({ x: 10, y: 20, aim: 0, speed: 0 });
  predictor.sync(drivenSnapshot({ x: 10, y: 20, aim: 0.2 }), base);
  predictor.step({ ...createEmptyInput(), moveX: 1, aim: 0.6 }, dt, 1);
  predictor.step({ ...createEmptyInput(), moveX: 1, aim: 0.9 }, dt, 2);
  const predicted = predictor.getPosition();
  const heading = predictor.getHeading();
  expect(predicted.x).toBeGreaterThan(10);

  // Server has not acknowledged any input yet: replay from the authoritative base.
  predictor.sync(drivenSnapshot({ x: 10, y: 20, aim: 0.2 }), base);
  expect(predictor.getPosition().x).toBeCloseTo(predicted.x, 5);
  expect(predictor.getPosition().y).toBeCloseTo(predicted.y, 5);
  expect(predictor.getHeading()).toBeCloseTo(heading, 5);
  expect(predictor.getAim()).toBeCloseTo(0.9, 5);

  // Once acknowledged, the server position and chassis heading take over.
  predictor.sync(
    drivenSnapshot({
      x: 500,
      y: 600,
      aim: 0.1,
      lastProcessedSeq: 2,
    }),
    vehicleSnapshot({
      x: 500,
      y: 600,
      aim: Math.PI,
      speed: 0,
      turnRate: 0,
    }),
  );
  expect(predictor.getPosition()).toEqual({ x: 500, y: 600 });
  expect(predictor.getHeading()).toBeCloseTo(Math.PI, 5);
  expect(predictor.getAim()).toBeCloseTo(0.1, 5);
});

test("passenger aim updates, ignores movement and replays unacked aim", () => {
  const predictor = new LocalPredictor();
  const passenger = snapshot({
    driving: true,
    vehicleKind: "buggy",
    vehicleSeat: "passenger",
    x: 5,
    y: 6,
    aim: 0.3,
  });
  const car = vehicleSnapshot({
    aim: 1.2,
    ramReadyAt: 0,
    service: 0,
    driverId: "p2",
    passengerId: "p1",
  });
  predictor.sync(passenger, car);
  predictor.step(
    { ...createEmptyInput(), moveX: 1, moveY: -1, aim: 0.9 },
    1 / 60,
    1,
  );
  expect(predictor.getPosition()).toEqual({ x: 5, y: 6 });
  expect(predictor.getAim()).toBeCloseTo(0.9, 5);
  expect(predictor.getHeading()).toBeCloseTo(1.2, 5);

  predictor.sync(passenger, car);
  expect(predictor.getAim()).toBeCloseTo(0.9, 5);
  expect(predictor.getPosition()).toEqual({ x: 5, y: 6 });

  predictor.sync({ ...passenger, aim: 0.4, lastProcessedSeq: 1 }, car);
  expect(predictor.getAim()).toBeCloseTo(0.4, 5);
});

test("repeated acknowledgements retain every pending input until confirmed", () => {
  const p = new LocalPredictor();
  p.sync(snapshot());
  for (let seq = 1; seq <= 3; seq++)
    p.step({ ...createEmptyInput(), moveX: 1 }, 1 / 60, seq);
  for (let i = 0; i < 3; i++) p.sync(snapshot({ x: 3.5, lastProcessedSeq: 1 }));
  for (let i = 0; i < 60; i++) p.decay(1 / 60);
  expect(p.getPosition().x).toBeCloseTo(10.5, 3);
  p.sync(snapshot({ x: 10.5, lastProcessedSeq: 3 }));
  p.sync(snapshot({ x: 10.5, lastProcessedSeq: 3 }));
  for (let i = 0; i < 60; i++) p.decay(1 / 60);
  expect(p.getPosition().x).toBeCloseTo(10.5, 3);
});
