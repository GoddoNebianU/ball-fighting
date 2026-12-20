/**
 * 快照驱动的玩家视图。
 * - 远程玩家：指数插值（k≈12）
 * - 本地玩家：位置/朝向由 LocalPredictor 直接驱动
 * - 名称、血条、武器、格挡/攻击/受击表现全部来自 PlayerSnapshot
 */

import { Container, Graphics, Text } from "pixi.js";
import { ARENA } from "@shared/sim/config";
import type { PlayerSnapshot } from "@shared/sim/types";
import { getWeapon } from "@shared/sim/weapons";

import { localizedPlayerName } from "../../../i18n";

import {
  INK,
  PAPER,
  RED,
  RED_DEEP,
  healthColorOnPaper,
} from "../../../ui/theme";
import { drawVehicle } from "./IslandEntities";
import { NETWORK_THEME } from "./NetworkTheme";

const REMOTE_LERP_K = 20;
const MAX_EXTRAPOLATION_SECONDS = 0.08;
const MAX_REMOTE_SPEED = 520;
const BODY_RADIUS = ARENA.playerRadius;

function lerpAngle(from: number, to: number, t: number): number {
  let diff = to - from;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * t;
}

export class PlayerView extends Container {
  public readonly playerId: string;

  private readonly visual = new Container();
  private skin = -1;
  private readonly eyes = new Graphics();
  private readonly car = new Graphics();
  private readonly teamMark = new Graphics();
  private readonly body = new Graphics();
  private readonly weapon = new Graphics();
  private readonly blockArc = new Graphics();
  private readonly attackArc = new Graphics();
  private readonly shadow = new Graphics();
  private readonly localRing = new Container();
  private readonly shield = new Graphics();
  private readonly nameText: Text;
  private readonly hpBar = new Graphics();
  private readonly deadMarker = new Graphics();
  private readonly flash = new Graphics();

  private targetX = 0;
  private targetY = 0;
  private targetAim = 0;
  private serverVx = 0;
  private serverVy = 0;
  private snapshotAt = 0;
  private lastTargetAt = 0;
  private currentAim = 0;
  private hasSnapshot = false;
  private isLocal = false;
  private isDead = false;
  private wasDead = false;
  private health = -1;
  private maxHealth = 0;
  private weaponIndex = 0;
  private animState: PlayerSnapshot["state"] = "idle";
  private bodyColor = -1;
  private playerName = "";
  private lastWeaponDrawn = -1;
  private isMeleeWeapon = false;
  private lastHealthDrawn = -1;
  private lastMaxHealthDrawn = -1;
  private walkPhase = 0;
  private protectedUntil = 0;
  private uiScale = 1;

  constructor(snapshot: PlayerSnapshot, isLocal: boolean) {
    super();

    this.playerId = snapshot.id;
    this.isLocal = isLocal;
    this.walkPhase = Math.random() * Math.PI * 2;

    this.nameText = new Text({
      text: localizedPlayerName(snapshot.name),
      style: {
        fontFamily: NETWORK_THEME.font.family,
        fontSize: 13,
        fontWeight: "800",
        fill: isLocal ? RED_DEEP : INK,
        stroke: { color: PAPER, width: 4 },
      },
    });
    this.nameText.anchor.set(0.5);
    this.nameText.y = -60;

    drawVehicle(this.car);
    this.body.addChild(this.eyes);
    this.visual.addChild(
      this.car,
      this.body,
      this.weapon,
      this.blockArc,
      this.attackArc,
    );

    this.flash
      .circle(0, 0, BODY_RADIUS)
      .fill({ color: NETWORK_THEME.colors.white });
    this.flash.alpha = 0;

    this.addChild(
      this.shadow,
      this.localRing,
      this.shield,
      this.visual,
      this.flash,
      this.nameText,
      this.hpBar,
      this.teamMark,
      this.deadMarker,
    );

    this.drawLocalRing();
    this.drawShield();
    this.drawDeadMarker();
    this.localRing.visible = isLocal;
    this.deadMarker.visible = false;

    this.applySnapshot(snapshot, isLocal);
  }

  /** 每个快照调用（包括本地玩家，用于填充服务器状态）。 */
  public applySnapshot(
    snapshot: PlayerSnapshot,
    isLocal: boolean,
    now: number = performance.now(),
  ): void {
    const deadChanged = snapshot.isDead !== this.wasDead;
    const localChanged = this.isLocal !== isLocal;
    this.isLocal = isLocal;
    if (localChanged) {
      this.nameText.style.fill = isLocal ? RED_DEEP : INK;
    }
    this.isDead = snapshot.isDead;
    this.protectedUntil = snapshot.protectedUntil ?? 0;
    const deltaSeconds =
      this.lastTargetAt > 0 ? (now - this.lastTargetAt) / 1000 : 0;
    if (
      this.hasSnapshot &&
      !isLocal &&
      !snapshot.isDead &&
      deltaSeconds > 0.004 &&
      deltaSeconds < 0.4
    ) {
      this.serverVx = Math.max(
        -MAX_REMOTE_SPEED,
        Math.min(MAX_REMOTE_SPEED, (snapshot.x - this.targetX) / deltaSeconds),
      );
      this.serverVy = Math.max(
        -MAX_REMOTE_SPEED,
        Math.min(MAX_REMOTE_SPEED, (snapshot.y - this.targetY) / deltaSeconds),
      );
    } else {
      this.serverVx = 0;
      this.serverVy = 0;
    }
    this.targetX = snapshot.x;
    this.targetY = snapshot.y;
    this.targetAim = snapshot.aim;
    this.animState = snapshot.state;
    this.snapshotAt = now;
    this.lastTargetAt = now;

    if (!this.hasSnapshot || deadChanged) {
      this.x = snapshot.x;
      this.y = snapshot.y;
      this.currentAim = snapshot.aim;
    }
    this.hasSnapshot = true;
    this.wasDead = snapshot.isDead;

    if (this.playerName !== snapshot.name) {
      this.playerName = snapshot.name;
      this.nameText.text = localizedPlayerName(snapshot.name);
    }

    this.car.visible = snapshot.driving;
    this.teamMark.visible = !!snapshot.team && !snapshot.isDead;
    if (snapshot.team)
      this.teamMark.tint = snapshot.team === 1 ? 0xef603e : 0x2676dd;
    if (this.skin !== snapshot.skin || this.bodyColor !== snapshot.color) {
      this.skin = snapshot.skin;
      this.bodyColor = snapshot.color;
      this.drawBody();
    }

    if (this.lastWeaponDrawn !== snapshot.weaponIndex) {
      this.weaponIndex = snapshot.weaponIndex;
      this.drawWeapon();
    }

    if (
      this.health !== snapshot.health ||
      this.maxHealth !== snapshot.maxHealth
    ) {
      this.health = snapshot.health;
      this.maxHealth = Math.max(1, snapshot.maxHealth);
      this.drawHealthBar();
    }

    this.updateDeadState();
  }

  /** 本地预测位置/朝向，直接覆盖插值目标。 */
  public syncLocal(x: number, y: number, aim: number): void {
    this.serverVx = 0;
    this.serverVy = 0;
    this.x = x;
    this.y = y;
    this.targetX = x;
    this.targetY = y;
    this.currentAim = aim;
    this.targetAim = aim;
    this.hasSnapshot = true;
  }

  public refreshName(): void {
    this.nameText.text = localizedPlayerName(this.playerName);
  }

  public update(
    dt: number,
    now: number,
    usePrediction: boolean,
    estimatedServerTime = 0,
  ): void {
    if (!usePrediction && !this.isDead) {
      // 在最后一个快照上做有上限的航位推算，再平滑逼近。这样远程玩家
      // 不会永远落在服务器时间 80ms 之后；网络抖动时最多外推 80ms。
      const age = Math.max(
        0,
        Math.min(MAX_EXTRAPOLATION_SECONDS, (now - this.snapshotAt) / 1000),
      );
      const predictedX = this.targetX + this.serverVx * age;
      const predictedY = this.targetY + this.serverVy * age;
      const t = 1 - Math.exp(-REMOTE_LERP_K * dt);
      this.x += (predictedX - this.x) * t;
      this.y += (predictedY - this.y) * t;
      this.currentAim = lerpAngle(this.currentAim, this.targetAim, t);
    }

    if (this.isDead) {
      this.x = usePrediction ? this.x : this.targetX;
      this.y = usePrediction ? this.y : this.targetY;
      this.deadMarker.y = -10 + Math.sin(now * 0.006 + this.walkPhase) * 2;
      this.shield.visible = false;
      return;
    }

    const shielded = this.protectedUntil > estimatedServerTime;
    this.shield.visible = shielded;

    this.visual.rotation = this.currentAim;
    this.body.rotation = -this.currentAim;
    this.eyes.position.set(
      4 * Math.cos(this.currentAim),
      3 * Math.sin(this.currentAim),
    );
    this.eyes.scale.y = (now + this.walkPhase * 1000) % 4100 < 95 ? 0.09 : 1;
    this.weapon.scale.y = Math.cos(this.currentAim) < 0 ? -1 : 1;
    this.weapon.rotation =
      this.weaponIndex === 5 ? (this.animState === "attack" ? 0.55 : -0.65) : 0;
    this.weapon.x =
      5 + (this.animState === "attack" ? (this.isMeleeWeapon ? 9 : -3) : 0);

    const walking = this.animState === "walk";
    this.visual.y = walking ? Math.sin(now * 0.012 + this.walkPhase) * 2.5 : 0;

    const attacking = this.animState === "attack";
    this.visual.scale.set(attacking ? 1.06 : 1);
    this.weapon.alpha = attacking ? 1 : 0.92;

    this.blockArc.visible = this.animState === "block";
    this.attackArc.visible = attacking && this.isMeleeWeapon;

    if (this.animState === "hit") {
      this.flash.alpha = 0.22 + Math.abs(Math.sin(now * 0.045)) * 0.32;
      this.visual.x = Math.sin(now * 0.09) * 2;
    } else {
      this.flash.alpha = 0;
      this.visual.x = 0;
    }

    if (this.isLocal) {
      this.localRing.rotation = 0;
      this.localRing.alpha = 0.9;
    }
  }

  public getPosition(): { x: number; y: number } {
    return { x: this.x, y: this.y };
  }

  /**
   * 相机拉远后名字/血条会缩得很小；按反比放大，让头顶信息在屏幕上
   * 保持可读，同时不改变球体本身的大小。
   */
  public setCameraScale(scale: number): void {
    const k = Math.max(1, Math.min(1.7, 1 / Math.max(0.0001, scale)));
    if (Math.abs(k - this.uiScale) < 0.01) return;
    this.uiScale = k;
    this.nameText.scale.set(k);
    this.nameText.y = -60 - (k - 1) * 10;
    this.hpBar.scale.set(k);
    this.teamMark.x = -36 * k;
    this.hpBar.y = -44 * (1 - k);
    this.deadMarker.scale.set(k);
    this.deadMarker.y = -10 * (1 - k);
  }

  private updateDeadState(): void {
    const alive = !this.isDead;
    this.visual.visible = alive;
    this.shadow.visible = alive;
    this.nameText.visible = alive && !this.isLocal;
    this.hpBar.visible = alive && !this.isLocal;
    this.localRing.visible = this.isLocal && alive;
    this.deadMarker.visible = !alive;
    this.flash.visible = alive;
  }

  private drawBody(): void {
    const r = BODY_RADIUS;
    this.shadow
      .clear()
      .ellipse(2, 6, r * 0.92, r * 0.55)
      .fill({ color: INK, alpha: 0.18 });

    const g = this.body.clear();
    this.eyes.clear();
    const color = this.bodyColor;
    const edge = { color: INK, width: 2.5 };
    for (const side of [-1, 1]) {
      const x = side * 14;
      if (this.skin === 1) {
        g.poly([side * 6, -17, side * 21, -30, side * 23, -7])
          .fill(color)
          .stroke(edge);
        g.poly([side * 12, -17, side * 19, -24, side * 20, -13]).fill(0xf19594);
      } else if (this.skin === 2) {
        g.ellipse(side * 10, -24, 6, 13)
          .fill(color)
          .stroke(edge);
        g.ellipse(side * 10, -25, 2.7, 9).fill(0xffdae1);
      } else if (this.skin === 3) {
        g.circle(side * 17, -18, 9)
          .fill(color)
          .stroke(edge);
        g.circle(side * 17, -18, 5).fill(0x995839);
      }
      g.ellipse(x, 20, 10, 6).fill(color).stroke(edge);
    }
    g.circle(0, 0, r).fill(color).stroke(edge);
    g.arc(0, -1, r - 3, 0.34, 2.78).stroke({
      color: INK,
      width: 4,
      alpha: 0.12,
    });
    g.ellipse(-9, -16, 5, 2.5).fill({ color: 0xffffff, alpha: 0.42 });
    if (this.skin === 3) g.ellipse(0, 7, 10, 7).fill(0xffe6b7);
    for (const side of [-1, 1]) {
      const x = side * 7;
      g.ellipse(x, -3, 7.8, 10)
        .fill(0xffffff)
        .stroke({ color: INK, width: 1.4 });
      this.eyes
        .ellipse(x, -2, 3.6, 5.5)
        .fill(INK)
        .circle(x - 1, -4, 1.4)
        .fill(0xffffff);
      g.ellipse(side * 16, 6, 4, 2.5).fill({ color: 0xf77170, alpha: 0.75 });
    }
    g.moveTo(-4, 9)
      .quadraticCurveTo(0, 13, 4, 9)
      .stroke({ color: INK, width: 1.7, cap: "round" });
    this.teamMark
      .clear()
      .circle(0, 0, 6)
      .fill(0xffffff)
      .stroke({ color: INK, width: 1.5 });
    this.teamMark.position.set(-36 * this.uiScale, -41);
  }

  private drawWeapon(): void {
    const def = getWeapon(this.weaponIndex);
    const g = this.weapon.clear();
    const edge = { color: 0x17242c, width: 1.6 };
    const steel = 0x56646d,
      wood = 0xa76a40,
      brass = 0xe4b763;
    const part = (x: number, y: number, w: number, h: number, c: number) =>
      g.roundRect(x, y, w, h, 1.4).fill(c).stroke(edge);
    if (this.weaponIndex < 2) {
      const r = this.weaponIndex === 0 ? 8 : 11;
      part(18, -6, 10, 12, 0x753f30);
      g.circle(29, 0, r)
        .fill(this.weaponIndex === 0 ? 0xffeee1 : 0xd65741)
        .stroke(edge);
      g.ellipse(25, 5, 4, 5).fill(0xffd5aa).stroke(edge);
    } else if (this.weaponIndex === 5) {
      part(14, -3, 21, 6, 0x363134);
      for (let x = 16; x < 34; x += 4)
        g.moveTo(x, -2)
          .lineTo(x + 2, 2)
          .stroke({ color: brass, width: 1.4 });
      part(34, -8, 4, 16, brass);
      g.moveTo(38, -3)
        .quadraticCurveTo(78, -3, 96, -10)
        .quadraticCurveTo(94, 3, 38, 3)
        .closePath()
        .fill(0xb1c5d4)
        .stroke(edge);
      g.moveTo(39, 1)
        .quadraticCurveTo(78, 0, 90, -6)
        .stroke({ color: 0xffffff, width: 2 });
    } else {
      part(18, 0, 8, 14, wood);
      switch (this.weaponIndex) {
        case 2:
          part(15, -5, 30, 10, steel);
          part(39, -7, 3, 3, 0x26343a);
          for (let x = 17; x < 24; x += 3) g.rect(x, -4, 1, 6).fill(INK);
          break;
        case 3:
          part(34, -2, 34, 5, steel);
          part(63, -4, 7, 9, 0x344048);
          g.poly([32, 2, 40, 2, 44, 17, 35, 18]).fill(steel).stroke(edge);
          part(12, -5, 32, 11, 0x3b4547);
          part(41, -5, 16, 10, wood);
          part(23, -9, 10, 4, steel);
          break;
        case 4:
          part(34, -2, 46, 4, steel);
          part(75, -4, 10, 8, 0x303a41);
          part(12, -4, 41, 10, wood);
          part(22, -6, 23, 6, steel);
          part(30, -10, 6, 6, INK);
          part(20, -15, 28, 7, steel);
          part(42, -17, 7, 11, 0x303a41);
          g.rect(47, -15, 2, 7).fill(0x91e4ec);
          break;
        case 6:
          part(14, -6, 40, 13, 0x5c694d);
          part(42, -8, 24, 16, steel);
          part(62, -10, 6, 20, 0x2f393d);
          g.circle(34, 3, 12).fill(0x404d43).stroke(edge);
          g.circle(34, 3, 6).fill(steel).stroke(edge);
          part(27, -13, 10, 5, brass);
          break;
      }
      g.rect(17, -4, 20, 1.6).fill({ color: PAPER, alpha: 0.45 });
    }
    if (this.weaponIndex >= 2)
      g.circle(20, 8, 5).fill(this.bodyColor).stroke(edge);
    this.isMeleeWeapon = def.kind === "melee";
    if (this.isMeleeWeapon) {
      this.drawAttackArc(def.range, RED);
    } else {
      this.attackArc.clear();
    }
    this.lastWeaponDrawn = this.weaponIndex;
  }

  private drawAttackArc(range: number, color: number): void {
    const radius = Math.min(range, BODY_RADIUS * 3.4);
    this.attackArc.clear();
    this.attackArc.arc(0, 0, radius, -0.72, 0.72).stroke({
      width: 7,
      color,
      alpha: 0.9,
    });
    this.attackArc.arc(0, 0, radius - 8, -0.6, 0.6).stroke({
      width: 2,
      color: PAPER,
      alpha: 0.75,
    });
  }

  private drawHealthBar(): void {
    if (
      this.health === this.lastHealthDrawn &&
      this.maxHealth === this.lastMaxHealthDrawn
    ) {
      return;
    }
    this.lastHealthDrawn = this.health;
    this.lastMaxHealthDrawn = this.maxHealth;

    const width = 58;
    const height = 7;
    const ratio = Math.max(0, Math.min(1, this.health / this.maxHealth));

    this.hpBar.clear();
    this.hpBar.roundRect(-width / 2, -44, width, height, 1).fill({
      color: PAPER,
      alpha: 1,
    });
    this.hpBar.roundRect(-width / 2, -44, width, height, 1).stroke({
      width: 1.5,
      color: INK,
      alpha: 1,
    });

    if (ratio > 0) {
      this.hpBar
        .rect(-width / 2 + 1.5, -42.5, (width - 3) * ratio, height - 3)
        .fill({ color: healthColorOnPaper(ratio) });
    }
  }

  private drawLocalRing(): void {
    const ring = new Graphics();
    ring.circle(0, 0, BODY_RADIUS + 6).stroke({ color: 0xffffff, width: 2.5 });
    ring.poly([-5, 35, 5, 35, 0, 41]).fill(0xffffff);
    this.localRing.addChild(ring);
  }

  private drawShield(): void {
    const r = BODY_RADIUS + 7;
    this.shield.clear();
    const segments = 8;
    for (let i = 0; i < segments; i += 1) {
      const start = (Math.PI * 2 * i) / segments;
      this.shield
        .arc(0, 0, r, start, start + 0.5)
        .stroke({ width: 3, color: RED, alpha: 0.9 });
    }
    this.shield.visible = false;
  }

  private drawDeadMarker(): void {
    this.deadMarker.clear();
    this.deadMarker.circle(0, -10, 13).fill({ color: PAPER });
    this.deadMarker.circle(0, -10, 13).stroke({ width: 2.5, color: INK });
    this.deadMarker
      .moveTo(-5, -15)
      .lineTo(5, -5)
      .moveTo(5, -15)
      .lineTo(-5, -5)
      .stroke({ width: 2.5, color: RED_DEEP, alpha: 1 });
  }
}
