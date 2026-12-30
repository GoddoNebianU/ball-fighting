import { expect, test } from "bun:test";
import { hudLayout } from "./hudLayout";

for (const [w, h] of [
  [320, 568],
  [390, 844],
  [480, 320],
  [568, 320],
  [667, 375],
  [844, 390],
  [1024, 768],
]) {
  test(`safe touch slots at ${w}×${h}`, () => {
    for (const inset of [0, w > h ? 44 : 0]) {
      const s = hudLayout(w, h, true, {
        top: w < h ? 47 : 0,
        right: inset,
        left: inset,
        bottom: 24,
      });
      expect(s.mapX).toBeGreaterThanOrEqual(inset);
      expect(s.mapX + 163 * s.mapScale).toBeLessThan(s.timerX);
      expect(s.timerX + s.timerWidth).toBeLessThan(
        s.stacked ? s.menuX : s.vitalsX,
      );
      expect(s.menuX + 44).toBeLessThanOrEqual(w - inset);
      if (s.stacked) {
        expect(s.vitalsY).toBeGreaterThan(s.timerY + 44);
        expect(s.vitalsX).toBeGreaterThan(s.mapX + 163 * s.mapScale);
      } else expect(s.vitalsX + s.vitalsWidth).toBeLessThan(s.menuX);
      expect(s.feedTop).toBeGreaterThan(s.timerY + 44);
    }
  });
}
test("desktop HUD stays at the edges", () => {
  for (const w of [720, 800, 1280]) {
    const s = hudLayout(w, 480, false);
    expect(s.mapX + 163 * s.mapScale).toBeLessThan(s.timerX);
    expect(s.feedRight - s.feedWidth).toBeGreaterThan(s.timerX + s.timerWidth);
    expect(s.vitalsY).toBe(464);
  }
});
