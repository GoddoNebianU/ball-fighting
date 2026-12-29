/**
 * Presentation-only effects: inked hit chips, muzzle bursts, death confetti
 * and pickup marks. No game logic, hard cap on particles.
 */

import { Container, Graphics } from "pixi.js";
import {
  WEAPONS,
  MAGIC_MISSILE,
  LONG_BOW,
  VAULT_BOW,
  FAN_BOW,
  BLOOD_RITE,
  OATH,
  BLOOM,
  VINE,
  STORM_LINE,
  STORM_RING,
  SHURIKEN,
  SHADOW_THRUST,
  WINGMEN,
  METEOR,
  WHIRLWIND,
  HEW,
  MAUL,
  EXECUTE,
  PIN,
  BREACH,
  BLINK,
  AEGIS,
  COMMAND,
  DRAW,
  BURNOUT,
  SEAL,
  FIRE_WALL,
  CHAIN,
  DISCHARGE,
  DRAIN,
  RECALL,
  SNARE,
} from "@shared/sim/weapons";

import { INK, PAPER, RED, RED_DEEP, YELLOW } from "../../../ui/theme";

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

  public castPath(
    start: [number, number],
    end: [number, number],
    weapon: number,
    hop: number,
  ) {
    const electric = weapon === CHAIN || weapon === DISCHARGE;
    const tint =
      weapon === DISCHARGE
        ? 0xffc561
        : electric
          ? 0x75eaff
          : WEAPONS[weapon].projectileColor;
    const g = new Graphics();
    const dx = end[0] - start[0],
      dy = end[1] - start[1],
      len = Math.max(1, Math.hypot(dx, dy));
    if (weapon === MAGIC_MISSILE) {
      for (let i = 0; i < 12; i++) {
        const t = (i + 1) / 12;
        g.circle(dx * t, dy * t, 6 + t * 24).fill({
          color: 0xff5217,
          alpha: 0.45,
        });
        g.circle(dx * t, dy * t, 5 + t * 11).fill({
          color: 0xffcf4a,
          alpha: 0.6,
        });
      }
      g.position.set(...start);
      this.addChild(g);
      this.pushParticle(g, 0, 0, 0.22, 0.22, 0, 0);
      return;
    }
    const count = Math.max(4, Math.ceil(len / 22));
    const points: number[] = [];
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const offset =
        i === 0 || i === count
          ? 0
          : electric
            ? (i % 2 ? 1 : -1) * (6 + Math.random() * 12)
            : weapon === DRAIN
              ? 12 * Math.sin(t * 10)
              : 0;
      const px = dx * t - (offset * dy) / len,
        py = dy * t + (offset * dx) / len;
      points.push(px, py);
      if (electric && i % 3 === 1 && i < count)
        g.moveTo(px, py)
          .lineTo(px + offset, py + 16)
          .lineTo(px + offset * 2, py + 20)
          .stroke({ color: tint, width: 2 });
    }
    for (const [width, color, alpha] of [
      [18, tint, 0.23],
      [8, tint, 0.95],
      [3, 0xffffff, 1],
    ])
      g.poly(points, false).stroke({ width, color, alpha, join: "round" });
    g.circle(dx, dy, 10)
      .fill(0xffffff)
      .circle(dx, dy, 17)
      .stroke({ width: 3, color: tint });
    g.position.set(...start);
    this.addChild(g);
    const life = electric ? 0.41 : 0.26;
    const delay = hop * 0.055;
    g.visible = !delay;
    this.pushParticle(g, 0, 0, life + delay, life, 0, 0);
  }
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
    const color = def.manaCost ? def.projectileColor : bulletColor(weaponIndex);
    const g = new Graphics();

    if (weaponIndex === METEOR) return;
    if (weaponIndex === WINGMEN) {
      this.spawnHitSpark(x, y, def.projectileColor);
      return;
    }
    if (
      [
        5,
        SHADOW_THRUST,
        WHIRLWIND,
        HEW,
        BLOOD_RITE,
        MAUL,
        EXECUTE,
        BREACH,
        PIN,
        BLINK,
        AEGIS,
        VINE,
        RECALL,
        SNARE,
      ].includes(weaponIndex)
    )
      return;
    if (weaponIndex === SHURIKEN) {
      for (const dir of [-1, 0, 1]) {
        const a = (dir * def.spreadDeg * Math.PI) / 180;
        g.moveTo(4, 0)
          .lineTo(45 * Math.cos(a), 45 * Math.sin(a))
          .stroke({ width: 3, color: def.projectileColor });
      }
      g.rotation = aim;
      g.position.set(x, y);
      this.addChild(g);
      const duration = def.durationMs / 1000;
      this.pushParticle(g, 0, 0, duration, duration, 0, 0);
      return;
    }
    if (weaponIndex >= LONG_BOW) {
      const tint = def.projectileColor;
      if (
        [DRAW, BURNOUT, SEAL, FIRE_WALL, CHAIN, DISCHARGE, DRAIN].includes(
          weaponIndex,
        )
      ) {
        for (let i = 0; i < 6; i++)
          g.circle(
            26 * Math.cos((i * Math.PI) / 3),
            26 * Math.sin((i * Math.PI) / 3),
            5,
          ).fill(tint);
      } else if ([COMMAND, OATH, BLOOM, STORM_RING].includes(weaponIndex)) {
        g.circle(0, 0, def.range).stroke({ color: tint, width: 5, alpha: 0.8 });
        g.circle(0, 0, def.range - 9).fill({ color: tint, alpha: 0.13 });
        for (let i = 0; i < 10; i++) {
          const a = (i * Math.PI) / 5,
            x = Math.cos(a) * def.range * 0.76,
            y = Math.sin(a) * def.range * 0.76;
          if (weaponIndex === BLOOM)
            g.rect(x - 3, y - 12, 6, 24)
              .rect(x - 12, y - 3, 24, 6)
              .fill(tint);
          else g.circle(x, y, 6).fill(tint);
        }
      } else if (weaponIndex === VINE || weaponIndex === STORM_LINE) {
        for (let i = 0; i < 12; i++)
          g.lineTo((i * def.range) / 12, i % 2 ? 7 : -7);
        g.stroke({ color: tint, width: 6 });
        g.rotation = aim;
      } else if (def.kind === "melee") {
        g.arc(0, 0, def.range, -0.9, 0.9).stroke({
          color: tint,
          width: 12,
          alpha: 0.85,
        });
        g.rotation = aim;
      } else {
        const count = weaponIndex === FAN_BOW ? 2 : 0;
        for (let i = -count; i <= count; i++)
          g.moveTo(0, 0)
            .lineTo(weaponIndex <= VAULT_BOW ? 51 : 24, i * 10)
            .stroke({ color: tint, width: 4 });
        g.rotation = aim;
      }
      g.position.set(x, y);
      this.addChild(g);
      const duration = def.durationMs / 1000;
      this.pushParticle(g, 0, 0, duration, duration, 0, 0);
      return;
    }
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

      if (particle.life > particle.maxLife) continue;
      particle.gfx.visible = true;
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
