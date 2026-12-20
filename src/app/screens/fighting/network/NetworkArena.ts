import { Container, Graphics } from "pixi.js";
import type { GameMap, HouseDef, Obstacle } from "@shared/sim/types";
import { IslandMinimap } from "./IslandMinimap";

const shadow = { color: 0x163c42, alpha: 0.22 };
const edge = { color: 0x364c4a, width: 3, join: "round" as const };
const snow = 0xf3fbff;

export class NetworkArena extends Container {
  readonly minimap = new IslandMinimap();
  private readonly terrain = new Graphics();
  private readonly scenery = new Graphics();

  constructor() {
    super();
    this.eventMode = "none";
    this.addChild(this.terrain, this.scenery);
  }

  public update(_now: number): void {}

  public setMap(map: GameMap): void {
    this.minimap.setMap(map);
    this.terrain.clear();
    this.scenery.clear();
    const winter = map.season === "winter";
    this.drawLand(map, winter);
    for (const house of map.houses ?? []) this.houseFloor(house, winter);
    for (const o of map.obstacles) {
      switch (o.kind) {
        case "sea":
          break;
        case "wall":
          this.wall(o, winter);
          break;
        case "pine":
          this.tree(o, winter);
          break;
        default:
          this.mountain(o, winter);
      }
    }
  }

  private drawLand(map: GameMap, winter: boolean): void {
    const g = this.terrain;
    const w = map.width / 2,
      h = map.height / 2;
    g.rect(-w * 3, -h * 3, w * 6, h * 6).fill(winter ? 0x6597ae : 0x489fa9);
    // Reconstruct the beach from the exact blocked rows. Connecting
    // successive steps with a round stroke softens the surf.
    const points: number[] = [];
    for (const [sx, sy] of [
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ]) {
      const corner = map.obstacles
        .filter((o) => o.kind === "sea" && o.x * sx > 0 && o.y * sy > 0)
        .sort((a, b) => Math.abs(b.y) - Math.abs(a.y));
      const path: number[][] = [];
      for (const o of corner) {
        const x = o.x - (sx * o.width) / 2;
        path.push(
          [x, o.y + (sy * o.height) / 2],
          [x, o.y - (sy * o.height) / 2],
        );
      }
      const last = corner.at(-1);
      path.push([sx * w, last ? last.y - (sy * last.height) / 2 : sy * h]);
      if (sx === sy) path.reverse();
      points.push(...path.flat());
    }
    g.poly(points).stroke({
      color: winter ? 0x82b8c9 : 0x66c4be,
      width: 115,
      join: "round",
    });
    g.poly(points).stroke({ color: 0xeafaf4, width: 20, join: "round" });
    g.poly(points)
      .fill(winter ? 0xd6e6ec : 0xb0cc8b)
      .stroke({
        color: winter ? 0xb4d2e1 : 0xead6a0,
        width: 48,
        alignment: 1,
        join: "round",
      });
    // Fixed survey trails lead from both coasts to the market.
    const trails = winter
      ? [
          [-1790, 0, 1790, 0],
          [
            -1290, 0, -1290, -625, -470, -625, -400, -840, -320, -870, 70, -870,
            70, -195, 0, 0,
          ],
          [0, 0, -25, 230, 30, 830, 510, 845, 790, 665, 1325, 535, 1325, 0],
        ]
      : [
          [-1800, 0, -1020, -35, -350, 15, 0, 0, 860, -16, 1780, 0],
          [
            -1170, 0, -1170, -500, -830, -600, -400, -840, -240, -840, -220,
            -545, -55, -400, -40, 0,
          ],
          [0, 0, 5, 425, 335, 750, 620, 700, 1160, 560, 1430, 360, 1480, 0],
        ];
    for (const p of trails) {
      g.poly(p, false).stroke({
        width: 84,
        color: winter ? 0xbad4df : 0xe3d39f,
        join: "round",
        cap: "round",
        alpha: 0.8,
      });
    }
    // Deterministic tufts, flowers and drifts are cosmetic only.
    for (let i = 0; i < 420; i++) {
      const x = ((i * 983) % 3520) - 1760,
        y = ((i * 613) % 2160) - 1080;
      if (Math.abs(x) + Math.abs(y) > 2360) continue;
      if (i % 4 === 0) {
        g.ellipse(x, y, 32 + (i % 37), 12 + (i % 17)).fill({
          color: winter ? 0xffffff : 0x669f5a,
          alpha: 0.12,
        });
      }
      g.moveTo(x - 8, y - 4)
        .lineTo(x - 2, y + 2)
        .lineTo(x, y - 8)
        .moveTo(x + 3, y + 2)
        .lineTo(x + 9, y - 5)
        .stroke({
          width: 2.6,
          color: winter ? 0x7498a9 : 0x629451,
          alpha: 0.48,
          cap: "round",
        });
      if (i % 5 === 0) {
        g.circle(x + 14, y - 7, 3)
          .circle(x + 21, y - 1, 2)
          .fill(winter ? snow : 0xfff2bf);
      }
    }
  }

  private houseFloor(house: HouseDef, winter: boolean): void {
    const g = this.scenery;
    const inset = 13;
    const x = house.x - house.width / 2 + inset;
    const y = house.y - house.height / 2 + inset;
    const w = house.width - inset * 2;
    const h = house.height - inset * 2;
    g.roundRect(x + 5, y + 6, w, h, 4).fill(shadow);
    g.roundRect(x, y, w, h, 3)
      .fill(winter ? 0x746b5e : 0xd7bd8f)
      .stroke({ color: 0x192f40, width: 1.5, alpha: 0.35 });
    for (let i = 1; i < 6; i += 1) {
      const px = x + (i * w) / 6;
      g.moveTo(px, y + 2)
        .lineTo(px, y + h - 2)
        .stroke({ color: 0x54332d, width: 1.2, alpha: 0.16 });
    }
    g.roundRect(house.x - 34, house.y - 20, 68, 40, 7)
      .fill({ color: winter ? 0x6f3f46 : 0x9f5545, alpha: 0.72 })
      .stroke({ color: 0x192f40, width: 2, alpha: 0.35 });
    g.roundRect(house.x - 24, house.y - 12, 48, 24, 4).stroke({
      color: 0xf6f6ef,
      width: 2,
      alpha: 0.35,
    });
  }

  private wall(o: Obstacle, winter: boolean): void {
    const g = this.scenery;
    const w = o.width;
    const h = o.height;
    const x = o.x - w / 2;
    const y = o.y - h / 2;
    g.roundRect(x + 3, y + 4, w, h, 3).fill({ color: 0x163c42, alpha: 0.24 });
    g.roundRect(x, y, w, h, 3)
      .fill(winter ? 0x667c88 : 0xb78d67)
      .stroke({ color: 0x364c4a, width: 2.5 });
    if (w >= h) {
      g.rect(x + 2, y + 2, w - 4, Math.max(3, h * 0.28)).fill({
        color: winter ? 0xd7e4ea : 0xe3c49b,
        alpha: 0.55,
      });
      const blocks = Math.max(1, Math.floor(w / 34));
      for (let i = 1; i < blocks; i += 1) {
        g.moveTo(x + (i * w) / blocks, y + 2)
          .lineTo(x + (i * w) / blocks, y + h - 2)
          .stroke({ color: 0x2d3b37, width: 1.5, alpha: 0.25 });
      }
    } else {
      g.rect(x + 2, y + 2, Math.max(3, w * 0.28), h - 4).fill({
        color: winter ? 0xd7e4ea : 0xe3c49b,
        alpha: 0.55,
      });
      const blocks = Math.max(1, Math.floor(h / 34));
      for (let i = 1; i < blocks; i += 1) {
        g.moveTo(x + 2, y + (i * h) / blocks)
          .lineTo(x + w - 2, y + (i * h) / blocks)
          .stroke({ color: 0x2d3b37, width: 1.5, alpha: 0.25 });
      }
    }
  }

  private tree(o: Obstacle, winter: boolean): void {
    const g = this.scenery,
      { x, y } = o;
    g.ellipse(x + 9, y + 25, 36, 15).fill(shadow);
    g.rect(x - 8, y, 16, 33)
      .fill(0x90633c)
      .stroke(edge);
    if (winter) {
      for (let k = 0; k < 3; k++) {
        const r = 35 - k * 7,
          b = y + 18 - k * 21;
        g.poly([x - r, b, x, b - 43, x + r, b, x, b + 5])
          .fill(0x357161)
          .stroke(edge);
        g.poly([
          x - r + 6,
          b - 7,
          x,
          b - 42,
          x + r - 5,
          b - 7,
          x + 6,
          b - 11,
          x - 7,
          b - 5,
        ]).fill(snow);
      }
    } else {
      g.circle(x, y - 12, 36)
        .fill(0x36714e)
        .stroke(edge);
      g.circle(x - 16, y - 16, 22)
        .circle(x + 16, y - 16, 21)
        .circle(x, y - 31, 23)
        .fill(0x4c9458);
      g.ellipse(x - 7, y - 38, 15, 10)
        .circle(x - 26, y - 20, 8)
        .fill(0x80b958);
      if (x % 3 === 0)
        g.circle(x + 11, y - 19, 5)
          .circle(x - 10, y - 8, 4)
          .fill(0xffb14d);
    }
  }

  private mountain(o: Obstacle, winter: boolean): void {
    const g = this.scenery,
      w = o.width,
      h = o.height,
      x = o.x - w / 2,
      y = o.y - h / 2;
    const face = (points: number[], color: number) => {
      const p = points.map((v, i) => (i % 2 ? y + h * v : x + w * v));
      g.poly(p).fill(color);
    };
    const peak = o.kind === "peak";
    g.roundRect(x + 10, y + 14, w, h, 13).fill(shadow);
    g.roundRect(x, y, w, h, 12)
      .fill(winter ? 0x67869b : 0x777765)
      .stroke(edge);
    face(
      [0, 0.15, 0.38, 0.02, 0.72, 0.5, 0.34, 0.83, 0, 0.75],
      winter ? 0x99b4c6 : 0xaaa58c,
    );
    face(
      [0.38, 0.02, 0.92, 0.06, 1, 0.31, 0.73, 0.79, 0.62, 0.45],
      winter ? 0x819db1 : 0x92917d,
    );
    face(
      [0.02, 0.8, 0.43, 0.58, 0.68, 0.91, 0.25, 0.99],
      winter ? 0x839fb1 : 0x93917b,
    );
    if (peak) {
      face(
        [0.05, 0.65, 0.44, -0.07, 0.87, 0.67, 0.49, 0.84],
        winter ? 0xacc8d9 : 0xbab49d,
      );
      face(
        [0.44, -0.07, 0.87, 0.67, 0.49, 0.84, 0.59, 0.5],
        winter ? 0x587589 : 0x686955,
      );
      face(
        [
          0.22, 0.34, 0.44, -0.07, 0.66, 0.31, 0.51, 0.23, 0.4, 0.38, 0.36,
          0.26,
        ],
        winter ? snow : 0xe4d9bd,
      );
    }
    if (winter)
      face(
        [
          0, 0.05, 0.1, 0, 0.92, 0, 1, 0.07, 0.91, 0.18, 0.68, 0.12, 0.47, 0.21,
          0.31, 0.14, 0.06, 0.24,
        ],
        snow,
      );
  }
}
