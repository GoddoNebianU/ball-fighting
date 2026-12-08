/**
 * Arena floor: a printed paper court. Ink slab obstacles, vermilion court
 * lines, no grid, no glow. Everything is drawn; nothing rotates forever.
 */

import { Container, Graphics } from "pixi.js";
import { ARENA, SPAWN_POINTS } from "@shared/sim/config";
import type { Obstacle } from "@shared/sim/types";

import { INK, INK_SOFT, PAPER, PAPER_DIM, RED } from "../../../ui/theme";

export class NetworkArena extends Container {
  private readonly obstacleLayer = new Container();
  private readonly obstacleShadow = new Graphics();
  private readonly obstacleBody = new Graphics();

  constructor() {
    super();

    this.obstacleLayer.addChild(this.obstacleShadow, this.obstacleBody);
    this.addChild(this.buildBase());
    this.addChild(this.buildEmblem());
    this.addChild(this.buildSpawnPads());
    this.addChild(this.obstacleLayer);
    this.addChild(this.buildBorder());
  }

  /** Kept for the game loop; the court itself is static. */
  public update(_now: number): void {}

  /** 重绘服务器广播的随机障碍物。 */
  public setObstacles(obstacles: readonly Obstacle[]): void {
    this.obstacleShadow.clear();
    this.obstacleBody.clear();

    for (const obstacle of obstacles) {
      const x = obstacle.x - obstacle.width / 2;
      const y = obstacle.y - obstacle.height / 2;
      const { width, height } = obstacle;
      const radius = Math.min(3, width / 2, height / 2);

      this.obstacleShadow
        .roundRect(x + 7, y + 8, width, height, radius)
        .fill({ color: INK, alpha: 0.26 });

      this.obstacleBody
        .roundRect(x, y, width, height, radius)
        .fill({ color: INK_SOFT })
        .stroke({ width: 2, color: INK, alpha: 1 });

      // A single paper highlight along the top edge gives the slab thickness
      // without turning it into a metal plate.
      this.obstacleBody
        .moveTo(x + 8, y + 4)
        .lineTo(x + width - 8, y + 4)
        .stroke({ width: 2, color: PAPER, alpha: 0.18 });
      this.obstacleBody
        .roundRect(x + 6, y + 9, width - 12, height - 15, 1)
        .stroke({ width: 1, color: PAPER, alpha: 0.07 });

      if (width >= 90 && height >= 70) {
        const notch = Math.min(18, width * 0.16, height * 0.16);
        this.obstacleBody
          .moveTo(x + width - 10, y + 10)
          .lineTo(x + width - 10 - notch, y + 10)
          .stroke({ width: 3, color: RED, alpha: 0.85 });
      }
    }
  }

  private buildBase(): Graphics {
    const g = new Graphics();
    const halfW = ARENA.width / 2;
    const halfH = ARENA.height / 2;

    g.rect(-halfW, -halfH, ARENA.width, ARENA.height).fill({ color: PAPER });
    g.rect(-halfW + 26, -halfH + 26, ARENA.width - 52, ARENA.height - 52).fill({
      color: PAPER_DIM,
      alpha: 0.22,
    });

    return g;
  }

  private buildEmblem(): Graphics {
    const g = new Graphics();
    const halfW = ARENA.width / 2;

    g.moveTo(-halfW + 40, 0)
      .lineTo(halfW - 40, 0)
      .stroke({ width: 2, color: INK, alpha: 0.14 });

    g.circle(0, 0, 190).stroke({ width: 4, color: RED, alpha: 0.85 });
    g.circle(0, 0, 172).stroke({ width: 1.5, color: INK, alpha: 0.2 });
    g.circle(0, 0, 64).stroke({ width: 2, color: INK, alpha: 0.16 });
    g.circle(0, 0, 7).fill({ color: RED, alpha: 1 });

    // Court-side hash marks, like a hand-set print registration.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        const y = -60 + i * 60;
        g.rect(side * (halfW - 64), y - 2, 26, 4).fill({
          color: INK,
          alpha: 0.2,
        });
      }
    }

    return g;
  }

  private buildSpawnPads(): Graphics {
    const g = new Graphics();
    const seg = 14;
    const gap = Math.PI / 18;

    for (const point of SPAWN_POINTS) {
      for (let i = 0; i < seg; i += 1) {
        const start = (Math.PI * 2 * i) / seg;
        g.moveTo(point.x + Math.cos(start) * 32, point.y + Math.sin(start) * 32)
          .arc(point.x, point.y, 32, start, start + (Math.PI * 2) / seg - gap)
          .stroke({
            width: 2,
            color: INK,
            alpha: 0.26,
          });
      }
      g.circle(point.x, point.y, 4).fill({ color: INK, alpha: 0.22 });
    }

    return g;
  }

  private buildBorder(): Graphics {
    const g = new Graphics();
    const halfW = ARENA.width / 2;
    const halfH = ARENA.height / 2;

    g.rect(-halfW, -halfH, ARENA.width, 9).fill({ color: INK });
    g.rect(-halfW, halfH - 9, ARENA.width, 9).fill({ color: INK });
    g.rect(-halfW, -halfH, 9, ARENA.height).fill({ color: INK });
    g.rect(halfW - 9, -halfH, 9, ARENA.height).fill({ color: INK });

    g.rect(
      -halfW + 20,
      -halfH + 20,
      ARENA.width - 40,
      ARENA.height - 40,
    ).stroke({ width: 2, color: RED, alpha: 0.5 });

    const corner = 58;
    const corners: Array<[number, number, number, number]> = [
      [-halfW + 22, -halfH + 22, 1, 1],
      [halfW - 22, -halfH + 22, -1, 1],
      [-halfW + 22, halfH - 22, 1, -1],
      [halfW - 22, halfH - 22, -1, -1],
    ];
    for (const [x, y, sx, sy] of corners) {
      g.moveTo(x + sx * corner, y)
        .lineTo(x, y)
        .lineTo(x, y + sy * corner)
        .stroke({ width: 3, color: RED, alpha: 0.9 });
    }

    return g;
  }
}
