/**
 * Arena floor. Everything is drawn, no textures: layered bands, a quiet grid,
 * a slowly rotating centre emblem and spawn pads.
 */

import { Container, Graphics } from "pixi.js";
import { ARENA, SPAWN_POINTS } from "@shared/sim/config";
import type { Obstacle } from "@shared/sim/types";

import { mixColor } from "../../../ui/theme";
import { NETWORK_THEME } from "./NetworkTheme";

export class NetworkArena extends Container {
  private readonly ambient = new Container();
  private readonly centerGlow = new Graphics();
  private readonly obstacleLayer = new Container();
  private readonly obstacleShadow = new Graphics();
  private readonly obstacleBody = new Graphics();

  constructor() {
    super();

    this.obstacleLayer.addChild(this.obstacleShadow, this.obstacleBody);
    this.addChild(this.buildBase());
    this.addChild(this.buildGlow());
    this.addChild(this.buildGrid());
    this.addChild(this.buildEmblem());
    this.addChild(this.buildSpawnPads());
    this.addChild(this.obstacleLayer);
    this.addChild(this.buildBorder());

    this.ambient.addChild(this.buildOrbit());
    this.addChildAt(this.ambient, 4);
  }

  public update(now: number): void {
    this.ambient.rotation = now * 0.00004;
    this.centerGlow.alpha = 0.75 + Math.sin(now * 0.0008) * 0.12;
  }

  /** 重绘服务器广播的随机障碍物。 */
  public setObstacles(obstacles: readonly Obstacle[]): void {
    this.obstacleShadow.clear();
    this.obstacleBody.clear();

    for (const obstacle of obstacles) {
      const x = obstacle.x - obstacle.width / 2;
      const y = obstacle.y - obstacle.height / 2;
      const { width, height } = obstacle;
      const radius = Math.min(12, width / 2, height / 2);

      this.obstacleShadow
        .roundRect(x + 7, y + 9, width, height, radius)
        .fill({ color: 0x000000, alpha: 0.42 });
      this.obstacleBody
        .roundRect(x, y, width, height, radius)
        .fill({ color: NETWORK_THEME.colors.arenaBorder, alpha: 0.9 })
        .roundRect(x + 3, y + 3, width - 6, height - 6, Math.max(2, radius - 3))
        .fill({ color: 0x182c46, alpha: 0.96 })
        .moveTo(x + 8, y + 6)
        .lineTo(x + width - 8, y + 6)
        .stroke({
          width: 2,
          color: NETWORK_THEME.colors.accent,
          alpha: 0.2,
        })
        .moveTo(x + 8, y + height - 6)
        .lineTo(x + width - 8, y + height - 6)
        .stroke({
          width: 1,
          color: NETWORK_THEME.colors.arenaBorder,
          alpha: 0.8,
        });

      const bolts = [
        [x + 9, y + 9],
        [x + width - 9, y + 9],
        [x + 9, y + height - 9],
        [x + width - 9, y + height - 9],
      ];
      for (const [bx, by] of bolts) {
        this.obstacleBody
          .circle(bx, by, 2.2)
          .fill({ color: NETWORK_THEME.colors.accent, alpha: 0.28 });
      }
    }
  }

  private buildBase(): Graphics {
    const g = new Graphics();
    const halfW = ARENA.width / 2;
    const halfH = ARENA.height / 2;

    const bands = 24;
    for (let i = 0; i < bands; i += 1) {
      g.rect(
        -halfW,
        -halfH + (ARENA.height * i) / bands,
        ARENA.width,
        ARENA.height / bands + 1,
      ).fill({
        color: mixColor(
          NETWORK_THEME.colors.arenaBase,
          NETWORK_THEME.colors.arenaInner,
          i / (bands - 1),
        ),
      });
    }

    g.roundRect(
      -halfW + 18,
      -halfH + 18,
      ARENA.width - 36,
      ARENA.height - 36,
      18,
    ).fill({ color: NETWORK_THEME.colors.arenaCenter, alpha: 0.32 });

    return g;
  }

  private buildGlow(): Graphics {
    const g = this.centerGlow;
    for (let layer = 6; layer >= 1; layer -= 1) {
      g.circle(0, 0, (210 * layer) / 6).fill({
        color: NETWORK_THEME.colors.accent,
        alpha: 0.006,
      });
    }
    g.circle(0, 0, 210).stroke({
      width: 1,
      color: NETWORK_THEME.colors.accent,
      alpha: 0.06,
    });
    return g;
  }

  private buildGrid(): Graphics {
    const g = new Graphics();
    const halfW = ARENA.width / 2;
    const halfH = ARENA.height / 2;
    const step = 80;

    for (let x = -halfW + step; x < halfW; x += step) {
      const major = Math.round(x) % (step * 4) === 0;
      g.moveTo(x, -halfH)
        .lineTo(x, halfH)
        .stroke({
          width: 1,
          color: NETWORK_THEME.colors.arenaGrid,
          alpha: major ? 0.07 : 0.028,
        });
    }

    for (let y = -halfH + step; y < halfH; y += step) {
      const major = Math.round(y) % (step * 4) === 0;
      g.moveTo(-halfW, y)
        .lineTo(halfW, y)
        .stroke({
          width: 1,
          color: NETWORK_THEME.colors.arenaGrid,
          alpha: major ? 0.07 : 0.028,
        });
    }

    return g;
  }

  private buildEmblem(): Graphics {
    const g = new Graphics();

    g.circle(0, 0, 148).stroke({
      width: 2,
      color: NETWORK_THEME.colors.accent,
      alpha: 0.14,
    });
    g.circle(0, 0, 68).stroke({
      width: 1.5,
      color: NETWORK_THEME.colors.accent,
      alpha: 0.1,
    });
    g.circle(0, 0, 5).fill({
      color: NETWORK_THEME.colors.accent,
      alpha: 0.35,
    });

    for (let i = 0; i < 4; i += 1) {
      const angle = (Math.PI / 2) * i + Math.PI / 4;
      const inner = 156;
      const outer = 172;
      g.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner)
        .lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer)
        .stroke({
          width: 3,
          color: NETWORK_THEME.colors.accent,
          alpha: 0.12,
        });
    }

    return g;
  }

  private buildOrbit(): Graphics {
    const g = new Graphics();
    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI / 4) * i;
      const radius = 214;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      g.circle(x, y, i % 2 === 0 ? 2.2 : 1.4).fill({
        color: NETWORK_THEME.colors.accent,
        alpha: 0.16,
      });
    }
    g.circle(0, 0, 214).stroke({
      width: 1,
      color: NETWORK_THEME.colors.accent,
      alpha: 0.05,
    });
    return g;
  }

  private buildSpawnPads(): Graphics {
    const g = new Graphics();

    for (const point of SPAWN_POINTS) {
      g.circle(point.x, point.y, 30).fill({
        color: NETWORK_THEME.colors.accent,
        alpha: 0.025,
      });
      g.circle(point.x, point.y, 30).stroke({
        width: 1.5,
        color: NETWORK_THEME.colors.accent,
        alpha: 0.16,
      });
    }

    return g;
  }

  private buildBorder(): Graphics {
    const g = new Graphics();
    const halfW = ARENA.width / 2;
    const halfH = ARENA.height / 2;

    g.roundRect(
      -halfW + 3,
      -halfH + 3,
      ARENA.width - 6,
      ARENA.height - 6,
      12,
    ).stroke({
      width: 6,
      color: NETWORK_THEME.colors.arenaBorder,
      alpha: 0.9,
    });

    g.roundRect(
      -halfW + 10,
      -halfH + 10,
      ARENA.width - 20,
      ARENA.height - 20,
      8,
    ).stroke({
      width: 1,
      color: NETWORK_THEME.colors.accent,
      alpha: 0.18,
    });

    const corner = 54;
    const corners: Array<[number, number, number, number]> = [
      [-halfW + 12, -halfH + 12, 1, 1],
      [halfW - 12, -halfH + 12, -1, 1],
      [-halfW + 12, halfH - 12, 1, -1],
      [halfW - 12, halfH - 12, -1, -1],
    ];
    for (const [x, y, sx, sy] of corners) {
      g.moveTo(x, y + sy * corner)
        .lineTo(x, y)
        .lineTo(x + sx * corner, y)
        .stroke({
          width: 2,
          color: NETWORK_THEME.colors.accent,
          alpha: 0.4,
        });
    }

    return g;
  }
}
