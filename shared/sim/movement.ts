/**
 * 共享移动逻辑：服务器执行权威移动，客户端用同一函数做本地预测。
 */

import { ARENA } from "./config";
import type { MoveInput, Vec2 } from "./types";

export interface MovementOptions {
  speed?: number;
  blocking?: boolean;
  radius?: number;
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

export function stepMovement(
  x: number,
  y: number,
  input: MoveInput,
  deltaSeconds: number,
  options: MovementOptions = {},
): Vec2 {
  const speed =
    (options.speed ?? ARENA.playerSpeed) * (options.blocking ? 0.5 : 1);
  const radius = options.radius ?? ARENA.playerRadius;
  const direction = normalizeMoveInput(input.moveX, input.moveY);

  const dt = Math.max(0, Math.min(0.1, deltaSeconds));
  return clampToArena(
    x + direction.x * speed * dt,
    y + direction.y * speed * dt,
    radius,
  );
}

export function moveDirection(input: MoveInput): Vec2 {
  return normalizeMoveInput(input.moveX, input.moveY);
}
