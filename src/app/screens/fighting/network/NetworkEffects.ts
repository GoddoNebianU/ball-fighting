/**
 * 纯表现层特效：命中火花、枪口闪光、死亡爆裂、拾取粒子。
 * 特效不参与任何游戏逻辑，数量有上限。
 */

import { Container, Graphics } from "pixi.js";
import { WEAPONS } from "@shared/sim/weapons";

import { NETWORK_THEME } from "./NetworkTheme";

interface Particle {
  gfx: Graphics;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  drag: number;
  spin: number;
}

const MAX_PARTICLES = 160;

export class NetworkEffects extends Container {
  private readonly particles: Particle[] = [];

  public spawnHitSpark(x: number, y: number, color: number): void {
    this.spawnBurst(x, y, color, 7, 120, 300, 0.22, 0.4, 2.2, 4.2);
  }

  public spawnDeathBurst(x: number, y: number, color: number): void {
    this.spawnBurst(x, y, color, 14, 180, 430, 0.45, 0.85, 2.5, 5.5);
    const ring = new Graphics();
    ring.circle(0, 0, 12).stroke({
      width: 3,
      color,
      alpha: 0.6,
    });
    ring.position.set(x, y);
    this.addChild(ring);
    this.pushParticle(ring, 0, 0, 0.35, 0.35, 0, 0);
  }

  public spawnMuzzleFlash(
    x: number,
    y: number,
    aim: number,
    weaponIndex: number,
  ): void {
    const def = WEAPONS[weaponIndex] ?? WEAPONS[0];
    const color = def.projectileColor;
    const g = new Graphics();

    if (def.kind === "melee") {
      const radius = Math.min(def.range, 96);
      g.arc(0, 0, radius, -0.78, 0.78).stroke({
        width: 9,
        color,
        alpha: 0.55,
      });
      g.arc(0, 0, radius - 5, -0.66, 0.66).stroke({
        width: 2,
        color: NETWORK_THEME.colors.white,
        alpha: 0.35,
      });
      g.position.set(x, y);
      g.rotation = aim;
      this.addChild(g);
      this.pushParticle(g, 0, 0, 0.18, 0.18, 0, 0);
      return;
    }

    g.circle(0, 0, 18).fill({ color, alpha: 0.16 });
    g.circle(0, 0, 9).fill({ color, alpha: 0.9 });
    g.circle(0, 0, 4).fill({
      color: NETWORK_THEME.colors.white,
      alpha: 0.95,
    });
    g.moveTo(0, 0).lineTo(48, 0).stroke({
      width: 7,
      color,
      alpha: 0.85,
    });
    g.moveTo(0, 0).lineTo(34, 0).stroke({
      width: 2,
      color: NETWORK_THEME.colors.white,
      alpha: 0.75,
    });
    g.moveTo(0, -8).lineTo(20, -13).stroke({
      width: 2,
      color,
      alpha: 0.55,
    });
    g.moveTo(0, 8).lineTo(20, 13).stroke({
      width: 2,
      color,
      alpha: 0.55,
    });

    g.position.set(x, y);
    g.rotation = aim;
    this.addChild(g);
    this.pushParticle(g, 0, 0, 0.16, 0.16, 0, 0);
  }

  public spawnPickup(x: number, y: number): void {
    const g = new Graphics();
    g.roundRect(-2, -8, 4, 16, 1).fill({
      color: NETWORK_THEME.colors.success,
      alpha: 0.9,
    });
    g.roundRect(-8, -2, 16, 4, 1).fill({
      color: NETWORK_THEME.colors.success,
      alpha: 0.9,
    });
    g.position.set(x, y);
    this.addChild(g);
    this.pushParticle(g, 0, -70, 0.5, 0.5, 0, Math.PI);
  }

  public update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const particle = this.particles[i];
      particle.life -= dt;

      if (particle.life <= 0) {
        particle.gfx.removeFromParent();
        particle.gfx.destroy();
        this.particles.splice(i, 1);
        continue;
      }

      const damping = Math.exp(-particle.drag * dt);
      particle.vx *= damping;
      particle.vy *= damping;
      particle.gfx.x += particle.vx * dt;
      particle.gfx.y += particle.vy * dt;
      particle.gfx.rotation += particle.spin * dt;
      particle.gfx.alpha = Math.max(0, particle.life / particle.maxLife);
    }
  }

  public clear(): void {
    for (const particle of this.particles) {
      particle.gfx.removeFromParent();
      particle.gfx.destroy();
    }
    this.particles.length = 0;
    this.removeChildren();
  }

  private spawnBurst(
    x: number,
    y: number,
    color: number,
    count: number,
    minSpeed: number,
    maxSpeed: number,
    minLife: number,
    maxLife: number,
    minRadius: number,
    maxRadius: number,
  ): void {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = minSpeed + Math.random() * (maxSpeed - minSpeed);
      const life = minLife + Math.random() * (maxLife - minLife);
      const radius = minRadius + Math.random() * (maxRadius - minRadius);

      const g = new Graphics();
      g.circle(0, 0, radius).fill({ color });
      g.position.set(x, y);
      this.addChild(g);
      this.pushParticle(
        g,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        life,
        life,
        5,
        (Math.random() - 0.5) * 8,
      );
    }
  }

  private pushParticle(
    gfx: Graphics,
    vx: number,
    vy: number,
    life: number,
    maxLife: number,
    drag: number,
    spin: number,
  ): void {
    while (this.particles.length >= MAX_PARTICLES) {
      const oldest = this.particles.shift();
      if (!oldest) break;
      oldest.gfx.removeFromParent();
      oldest.gfx.destroy();
    }
    this.particles.push({ gfx, vx, vy, life, maxLife, drag, spin });
  }
}
