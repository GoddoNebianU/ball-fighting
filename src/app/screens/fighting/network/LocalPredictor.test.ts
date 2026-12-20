import { expect, test } from "bun:test";

import { createEmptyInput, type PlayerSnapshot } from "@shared/sim/types";
import { LocalPredictor } from "./LocalPredictor";

function snapshot(overrides: Partial<PlayerSnapshot> = {}): PlayerSnapshot {
  return {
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
