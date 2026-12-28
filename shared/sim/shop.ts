import type { VehicleKind } from "./types";

import { FLEET, type RigId } from "./fleet";
export type ShopItemId =
  | RigId
  | "damage"
  | "vitality"
  | "bless"
  | "stoneskin"
  | "haste"
  | "shield"
  | "frenzy"
  | "barrage"
  | "storm"
  | "buggy"
  | "horse"
  | "tank"
  | "heli";

export interface ShopItemDef {
  readonly id: ShopItemId;
  readonly price: number;
  readonly maxLevel?: number;
  readonly vehicle?: VehicleKind;
}

export const SHOP_ITEMS: readonly ShopItemDef[] = [
  { id: "barrage", price: 20, maxLevel: 3 },
  { id: "storm", price: 20, maxLevel: 3 },
  { id: "shield", price: 10, maxLevel: 50 },
  { id: "frenzy", price: 15, maxLevel: 8 },
  { id: "damage", price: 10, maxLevel: 3 },
  { id: "vitality", price: 15, maxLevel: 2 },
  { id: "buggy", price: 20, vehicle: "buggy" },
  { id: "horse", price: 15, vehicle: "horse" },
  { id: "tank", price: 40, vehicle: "tank" },
  { id: "heli", price: 30, vehicle: "heli" },
  ...FLEET,
  { id: "bless", price: 10 },
  { id: "stoneskin", price: 10 },
  { id: "haste", price: 10 },
];

const SHOP_ITEM_MAP = new Map<string, ShopItemDef>(
  SHOP_ITEMS.map((item) => [item.id, item]),
);

export function getShopItem(id: string): ShopItemDef | null {
  return SHOP_ITEM_MAP.get(id) ?? null;
}

export const SHOP_INTERACT_RADIUS = 100;
export function shopPrice(item: ShopItemDef, level: number): number {
  return item.price + (item.id === "damage" ? Math.min(level, 2) * 10 : 0);
}
export function nearShop(
  player: { x: number; y: number },
  shops: readonly { x: number; y: number }[],
): boolean {
  return shops.some(
    (s) => Math.hypot(player.x - s.x, player.y - s.y) <= SHOP_INTERACT_RADIUS,
  );
}
