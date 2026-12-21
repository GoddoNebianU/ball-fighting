import { Container, Graphics } from "pixi.js";
import type { GameMap, GameSnapshot } from "@shared/sim/types";

const W = 160,
  H = 102.4;
const sea = 0x25495a;
const ink = 0x172f3d;

/** Show public objectives and allies only. Never reveal enemy positions. */
export class IslandMinimap extends Container {
  private readonly terrain = new Graphics();
  private readonly markers = new Graphics();
  private ratio = 1;
  private yaw = 0;
  private previous?: GameSnapshot;

  constructor() {
    super();
    this.eventMode = "none";
    this.position.set(16, 16);
    this.addChild(this.terrain, this.markers);
  }

  setViewport(width: number, height: number, touch: boolean): void {
    const size = touch
      ? Math.min(0.84, Math.max(0.58, (height - 180) / 310))
      : width < 800
        ? 0.8
        : 1.15;
    this.scale.set(size);
    this.position.set(touch ? 12 : 16, touch ? (width < 520 ? 148 : 94) : 16);
  }
  setMap(map: GameMap): void {
    this.previous = undefined;
    this.ratio = W / map.width;
    const g = this.terrain.clear();
    g.rect(-3, -3, W + 6, H + 6).fill(ink);
    g.rect(0, 0, W, H).fill(0x85a681);
    const road = (x: number, y: number, width: number, height: number) =>
      g
        .rect(
          W / 2 + (x - width / 2) * this.ratio,
          H / 2 + (y - height / 2) * this.ratio,
          width * this.ratio,
          height * this.ratio,
        )
        .fill(0x737871);
    for (const r of map.roads) road(...r);
    for (const o of map.obstacles) {
      g.rect(
        W / 2 + (o.x - o.width / 2) * this.ratio,
        H / 2 + (o.y - o.height / 2) * this.ratio,
        o.width * this.ratio,
        o.height * this.ratio,
      ).fill(
        o.kind === "sea" || o.kind === "lake"
          ? sea
          : o.kind === "volcano"
            ? 0xb95236
            : o.kind === "house" || o.kind === "wall"
              ? 0x835442
              : 0x506864,
      );
    }
    g.rect(0, 0, W, H).stroke({ width: 1, color: 0xffffff, alpha: 0.6 });
  }

  update(
    snapshot: GameSnapshot | null | undefined,
    localId: string,
    yaw = 0,
  ): void {
    if (!snapshot) {
      this.markers.clear();
      this.previous = undefined;
      return;
    }
    if (snapshot === this.previous && yaw === this.yaw) return;
    this.yaw = yaw;
    this.previous = snapshot;
    const g = this.markers.clear();
    const me = snapshot.players.find((p) => p.id === localId);
    const x = (v: number) => W / 2 + v * this.ratio;
    const y = (v: number) => H / 2 + v * this.ratio;
    const line = { width: 1.5, color: ink };
    for (const p of snapshot.vehicles) {
      g.roundRect(x(p.x) - 2, y(p.y) - 1.5, 4, 3, 1.5)
        .fill(0xffffff)
        .stroke(line);
    }
    if (snapshot.mode === "bomb") {
      const site = snapshot.bomb.site;
      g.circle(x(site.x), y(site.y), 6)
        .fill(snapshot.bomb.planted ? 0xff4033 : 0xff9464)
        .stroke(line);
      g.circle(x(site.x), y(site.y), 2).fill(ink);
    }
    for (const shop of snapshot.shops) {
      const sx = x(shop.x),
        sy = y(shop.y);
      g.poly([sx, sy - 4, sx + 4, sy, sx, sy + 4, sx - 4, sy])
        .fill(0xffda5b)
        .stroke(line);
    }
    for (const m of snapshot.monsters)
      if (m.kind === "shoggoth")
        g.circle(x(m.x), y(m.y), 5).fill(0xd44bfd).stroke(line);
    if (!me) return;
    for (const p of snapshot.players) {
      if (me.team && p.team === me.team && p !== me && !p.isDead)
        g.circle(x(p.x), y(p.y), 3).fill(0x58e8f7).stroke(line);
    }
    if (!me.isDead) {
      const px = x(me.x),
        py = y(me.y);
      const north = yaw - Math.PI / 2;
      g.poly([
        px,
        py,
        px + 16 * Math.cos(north - 0.43),
        py + 16 * Math.sin(north - 0.43),
        px + 16 * Math.cos(north + 0.43),
        py + 16 * Math.sin(north + 0.43),
      ]).fill({ color: 0xffffac, alpha: 0.74 });
      g.moveTo(px, py)
        .lineTo(px + 9 * Math.cos(me.aim), py + 9 * Math.sin(me.aim))
        .stroke({ width: 3, color: ink });
      g.circle(px, py, 5.5).fill(0xffed63).stroke({ width: 2, color: ink });
    }
  }
}
