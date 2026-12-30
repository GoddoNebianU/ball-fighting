import {
  OFFENSE,
  DEFENSE,
  type ModuleId,
  type GameSnapshot,
  type PlayerSnapshot,
  type VehicleKind,
} from "./types";

import { VEHICLE_SPECS } from "./vehicles";
import { FLEET, type RigId } from "./fleet";
export type ShopItemId =
  | ModuleId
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

export type ShopOrderId = ShopItemId | `fit:${RigId}`;

export interface ShopItemDef {
  readonly id: ShopItemId;
  readonly price: number;
  readonly maxLevel?: number;
  readonly socket?: "offense" | "defense";
  readonly vehicle?: VehicleKind;
  readonly seats?: number;
  readonly armor?: number;
}

export const SHOP_ITEMS: readonly ShopItemDef[] = [
  ...OFFENSE.map((id) => ({
    id,
    socket: "offense" as const,
    price: 10,
    maxLevel: 2,
  })),
  ...DEFENSE.map((id) => ({
    id,
    socket: "defense" as const,
    price: 10,
    maxLevel: 2,
  })),
  { id: "barrage", price: 20, maxLevel: 3 },
  { id: "storm", price: 20, maxLevel: 3 },
  { id: "shield", price: 10, maxLevel: 50 },
  { id: "frenzy", price: 15, maxLevel: 8 },
  { id: "damage", price: 10, maxLevel: 3 },
  { id: "vitality", price: 15, maxLevel: 2 },
  { id: "buggy", price: VEHICLE_SPECS.buggy.price, vehicle: "buggy" },
  { id: "horse", price: VEHICLE_SPECS.horse.price, vehicle: "horse" },
  { id: "tank", price: VEHICLE_SPECS.tank.price, vehicle: "tank" },
  { id: "heli", price: VEHICLE_SPECS.heli.price, vehicle: "heli" },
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

const SHOP_INTERACT_RADIUS = 100;
export function fieldShop(
  s: Pick<GameSnapshot, "mode" | "defense" | "serverTime">,
) {
  return s.mode === "zombie" && s.defense.nextWaveAt > s.serverTime;
}

export function quote(item: ShopItemDef, p: PlayerSnapshot, s?: GameSnapshot) {
  const chassis =
    p.vehicleKind === "buggy" && p.vehicleSeat === "driver"
      ? s?.vehicles.find((v) => v.driverId === p.id)
      : undefined;
  const refit = !!chassis && !chassis.equipment && item.id.startsWith("rig");
  const occupied = refit && !!chassis.passengerId && item.seats === 1;
  const order: ShopOrderId = refit ? `fit:${item.id as RigId}` : item.id;
  const waitUntil =
    item.vehicle && !refit
      ? p.vehicleReadyAt
      : item.id === "shield"
        ? p.shieldReadyAt
        : 0;

  const socket = item.socket && p[item.socket];
  const equipped = socket?.module === item.id;
  const swap = !!socket && socket.rank > 0 && !equipped;
  let count = 0;
  let active = false;
  if (socket) count = socket.rank;
  else
    switch (item.id) {
      case "damage":
        count = p.level;
        break;
      case "vitality":
        count = p.vitalityLevel;
        break;
      case "frenzy":
        active = p.frenzy > 0;
        count = p.frenzy;
        break;
      case "shield":
      case "storm":
      case "barrage":
        count = p[item.id];
        break;
      default:
        active = p.buff === item.id;
    }
  const full = active || (!swap && count >= (item.maxLevel ?? Infinity));
  const tiers = socket || item.id === "damage";
  const step = tiers ? Math.min(count, (item.maxLevel ?? 1) - 1) : 0;
  const cost = swap ? 5 : item.price + step * 10 - (refit ? 15 : 0);
  const blocked =
    occupied ||
    !!(item.vehicle && p.vehicleKind && !refit) ||
    (item.id === "barrage" && p.skin !== 0);
  return {
    order,
    refit,
    occupied,
    waitUntil,
    cost,
    swap,
    equipped,
    active,
    full,
    count,
    blocked,
  };
}

export function canOrder(
  item: ShopItemDef,
  p: PlayerSnapshot,
  s: GameSnapshot,
) {
  return p.z <= 0 && (nearShop(p, s.shops) || (!item.vehicle && fieldShop(s)));
}

// A reservation is a single local intent. Only send it once on arrival and
// never turn an intended upgrade into a different purchase after a state change.
export class ShoppingPlan {
  item: ShopItemDef | null = null;
  private cost = 0;
  toggle(item: ShopItemDef, p: PlayerSnapshot, s?: GameSnapshot) {
    this.item = this.item === item ? null : item;
    this.cost = quote(item, p, s).cost;
  }
  take(p: PlayerSnapshot | undefined, s: GameSnapshot): ShopOrderId | null {
    const item = this.item;
    if (!item) return null;
    if (!p || p.isDead || !p.connected || s.status !== "playing") {
      this.item = null;
      return null;
    }
    const q = quote(item, p, s);
    if (q.full || q.cost !== this.cost || q.blocked) {
      this.item = null;
      return null;
    }
    if (q.waitUntil > s.serverTime) return null;
    if (p.gold < q.cost || !canOrder(item, p, s)) return null;
    this.item = null;
    return q.order;
  }
}
export function nearShop(
  player: { x: number; y: number },
  shops: readonly { x: number; y: number }[],
): boolean {
  return shops.some(
    (s) => Math.hypot(player.x - s.x, player.y - s.y) <= SHOP_INTERACT_RADIUS,
  );
}
