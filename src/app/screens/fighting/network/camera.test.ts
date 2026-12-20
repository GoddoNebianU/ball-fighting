import { expect, test } from "bun:test";

import { cameraScaleForViewport, WORLD_VIEW_AREA } from "./camera";

test("camera keeps visible world area constant across screen sizes and aspect ratios", () => {
  const viewports = [
    [1280, 720],
    [1365, 768],
    [1920, 1080],
    [2560, 1440],
    [3840, 2160],
    [1024, 576],
    [1024, 768],
    [390, 844],
    [320, 320],
    [5120, 1440],
    [1600, 2560],
  ];
  for (const [width, height] of viewports) {
    const scale = cameraScaleForViewport(width, height);
    const visibleArea = (width / scale) * (height / scale);
    expect(visibleArea).toBeCloseTo(WORLD_VIEW_AREA, 4);
  }
});

test("standard 16:9 viewports show the same 1600x900 world rectangle", () => {
  for (const [width, height] of [
    [1280, 720],
    [1920, 1080],
    [2560, 1440],
  ]) {
    const scale = cameraScaleForViewport(width, height);
    expect(width / scale).toBeCloseTo(1600, 6);
    expect(height / scale).toBeCloseTo(900, 6);
  }
});
