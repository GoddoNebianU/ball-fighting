/**
 * Snapshot bullets: dead-reckoned from snapshot velocity, smoothed on screen.
 * Ink shapes on a paper court, never glow.
 */

import { Container, Graphics } from "pixi.js";
import type { BulletSnapshot } from "@shared/sim/types";
import { getWeapon } from "@shared/sim/weapons";

import { INK, PAPER, RED, YELLOW } from "../../../ui/theme";
import { bulletColor } from "./NetworkTheme";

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
    const color = bulletColor(this.weaponIndex);
    const g = this.gfx;
    g.clear();

    if (this.weaponIndex === 7) {
      g.roundRect(-14, -5, 26, 10, 4)
        .fill(0x4b5a4a)
        .stroke({ color: INK, width: 2 });
      g.rect(-5, -5, 4, 10).fill(0xff5a33);
      g.circle(-17, 0, 4).fill(0xffd08a);
      g.rect(12, -2, 6, 4).fill(YELLOW);
    } else if (this.weaponIndex === 6) {
      g.roundRect(-10, -6, 19, 12, 5)
        .fill(0x5c694d)
        .stroke({ color: INK, width: 2 });
      g.rect(-5, -6, 4, 12).fill(YELLOW);
      g.circle(-14, 0, 3).fill(0xff9350);
    } else if (this.weaponIndex === 4) {
      g.rect(-34, -1.5, 46, 3).fill({ color, alpha: 0.55 });
      g.rect(-26, -1, 34, 2).fill({ color });
      g.rect(-14, -0.5, 20, 1).fill({ color: PAPER, alpha: 0.9 });
      g.circle(20, 0, 4).fill({ color: RED });
      g.circle(20, 0, 4).stroke({ width: 1.5, color: INK });
    } else if (this.weaponIndex === 3) {
      g.rect(-12, -2, 22, 4).fill({ color, alpha: 0.5 });
      g.roundRect(-6, -2.5, 14, 5, 1).fill({ color });
      g.circle(8, 0, 2.4).fill({ color: YELLOW });
    } else if (this.weaponIndex === 2) {
      g.rect(-10, -1.5, 14, 3).fill({ color, alpha: 0.4 });
      g.circle(0, 0, 5).fill({ color });
      g.circle(0, 0, 5).stroke({ width: 1.5, color: PAPER, alpha: 0.55 });
      g.circle(1, 0, 1.8).fill({ color: PAPER });
    } else {
      g.circle(0, 0, 5.5).fill({ color });
      g.circle(0, 0, 2.2).fill({ color: PAPER });
    }

    // A hard one-pixel ink keyline keeps every projectile readable on both
    // the pale court and a dark obstacle.
    if (def.kind === "projectile" && this.weaponIndex !== 4) {
      g.circle(0, 0, 1).fill({ color: INK });
    }
  }
}
