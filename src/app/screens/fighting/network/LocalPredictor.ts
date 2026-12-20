/**
 * 本地玩家移动预测。
 * 服务器坐标是权威；预测只负责让本地操作即时跟手。
 *
 * 收到快照后按 lastProcessedSeq 回放尚未确认的输入，而不是把位置缓慢拉回
 * 服务器坐标，后者在高延迟下会持续产生“橡皮筋”拖拽感。
 */

import { stepMovement, type MovementOptions } from "@shared/sim/movement";
import type {
  MoveInput,
  Obstacle,
  PlayerSnapshot,
  VehicleKind,
  VehicleSeat,
} from "@shared/sim/types";
import { VEHICLE_SPECS } from "@shared/sim/vehicles";

const SNAP_DISTANCE = 140;
const MAX_HISTORY = 180;
const CORRECTION_RATE = 18;
const MAX_OFFSET = 0.05;

interface PredictionStep {
  seq: number;
  input: MoveInput;
  dt: number;
}

export class LocalPredictor {
  private x = 0;
  private y = 0;
  private offsetX = 0;
  private offsetY = 0;
  private aim = 0;
  private ready = false;
  private vehicleKind: VehicleKind | null = null;
  private vehicleSeat: VehicleSeat | null = null;
  private obstacles: readonly Obstacle[] = [];
  private history: PredictionStep[] = [];

  public setObstacles(obstacles: readonly Obstacle[]): void {
    this.obstacles = obstacles;
  }

  public reset(): void {
    this.x = 0;
    this.y = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    this.aim = 0;
    this.ready = false;
    this.vehicleKind = null;
    this.vehicleSeat = null;
    this.history.length = 0;
  }

  public sync(snapshot: PlayerSnapshot): void {
    const vehicleChanged =
      this.vehicleKind !== snapshot.vehicleKind ||
      this.vehicleSeat !== snapshot.vehicleSeat;
    this.vehicleKind = snapshot.vehicleKind;
    this.vehicleSeat = snapshot.vehicleSeat;
    if (!this.ready || snapshot.isDead || vehicleChanged) {
      this.snapTo(snapshot);
      this.history.length = 0;
      return;
    }

    const renderedX = this.x + this.offsetX;
    const renderedY = this.y + this.offsetY;

    // 回到服务器确认的位置，然后重放服务器尚未处理的输入。
    this.x = snapshot.x;
    this.y = snapshot.y;
    const ackSeq = snapshot.lastProcessedSeq;
    let keepFrom = this.history.length;
    for (let i = 0; i < this.history.length; i += 1) {
      const step = this.history[i];
      if (step.seq <= ackSeq) {
        keepFrom = i + 1;
        continue;
      }
      if (this.vehicleSeat === "passenger") continue;
      const next = stepMovement(
        this.x,
        this.y,
        step.input,
        step.dt,
        this.movementOptions(step.input),
      );
      this.x = next.x;
      this.y = next.y;
    }
    if (keepFrom > 0) this.history.splice(0, keepFrom);

    const correctionX = renderedX - this.x;
    const correctionY = renderedY - this.y;
    if (Math.hypot(correctionX, correctionY) > SNAP_DISTANCE) {
      this.offsetX = 0;
      this.offsetY = 0;
    } else {
      this.offsetX = correctionX;
      this.offsetY = correctionY;
    }
  }

  /** 每帧衰减校正偏移，让服务器纠错平滑收敛而不是瞬移。 */
  public decay(dt: number): void {
    if (this.offsetX === 0 && this.offsetY === 0) return;
    const factor = Math.exp(-CORRECTION_RATE * Math.max(0, dt));
    this.offsetX *= factor;
    this.offsetY *= factor;
    if (Math.hypot(this.offsetX, this.offsetY) <= MAX_OFFSET) {
      this.offsetX = 0;
      this.offsetY = 0;
    }
  }

  public step(input: MoveInput, dt: number, seq: number): void {
    if (!this.ready || this.vehicleSeat === "passenger") return;
    const next = stepMovement(
      this.x,
      this.y,
      input,
      dt,
      this.movementOptions(input),
    );
    this.x = next.x;
    this.y = next.y;
    this.aim = input.aim;
    this.history.push({ seq, input: { ...input }, dt });
    if (this.history.length > MAX_HISTORY) {
      this.history.splice(0, this.history.length - MAX_HISTORY);
    }
  }

  private movementOptions(input: MoveInput): MovementOptions {
    const driverKind = this.vehicleSeat === "driver" ? this.vehicleKind : null;
    const flying = driverKind ? VEHICLE_SPECS[driverKind].flying : false;
    return {
      blocking: input.block,
      vehicleKind: driverKind,
      obstacles: flying ? [] : this.obstacles,
    };
  }

  public setAim(aim: number): void {
    this.aim = aim;
  }

  public isReady(): boolean {
    return this.ready;
  }

  public getPosition(): { x: number; y: number } {
    return { x: this.x + this.offsetX, y: this.y + this.offsetY };
  }

  public getAim(): number {
    return this.aim;
  }

  private snapTo(snapshot: PlayerSnapshot): void {
    this.x = snapshot.x;
    this.y = snapshot.y;
    this.offsetX = 0;
    this.offsetY = 0;
    this.aim = snapshot.aim;
    this.ready = true;
  }
}
