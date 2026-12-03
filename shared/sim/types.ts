/**
 * 共享权威模拟的数据结构。
 * 不依赖 PixiJS / DOM / Node / Bun，前后端均可安全导入。
 */

import type { WeaponDef } from "./weapons";

export type GameStatus = "waiting" | "countdown" | "playing" | "finished";

export type PlayerAnimState = "idle" | "walk" | "attack" | "block" | "hit";

export interface Vec2 {
  x: number;
  y: number;
}

export interface MoveInput {
  /** -1 / 0 / 1，允许模拟量 */
  moveX: number;
  moveY: number;
  /** 世界坐标弧度，0 指向 +x */
  aim: number;
  attack: boolean;
  block: boolean;
  weaponIndex: number;
  reload: boolean;
}

export interface InputPacket {
  seq: number;
  input: MoveInput;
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

export interface AIState {
  targetId: string | null;
  /** 下次重新决策的时间（模拟毫秒） */
  decisionAt: number;
  /** 侧移方向 -1 / 1 */
  strafeDir: number;
  strafeUntil: number;
  /** 下次考虑换武器的时间 */
  weaponSwitchAt: number;
  /** 反应延迟结束时间 */
  reactionUntil: number;
  /** 瞄准抖动（弧度） */
  aimJitter: number;
}

export interface SimPlayer {
  id: string;
  name: string;
  color: number;
  isAI: boolean;
  connected: boolean;
  isHost: boolean;

  x: number;
  y: number;
  /** 服务端记录速度，供 AI 预判使用 */
  vx: number;
  vy: number;
  /** 击退速度，独立于输入移动 */
  pushVx: number;
  pushVy: number;
  aim: number;
  /** 出生点索引，用于复活/开局定位 */
  spawnIndex: number;

  health: number;
  maxHealth: number;
  weaponIndex: number;
  /** 每把武器独立弹药 */
  ammo: number[];
  /** 全局攻击冷却（模拟毫秒） */
  nextAttackAt: number;
  /** 攻击动作结束时间，用于动画 */
  attackUntil: number;
  /** 换弹结束时间，0 表示未换弹 */
  reloadEndAt: number;
  /** 受击闪烁结束时间 */
  hitUntil: number;

  state: PlayerAnimState;
  isDead: boolean;
  /** 复活时间（模拟毫秒） */
  respawnAt: number;
  kills: number;
  deaths: number;

  input: MoveInput;
  /** 服务端已经处理到的输入序号 */
  lastProcessedSeq: number;

  ai: AIState;
}

export interface SimBullet {
  id: string;
  ownerId: string;
  weapon: WeaponDef;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  radius: number;
  /** 模拟时间 */
  bornAt: number;
  diesAt: number;
}

export interface SimPack {
  id: string;
  x: number;
  y: number;
  healAmount: number;
  spawnAt: number;
  expiresAt: number;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  color: number;
  isAI: boolean;
  connected: boolean;
  isHost: boolean;
  x: number;
  y: number;
  aim: number;
  health: number;
  maxHealth: number;
  weaponIndex: number;
  ammo: number;
  reloading: boolean;
  isDead: boolean;
  respawnAt: number;
  kills: number;
  deaths: number;
  state: PlayerAnimState;
  lastProcessedSeq: number;
}

export interface BulletSnapshot {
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

export interface GameSnapshot {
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
      type: "match_over";
      winnerId: string;
      winnerName: string;
    };
