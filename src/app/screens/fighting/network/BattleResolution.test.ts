import { expect, test } from "bun:test";
import { BattleResolution } from "./BattleResolution";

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
