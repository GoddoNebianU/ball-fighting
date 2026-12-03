/**
 * 快照血包：绿色十字 + 脉动光环。存在性完全由快照决定。
 */

import { Container, Graphics } from "pixi.js";
import { ARENA } from "@shared/sim/config";
import type { PackSnapshot } from "@shared/sim/types";

import { NETWORK_THEME } from "./NetworkTheme";

export class HealthPackView extends Container {
  public readonly packId: string;

  private readonly glow = new Graphics();
  private readonly cross = new Graphics();
  private readonly phase: number;

  constructor(snapshot: PackSnapshot) {
    super();

    this.packId = snapshot.id;
    this.phase = Math.random() * Math.PI * 2;
    this.x = snapshot.x;
    this.y = snapshot.y;

    this.addChild(this.glow, this.cross);
    this.draw();
  }

  public update(now: number): void {
    const pulse = 1 + Math.sin(now * 0.005 + this.phase) * 0.09;
    this.glow.scale.set(pulse);
    this.glow.rotation = now * 0.0008;
    this.cross.scale.set(1 + Math.sin(now * 0.005 + this.phase) * 0.04);
  }

  private draw(): void {
    const radius = ARENA.healthPackRadius;

    this.glow.clear();
    this.glow.circle(0, 0, radius + 10).fill({
      color: NETWORK_THEME.colors.success,
      alpha: 0.08,
    });
    this.glow.circle(0, 0, radius + 5).stroke({
      width: 1.5,
      color: NETWORK_THEME.colors.success,
      alpha: 0.32,
    });

    this.cross.clear();
    this.cross.circle(0, 0, radius).fill({
      color: NETWORK_THEME.colors.arenaBase,
      alpha: 0.88,
    });
    this.cross.circle(0, 0, radius).stroke({
      width: 2,
      color: NETWORK_THEME.colors.success,
      alpha: 0.85,
    });
    this.cross.roundRect(-4, -12, 8, 24, 2).fill({
      color: NETWORK_THEME.colors.success,
    });
    this.cross.roundRect(-12, -4, 24, 8, 2).fill({
      color: NETWORK_THEME.colors.success,
    });
    this.cross.roundRect(-2.5, -9, 5, 18, 1).fill({
      color: NETWORK_THEME.colors.white,
      alpha: 0.35,
    });
  }
}
