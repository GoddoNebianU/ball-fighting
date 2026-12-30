import { expect, test } from "bun:test";
import {
  hudLayout,
  VITALS_W,
  VEHICLE_H,
  PERKS_H,
  TIMER_W_COMPACT,
  TIMER_W,
} from "./hudLayout";

for (const [w, h] of [
  [320, 568],
  [390, 844],
  [480, 320],
  [568, 320],
  [667, 375],
  [844, 390],
  [1024, 768],
]) {
  test(`touch HUD reserves space for vehicle, buffs and chat at ${w}x${h}`, () => {
    const slot = hudLayout(w, h, true);
    const bottom =
      slot.vitalsTop + (VEHICLE_H + 2 * PERKS_H) * slot.vitalsScale;
    expect(bottom).toBeLessThan(slot.chatTop);
    const right = Math.max(
      10 + VITALS_W * slot.vitalsScale,
      12 + slot.chatWidth,
    );
    if (slot.stacked) {
      expect(right).toBeLessThan(slot.mapX - 3);
      expect(right).toBeLessThan(w - TIMER_W_COMPACT - 6);
      expect(slot.mapY + 106 * slot.mapScale).toBeLessThan(slot.feedTop);
      expect(slot.chatTop + 16).toBeLessThan(slot.feedTop);
    } else {
      expect(right).toBeLessThan((w - TIMER_W_COMPACT) / 2);
      expect(slot.chatTop + 16).toBeLessThan(slot.mapY - 3);
      expect(slot.feedRight - slot.feedWidth).toBeGreaterThan(
        (w + TIMER_W_COMPACT) / 2,
      );
      const stick = h <= 350 ? 76 : Math.min(124, Math.max(96, h * 0.26));
      expect(slot.mapY + 106 * slot.mapScale).toBeLessThan(h - stick - 18);
    }
  });
}

test("desktop feed and minimap leave the clock and network stats clear", () => {
  for (const w of [720, 800, 1280]) {
    const slot = hudLayout(w, 480, false);
    expect(slot.mapX + 163 * slot.mapScale).toBeLessThan((w - TIMER_W) / 2);
    expect(slot.feedRight - slot.feedWidth).toBeGreaterThan((w + TIMER_W) / 2);
  }
});
