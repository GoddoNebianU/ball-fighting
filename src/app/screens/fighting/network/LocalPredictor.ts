/**
 * 本地玩家移动预测。
 * 服务器坐标是权威；预测只负责让本地操作即时跟手。
 * 每收到本地快照做一次软校正，误差过大或死亡时直接吸附。
 */

import { stepMovement } from "@shared/sim/movement";
import type { MoveInput, PlayerSnapshot } from "@shared/sim/types";

const SNAP_DISTANCE = 140;
const RECONCILE_FACTOR = 0.15;

export class LocalPredictor {
  private x = 0;
  private y = 0;
  private aim = 0;
  private ready = false;

  public reset(): void {
    this.x = 0;
    this.y = 0;
    this.aim = 0;
    this.ready = false;
  }

  public sync(snapshot: PlayerSnapshot): void {
    if (!this.ready || snapshot.isDead) {
      this.snapTo(snapshot);
      return;
    }

    const error = Math.hypot(snapshot.x - this.x, snapshot.y - this.y);
    if (error > SNAP_DISTANCE) {
      this.x = snapshot.x;
      this.y = snapshot.y;
      return;
    }

    this.x += (snapshot.x - this.x) * RECONCILE_FACTOR;
    this.y += (snapshot.y - this.y) * RECONCILE_FACTOR;
  }

  public step(input: MoveInput, dt: number): void {
    if (!this.ready) return;
    const next = stepMovement(this.x, this.y, input, dt, {
      blocking: input.block,
    });
    this.x = next.x;
    this.y = next.y;
    this.aim = input.aim;
  }

  public setAim(aim: number): void {
    this.aim = aim;
  }

  public isReady(): boolean {
    return this.ready;
  }

  public getPosition(): { x: number; y: number } {
    return { x: this.x, y: this.y };
  }

  public getAim(): number {
    return this.aim;
  }

  private snapTo(snapshot: PlayerSnapshot): void {
    this.x = snapshot.x;
    this.y = snapshot.y;
    this.aim = snapshot.aim;
    this.ready = true;
  }
}
