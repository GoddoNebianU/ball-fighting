/**
 * 权威战斗模拟的共享常量。
 * 服务器与客户端（预测/渲染）必须使用同一套数值，避免客户端看到的
 * 场地、移动速度、武器射程与服务端不一致。
 */

export const ARENA = {
  /** 世界坐标以 (0, 0) 为中心，x 向右，y 向下 */
  width: 1920,
  height: 1080,
  playerRadius: 25,
  playerSpeed: 210,
  maxHealth: 200,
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

/** 围绕场地中心均匀分布的出生点，最多支持 ARENA.maxPlayers 人 */
export const SPAWN_POINTS: readonly SpawnPoint[] = Array.from(
  { length: ARENA.maxPlayers },
  (_, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / ARENA.maxPlayers;
    const radius = Math.min(ARENA.width, ARENA.height) * 0.34;
    return {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    };
  },
);

export function getSpawnPoint(index: number): SpawnPoint {
  const point =
    SPAWN_POINTS[
      ((index % SPAWN_POINTS.length) + SPAWN_POINTS.length) %
        SPAWN_POINTS.length
    ];
  return { x: point.x, y: point.y };
}
