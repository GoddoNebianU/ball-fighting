import { test, expect } from "bun:test";
import { getWeapon, grenadeFlightMs, playerHitDamage } from "./weapons";

test("weapon balance matches server damage and timing boundaries", () => {
  expect(getWeapon(3).spreadDeg).toBe(6);
  expect(getWeapon(4).cooldownMs).toBe(2350);
  expect(playerHitDamage(4, 199)).toBe(46);
  expect(playerHitDamage(4, 200)).toBe(72);
  expect(grenadeFlightMs(0)).toBe(455);
  expect(grenadeFlightMs(200)).toBe(530);
  expect(grenadeFlightMs(900)).toBe(830);
});
