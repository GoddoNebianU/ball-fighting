/**
 * Snapshot health pack: a printed first-aid slip. Existence is server-driven.
 */

import { Container, Graphics } from "pixi.js";
import { ARENA } from "@shared/sim/config";
import type { PackSnapshot } from "@shared/sim/types";

import { INK, PAPER, RED_DEEP } from "../../../ui/theme";

export class HealthPackView extends Container {
  public readonly packId: string;

  private readonly shadow = new Graphics();
  private readonly timer = new Graphics();
  private readonly cross = new Graphics();
  private readonly expiresAt: number;

  constructor(snapshot: PackSnapshot) {
    super();

    this.packId = snapshot.id;
    this.expiresAt = snapshot.expiresAt;
    this.x = snapshot.x;
    this.y = snapshot.y;

    this.addChild(this.shadow, this.timer, this.cross);
    this.draw();
  }

  public update(now: number, estimatedServerTime = 0): void {
    const remaining = Math.max(0, this.expiresAt - estimatedServerTime);
    const urgent = remaining < 4000;
    this.cross.alpha = urgent && Math.sin(now * 0.012) < 0 ? 0.45 : 1;

    this.timer.clear();
    if (urgent && remaining > 0) {
      const progress = Math.min(1, remaining / ARENA.healthPackLifetimeMs);
      this.timer
        .rect(-16, 18, 32 * progress, 3)
        .fill({ color: RED_DEEP, alpha: 1 });
    }
  }

  private draw(): void {
    const radius = ARENA.healthPackRadius;
    const size = radius * 2;

    this.shadow
      .clear()
      .roundRect(-radius + 4, -radius + 5, size, size, 3)
      .fill({ color: INK, alpha: 0.28 });

    this.cross.clear();
    this.cross
      .roundRect(-radius, -radius, size, size, 3)
      .fill({ color: PAPER, alpha: 1 })
      .stroke({ width: 2.5, color: INK, alpha: 1 });

    this.cross
      .rect(-4, -13, 8, 26)
      .fill({ color: RED_DEEP, alpha: 1 })
      .rect(-13, -4, 26, 8)
      .fill({ color: RED_DEEP, alpha: 1 });

    this.cross
      .rect(-2, -10, 4, 20)
      .fill({ color: PAPER, alpha: 0.28 })
      .rect(-10, -2, 20, 4)
      .fill({ color: PAPER, alpha: 0.28 });
  }
}
