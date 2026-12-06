/**
 * 共享几何工具。服务器用于扫掠碰撞，客户端用于准星/朝向辅助。
 */

import type { Obstacle } from "./types";

export function distanceSq(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleDifference(a: number, b: number): number {
  return Math.abs(normalizeAngle(a - b));
}

/**
 * 线段与圆是否相交（含端点）。用于高速子弹扫掠检测，避免穿透。
 */
export function segmentCircleHit(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;

  let t = 0;
  if (lengthSq > 0) {
    t = ((cx - x1) * dx + (cy - y1) * dy) / lengthSq;
    t = Math.max(0, Math.min(1, t));
  }

  const px = x1 + t * dx;
  const py = y1 + t * dy;
  return distanceSq(px, py, cx, cy) <= radius * radius;
}

/** 点到轴对齐矩形的最近距离（点在矩形内为 0）。 */
export function pointRectDistance(
  x: number,
  y: number,
  obstacle: Obstacle,
): number {
  const halfW = obstacle.width / 2;
  const halfH = obstacle.height / 2;
  const dx = Math.max(Math.abs(x - obstacle.x) - halfW, 0);
  const dy = Math.max(Math.abs(y - obstacle.y) - halfH, 0);
  return Math.hypot(dx, dy);
}

/** 圆与轴对齐矩形是否重叠。 */
export function circleRectOverlap(
  x: number,
  y: number,
  radius: number,
  obstacle: Obstacle,
): boolean {
  return pointRectDistance(x, y, obstacle) < radius;
}

/**
 * 射线与轴对齐矩形（可外扩 radius）的最近命中距离。
 * (dx, dy) 需为单位向量；未命中时返回 null。
 */
export function rayRectDistance(
  x: number,
  y: number,
  dx: number,
  dy: number,
  obstacle: Obstacle,
  radius = 0,
): number | null {
  const halfW = obstacle.width / 2 + radius;
  const halfH = obstacle.height / 2 + radius;
  let tMin = 0;
  let tMax = Number.POSITIVE_INFINITY;

  const clip = (
    origin: number,
    dir: number,
    min: number,
    max: number,
  ): boolean => {
    if (Math.abs(dir) < 1e-6) return origin >= min && origin <= max;
    let near = (min - origin) / dir;
    let far = (max - origin) / dir;
    if (near > far) [near, far] = [far, near];
    tMin = Math.max(tMin, near);
    tMax = Math.min(tMax, far);
    return tMin <= tMax;
  };

  if (
    !clip(x, dx, obstacle.x - halfW, obstacle.x + halfW) ||
    !clip(y, dy, obstacle.y - halfH, obstacle.y + halfH)
  ) {
    return null;
  }

  return tMin;
}
