import { expect, test } from "bun:test";
import { decodeSnapshot } from "../net/snapshotCodec";
import { fixtureBytes } from "../net/snapshotFixture";
import { SHOP_ITEMS, getShopItem, quote, ShoppingPlan, canOrder } from "./shop";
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

function match() {
  const s = decodeSnapshot(fixtureBytes());
  const p = s.players[0];
  Object.assign(p, {
    x: 500,
    y: 0,
    z: 0,
    gold: 10,
    vehicleKind: null,
    connected: true,
    isDead: false,
  });
  return { s, p, plan: new ShoppingPlan() };
}

test("rank, price and replacement are bound to the socket", () => {
  const { p } = match();
  const item = getShopItem("siphon")!;
  expect(quote(item, p)).toMatchObject({ cost: 5, swap: true, full: false });
  expect(quote(getShopItem("siege")!, p).full).toBe(true);
  p.offense = { module: "empty", rank: 0, readyAt: 0 };
  expect(quote(item, p)).toMatchObject({ cost: 10, swap: false });
  p.offense = { module: "siphon", rank: 1, readyAt: 500 };
  expect(quote(item, p)).toMatchObject({ cost: 20, equipped: true });
  expect(quote(getShopItem("guard")!, p).cost).toBe(20);
  expect(quote(getShopItem("damage")!, p).cost).toBe(30);
});

test("one reservation waits for range and funds then fires once", () => {
  const { p, s, plan } = match();
  const item = getShopItem("siphon")!;
  plan.toggle(item, p);
  expect(plan.take(p, s)).toBeNull();
  p.x = 0;
  p.gold = 4;
  expect(plan.take(p, s)).toBeNull();
  p.gold = 5;
  expect(plan.take(p, s)).toBe("siphon");
  expect(plan.take(p, s)).toBeNull();
});

test("cancel, death, class change, end of match or a changed quote invalidate the order", () => {
  for (const reason of ["cancel", "death", "class", "end", "price"]) {
    const { p, s, plan } = match();
    p.skin = 0;
    p.barrage = 0;
    const item = getShopItem(reason === "class" ? "barrage" : "guard")!;
    plan.toggle(item, p);
    if (reason === "cancel") plan.toggle(item, p);
    if (reason === "death") p.isDead = true;
    if (reason === "class") p.skin = 5;
    if (reason === "end") s.status = "finished";
    if (reason === "price") p.defense.module = "rescue";
    p.x = 0;
    p.gold = 100;
    expect(plan.take(p, s)).toBeNull();
    expect(plan.item).toBeNull();
  }
});

test("the wave break delivers supplies but never a remote vehicle", () => {
  const { p, s, plan } = match();
  const shield = getShopItem("shield")!;
  p.shield = 0;
  s.mode = "zombie";
  s.serverTime = 500;
  s.defense.nextWaveAt = 2000;
  expect(canOrder(getShopItem("tank")!, p, s)).toBe(false);
  plan.toggle(shield, p);
  expect(plan.take(p, s)).toBeNull();
  s.serverTime = 1000;
  expect(plan.take(p, s)).toBe("shield");
  s.serverTime = 2000;
  expect(canOrder(shield, p, s)).toBe(false);
});
