import { expect, test } from "bun:test";

import { resolutionForDevicePixelRatio } from "./getResolution";

test("render resolution follows device pixel ratio and caps at 2x", () => {
  expect(resolutionForDevicePixelRatio(1)).toBe(1);
  expect(resolutionForDevicePixelRatio(1.25)).toBe(1.25);
  expect(resolutionForDevicePixelRatio(1.5)).toBe(1.5);
  expect(resolutionForDevicePixelRatio(2)).toBe(2);
  expect(resolutionForDevicePixelRatio(3)).toBe(2);
  expect(resolutionForDevicePixelRatio(0)).toBe(1);
  expect(resolutionForDevicePixelRatio(Number.NaN)).toBe(1);
});

test("1x display does not render a 2x backing canvas", () => {
  const dpr = 1;
  expect(resolutionForDevicePixelRatio(dpr)).not.toBe(2);
});

test("touch canvas caps keep the HUD sharper without supersampling 1x screens", () => {
  expect(resolutionForDevicePixelRatio(3, 1.25)).toBe(1.25);
  expect(resolutionForDevicePixelRatio(3, 1.5)).toBe(1.5);
  expect(resolutionForDevicePixelRatio(1, 1.25)).toBe(1);
});
