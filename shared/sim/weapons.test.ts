import { test, expect } from "bun:test";
import {
  loadout,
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
  expect(playerHitDamage(4, 200)).toBe(72);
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
