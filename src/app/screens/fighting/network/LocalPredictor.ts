/**
 * 本地玩家移动预测。
 * 服务器坐标是权威；预测只负责让本地操作即时跟手。
 *
 * 收到快照后按 lastProcessedSeq 回放尚未确认的输入，而不是把位置缓慢拉回
 * 服务器坐标，后者在高延迟下会持续产生“橡皮筋”拖拽感。
 */

import { stepMovement, stepVehicleMotion } from "@shared/sim/movement";
import type {
  GameSnapshot,
  HouseDef,
  MoveInput,
  Obstacle,
  PlayerSnapshot,
  VehicleKind,
  VehicleSeat,
  VehicleSnapshot,
} from "@shared/sim/types";

import { surfaceAt, type Fields } from "@shared/sim/fields";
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
  private heading = 0;
  private speed = 0;
  private turnRate = 0;
  private ready = false;
  private speedLimit = Infinity;
  private vehicleKind: VehicleKind | null = null;
  private vehicleSeat: VehicleSeat | null = null;
  private houses: readonly HouseDef[] = [];
  private obstacles: readonly Obstacle[] = [];
  private roofCenter?: { x: number; y: number };
  private climbing = false;
  private clampRoof() {
    const h = this.roofCenter;
    if (!h) return;
    this.x = Math.max(h.x - 99, Math.min(h.x + 99, this.x));
    this.y = Math.max(h.y - 59, Math.min(h.y + 59, this.y));
  }
  private history: PredictionStep[] = [];

  public setObstacles(
    obstacles: readonly Obstacle[],
    houses: typeof this.houses = [],
  ): void {
    this.houses = houses;
    this.obstacles = obstacles;
  }

  private fields: Fields = [];
  private previous?: { x: number; y: number; time: number };
  private time = 0;
  private velocity = { x: 0, y: 0 };
  public reset(): void {
    this.previous = undefined;
    this.fields = [];
    this.velocity = { x: 0, y: 0 };
    this.x = 0;
    this.y = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    this.aim = 0;
    this.heading = 0;
    this.speed = 0;
    this.turnRate = 0;
    this.ready = false;
    this.vehicleKind = null;
    this.vehicleSeat = null;
    this.history.length = 0;
  }

  public sync(
    snapshot: PlayerSnapshot,
    vehicle: VehicleSnapshot | null = null,
    world?: GameSnapshot,
  ): void {
    this.time = world?.serverTime ?? 0;
    this.fields = snapshot.z > 0 ? [] : (world?.strikes ?? []);
    const prev = this.previous;
    if (prev && this.time > prev.time) {
      const scale = 1000 / (this.time - prev.time);
      this.velocity = {
        x: (snapshot.x - prev.x) * scale,
        y: (snapshot.y - prev.y) * scale,
      };
    } else if (!prev) this.velocity = { x: 0, y: 0 };
    this.previous =
      snapshot.isDead || snapshot.vehicleKind
        ? undefined
        : { x: snapshot.x, y: snapshot.y, time: this.time };
    this.roofCenter =
      snapshot.z > 0 && !snapshot.vehicleKind
        ? this.houses.find(
            (h) =>
              Math.abs(snapshot.z - h.roofHeight) < 0.1 &&
              Math.abs(h.x - snapshot.x) < h.width / 2 &&
              Math.abs(h.y - snapshot.y) < h.height / 2,
          )
        : undefined;
    this.climbing = snapshot.z > 0 && !snapshot.vehicleKind && !this.roofCenter;
    const vehicleChanged =
      this.vehicleKind !== snapshot.vehicleKind ||
      this.vehicleSeat !== snapshot.vehicleSeat;
    this.speedLimit = vehicle?.equipment?.speedLimit ?? Infinity;
    this.vehicleKind = snapshot.vehicleKind;
    this.vehicleSeat = snapshot.vehicleSeat;
    const driving = this.vehicleSeat === "driver" && this.vehicleKind !== null;
    if (this.climbing || !this.ready || snapshot.isDead || vehicleChanged) {
      this.snapTo(snapshot, vehicle);
      this.history.length = 0;
      return;
    }

    const renderedX = this.x + this.offsetX;
    const renderedY = this.y + this.offsetY;

    // 回到服务器确认的位置，然后重放服务器尚未处理的输入。
    this.x = snapshot.x;
    this.y = snapshot.y;
    this.aim = snapshot.aim;
    if (driving) {
      if (vehicle) {
        this.heading = vehicle.aim;
        this.speed = vehicle.speed;
        this.turnRate = vehicle.turnRate;
      }
    } else if (this.vehicleSeat === "passenger") {
      if (vehicle) this.heading = vehicle.aim;
    } else {
      this.heading = snapshot.aim;
    }
    const ackSeq = snapshot.lastProcessedSeq;
    let keepFrom = 0;
    for (let i = 0; i < this.history.length; i += 1) {
      const step = this.history[i];
      if (step.seq <= ackSeq) {
        keepFrom = i + 1;
        continue;
      }
      this.advance(step.input, step.dt);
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
    if (!this.ready) return;
    if (this.climbing) return;
    this.advance(input, dt);
    this.history.push({ seq, input: { ...input }, dt });
    if (this.history.length > MAX_HISTORY) {
      this.history.splice(0, this.history.length - MAX_HISTORY);
    }
  }

  private advance(input: MoveInput, dt: number) {
    this.aim = input.aim;
    this.time += dt * 1000;
    if (this.vehicleSeat === "driver" && this.vehicleKind !== null) {
      const next = stepVehicleMotion(
        this.x,
        this.y,
        this.heading,
        this.speed,
        this.turnRate,
        input,
        dt,
        this.vehicleKind,
        this.obstacles,
        this.speedLimit,
      );
      this.x = next.x;
      this.y = next.y;
      this.heading = next.heading;
      this.speed = next.speed;
      this.turnRate = next.turnRate;
    } else if (this.vehicleSeat !== "passenger") {
      const next = stepMovement(this.x, this.y, input, dt, {
        blocking: input.block,
        obstacles: this.obstacles,
        surface: surfaceAt(this.fields, this.x, this.y, this.time),
        velocity: this.velocity,
      });
      if (dt > 0)
        this.velocity = {
          x: (next.x - this.x) / dt,
          y: (next.y - this.y) / dt,
        };
      this.x = next.x;
      this.y = next.y;
      this.clampRoof();
      this.heading = input.aim;
    }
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

  /** 载具底盘朝向；步行时等于玩家朝向。 */
  public getHeading(): number {
    return this.heading;
  }

  private snapTo(
    snapshot: PlayerSnapshot,
    vehicle: VehicleSnapshot | null,
  ): void {
    this.x = snapshot.x;
    this.y = snapshot.y;
    this.offsetX = 0;
    this.offsetY = 0;
    this.aim = snapshot.aim;
    const driving = this.vehicleSeat === "driver" && this.vehicleKind !== null;
    if (driving) {
      this.heading = vehicle?.aim ?? 0;
      this.speed = vehicle?.speed ?? 0;
      this.turnRate = vehicle?.turnRate ?? 0;
    } else if (this.vehicleSeat === "passenger" && vehicle) {
      this.heading = vehicle.aim;
      this.speed = vehicle.speed;
      this.turnRate = vehicle.turnRate;
    } else {
      this.heading = snapshot.aim;
      this.speed = 0;
      this.turnRate = 0;
    }
    this.ready = true;
  }
}
