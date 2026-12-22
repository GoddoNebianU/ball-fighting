/**
 * 权威战斗模拟的共享常量。
 * 服务器与客户端（预测/渲染）必须使用同一套数值，避免客户端看到的
 * 场地、移动速度、武器射程与服务端不一致。
 */

export const ARENA = {
  /** 世界坐标以 (0, 0) 为中心，x 向右，y 向下 */
  width: 12000,
  height: 7680,
  playerRadius: 25,
  playerSpeed: 210,
  maxHealth: 100,
  maxPlayers: 10,
  defaultPlayers: 6,

  /** 服务器固定步长 */
  tickRate: 60,
  /** 状态快照频率 */
  snapshotRate: 30,

  /** 死亡后复活时间 */
  respawnMs: 3_000,
  /** 复活/进场的伤害免疫时间 */
  spawnProtectionMs: 1_500,
  /** 无输入后服务器将玩家视为静止 */
  inputTimeoutMs: 500,
  /** 单局时长 */
  matchDurationMs: 180_000,
  /** 击杀数达到该值立即结束 */
  scoreLimit: 15,

  healthPackHeal: 50,
  healthPackSpawnMs: 6_000,
  healthPackLifetimeMs: 15_000,
  maxHealthPacks: 8,
  initialHealthPacks: 4,
  healthPackRadius: 20,

  bulletRadius: 5,
} as const;

export interface SpawnPoint {
  x: number;
  y: number;
}

// Same order as backend/src/sim/config.rs.
export const SPAWN_POINTS: readonly SpawnPoint[] = [
  [-1580, 0],
  [1580, 0],
  [-700, 720],
  [700, -720],
  [-1580, -1320],
  [1580, 1320],
  [700, 720],
  [-700, -720],
  [-2650, 720],
  [2650, -720],
].map(([x, y]) => ({ x, y }));

export function getSpawnPoint(index: number): SpawnPoint {
  const point =
    SPAWN_POINTS[
      ((index % SPAWN_POINTS.length) + SPAWN_POINTS.length) %
        SPAWN_POINTS.length
    ];
  return { x: point.x, y: point.y };
}
