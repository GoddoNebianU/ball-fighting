import { expect, test } from "bun:test";
import { SHOP_ITEMS, getShopItem } from "./shop";
import { WIRE_RIGS } from "./fleet";

test("ten active rides retain their original snapshot codes", () => {
  expect(
    SHOP_ITEMS.filter((item) => item.vehicle).map((item) => item.id),
  ).toEqual([
    "buggy",
    "horse",
    "tank",
    "heli",
    "rigHammer",
    "rigMortar",
    "rigRail",
    "rigFlame",
    "rigSaw",
    "rigShield",
  ]);
  expect(
    WIRE_RIGS.flatMap(({ id }, index) => (getShopItem(id) ? [index + 1] : [])),
  ).toEqual([6, 13, 15, 16, 18, 19]);
});
