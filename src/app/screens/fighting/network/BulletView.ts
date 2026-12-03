/**
 * 快照子弹：按快照速度做航位推算，再用时间常数平滑渲染位置。
 */

import { Container, Graphics } from "pixi.js";
import type { BulletSnapshot } from "@shared/sim/types";
import { getWeapon } from "@shared/sim/weapons";

import { NETWORK_THEME } from "./NetworkTheme";

const BULLET_LERP_K = 25;

export class BulletView extends Container {
  public readonly bulletId: string;

  private readonly gfx = new Graphics();
  private snapshotX = 0;
  private snapshotY = 0;
  private velocityX = 0;
  private velocityY = 0;
  private receiptTime = 0;
  private weaponIndex = -1;
  private spawned = false;

  constructor(snapshot: BulletSnapshot, receiptTime: number) {
    super();
    this.bulletId = snapshot.id;
    this.addChild(this.gfx);
    this.sync(snapshot, receiptTime);
  }

  public sync(snapshot: BulletSnapshot, receiptTime: number): void {
    this.snapshotX = snapshot.x;
    this.snapshotY = snapshot.y;
    this.velocityX = snapshot.vx;
    this.velocityY = snapshot.vy;
    this.receiptTime = receiptTime;

    if (this.weaponIndex !== snapshot.weaponIndex) {
      this.weaponIndex = snapshot.weaponIndex;
      this.draw();
    }

    if (!this.spawned) {
      this.spawned = true;
      this.x = snapshot.x;
      this.y = snapshot.y;
      this.rotation = Math.atan2(snapshot.vy, snapshot.vx);
    }
  }

  public update(now: number, dt: number): void {
    const age = Math.max(0, (now - this.receiptTime) / 1000);
    const targetX = this.snapshotX + this.velocityX * age;
    const targetY = this.snapshotY + this.velocityY * age;
    const t = 1 - Math.exp(-BULLET_LERP_K * dt);

    this.x += (targetX - this.x) * t;
    this.y += (targetY - this.y) * t;
    this.rotation = Math.atan2(this.velocityY, this.velocityX);
  }

  private draw(): void {
    const def = getWeapon(this.weaponIndex);
    const color = def.projectileColor;
    const g = this.gfx;
    g.clear();

    if (this.weaponIndex === 4) {
      g.roundRect(-26, -3, 52, 6, 3).fill({ color, alpha: 0.22 });
      g.roundRect(-22, -1.5, 44, 3, 1.5).fill({ color, alpha: 0.95 });
      g.roundRect(-14, -0.5, 26, 1, 0.5).fill({
        color: NETWORK_THEME.colors.white,
        alpha: 0.9,
      });
      g.circle(18, 0, 4).fill({ color: NETWORK_THEME.colors.white });
    } else if (this.weaponIndex === 3) {
      g.circle(0, 0, 8).fill({ color, alpha: 0.2 });
      g.roundRect(-8, -2.5, 17, 5, 2.5).fill({ color });
      g.circle(7, 0, 2.6).fill({ color: NETWORK_THEME.colors.white });
    } else if (this.weaponIndex === 2) {
      g.circle(0, 0, 9).fill({ color, alpha: 0.16 });
      g.circle(0, 0, 5).fill({ color });
      g.circle(1, 0, 2.2).fill({ color: NETWORK_THEME.colors.white });
    } else {
      g.circle(0, 0, 9).fill({ color, alpha: 0.18 });
      g.circle(0, 0, 5.5).fill({ color });
      g.circle(0, 0, 2.4).fill({ color: NETWORK_THEME.colors.white });
    }
  }
}
