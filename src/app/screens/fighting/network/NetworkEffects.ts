/**
 * Presentation-only effects: inked hit chips, muzzle bursts, death confetti
 * and pickup marks. No game logic, hard cap on particles.
 */

import { Container, Graphics } from "pixi.js";
import { WEAPONS } from "@shared/sim/weapons";

import { INK, PAPER, RED, RED_DEEP, YELLOW } from "../../../ui/theme";
import { drawTree } from "./NetworkArena";
import { bulletColor } from "./NetworkTheme";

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

  public lightning(x: number, y: number): void {
    const bolt = new Graphics();
    const path = [0, 0, -46, -102, -6, -87, -30, -195, 20, -178, 0, -380];
    for (const [width, color] of [
      [26, 0x714cff],
      [13, 0x83eaff],
      [6, 0xffffff],
    ]) {
      bolt.poly(path, false).stroke({ width, color, join: "round" });
    }
    bolt.position.set(x, y);
    this.addChild(bolt);
    this.pushParticle(bolt, 0, 0, 0.27, 0.27, 0, 0);
  }

  public explosion(x: number, y: number, radius = 155): void {
    const ring = new Graphics()
      .circle(0, 0, radius)
      .fill({ color: 0xffb148, alpha: 0.23 })
      .stroke({ color: 0xff8031, width: 4 });
    ring.label = "shockwave";
    ring.scale.set(0.15);
    ring.position.set(x, y);
    this.addChild(ring);
    this.pushParticle(ring, 0, 0, 0.28, 0.28, 0, 0);
    this.spawnBurst(x, y, YELLOW, 12, 350, 720, 0.18, 0.36, 3, 7);
    this.spawnBurst(x, y, 0xff9637, 18, 220, 560, 0.18, 0.35, 4, 10);
  }
  public toppleTree(x: number, y: number, winter: boolean): void {
    const tree = new Graphics();
    drawTree(tree, 0, 0, winter);
    tree.pivot.set(0, 30);
    tree.position.set(x, y + 30);
    tree.label = "fallingTree";
    this.addChild(tree);
    this.pushParticle(tree, 0, 0, 0.48, 0.48, 0, x < 0 ? -1 : 1);
  }

  public breakCover(x: number, y: number, wood: boolean): void {
    this.spawnBurst(
      x,
      y,
      wood ? 0x388459 : 0x556679,
      14,
      130,
      380,
      0.32,
      0.65,
      5,
      12,
    );
    this.spawnBurst(
      x,
      y,
      wood ? 0xeab16a : 0xcad4d9,
      10,
      90,
      290,
      0.22,
      0.48,
      3,
      8,
    );
    this.spawnHitSpark(x, y, YELLOW);
  }
  public spawnHitSpark(x: number, y: number, color: number): void {
    const flash = new Graphics();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4,
        r = i % 2 ? 16 : 32;
      flash
        .moveTo(-4 * Math.sin(a), 4 * Math.cos(a))
        .lineTo(r * Math.cos(a), r * Math.sin(a))
        .lineTo(4 * Math.sin(a), -4 * Math.cos(a))
        .fill(i % 2 ? color : PAPER);
    }
    flash.rotation = Math.random() * Math.PI;
    flash.position.set(x, y);
    this.addChild(flash);
    this.pushParticle(flash, 0, 0, 0.105, 0.105, 0, 0);
    this.spawnBurst(x, y, RED, 6, 90, 220, 0.18, 0.32, 3, 6);
    this.spawnBurst(x, y, INK, 3, 70, 160, 0.16, 0.26, 2, 4);
  }

  public spawnDeathBurst(x: number, y: number, color: number): void {
    this.spawnBurst(x, y, color, 10, 140, 360, 0.4, 0.7, 4, 8);
    this.spawnBurst(x, y, PAPER, 5, 120, 300, 0.35, 0.6, 3, 6);
    this.spawnBurst(x, y, RED_DEEP, 4, 160, 350, 0.3, 0.5, 3, 5);

    const ring = new Graphics();
    ring
      .circle(0, 0, 14)
      .stroke({ width: 4, color: RED, alpha: 1 })
      .circle(0, 0, 22)
      .stroke({ width: 2, color: INK, alpha: 0.55 });
    ring.position.set(x, y);
    this.addChild(ring);
    this.pushParticle(ring, 0, 0, 0.28, 0.28, 0, 0);
  }

  public spawnMuzzleFlash(
    x: number,
    y: number,
    aim: number,
    weaponIndex: number,
  ): void {
    const def = WEAPONS[weaponIndex] ?? WEAPONS[0];
    const color = bulletColor(weaponIndex);
    const g = new Graphics();

    if (def.kind === "melee") {
      const radius = Math.min(def.range, 96);
      g.arc(0, 0, radius, -0.78, 0.78).stroke({
        width: 10,
        color: RED,
        alpha: 0.95,
      });
      g.arc(0, 0, radius - 6, -0.66, 0.66).stroke({
        width: 3,
        color: PAPER,
        alpha: 0.9,
      });
      g.position.set(x, y);
      g.rotation = aim;
      this.addChild(g);
      this.pushParticle(g, 0, 0, 0.16, 0.16, 0, 0);
      return;
    }

    g.circle(0, 0, 9).fill({ color: YELLOW });
    g.circle(0, 0, 9).stroke({ width: 2.5, color: INK });
    g.rect(0, -2, 40, 4).fill({ color });
    g.rect(0, -1, 28, 2).fill({ color: PAPER, alpha: 0.8 });
    g.moveTo(4, -4)
      .lineTo(20, -12)
      .lineTo(16, -3)
      .lineTo(30, -3)
      .lineTo(12, 8)
      .lineTo(16, 2)
      .fill({ color: color, alpha: 0.9 });

    g.position.set(x, y);
    g.rotation = aim;
    this.addChild(g);
    this.pushParticle(g, 0, 0, 0.14, 0.14, 0, 0);
  }

  public spawnPickup(x: number, y: number): void {
    const g = new Graphics();
    g.roundRect(-9, -9, 18, 18, 2)
      .fill({ color: PAPER })
      .stroke({ width: 2, color: INK });
    g.rect(-2.5, -7, 5, 14).fill({ color: RED_DEEP });
    g.rect(-7, -2.5, 14, 5).fill({ color: RED_DEEP });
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
      if (particle.gfx.label === "shockwave")
        particle.gfx.scale.set(
          1 - 0.85 * (particle.life / particle.maxLife) ** 3,
        );
      const remaining = particle.life / particle.maxLife;
      if (particle.gfx.label === "fallingTree") {
        particle.gfx.rotation =
          ((particle.spin * Math.PI) / 2) *
          Math.min(1, ((1 - remaining) * 1.4) ** 2);
        particle.gfx.alpha = Math.min(1, remaining * 3);
      } else particle.gfx.alpha = remaining;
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
    minSize: number,
    maxSize: number,
  ): void {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = minSpeed + Math.random() * (maxSpeed - minSpeed);
      const life = minLife + Math.random() * (maxLife - minLife);
      const size = minSize + Math.random() * (maxSize - minSize);

      const g = new Graphics();
      g.rect(-size / 2, -size / 2, size, size).fill({ color });
      g.position.set(x, y);
      this.addChild(g);
      this.pushParticle(
        g,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        life,
        life,
        5,
        (Math.random() - 0.5) * 10,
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
