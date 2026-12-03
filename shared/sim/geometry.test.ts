import { describe, expect, test } from "bun:test";

import { angleDifference, normalizeAngle, segmentCircleHit } from "./geometry";

describe("segmentCircleHit", () => {
  test("detects a circle crossed by the segment", () => {
    expect(segmentCircleHit(-10, 0, 10, 0, 0, 3, 5)).toBe(true);
  });

  test("ignores a circle outside the swept path", () => {
    expect(segmentCircleHit(-10, 0, 10, 0, 0, 8, 5)).toBe(false);
  });

  test("treats a zero-length segment as a point", () => {
    expect(segmentCircleHit(0, 0, 0, 0, 3, 4, 5)).toBe(true);
    expect(segmentCircleHit(0, 0, 0, 0, 3, 4, 4)).toBe(false);
  });
});

describe("angle helpers", () => {
  test("normalizeAngle wraps into the -pi..pi range", () => {
    expect(normalizeAngle((3 * Math.PI) / 2)).toBeCloseTo(-Math.PI / 2, 10);
    expect(normalizeAngle(-(3 * Math.PI) / 2)).toBeCloseTo(Math.PI / 2, 10);
  });

  test("angleDifference measures the short way around the wrap point", () => {
    expect(angleDifference(0.1, Math.PI * 2 - 0.1)).toBeCloseTo(0.2, 10);
  });
});
