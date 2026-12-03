/**
 * 网络对战的独立竞技场背景。
 * 使用共享 ARENA 尺寸（1280x720，世界中心为 0,0），不依赖单机 FightingStage。
 */

import { Container, Graphics } from "pixi.js";
import { ARENA, SPAWN_POINTS } from "@shared/sim/config";

import { NETWORK_THEME } from "./NetworkTheme";

export class NetworkArena extends Container {
  constructor() {
    super();

    this.addChild(this.buildBase());
    this.addChild(this.buildGrid());
    this.addChild(this.buildCenterMark());
    this.addChild(this.buildSpawnPads());
    this.addChild(this.buildBorder());
  }

  private buildBase(): Graphics {
    const g = new Graphics();
    const halfW = ARENA.width / 2;
    const halfH = ARENA.height / 2;

    g.rect(-halfW, -halfH, ARENA.width, ARENA.height).fill({
      color: NETWORK_THEME.colors.arenaBase,
    });

    // 内圈底色，做出轻微层次
    g.roundRect(
      -halfW + 18,
      -halfH + 18,
      ARENA.width - 36,
      ARENA.height - 36,
      18,
    ).fill({ color: NETWORK_THEME.colors.arenaInner, alpha: 0.72 });

    g.circle(0, 0, 190).fill({
      color: NETWORK_THEME.colors.arenaCenter,
      alpha: 0.72,
    });

    // 上下两条低透明装饰带
    g.rect(-halfW, -halfH, ARENA.width, 46).fill({
      color: NETWORK_THEME.colors.arenaAccent,
      alpha: 0.035,
    });
    g.rect(-halfW, halfH - 46, ARENA.width, 46).fill({
      color: NETWORK_THEME.colors.arenaAccent,
      alpha: 0.035,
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
          width: major ? 1.5 : 1,
          color: NETWORK_THEME.colors.arenaGrid,
          alpha: major ? 0.1 : 0.05,
        });
    }

    for (let y = -halfH + step; y < halfH; y += step) {
      const major = Math.round(y) % (step * 4) === 0;
      g.moveTo(-halfW, y)
        .lineTo(halfW, y)
        .stroke({
          width: major ? 1.5 : 1,
          color: NETWORK_THEME.colors.arenaGrid,
          alpha: major ? 0.1 : 0.05,
        });
    }

    return g;
  }

  private buildCenterMark(): Graphics {
    const g = new Graphics();

    g.circle(0, 0, 152).stroke({
      width: 2,
      color: NETWORK_THEME.colors.arenaAccent,
      alpha: 0.25,
    });
    g.circle(0, 0, 64).stroke({
      width: 2,
      color: NETWORK_THEME.colors.arenaAccent,
      alpha: 0.18,
    });

    // 四角方向指示
    for (let i = 0; i < 4; i += 1) {
      const angle = (Math.PI / 2) * i + Math.PI / 4;
      const x = Math.cos(angle) * 196;
      const y = Math.sin(angle) * 196;
      g.moveTo(x * 0.92, y * 0.92)
        .lineTo(x, y)
        .stroke({
          width: 3,
          color: NETWORK_THEME.colors.arenaAccent,
          alpha: 0.14,
        });
    }

    return g;
  }

  private buildSpawnPads(): Graphics {
    const g = new Graphics();

    for (const point of SPAWN_POINTS) {
      g.circle(point.x, point.y, 30).fill({
        color: NETWORK_THEME.colors.arenaAccent,
        alpha: 0.035,
      });
      g.circle(point.x, point.y, 30).stroke({
        width: 1.5,
        color: NETWORK_THEME.colors.arenaAccent,
        alpha: 0.14,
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
      alpha: 0.95,
    });

    g.roundRect(
      -halfW + 10,
      -halfH + 10,
      ARENA.width - 20,
      ARENA.height - 20,
      8,
    ).stroke({
      width: 1,
      color: NETWORK_THEME.colors.arenaAccent,
      alpha: 0.28,
    });

    // 边框四角高亮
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
          width: 3,
          color: NETWORK_THEME.colors.arenaAccent,
          alpha: 0.55,
        });
    }

    return g;
  }
}
