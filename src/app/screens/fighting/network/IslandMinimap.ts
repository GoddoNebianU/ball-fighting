import { Container, Graphics } from "pixi.js";
import type { GameMap, GameSnapshot } from "@shared/sim/types";

const W = 160,
  H = 100;
const sea = 0x25495a;
const ink = 0x172f3d;

/** Show public objectives and allies only. Never reveal enemy positions. */
export class IslandMinimap extends Container {
  private readonly terrain = new Graphics();
  private readonly markers = new Graphics();
  private ratio = 1;
  private previous?: GameSnapshot;

  constructor() {
    super();
    this.eventMode = "none";
    this.position.set(16, 16);
    this.addChild(this.terrain, this.markers);
  }

  setViewport(width: number, height: number): void {
    this.scale.set(width < 800 || height < 500 ? 0.7 : 1);
  }

  setMap(map: GameMap): void {
    this.previous = undefined;
    this.ratio = W / map.width;
    const g = this.terrain.clear();
    g.rect(-3, -3, W + 6, H + 6).fill(ink);
    g.rect(0, 0, W, H).fill(map.season === "winter" ? 0x91afb9 : 0x85a681);
    for (const o of map.obstacles) {
      g.rect(
        W / 2 + (o.x - o.width / 2) * this.ratio,
        H / 2 + (o.y - o.height / 2) * this.ratio,
        o.width * this.ratio,
        o.height * this.ratio,
      ).fill(
        o.kind === "sea"
          ? sea
          : o.kind === "house" || o.kind === "wall"
            ? 0x835442
            : 0x506864,
      );
    }
    g.rect(0, 0, W, H).stroke({ width: 1, color: 0xffffff, alpha: 0.6 });
  }

  update(snapshot: GameSnapshot | null | undefined, localId: string): void {
    this.visible = !!snapshot;
    if (!snapshot || snapshot === this.previous) return;
    this.previous = snapshot;
    const g = this.markers.clear();
    const me = snapshot.players.find((p) => p.id === localId);
    const x = (v: number) => W / 2 + v * this.ratio;
    const y = (v: number) => H / 2 + v * this.ratio;
    const line = { width: 1.5, color: ink };
    for (const p of snapshot.vehicles) {
      g.roundRect(x(p.x) - 4, y(p.y) - 2.5, 8, 5, 1.5)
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
      g.poly([sx, sy - 6, sx + 6, sy, sx, sy + 6, sx - 6, sy])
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
      g.moveTo(px, py)
        .lineTo(px + 9 * Math.cos(me.aim), py + 9 * Math.sin(me.aim))
        .stroke({ width: 3, color: ink });
      g.circle(px, py, 4.5).fill(0xffffff).stroke({ width: 2, color: ink });
    }
  }
}
