import { test, expect } from "bun:test";
import { BattleCamera } from "./BattleCamera";
import { WORLD_VIEW_AREA } from "./camera";

const origin = { x: 0, y: 0 };
test("projected camera preserves visible area on wide and tall screens", () => {
  const camera = new BattleCamera();
  for (const [w, h] of [
    [390, 844],
    [1920, 1080],
  ]) {
    const { scale } = camera.offset(origin, w, h, 0);
    expect((w * h) / (0.8 * scale ** 2)).toBeCloseTo(WORLD_VIEW_AREA);
  }
});
test("camera smoothing is frame-rate independent and shake never moves aim", () => {
  const follow = (fps: number) => {
    const camera = new BattleCamera();
    camera.snap(origin);
    camera.shake(40, 0.5);
    expect(camera.offset(origin, 800, 600, 0).x).toBe(400);
    for (let i = 0; i < fps; i++)
      camera.follow({ x: 120, y: 45 }, 0, 0, 0, 1 / fps);
    return camera.offset(origin, 800, 600, 0, true);
  };
  const slow = follow(30),
    fast = follow(120);
  expect(slow.x).toBeCloseTo(fast.x);
  expect(slow.y).toBeCloseTo(fast.y);
});
