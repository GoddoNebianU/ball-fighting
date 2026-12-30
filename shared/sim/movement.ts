/**
 * 共享移动逻辑：服务器执行权威移动，客户端用同一函数做本地预测。
 * 障碍物使用轴对齐矩形 + 分轴回退，保证贴墙滑动手感一致。
 */

import { ICE, VINES } from "./fields";
import { stride } from "./terrain";
import { ARENA } from "./config";
import { circleRectOverlap, normalizeAngle } from "./geometry";
import type { MoveInput, Obstacle, Vec2, VehicleKind } from "./types";
import { VEHICLE_SPECS } from "./vehicles";

export interface MovementOptions {
  speed?: number;
  surface?: number;
  velocity?: Vec2;
  blocking?: boolean;
  radius?: number;
  obstacles?: readonly Obstacle[];
}

export interface VehicleMotionState {
  x: number;
  y: number;
  /** Vehicle chassis heading in radians (0 = +x). */
  heading: number;
  /** Signed speed along the chassis heading; negative while reversing. */
  speed: number;
  /** Current yaw rate in radians per second. */
  turnRate: number;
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

function collidesObstacles(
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
  const steps = Math.max(
    1,
    Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / Math.max(1, radius)),
  );
  for (let i = 0; i < steps; i++) {
    const nx = x + dx / steps;
    if (!collidesObstacles(nx, y, radius, obstacles)) x = nx;
    const ny = y + dy / steps;
    if (!collidesObstacles(x, ny, radius, obstacles)) y = ny;
  }
  return clampToArena(x, y, radius);
}

export function stepMovement(
  x: number,
  y: number,
  input: MoveInput,
  deltaSeconds: number,
  options: MovementOptions = {},
): Vec2 {
  let speed =
    (options.speed ?? ARENA.playerSpeed) * (options.blocking ? 0.5 : 1);
  if (input.weaponIndex === 5) speed *= 1.15;
  const radius = options.radius ?? ARENA.playerRadius;
  const direction = normalizeMoveInput(input.moveX, input.moveY);
  if (options.obstacles?.length)
    speed *= stride(x, y, direction.x, direction.y);

  const dt = Math.max(0, Math.min(0.1, deltaSeconds));
  if (options.surface === VINES) speed *= 0.35;
  const keep = options.surface === ICE ? Math.exp(-2.4 * dt) : 0;
  function velocity(axis: "x" | "y") {
    return (
      Math.max(-350, Math.min(350, options.velocity?.[axis] ?? 0)) * keep +
      direction[axis] * speed * (1 - keep)
    );
  }
  return resolveObstacles(
    x,
    y,
    velocity("x") * dt,
    velocity("y") * dt,
    radius,
    options.obstacles,
  );
}

function clampAxis(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

/**
 * Vehicle handling model shared by the server and local prediction.
 * Project world inputs onto the chassis, then slide the hull along obstacles.
 */
export function stepVehicleMotion(
  x: number,
  y: number,
  heading: number,
  speed: number,
  turnRate: number,
  input: MoveInput,
  deltaSeconds: number,
  kind: VehicleKind,
  obstacles: readonly Obstacle[] = [],
  speedLimit = Infinity,
): VehicleMotionState {
  const spec = VEHICLE_SPECS[kind];
  const dt = Math.max(
    0,
    Math.min(0.1, Number.isFinite(deltaSeconds) ? deltaSeconds : 0),
  );
  const startX = Number.isFinite(x) ? x : 0;
  const startY = Number.isFinite(y) ? y : 0;
  let currentSpeed = Number.isFinite(speed) ? speed : 0;
  let currentHeading = normalizeAngle(Number.isFinite(heading) ? heading : 0);
  // The stick is a desired world movement vector, not raw throttle/steer.
  // Project it onto the chassis forward/right axes; reverse steering is
  // handled by the speed sign below.
  const rawX = clampAxis(input.moveX);
  const rawY = clampAxis(input.moveY);
  const rawMagnitude = Math.hypot(rawX, rawY);
  const stickMagnitude = Math.min(1, rawMagnitude);
  let throttle = 0;
  let steer = 0;
  if (rawMagnitude >= 0.05) {
    const dirX = rawX / rawMagnitude;
    const dirY = rawY / rawMagnitude;
    const forwardX = Math.cos(currentHeading);
    const forwardY = Math.sin(currentHeading);
    throttle = (dirX * forwardX + dirY * forwardY) * stickMagnitude;
    steer = (-dirX * forwardY + dirY * forwardX) * stickMagnitude;
  }
  let currentTurnRate = Number.isFinite(turnRate) ? turnRate : 0;

  if (input.block) throttle = 0;
  if (throttle > 0) {
    if (currentSpeed < 0) {
      currentSpeed = Math.min(
        0,
        currentSpeed + spec.brakeDecel * throttle * dt,
      );
    } else {
      currentSpeed = Math.min(
        spec.maxForwardSpeed,
        currentSpeed + spec.forwardAccel * throttle * dt,
      );
    }
  } else if (throttle < 0) {
    if (currentSpeed > 0) {
      currentSpeed = Math.max(
        0,
        currentSpeed + spec.brakeDecel * throttle * dt,
      );
    } else {
      currentSpeed = Math.max(
        -spec.maxReverseSpeed,
        currentSpeed + spec.reverseAccel * throttle * dt,
      );
    }
  } else {
    const decel = (input.block ? spec.brakeDecel * 1.4 : spec.coastDecel) * dt;
    if (currentSpeed > 0) {
      currentSpeed = Math.max(0, currentSpeed - decel);
    } else if (currentSpeed < 0) {
      currentSpeed = Math.min(0, currentSpeed + decel);
    }
  }
  currentSpeed = Math.max(
    -spec.maxReverseSpeed,
    Math.min(spec.maxForwardSpeed, currentSpeed),
  );

  currentSpeed = Math.max(-speedLimit, Math.min(speedLimit, currentSpeed));
  const speedRatio =
    spec.minTurnSpeed > 0
      ? Math.min(1, Math.abs(currentSpeed) / spec.minTurnSpeed)
      : 1;
  const steerFactor = input.block
    ? 1
    : spec.minSteerFactor + (1 - spec.minSteerFactor) * speedRatio;
  const directionSign = currentSpeed < 0 ? -1 : 1;
  const targetTurnRate = steer * spec.maxTurnRate * steerFactor * directionSign;
  const turnStep = spec.turnAccel * dt;
  if (currentTurnRate < targetTurnRate) {
    currentTurnRate = Math.min(targetTurnRate, currentTurnRate + turnStep);
  } else {
    currentTurnRate = Math.max(targetTurnRate, currentTurnRate - turnStep);
  }
  currentTurnRate = Math.max(
    -spec.maxTurnRate,
    Math.min(spec.maxTurnRate, currentTurnRate),
  );
  const clear = (px: number, py: number, a: number) => {
    const rx = spec.axleOffset * Math.cos(a),
      ry = spec.axleOffset * Math.sin(a);
    for (let i = -1; i <= 1; i++) {
      const x = px + i * rx,
        y = py + i * ry,
        r = spec.bodyRadius;
      if (
        Math.abs(x) + r > ARENA.width / 2 ||
        Math.abs(y) + r > ARENA.height / 2 ||
        collidesObstacles(x, y, r, obstacles)
      )
        return false;
    }
    return true;
  };
  const turned = normalizeAngle(currentHeading + currentTurnRate * dt);
  if (spec.flying || clear(startX, startY, turned)) currentHeading = turned;
  else currentTurnRate = 0;
  const dx = Math.cos(currentHeading) * currentSpeed * dt;
  const dy = Math.sin(currentHeading) * currentSpeed * dt;
  const resolved = spec.flying
    ? clampToArena(startX + dx, startY + dy, spec.bodyRadius)
    : { x: startX, y: startY };
  if (!spec.flying) {
    const steps = Math.max(
      1,
      Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / spec.bodyRadius),
    );
    for (let i = 0; i < steps; i++) {
      const nx = resolved.x + dx / steps,
        ny = resolved.y + dy / steps;
      if (clear(nx, resolved.y, currentHeading)) resolved.x = nx;
      if (clear(resolved.x, ny, currentHeading)) resolved.y = ny;
    }
  }
  const intended = Math.hypot(dx, dy);
  const actual = Math.hypot(resolved.x - startX, resolved.y - startY);
  if (intended > 1e-9 && actual < intended) {
    currentSpeed *= actual / intended;
  }

  return {
    x: resolved.x,
    y: resolved.y,
    heading: currentHeading,
    speed: currentSpeed,
    turnRate: currentTurnRate,
  };
}
