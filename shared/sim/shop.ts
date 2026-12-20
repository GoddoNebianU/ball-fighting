import type { VehicleKind } from "./types";

export type ShopItemId =
  "damage" | "vitality" | "heal" | "buggy" | "horse" | "tank" | "heli";

export interface ShopItemDef {
  readonly id: ShopItemId;
  readonly price: number;
  readonly maxLevel?: number;
  readonly vehicle?: VehicleKind;
}

export const SHOP_ITEMS: readonly ShopItemDef[] = [
  { id: "damage", price: 10, maxLevel: 3 },
  { id: "vitality", price: 15, maxLevel: 2 },
  { id: "heal", price: 8 },
  { id: "buggy", price: 20, vehicle: "buggy" },
  { id: "horse", price: 15, vehicle: "horse" },
  { id: "tank", price: 30, vehicle: "tank" },
  { id: "heli", price: 35, vehicle: "heli" },
];

const SHOP_ITEM_MAP = new Map<string, ShopItemDef>(
  SHOP_ITEMS.map((item) => [item.id, item]),
);

export function getShopItem(id: string): ShopItemDef | null {
  return SHOP_ITEM_MAP.get(id) ?? null;
}

export const SHOP_INTERACT_RADIUS = 100;
