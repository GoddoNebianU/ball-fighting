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
  YELLOW,
  healthColorOnPaper,
} from "../../../ui/theme";
import { NETWORK_THEME, darkenColor } from "./NetworkTheme";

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

    this.visual.addChild(this.body, this.weapon, this.blockArc, this.attackArc);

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

    if (this.bodyColor !== snapshot.color) {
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
    this.hpBar.y = -44 * (1 - k);
    this.deadMarker.scale.set(k);
    this.deadMarker.y = -10 * (1 - k);
  }

  private updateDeadState(): void {
    const alive = !this.isDead;
    this.visual.visible = alive;
    this.shadow.visible = alive;
    this.nameText.visible = alive;
    this.hpBar.visible = alive;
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

    this.body.clear();

    this.body.circle(0, 0, r).fill({ color: this.bodyColor });
    this.body.circle(0, 0, r).stroke({ width: 3, color: INK, alpha: 1 });

    this.body
      .arc(0, 0, r - 5, Math.PI * 1.05, Math.PI * 1.55)
      .stroke({ width: r * 0.14, color: PAPER, alpha: 0.34 });

    // Eyes face +x; the whole visual rotates toward the aim angle.
    this.body.circle(r * 0.42, -r * 0.2, 5).fill({ color: PAPER });
    this.body.circle(r * 0.42, r * 0.2, 5).fill({ color: PAPER });
    this.body.circle(r * 0.54, -r * 0.2, 2.2).fill({ color: INK });
    this.body.circle(r * 0.54, r * 0.2, 2.2).fill({ color: INK });

    this.body
      .moveTo(r * 0.2, -r * 0.36)
      .lineTo(r * 0.44, -r * 0.28)
      .moveTo(r * 0.2, r * 0.36)
      .lineTo(r * 0.44, r * 0.28)
      .stroke({ width: 1.8, color: INK, alpha: 0.8 });

    const armColor = darkenColor(this.bodyColor, 0x1c1c1c);
    this.body.circle(-r * 0.72, -r * 0.62, 6.5).fill({ color: armColor });
    this.body.circle(-r * 0.72, -r * 0.62, 6.5).stroke({
      width: 1.5,
      color: INK,
    });
    this.body.circle(-r * 0.72, r * 0.62, 6.5).fill({ color: armColor });
    this.body.circle(-r * 0.72, r * 0.62, 6.5).stroke({
      width: 1.5,
      color: INK,
    });
  }

  private drawWeapon(): void {
    const def = getWeapon(this.weaponIndex);
    const r = BODY_RADIUS;
    const g = this.weapon;
    const armColor = darkenColor(this.bodyColor, 0x1c1c1c);

    g.clear();

    g.circle(r * 0.62, 5, 6).fill({ color: armColor });
    g.circle(r * 0.62, 5, 6).stroke({ width: 1.5, color: INK });

    if (def.kind === "melee") {
      const fistRadius = this.weaponIndex === 0 ? 8 : 11;
      const fistX = r + fistRadius - 4;
      g.circle(fistX, 0, fistRadius).fill({ color: PAPER });
      g.circle(fistX, 0, fistRadius).stroke({ width: 2.5, color: INK });
      g.moveTo(fistX - fistRadius * 0.55, -fistRadius * 0.25)
        .lineTo(fistX + fistRadius * 0.35, -fistRadius * 0.25)
        .moveTo(fistX - fistRadius * 0.55, fistRadius * 0.1)
        .lineTo(fistX + fistRadius * 0.35, fistRadius * 0.1)
        .stroke({ width: 1.5, color: INK, alpha: 0.65 });
    } else if (this.weaponIndex === 2) {
      g.roundRect(r + 2, 2, 6, 10, 1).fill({ color: armColor });
      g.roundRect(r - 3, -3, 24, 6, 1).fill({ color: INK });
      g.roundRect(r - 3, -3, 24, 6, 1).stroke({ width: 1, color: INK });
      g.roundRect(r + 2, -1.5, 12, 1.5, 0.5).fill({
        color: PAPER,
        alpha: 0.55,
      });
      g.circle(r + 21, 0, 2).fill({ color: RED });
    } else if (this.weaponIndex === 3) {
      g.roundRect(r - 4, -4, 31, 8, 1).fill({ color: INK });
      g.roundRect(r + 2, 4, 8, 10, 1).fill({ color: armColor });
      g.roundRect(r + 23, -2, 9, 4, 1).fill({ color: RED_DEEP });
      g.roundRect(r - 2, -2, 16, 2, 0.5).fill({
        color: PAPER,
        alpha: 0.5,
      });
    } else if (this.weaponIndex === 4) {
      g.roundRect(r - 6, -2.5, 42, 5, 1).fill({ color: INK });
      g.roundRect(r + 8, -8, 12, 3, 1).fill({ color: YELLOW });
      g.roundRect(r + 2, 2, 7, 9, 1).fill({ color: armColor });
      g.roundRect(r + 30, -1, 7, 2, 0.5).fill({ color: PAPER });
      g.rect(r + 16, -1.5, 8, 1.5).fill({ color: PAPER, alpha: 0.6 });
    } else {
      g.circle(r + 4, 0, 5).fill({ color: INK });
    }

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
    ring.circle(0, 0, BODY_RADIUS + 9).stroke({
      width: 2.5,
      color: RED_DEEP,
      alpha: 0.95,
    });
    ring.circle(0, 0, BODY_RADIUS + 14).stroke({
      width: 1,
      color: RED_DEEP,
      alpha: 0.35,
    });
    for (let i = 0; i < 4; i += 1) {
      const angle = (Math.PI / 2) * i;
      ring
        .moveTo(
          Math.cos(angle) * (BODY_RADIUS + 5),
          Math.sin(angle) * (BODY_RADIUS + 5),
        )
        .lineTo(
          Math.cos(angle) * (BODY_RADIUS + 13),
          Math.sin(angle) * (BODY_RADIUS + 13),
        )
        .stroke({ width: 3, color: RED_DEEP, alpha: 1 });
    }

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
