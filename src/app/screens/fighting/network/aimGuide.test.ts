import { test, expect } from "bun:test";
import { ARENA } from "@shared/sim/config";
import { projectAimGuide } from "./aimGuide";

const offset = { x: 10, y: 30 };
const player = { z: 0, barrage: 1 };
const input = {
  activeWeapon: 1,
  lockDistance: 100,
  throwPreview: 0,
  slope: 0,
  yaw: 0,
};
test("a clipped line loses its lock and respects the viewport transform", () => {
  const focus = { x: ARENA.width / 2 - 25, y: 0 };
  const guide = projectAimGuide(null, focus, 0, player, input, 2, offset);
  expect(guide?.locked).toBe(false);
  expect(guide?.x1).toBe(ARENA.width + offset.x);
  expect(guide?.x0).toBe(focus.x * 2 + offset.x);
});
test("a barrage previews five impact points only while aiming", () => {
  const lob = { ...input, activeWeapon: 6 };
  const origin = { x: 0, y: 0 };
  expect(projectAimGuide(null, origin, 0, player, lob, 1, offset)).toBeNull();
  const guide = projectAimGuide(
    null,
    origin,
    0,
    player,
    { ...lob, throwPreview: 300 },
    1,
    offset,
  );
  expect(guide?.blasts).toHaveLength(5);
  expect(guide?.blasts[0]).toEqual({ x: guide!.x1, y: guide!.y1 });
});
