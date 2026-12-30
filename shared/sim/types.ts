/**
 * 共享权威模拟的数据结构。
 * 不依赖 PixiJS / DOM / Node / Bun，前后端均可安全导入。
 */

export type GameStatus = "waiting" | "countdown" | "playing" | "finished";

export type PlayerAnimState = "idle" | "walk" | "attack" | "block" | "hit";

export interface Vec2 {
  x: number;
  y: number;
}

export type VehicleKind = "buggy" | "tank" | "horse" | "heli";
export type VehicleSeat = "driver" | "passenger";

export interface VehicleSnapshot extends Vec2 {
  ramReadyAt: number;
  service: number;
  equipment?: {
    id: import("./fleet").RigId;
    ready: number;
    active: number;
    target: Vec2;
    cargo: number;
    speedLimit: number;
    origin: Vec2;
    direction: number;
  };
  id: string;
  kind: VehicleKind;
  /** Vehicle chassis heading in radians; separate from crew weapon aim. */
  aim: number;
  /** Signed speed along the chassis heading (negative while reversing). */
  speed: number;
  /** Current yaw rate in radians per second. */
  turnRate: number;
  /** 0..1; only helicopters consume and refill fuel. */
  fuel: number;
  health: number;
  maxHealth: number;
  driverId: string | null;
  passengerId: string | null;
}

export interface TreeSnapshot extends Vec2 {
  id: string;
  kind: TreeKind;
  health: number;
  maxHealth: number;
}

/** 轴对齐矩形障碍物；x/y 为矩形中心。 */
export interface Obstacle {
  kind?: "pier" | "cargo" | "lift" | "wall" | "pine" | "rock" | "sea";
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HouseDef {
  style:
    "apartments" | "cottage" | "market" | "warehouse" | "clinic" | "garage";
  integrity: [number, number, number, number];
  roofHeight: number;
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BattlefieldState {
  gates: { barrier: Obstacle; openUntil: number }[];
  coils: (Vec2 & { ready: boolean })[];
  drop:
    | (Vec2 & {
        kind: "guarded" | "supplies" | "arsenal";
        landsAt: number;
        expiresAt: number;
      })
    | null;
}

export interface GameMap {
  decks: [number, number, number, number][];
  state: BattlefieldState;
  roads: [number, number, number, number][];
  season: (typeof MODE_MAP)[GameMode];
  width: number;
  height: number;
  obstacles: Obstacle[];
  houses: HouseDef[];
}

export type TreeKind = "eye_tree" | "tentacle_tree";

import type { MonsterKind, WILD_MOVES } from "./wildlife";
export type { MonsterKind } from "./wildlife";
export interface WildCast {
  kind: (typeof WILD_MOVES)[number];
  origin: Vec2;
  target: Vec2;
  start: number;
  due: number;
}

export interface MoveInput {
  respawnSkin?: number;
  throwRange?: number;
  touchDraw?: boolean;
  slope?: number;
  /** Walking strafe axis; for vehicle drivers this is steering (right = +). */
  moveX: number;
  /** Walking forward axis; for vehicle drivers throttle is -moveY (up = forward). */
  moveY: number;
  /** 世界坐标弧度，0 指向 +x；驾驶员仍为武器/炮塔瞄准方向 */
  aim: number;
  attack: boolean;
  block: boolean;
  weaponIndex: number;
  reload: boolean;
  interact?: boolean;
}

export function createEmptyInput(): MoveInput {
  return {
    moveX: 0,
    moveY: 0,
    aim: 0,
    attack: false,
    block: false,
    weaponIndex: 0,
    reload: false,
  };
}

export const OFFENSE = ["siphon", "siege", "pursuit"] as const;
export const DEFENSE = ["guard", "rescue", "relay"] as const;
export type ModuleId = (typeof OFFENSE)[number] | (typeof DEFENSE)[number];
export interface ModSocket {
  module: ModuleId | "empty";
  rank: number;
  readyAt: number;
}

export interface PlayerSnapshot {
  offense: ModSocket;
  defense: ModSocket;
  bounty: number;
  shieldReadyAt: number;
  vehicleReadyAt: number;
  swing?: {
    weapon: number;
    angle: number;
    reach: number;
    back: number;
    width: number;
  };
  seal?: string;
  z: number;
  id: string;
  name: string;
  color: number;
  isAI: boolean;
  connected: boolean;
  isHost: boolean;
  x: number;
  y: number;
  /** Crew weapon/turret aim in radians, independent of vehicle chassis heading. */
  aim: number;
  health: number;
  maxHealth: number;
  weaponIndex: number;
  /** Remaining ammunition, or the shared mana pool for staff spells. */
  ammo: number;
  reloading: boolean;
  reloadEndAt?: number;
  protectedUntil: number;
  isDead: boolean;
  respawnAt: number;
  kills: number;
  deaths: number;
  team: number;
  level: number;
  gold: number;
  driving: boolean;
  skin: number;
  state: PlayerAnimState;
  lastProcessedSeq: number;
  vitalityLevel: number;
  shield: number;
  frenzy: number;
  barrage: number;
  storm: number;
  buff: "none" | "bless" | "stoneskin" | "haste";
  buffUntil: number;
  vehicleKind: VehicleKind | null;
  vehicleSeat: VehicleSeat | null;
  /** 0..1 remaining fuel when mounted in a helicopter. */
  vehicleFuel: number;
}

export interface BulletSnapshot {
  z: number;
  id: string;
  ownerId: string;
  weaponIndex: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface PackSnapshot {
  id: string;
  x: number;
  y: number;
  healAmount: number;
  expiresAt: number;
}

export interface KillFeedEntry {
  killerName: string;
  victimName: string;
  weaponName: string;
  at: number;
}

export const MODE_MAP = {
  ffa: "delta",
  team: "strait",
  zombie: "bastion",
} as const;
export type GameMode = keyof typeof MODE_MAP;
export interface MonsterSnapshot extends Vec2 {
  cast?: WildCast;
  z?: number;
  ownerId?: string;
  id: string;
  aim: number;
  kind: MonsterKind;
  ranged: boolean;
  health: number;
  maxHealth: number;
}
export interface GameSnapshot {
  mode: GameMode;
  teamScores: [number, number];
  monsters: MonsterSnapshot[];
  vehicles: VehicleSnapshot[];
  trees: TreeSnapshot[];
  searchedHouses: string[];
  coins: Vec2[];
  shops: Vec2[];
  strikes: {
    origin: Vec2;
    target: Vec2;
    start: number;
    due: number;
    kind: number;
  }[];
  defense: {
    base: Vec2;
    health: number;
    wave: number;
    waves: number;
    pending: number;
    nextWaveAt: number;
  };
  tick: number;
  /** 模拟时间（毫秒） */
  serverTime: number;
  status: GameStatus;
  elapsedMs: number;
  timeLeftMs: number;
  scoreLimit: number;
  players: PlayerSnapshot[];
  bullets: BulletSnapshot[];
  packs: PackSnapshot[];
  killFeed: KillFeedEntry[];
  winnerId?: string;
  winnerName?: string;
}

export type SimEvent =
  | {
      type: "trade";
      playerId: string;
      item: import("./shop").ShopItemId;
      cost: number;
    }
  | {
      type: "reward";
      playerId: string;
      reason: "claim" | "repair" | "kill" | "assist" | "shutdown";
      gold: number;
    }
  | {
      type: "field_changed";
      state: BattlefieldState;
      reason:
        "open" | "close" | "claim" | "expire" | "incoming" | "repair" | "pulse";
    }
  | {
      type: "cast_path";
      weaponIndex: number;
      from: [number, number, number];
      to: [number, number, number];
      hop: number;
    }
  | { type: "building_damaged"; house: HouseDef; section: number }
  | {
      type: "damage";
      targetId: string;
      attackerId: string;
      amount: number;
      weaponIndex: number;
      x: number;
      y: number;
    }
  | {
      type: "death";
      playerId: string;
      killerId: string;
      killerName: string;
      victimName: string;
      weaponName: string;
      x: number;
      y: number;
    }
  | {
      type: "respawn";
      playerId: string;
      x: number;
      y: number;
    }
  | {
      type: "shot";
      playerId: string;
      weaponIndex: number;
      x: number;
      y: number;
      aim: number;
    }
  | {
      type: "melee";
      playerId: string;
      weaponIndex: number;
      x: number;
      y: number;
      aim: number;
    }
  | {
      type: "deflect";
      playerId: string;
      reflected: boolean;
      x: number;
      y: number;
    }
  | {
      type: "impact";
      weaponIndex: number;
      x: number;
      y: number;
    }
  | {
      type: "pack_spawn";
      packId: string;
      x: number;
      y: number;
    }
  | {
      type: "pack_pickup";
      packId: string;
      playerId: string;
      amount: number;
      x: number;
      y: number;
    }
  | {
      type: "vehicle_out_of_fuel";
      playerId: string;
    }
  | {
      type: "vehicle_destroyed";
      vehicleId: string;
      kind: VehicleKind;
      x: number;
      y: number;
      occupantIds: string[];
      playerName: string;
    }
  | {
      type: "strike_landed";
      kind: number;
      x: number;
      y: number;
    }
  | {
      type: "elite_slain";
      mage?: boolean;
      lightning?: boolean;
      playerName: string;
      x: number;
      y: number;
    }
  | {
      type: "house_searched";
      reward: "storm" | "barrage" | "bonus";
      playerId: string;
      playerName: string;
      houseId: string;
      gold: number;
      x: number;
      y: number;
    }
  | {
      type: "cover_destroyed";
      kind: "pine" | "rock" | "cargo";
      x: number;
      y: number;
    }
  | {
      type: "tree_chopped";
      playerId: string;
      playerName: string;
      x: number;
      y: number;
    }
  | {
      type: "match_over";
      winnerId: string;
      winnerName: string;
    };
