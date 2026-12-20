import { expect, test } from "bun:test";

import { RemoteInterpolator } from "./RemoteInterpolator";

test("renders linearly between buffered snapshots", () => {
  const view = new RemoteInterpolator();
  view.push(0, 0, 0, 0);
  view.push(33.33, 7, 0, 0);
  view.push(66.66, 14, 0, 0);
  expect(view.advance(0)!.x).toBeCloseTo(0, 5);
  expect(view.advance(0.0667)!.x).toBeCloseTo(7, 1);
  expect(view.advance(0.0333)!.x).toBeCloseTo(14, 2);
});

test("burst delivery stays smooth and advances in small steps", () => {
  const view = new RemoteInterpolator();
  const positions: number[] = [];
  let time = 0;
  let x = 0;
  // Three snapshots arrive together every 100ms, like a bursting TCP stream.
  for (let burst = 0; burst < 12; burst += 1) {
    for (let i = 0; i < 3; i += 1) {
      time += 33.33;
      x += 7;
      view.push(time, x, 0, 0);
    }
    for (let frame = 0; frame < 6; frame += 1) {
      positions.push(view.advance(1 / 60)!.x);
    }
  }
  let maxStep = 0;
  for (let i = 1; i < positions.length; i += 1) {
    maxStep = Math.max(maxStep, Math.abs(positions[i] - positions[i - 1]));
  }
  expect(maxStep).toBeLessThan(6);
  expect(positions[positions.length - 1]).toBeGreaterThan(60);
});

test("extrapolates briefly, then holds at the cap", () => {
  const view = new RemoteInterpolator();
  view.push(0, 0, 0, 0);
  view.push(33.33, 7, 0, 0);
  view.advance(0);
  const before = view.advance(0.1)!.x;
  let pose = view.advance(0)!;
  for (let i = 0; i < 120; i += 1) pose = view.advance(1 / 60)!;
  const after = view.advance(1 / 60)!;
  expect(pose.x).toBeGreaterThan(before);
  expect(before).toBeGreaterThan(0);
  expect(after.x).toBeCloseTo(pose.x, 5);
  // Never extrapolates more than the 250ms cap.
  expect(pose.x - 7).toBeLessThanOrEqual((7 / 33.33) * 250 + 0.01);
});

test("interpolates vehicle heading separately from player aim across wrap", () => {
  const view = new RemoteInterpolator();
  view.push(0, 0, 0, 0.2, 3.0);
  view.push(66.66, 0, 0, 1.0, -3.0);
  view.advance(0);
  const pose = view.advance(0.0667)!;
  expect(pose.aim).toBeCloseTo(0.6, 2);
  expect(Math.cos(pose.heading)).toBeCloseTo(-1, 2);
  expect(Math.abs(pose.heading)).toBeCloseTo(Math.PI, 2);
});

test("resets on a large position jump and interpolates aim across wrap", () => {
  const view = new RemoteInterpolator();
  view.push(0, 0, 0, 3.0);
  view.push(33.33, 7, 0, -3.0);
  const jump = view.push(66.66, 900, 0, 0);
  expect(jump).toBe(true);
  expect(view.advance(0)!.x).toBeCloseTo(900, 5);

  const aimView = new RemoteInterpolator();
  aimView.push(0, 0, 0, 3.0);
  aimView.push(66.66, 0, 0, -3.0);
  aimView.advance(0);
  const aim = aimView.advance(0.0667)!;
  expect(Math.cos(aim.aim)).toBeCloseTo(-1, 2);
});
