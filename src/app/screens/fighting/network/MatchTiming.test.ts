import { expect, test } from "bun:test";
import { BulletPlayback, MatchTiming } from "./MatchTiming";
import { RemoteInterpolator } from "./RemoteInterpolator";

test("burst delivery increases buffering and steady delivery recovers", () => {
  const timing = new MatchTiming();
  timing.receive(0, 0);
  for (let i = 1; i <= 30; i++) timing.receive(i * 33, Math.ceil(i / 3) * 99);
  expect(timing.delayMs).toBeGreaterThan(150);
  expect(timing.delayMs).toBeLessThanOrEqual(200);
  for (let i = 31; i <= 150; i++) timing.receive(i * 33, i * 33);
  expect(timing.delayMs).toBeCloseTo(100, 0);
  timing.receive(5100, 5900);
  expect(timing.delayMs).toBe(200);
  timing.receive(7000, 7500);
  expect(timing.jitterMs).toBe(0);
});

test("the remote clock rebuilds its buffer without moving backwards", () => {
  const view = new RemoteInterpolator();
  let last = 0;
  for (let i = 0; i < 180; i++) {
    const t = (i * 1000) / 30;
    view.push(t, t / 5, 0, 0);
    for (let j = 0; j < 2; j++) {
      const x = view.advance(1 / 60, i < 40 ? 100 : 190)!.x;
      expect(x).toBeGreaterThanOrEqual(last);
      last = x;
    }
  }
  expect(6000 - last * 5).toBeGreaterThan(150);
});

test("bullet motion interpolates altitude and caps prediction without modifying snapshots", () => {
  const view = new BulletPlayback();
  const b = {
    id: "a",
    ownerId: "p",
    weaponIndex: 3,
    x: 0,
    y: 0,
    z: 10,
    vx: 600,
    vy: -300,
  };
  const next = { ...b, x: 20, y: -10, z: 14 };
  view.push(0, [b]);
  view.advance(1 / 30);
  view.push(1000 / 30, [next]);
  view.advance(1 / 60);
  expect(view.pose(next).x).toBeCloseTo(10);
  expect(view.pose(next).z).toBeCloseTo(12);
  view.advance(1 / 60);
  view.advance(1 / 60);
  expect(view.pose(next).x).toBeGreaterThan(20);
  for (let i = 0; i < 60; i++) view.advance(1 / 60);
  expect(view.pose(next).x).toBeCloseTo(50);
  expect(view.pose(next).y).toBeCloseTo(-25);
  expect(next.x).toBe(20);
  view.push(1100, [b]);
  expect(view.pose(b)).toEqual(b);
});

test("a burst of straight bullet samples does not skip to the last segment", () => {
  const view = new BulletPlayback();
  const b = {
    id: "a",
    ownerId: "p",
    weaponIndex: 3,
    x: 0,
    y: 0,
    z: 0,
    vx: 600,
    vy: 0,
  };
  view.push(0, [b]);
  view.advance(1 / 30);
  for (let i = 1; i <= 3; i++)
    view.push((i * 1000) / 30, [{ ...b, x: i * 20 }]);
  view.advance(1 / 60);
  const x = view.pose({ ...b, x: 60 }).x;
  expect(x).toBeGreaterThan(9);
  expect(x).toBeLessThan(16);
});
