/**
 * 共享移动逻辑：服务器执行权威移动，客户端用同一函数做本地预测。
 * 障碍物使用轴对齐矩形 + 分轴回退，保证贴墙滑动手感一致。
 */

import { ARENA } from "./config";
import { circleRectOverlap } from "./geometry";
import type { MoveInput, Obstacle, Vec2, VehicleKind } from "./types";
import { VEHICLE_SPECS } from "./vehicles";

export interface MovementOptions {
  speed?: number;
  blocking?: boolean;
  driving?: boolean;
  vehicleKind?: VehicleKind | null;
  radius?: number;
  obstacles?: readonly Obstacle[];
}

export function normalizeMoveInput(moveX: number, moveY: number): Vec2 {
  let x = Number.isFinite(moveX) ? moveX : 0;
  let y = Number.isFinite(moveY) ? moveY : 0;
  x = Math.max(-1, Math.min(1, x));
  y = Math.max(-1, Math.min(1, y));

  const length = Math.hypot(x, y);
  if (length > 1 && length > 0) {
    x /= length;
    y /= length;
  }
  return { x, y };
}

export function clampToArena(
  x: number,
  y: number,
  radius: number = ARENA.playerRadius,
): Vec2 {
  const halfW = ARENA.width / 2 - radius;
  const halfH = ARENA.height / 2 - radius;
  return {
    x: Math.max(-halfW, Math.min(halfW, x)),
    y: Math.max(-halfH, Math.min(halfH, y)),
  };
}

export function collidesObstacles(
  x: number,
  y: number,
  radius: number,
  obstacles: readonly Obstacle[],
): boolean {
  for (const obstacle of obstacles) {
    if (circleRectOverlap(x, y, radius, obstacle)) return true;
  }
  return false;
}

/** 位移后分轴回退：撞墙时沿另一轴滑行，和服务器实现保持一致。 */
export function resolveObstacles(
  x: number,
  y: number,
  dx: number,
  dy: number,
  radius: number,
  obstacles: readonly Obstacle[] = [],
): Vec2 {
  let nextX = x + dx;
  if (collidesObstacles(nextX, y, radius, obstacles)) nextX = x;
  let nextY = y + dy;
  if (collidesObstacles(nextX, nextY, radius, obstacles)) nextY = y;
  return clampToArena(nextX, nextY, radius);
}

export function stepMovement(
  x: number,
  y: number,
  input: MoveInput,
  deltaSeconds: number,
  options: MovementOptions = {},
): Vec2 {
  const vehicleKind = options.vehicleKind ?? (options.driving ? "buggy" : null);
  const spec = vehicleKind ? VEHICLE_SPECS[vehicleKind] : null;
  const speed =
    (options.speed ?? ARENA.playerSpeed) *
    (spec ? spec.speed : 1) *
    (options.blocking ? 0.5 : 1);
  const radius = options.radius ?? ARENA.playerRadius;
  const direction = normalizeMoveInput(input.moveX, input.moveY);

  const dt = Math.max(0, Math.min(0.1, deltaSeconds));
  if (spec?.flying) {
    return clampToArena(
      x + direction.x * speed * dt,
      y + direction.y * speed * dt,
      radius,
    );
  }
  return resolveObstacles(
    x,
    y,
    direction.x * speed * dt,
    direction.y * speed * dt,
    radius,
    options.obstacles,
  );
}
