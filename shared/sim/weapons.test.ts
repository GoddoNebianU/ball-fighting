import { test, expect } from "bun:test";
import {
  loadout,
  requiresRelease,
  releaseWeapon,
  NINJA,
  FIRE_MAGE,
  getWeapon,
  grenadeFlightMs,
  playerHitDamage,
} from "./weapons";

test("weapon balance matches server damage and timing boundaries", () => {
  expect([1, 2, 3, 4, 6, 7].map((i) => getWeapon(i).projectileSpeed)).toEqual([
    575, 525, 700, 1300, 1000, 900,
  ]);
  expect(getWeapon(3).spreadDeg).toBe(6);
  expect(getWeapon(4).cooldownMs).toBe(2350);
  expect(playerHitDamage(4, 199)).toBe(46);
  expect(playerHitDamage(4, 200)).toBe(getWeapon(4).damage);
  expect(grenadeFlightMs(0)).toBe(910);
  expect(grenadeFlightMs(200)).toBe(1060);
  expect(grenadeFlightMs(900)).toBe(1660);
});

test("personal weapons are exclusive to each character", () => {
  const ids = [0, FIRE_MAGE, NINJA, 6, 7, 8, 9, 10].flatMap(loadout);
  expect(ids.sort((a, b) => a - b)).toEqual([
    1,
    2,
    3,
    4,
    5,
    6,
    9,
    10,
    11,
    12,
    13,
    14,
    ...Array.from({ length: 31 }, (_, i) => i + 15),
  ]);
  for (const id of ids) expect(getWeapon(id).index).toBe(id);
});

test("touch confirmation follows mechanics, even for unknown weapon ids", () => {
  const basic = { ...getWeapon(2), index: 999, name: "Prototype" };
  expect(requiresRelease(basic)).toBe(false);
  for (const change of [
    { cooldownMs: 1500 },
    { maxAmmo: 2, reloadMs: 2000 },
    { manaCost: 40 },
    { targeting: "field" as const },
    { targeting: "lob" as const },
    { chargeMs: 800 },
    { impulse: -1400 },
    { teleport: true },
  ]) {
    expect(requiresRelease({ ...basic, ...change })).toBe(true);
  }
  expect(requiresRelease({ ...basic, maxAmmo: 50, reloadMs: 2600 })).toBe(
    false,
  );
  expect(requiresRelease({ ...basic, manaCost: 15 })).toBe(false);
  expect(requiresRelease({ ...basic, impulse: 150 })).toBe(false);
});

test("only slow, heavy, narrow shots need confirmation for precision alone", () => {
  const shot = { ...getWeapon(2), damage: 75, cooldownMs: 1100, spreadDeg: 1 };
  expect(requiresRelease(shot)).toBe(true);
  expect(requiresRelease({ ...shot, damage: 10 })).toBe(false);
  expect(requiresRelease({ ...shot, cooldownMs: 450 })).toBe(false);
  expect(requiresRelease({ ...shot, spreadDeg: 20 })).toBe(false);
  expect(requiresRelease({ ...shot, preferredRange: 80 })).toBe(false);
});

test("every class has immediate fire, and channels remain holdable", () => {
  for (const skin of [0, 4, 5, 6, 7, 8, 9, 10]) {
    expect(loadout(skin).some((id) => !releaseWeapon(id))).toBe(true);
  }
  for (const id of [1, 2, 3, 10, 15, 20, 24, 27])
    expect(releaseWeapon(id)).toBe(false);
  for (const id of [4, 6, 7, 18, 26, 34, 39, 40, 45])
    expect(releaseWeapon(id)).toBe(true);
});
