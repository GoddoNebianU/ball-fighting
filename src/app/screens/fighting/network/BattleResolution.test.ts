import { expect, test } from "bun:test";
import {
  BattleResolution,
  battleResolutionLimits,
  overlayResolution,
} from "./BattleResolution";

test("phone scenes retain detail under sustained load while the HUD stays sharp", () => {
  const pixels = 844 * 390;
  for (const hz of [60, 90, 120]) {
    const { ceiling, floor } = battleResolutionLimits(2, pixels, hz, true);
    expect(ceiling).toBe(2);
    const quality = new BattleResolution(ceiling, hz, floor);
    let ratio = ceiling;
    for (let i = 0; i < 180; i++) ratio = quality.sample(1 / 30) ?? ratio;
    expect(ratio).toBe(1.5);
    expect(overlayResolution(2, ratio, pixels, hz, true)).toBe(2);
  }
});

test("touch limits respect low pixel densities and large tablet buffers", () => {
  const phone = 390 * 844;
  for (const native of [1, 1.25]) {
    expect(battleResolutionLimits(native, phone, 60, true)).toEqual({
      ceiling: native,
      floor: native,
    });
    expect(overlayResolution(native, 1, phone, 60, true)).toBe(native);
  }
  const tablet = 1366 * 1024;
  const { ceiling, floor } = battleResolutionLimits(2, tablet, 60, true);
  expect(ceiling ** 2 * tablet).toBeCloseTo(1_800_000);
  expect(floor ** 2 * tablet).toBeCloseTo(900_000);
  expect(overlayResolution(2, floor, tablet, 60, true)).toBe(1.5);
  expect(overlayResolution(2, floor, tablet, 120, true)).toBe(ceiling);
});

test("only sustained load changes the buffer and recovery respects the device cap", () => {
  const quality = new BattleResolution(1.25);
  const changes: number[] = [];
  function run(frames: number, dt: number) {
    for (let i = 0; i < frames; i++) {
      const ratio = quality.sample(dt);
      if (ratio !== undefined) changes.push(ratio);
    }
  }
  run(1, 0.1);
  run(120, 1 / 60);
  expect(changes).toEqual([]);
  run(200, 1 / 30);
  expect(changes[0]).toBe(1);
  expect(changes.at(-1)).toBe(0.7);
  const count = changes.length;
  run(240, 1 / 60);
  expect(changes.length).toBe(count);
  run(3600, 1 / 60);
  expect(changes.at(-1)).toBe(1.25);
});

test("high refresh targets reduce load at 100 fps and recover at 120 fps", () => {
  const { ceiling, floor } = battleResolutionLimits(1, 1920 * 1080, 120, false);
  const quality = new BattleResolution(ceiling, 120, floor);
  const changes: number[] = [];
  function run(hz: number, seconds: number) {
    for (let i = 0; i < hz * seconds; i++) {
      const ratio = quality.sample(1 / hz);
      if (ratio !== undefined) changes.push(ratio);
    }
  }
  run(120, 3);
  expect(changes).toEqual([]);
  run(100, 4);
  expect(changes).toEqual([0.8, 2 / 3]);
  run(120, 4);
  expect(changes.length).toBe(2);
  run(120, 35);
  expect(changes.at(-1)).toBe(1);
});

test("90 Hz browser pacing holds native resolution", () => {
  const quality = new BattleResolution(1, 90);
  for (let i = 0; i < 300; i++) expect(quality.sample(1 / 90)).toBeUndefined();
});

test("desktop overlay keeps small windows sharp and limits high-refresh backing pixels", () => {
  expect(overlayResolution(2, 0.7, 1920 * 1080, 60)).toBe(2);
  expect(overlayResolution(1, 0.7, 1280 * 720, 120)).toBe(1);
  expect(overlayResolution(1.5, 0.7, 844 * 390, 120)).toBe(1);
  expect(overlayResolution(1, 2 / 3, 1920 * 1080, 120)).toBe(0.75);
  expect(overlayResolution(1, 1, 1920 * 1080, 120)).toBe(1);
});
