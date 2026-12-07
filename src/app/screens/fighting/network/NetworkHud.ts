/**
 * In-match HUD.
 *
 * One visual language, no decoration without information:
 * room + status, timer, scoreboard, vitals, respawn/countdown overlays,
 * transient hit/kill feedback and a small chat feed.
 */

import { Container, Graphics, Text } from "pixi.js";
import type { ChatMessagePayload } from "@shared/net/protocol";
import type { GameSnapshot, GameStatus } from "@shared/sim/types";
import { getWeapon } from "@shared/sim/weapons";

import {
  FONT_MONO,
  PALETTE,
  drawSurface,
  healthColor,
  mixColor,
} from "../../../ui/theme";

import { NETWORK_THEME } from "./NetworkTheme";

const SCORE_ROWS = 10;
const FEED_ROWS = 5;
const CHAT_ROWS = 5;
const SHOW_SCORE_MIN_WIDTH = 880;
const SCORE_WIDTH = 284;

const VITALS_W = 232;
const VITALS_H = 90;
const VITALS_PAD = 12;
const VITALS_BAR_W = VITALS_W - VITALS_PAD * 2;
const HP_SEGMENTS = 20;
const SLOT_GAP = 3;

export interface AimGuide {
  /** Screen-space start (local player centre). */
  x0: number;
  y0: number;
  /** Screen-space end (weapon range, clipped to the arena). */
  x1: number;
  y1: number;
  color: number;
}

export interface HudFrame {
  snapshot: GameSnapshot | null;
  status: GameStatus;
  roomName: string;
  connected: boolean;
  localId: string | null;
  pointer: { x: number; y: number };
  estimatedServerTime: number;
  latencyMs: number | null;
  now: number;
  aimGuide?: AimGuide | null;
}

interface ScoreRow {
  root: Container;
  bg: Graphics;
  name: Text;
  kills: Text;
  deaths: Text;
  highlighted: boolean;
}

interface ChatLine {
  node: Text;
  at: number;
}

function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const STATUS_LABEL: Record<GameStatus, string> = {
  waiting: "等待开始",
  countdown: "准备中",
  playing: "对战中",
  finished: "已结束",
};

const STATUS_COLOR: Record<GameStatus, number> = {
  waiting: PALETTE.textMuted,
  countdown: PALETTE.gold,
  playing: PALETTE.success,
  finished: PALETTE.danger,
};

export class NetworkHud extends Container {
  private viewW = 1280;
  private viewH = 720;
  private touchMode = false;
  private compact = false;
  private crosshairVisible = true;

  private readonly timerText: Text;
  private readonly timerSub: Text;
  private readonly timerPanel = new Graphics();
  private readonly timerProgress = new Graphics();
  private lastTimerProgress = "";

  private readonly roomPill = new Graphics();
  private readonly roomDot = new Graphics();
  private readonly roomText: Text;
  private readonly roomKey: { value: string; color: number } = {
    value: "",
    color: 0,
  };

  private readonly scorePanel = new Graphics();
  private readonly scoreHeader: Text;
  private readonly scoreHeaderK: Text;
  private readonly scoreHeaderD: Text;
  private readonly scoreRows: ScoreRow[] = [];
  private readonly feedTitle: Text;
  private readonly feedRows: Text[] = [];
  private lastScoreCount = -1;

  private readonly vitals = new Container();
  private readonly vitalsBg = new Graphics();
  private readonly hpFill = new Graphics();
  private hpValue!: Text;
  private kdText!: Text;
  private weaponText!: Text;
  private ammoText!: Text;
  private readonly reloadFill = new Graphics();
  private readonly slotBoxes = new Graphics();
  private lastWeaponIndex = -1;
  private lastKdText = "";
  private lastHpRatio = -1;
  private lastHpText = "";
  private lastAmmoText = "";
  private lastWeaponLabel = "";
  private lastReloading = false;
  private reloadVisible = false;
  private reloadStartedAt = 0;

  private readonly crosshair = new Container();
  private readonly aimLine = new Graphics();
  private aimLineKey = "";
  private readonly hitmarker = new Graphics();
  private hitUntil = 0;
  private readonly killConfirm: Text;
  private killUntil = 0;

  private readonly damageFlash = new Graphics();
  private readonly damageDir = new Graphics();
  private damageDirAngle = 0;
  private damageDirUntil = 0;
  private readonly lowHealth = new Graphics();
  private damageAlpha = 0;
  private lowHealthAlpha = 0;

  private readonly topScrim = new Graphics();
  private readonly bottomScrim = new Graphics();

  private readonly countdownLayer = new Container();
  private readonly countdownDim = new Graphics();
  private readonly countdownRing = new Graphics();
  private countdownText!: Text;
  private countdownHint!: Text;
  private countdownShownAt = 0;

  private readonly respawnLayer = new Container();
  private readonly respawnDim = new Graphics();
  private readonly respawnPanel = new Graphics();
  private respawnTitle!: Text;
  private respawnText!: Text;

  private readonly bannerLayer = new Container();
  private readonly bannerBg = new Graphics();
  private bannerText!: Text;
  private bannerKey: string | null = null;
  private bannerTone: "danger" | "warning" | "info" = "danger";

  private readonly chatFeed = new Container();
  private readonly chatLines: ChatLine[] = [];
  private lastScoreHeight = 0;

  constructor() {
    super();

    this.timerText = new Text({
      text: "--:--",
      style: {
        fontFamily: FONT_MONO,
        fontSize: 30,
        fontWeight: "700",
        fill: PALETTE.text,
      },
    });
    this.timerText.anchor.set(0.5, 0);
    this.timerSub = this.makeText("等待开始", 11, PALETTE.textMuted, "600");
    this.timerSub.anchor.set(0.5, 0);

    this.roomText = this.makeText("", 12, PALETTE.text, "600");
    this.roomText.anchor.set(0, 0.5);

    this.killConfirm = new Text({
      text: "",
      style: {
        fontFamily: NETWORK_THEME.font.family,
        fontSize: 22,
        fontWeight: "800",
        fill: PALETTE.gold,
        stroke: { color: 0x030710, width: 4 },
      },
    });
    this.killConfirm.anchor.set(0.5);

    this.scoreHeader = this.makeText("玩家", 10, PALETTE.textMuted, "700");
    this.scoreHeaderK = this.makeText("K", 10, PALETTE.textMuted, "700");
    this.scoreHeaderK.anchor.set(0.5, 0);
    this.scoreHeaderD = this.makeText("D", 10, PALETTE.textMuted, "700");
    this.scoreHeaderD.anchor.set(0.5, 0);

    for (let i = 0; i < SCORE_ROWS; i += 1) {
      const root = new Container();
      const bg = new Graphics();
      const name = this.makeText("", 12, PALETTE.text, "600");
      const kills = new Text({
        text: "",
        style: {
          fontFamily: FONT_MONO,
          fontSize: 12,
          fontWeight: "700",
          fill: PALETTE.text,
        },
      });
      const deaths = new Text({
        text: "",
        style: {
          fontFamily: FONT_MONO,
          fontSize: 12,
          fontWeight: "500",
          fill: PALETTE.textMuted,
        },
      });
      name.anchor.set(0, 0.5);
      name.position.set(10, 10);
      kills.anchor.set(0.5, 0.5);
      kills.position.set(214, 10);
      deaths.anchor.set(0.5, 0.5);
      deaths.position.set(250, 10);
      root.addChild(bg, name, kills, deaths);
      root.visible = false;
      this.addChild(root);
      this.scoreRows.push({
        root,
        bg,
        name,
        kills,
        deaths,
        highlighted: false,
      });
    }

    this.feedTitle = this.makeText("击杀", 10, PALETTE.textMuted, "700");
    this.feedTitle.anchor.set(1, 0);
    this.feedTitle.visible = false;
    this.addChild(this.feedTitle);

    for (let i = 0; i < FEED_ROWS; i += 1) {
      const row = this.makeText("", 11, PALETTE.textDim);
      row.anchor.set(1, 0);
      row.visible = false;
      this.addChild(row);
      this.feedRows.push(row);
    }

    this.buildVitals();
    this.buildCrosshair();
    this.buildCountdown();
    this.buildRespawn();
    this.buildBanner();

    this.addChild(
      this.damageFlash,
      this.damageDir,
      this.lowHealth,
      this.topScrim,
      this.bottomScrim,
      this.aimLine,
      this.timerPanel,
      this.timerProgress,
      this.timerText,
      this.timerSub,
      this.roomPill,
      this.roomDot,
      this.roomText,
      this.scorePanel,
      this.scoreHeader,
      this.scoreHeaderK,
      this.scoreHeaderD,
      this.vitals,
      this.chatFeed,
      this.crosshair,
      this.hitmarker,
      this.killConfirm,
      this.countdownLayer,
      this.respawnLayer,
      this.bannerLayer,
    );

    // Score rows and the kill feed were created before the scrims; move them
    // above so the top gradient never dims the information layer.
    for (const row of this.scoreRows) this.addChild(row.root);
    this.addChild(this.feedTitle);
    for (const row of this.feedRows) this.addChild(row);

    this.setChildIndex(this.damageFlash, 0);
    this.setChildIndex(this.damageDir, 1);
    this.setChildIndex(this.lowHealth, 2);
    this.setChildIndex(this.topScrim, 3);
    this.setChildIndex(this.bottomScrim, 4);

    this.damageFlash.alpha = 0;
    this.damageDir.alpha = 0;
    this.lowHealth.alpha = 0;
    this.hitmarker.alpha = 0;
    this.killConfirm.alpha = 0;
    this.countdownLayer.visible = false;
    this.respawnLayer.visible = false;
    this.bannerLayer.visible = false;
    this.crosshair.visible = this.crosshairVisible;
  }

  public setViewport(width: number, height: number): void {
    this.viewW = Math.max(1, width);
    this.viewH = Math.max(1, height);
    this.layout();
  }

  public setTouchMode(active: boolean): void {
    if (this.touchMode === active) return;
    this.touchMode = active;
    this.layout();
  }

  public setCrosshairVisible(visible: boolean): void {
    this.crosshairVisible = visible;
    this.crosshair.visible = visible;
  }

  public update(dt: number, frame: HudFrame): void {
    this.damageAlpha = Math.max(0, this.damageAlpha - dt * 1.9);
    this.damageFlash.alpha = this.damageAlpha;
    this.crosshair.position.set(frame.pointer.x, frame.pointer.y);
    this.hitmarker.position.set(frame.pointer.x, frame.pointer.y);
    this.updateFeedback(frame.now);
    this.updateDamageDir(frame.now);
    this.updateAimGuide(frame.aimGuide ?? null);
    this.updateRoom(frame);
    this.updateCountdown(frame.now);
    this.updateChat(frame.now);

    if (!frame.snapshot) {
      this.setTimer("--:--", "等待开始", PALETTE.textMuted);
      this.clearScores();
      this.clearFeed();
      this.clearTimerProgress();
      this.updateVitals(null, frame);
      this.updateLowHealth(1, false);
      this.respawnLayer.visible = false;
      return;
    }

    this.updateTimer(frame.snapshot, frame.latencyMs);
    this.updateScoreboard(frame.snapshot, frame.localId);
    this.updateFeed(frame.snapshot, frame.estimatedServerTime);
    this.updateVitals(frame.snapshot, frame);
    this.updateRespawn(frame);

    const local =
      frame.snapshot.players.find((player) => player.id === frame.localId) ??
      null;
    this.updateLowHealth(
      local ? local.health / Math.max(1, local.maxHealth) : 1,
      !!local && !local.isDead && frame.status === "playing",
    );
  }

  public showCountdown(value: number): void {
    this.countdownLayer.visible = true;
    this.countdownText.text = String(Math.max(0, Math.ceil(value)));
    this.countdownShownAt = performance.now();
  }

  public hideCountdown(): void {
    this.countdownLayer.visible = false;
  }

  public setBanner(
    text: string | null,
    tone: "danger" | "warning" | "info" = "danger",
  ): void {
    const key = text === null ? null : `${tone}:${text}`;
    if (key === this.bannerKey) return;
    this.bannerKey = key;
    this.bannerTone = tone;

    if (text === null) {
      this.bannerLayer.visible = false;
      return;
    }

    this.bannerLayer.visible = true;
    this.bannerText.text = text;
    this.drawBanner();
  }

  /** angle：攻击者相对本地玩家的世界方向，用于屏幕边缘受击指示。 */
  public flashDamage(angle: number | null = null): void {
    this.damageAlpha = 0.32;
    this.damageFlash.alpha = this.damageAlpha;
    if (angle === null || !Number.isFinite(angle)) return;
    this.damageDirAngle = angle;
    this.damageDirUntil = performance.now() + 900;
    this.drawDamageDir();
  }

  /** Flash the crosshair hit marker; killing blows turn it red/gold. */
  public showHitmarker(kill = false): void {
    this.hitUntil = performance.now() + (kill ? 320 : 170);
    this.drawHitmarker(kill ? PALETTE.gold : PALETTE.white);
  }

  /** Centre-screen kill confirmation. */
  public showKillConfirm(victimName: string): void {
    this.killConfirm.text = `击杀 ${truncate(victimName, 12)}`;
    this.killUntil = performance.now() + 1300;
    this.killConfirm.alpha = 1;
    this.killConfirm.scale.set(1.12);
  }

  public pushChat(message: ChatMessagePayload, localId: string | null): void {
    const own = message.playerId === localId;
    const line = new Text({
      text: `${truncate(message.playerName, 8)}：${truncate(
        message.message,
        this.touchMode ? 18 : 42,
      )}`,
      style: {
        fontFamily: NETWORK_THEME.font.family,
        fontSize: 12,
        fontWeight: own ? "700" : "500",
        fill: own ? PALETTE.accent : PALETTE.textDim,
        stroke: { color: 0x030710, width: 3 },
      },
    });
    line.anchor.set(0, 1);
    this.chatFeed.addChild(line);
    this.chatLines.push({ node: line, at: performance.now() });

    while (this.chatLines.length > CHAT_ROWS) {
      const oldest = this.chatLines.shift();
      if (oldest) {
        oldest.node.removeFromParent();
        oldest.node.destroy();
      }
    }
    this.layoutChat();
  }

  public reset(): void {
    this.lastWeaponIndex = -1;
    this.lastHpRatio = -1;
    this.lastHpText = "";
    this.lastAmmoText = "";
    this.lastWeaponLabel = "";
    this.lastReloading = false;
    this.reloadVisible = false;
    this.reloadStartedAt = 0;
    this.damageAlpha = 0;
    this.lowHealthAlpha = 0;
    this.damageFlash.alpha = 0;
    this.damageDir.alpha = 0;
    this.damageDirUntil = 0;
    this.lowHealth.alpha = 0;
    this.hitUntil = 0;
    this.hitmarker.alpha = 0;
    this.killUntil = 0;
    this.killConfirm.alpha = 0;
    this.lastTimerText = "";
    this.lastTimerColor = -1;
    this.lastTimerProgress = "";
    this.timerProgress.clear();
    this.lastScoreCount = -1;
    this.lastScoreHeight = 0;
    this.roomKey.value = "";
    this.roomKey.color = 0;

    this.setTimer("--:--", "等待开始", PALETTE.textMuted);
    this.clearScores();
    this.clearFeed();
    this.clearChat();
    this.updateVitals(null, {
      snapshot: null,
      status: "waiting",
      roomName: "",
      connected: true,
      localId: null,
      pointer: this.crosshair.position,
      estimatedServerTime: 0,
      latencyMs: null,
      now: performance.now(),
    });
    this.hideCountdown();
    this.respawnLayer.visible = false;
    this.bannerKey = null;
    this.bannerLayer.visible = false;
  }

  private lastTimerText = "";
  private lastTimerColor = -1;

  private setTimer(text: string, sub: string, color: number): void {
    if (text !== this.lastTimerText) {
      this.lastTimerText = text;
      this.timerText.text = text;
    }
    if (color !== this.lastTimerColor) {
      this.lastTimerColor = color;
      this.timerText.style.fill = color;
    }
    if (this.timerSub.text !== sub) this.timerSub.text = sub;
  }

  private buildVitals(): void {
    this.vitalsBg.clear();
    drawSurface(this.vitalsBg, VITALS_W, VITALS_H, {
      fill: PALETTE.panel,
      alpha: 0.92,
      accent: PALETTE.accent,
      radius: 12,
    });
    this.vitalsBg
      .moveTo(VITALS_PAD, 44)
      .lineTo(VITALS_W - VITALS_PAD, 44)
      .stroke({ width: 1, color: PALETTE.line, alpha: 0.55 });

    this.hpValue = new Text({
      text: "— / —",
      style: {
        fontFamily: FONT_MONO,
        fontSize: 18,
        fontWeight: "700",
        fill: PALETTE.text,
      },
    });
    this.hpValue.position.set(VITALS_PAD, 5);

    this.kdText = this.makeText("", 9, PALETTE.textMuted, "600");
    this.kdText.anchor.set(1, 0);
    this.kdText.position.set(VITALS_W - VITALS_PAD, 10);

    this.weaponText = this.makeText("—", 11, PALETTE.textDim, "600");
    this.weaponText.position.set(VITALS_PAD, 49);

    this.ammoText = new Text({
      text: "--",
      style: {
        fontFamily: FONT_MONO,
        fontSize: 24,
        fontWeight: "700",
        fill: PALETTE.gold,
      },
    });
    this.ammoText.anchor.set(1, 0);
    this.ammoText.position.set(VITALS_W - VITALS_PAD, 41);

    this.reloadFill.position.set(VITALS_PAD, 70);
    this.slotBoxes.position.set(VITALS_PAD, 78);

    this.vitals.addChild(
      this.vitalsBg,
      this.hpFill,
      this.hpValue,
      this.kdText,
      this.weaponText,
      this.ammoText,
      this.reloadFill,
      this.slotBoxes,
    );
  }

  private buildCrosshair(): void {
    const g = new Graphics();
    g.circle(0, 0, 11).stroke({ width: 3, color: 0x000000, alpha: 0.35 });
    g.circle(0, 0, 11).stroke({
      width: 1.4,
      color: PALETTE.accent,
      alpha: 0.95,
    });
    g.circle(0, 0, 1.7).fill({ color: PALETTE.white });
    const arms: Array<[number, number, number, number]> = [
      [-17, 0, -7, 0],
      [7, 0, 17, 0],
      [0, -17, 0, -7],
      [0, 7, 0, 17],
    ];
    for (const [x1, y1, x2, y2] of arms) {
      g.moveTo(x1, y1).lineTo(x2, y2).stroke({
        width: 3,
        color: 0x000000,
        alpha: 0.32,
      });
    }
    for (const [x1, y1, x2, y2] of arms) {
      g.moveTo(x1, y1).lineTo(x2, y2).stroke({
        width: 1.4,
        color: PALETTE.accent,
        alpha: 1,
      });
    }
    this.crosshair.addChild(g);
  }

  private buildCountdown(): void {
    this.countdownHint = this.makeText("准备战斗", 13, PALETTE.textDim, "600");
    this.countdownHint.anchor.set(0.5);
    this.countdownText = new Text({
      text: "3",
      style: {
        fontFamily: FONT_MONO,
        fontSize: 92,
        fontWeight: "700",
        fill: PALETTE.text,
      },
    });
    this.countdownText.anchor.set(0.5);

    this.countdownLayer.addChild(
      this.countdownDim,
      this.countdownRing,
      this.countdownText,
      this.countdownHint,
    );
  }

  private buildRespawn(): void {
    this.respawnTitle = this.makeText("阵亡", 26, PALETTE.danger, "800");
    this.respawnTitle.anchor.set(0.5);
    this.respawnText = this.makeText("3 秒后复活", 13, PALETTE.text, "600");
    this.respawnText.anchor.set(0.5);

    this.respawnLayer.addChild(
      this.respawnDim,
      this.respawnPanel,
      this.respawnTitle,
      this.respawnText,
    );
  }

  private buildBanner(): void {
    this.bannerText = this.makeText("", 12, PALETTE.text, "700");
    this.bannerText.anchor.set(0.5);
    this.bannerLayer.addChild(this.bannerBg, this.bannerText);
  }

  private layout(): void {
    const w = this.viewW;
    const h = this.viewH;
    const compact = this.touchMode || w < 720;
    this.compact = compact;

    this.timerPanel.clear();
    const timerWidth = compact ? 132 : 168;
    const timerHeight = compact ? 60 : 68;
    const timerX = w / 2 - timerWidth / 2;
    const timerY = compact ? 8 : 10;
    this.timerPanel.position.set(timerX, timerY);
    drawSurface(this.timerPanel, timerWidth, timerHeight, {
      fill: PALETTE.panel,
      alpha: 0.9,
      accent: PALETTE.accent,
      radius: 11,
    });
    this.timerText.style.fontSize = compact ? 22 : 28;
    this.timerText.position.set(w / 2, timerY + (compact ? 6 : 8));
    this.timerSub.style.fontSize = compact ? 10 : 11;
    this.timerSub.position.set(w / 2, timerY + (compact ? 36 : 43));
    this.timerProgress.position.set(timerX + 14, timerY + timerHeight - 9);

    const roomWidth = compact ? 142 : 206;
    this.roomPill.position.set(16, 12);
    if (!this.touchMode) {
      drawSurface(this.roomPill, roomWidth, 30, {
        fill: PALETTE.panel,
        alpha: 0.78,
        radius: 8,
      });
      this.roomDot.position.set(28, 27);
      this.roomText.position.set(40, 27);
    }
    this.roomPill.visible = !this.touchMode;
    this.roomDot.visible = !this.touchMode;
    this.roomText.visible = !this.touchMode;

    const showScores = !compact && w >= SHOW_SCORE_MIN_WIDTH;
    this.scorePanel.visible = showScores;
    this.scoreHeader.visible = showScores;
    this.scoreHeaderK.visible = showScores;
    this.scoreHeaderD.visible = showScores;
    if (!showScores) {
      for (const row of this.scoreRows) row.root.visible = false;
      this.clearFeed();
    }

    this.scorePanel.position.set(w - 16 - SCORE_WIDTH, 12);
    this.scoreHeader.position.set(w - 16 - SCORE_WIDTH + 10, 20);
    this.scoreHeaderK.position.set(w - 16 - SCORE_WIDTH + 214, 20);
    this.scoreHeaderD.position.set(w - 16 - SCORE_WIDTH + 250, 20);
    for (let i = 0; i < this.scoreRows.length; i += 1) {
      this.scoreRows[i].root.position.set(w - 16 - SCORE_WIDTH, 40 + i * 20);
    }
    this.layoutFeed();

    this.vitals.position.set(compact ? 12 : 16, this.touchMode ? 78 : h - 128);
    this.vitals.scale.set(compact ? 0.88 : 1);

    this.layoutChat();

    this.topScrim.clear();
    const scrim = compact ? 64 : 78;
    const scrimBands = 5;
    for (let i = 0; i < scrimBands; i += 1) {
      this.topScrim
        .rect(0, (scrim * i) / scrimBands, w, scrim / scrimBands + 1)
        .fill({
          color: PALETTE.bg0,
          alpha: 0.5 * (1 - i / scrimBands),
        });
    }
    this.bottomScrim.clear();
    if (!compact) {
      const bottom = 132;
      for (let i = 0; i < scrimBands; i += 1) {
        this.bottomScrim
          .rect(
            0,
            h - bottom + (bottom * i) / scrimBands,
            w,
            bottom / scrimBands + 1,
          )
          .fill({
            color: PALETTE.bg0,
            alpha: 0.34 * (1 - i / scrimBands),
          });
      }
    }

    this.drawEdgeVignette(this.damageFlash, PALETTE.danger, 0.4);
    this.drawEdgeVignette(this.lowHealth, PALETTE.danger, 0.55);
    this.damageDir.position.set(w / 2, h / 2);

    this.countdownDim.clear();
    this.countdownDim.rect(0, 0, w, h).fill({
      color: PALETTE.bg0,
      alpha: 0.52,
    });
    this.countdownRing.clear();
    this.countdownRing
      .circle(w / 2, h / 2, 86)
      .stroke({ width: 1.5, color: PALETTE.accent, alpha: 0.32 });
    this.countdownRing
      .circle(w / 2, h / 2, 120)
      .stroke({ width: 1, color: PALETTE.accent, alpha: 0.12 });
    this.countdownText.position.set(w / 2, h / 2 - 8);
    this.countdownHint.position.set(w / 2, h / 2 + 58);

    this.layoutRespawn();
    this.killConfirm.position.set(w / 2, h * 0.3);
    this.bannerText.position.set(w / 2, 84);
    this.drawBanner();
  }

  /** 屏幕四边渐隐光带：受击/低血量共用，避免整屏盖一层纯色。 */
  private drawEdgeVignette(g: Graphics, color: number, strength: number): void {
    const w = this.viewW;
    const h = this.viewH;
    g.clear();
    const edge = Math.min(64, Math.min(w, h) * 0.13);
    const bands = 5;
    for (let i = 0; i < bands; i += 1) {
      const alpha = strength * (1 - i / bands);
      const band = edge / bands + 1;
      const inset = (edge * i) / bands;
      g.rect(0, inset, w, band).fill({ color, alpha });
      g.rect(0, h - inset - band, w, band).fill({ color, alpha });
      const side = band * 0.8;
      const sideInset = inset * 0.8;
      g.rect(sideInset, 0, side, h).fill({ color, alpha: alpha * 0.8 });
      g.rect(w - sideInset - side, 0, side, h).fill({
        color,
        alpha: alpha * 0.8,
      });
    }
  }

  private layoutRespawn(): void {
    const w = this.viewW;
    const h = this.viewH;
    const panelW = 280;
    const panelH = 108;
    const x = w / 2 - panelW / 2;
    const y = h / 2 - panelH / 2;

    this.respawnDim.clear();
    this.respawnDim.rect(0, 0, w, h).fill({
      color: PALETTE.bg0,
      alpha: 0.34,
    });
    this.respawnPanel.clear();
    drawSurface(this.respawnPanel, panelW, panelH, {
      fill: PALETTE.panel,
      alpha: 0.96,
      border: mixColor(PALETTE.line, PALETTE.danger, 0.4),
      accent: PALETTE.danger,
    });
    this.respawnPanel.position.set(x, y);
    this.respawnTitle.position.set(w / 2, y + 38);
    this.respawnText.position.set(w / 2, y + 76);
  }

  private drawBanner(): void {
    const w = this.viewW;
    const width = Math.min(this.compact ? 340 : 520, w - 24);
    const height = 36;
    const x = w / 2 - width / 2;
    const y = this.compact ? 74 : 80;
    const color =
      this.bannerTone === "danger"
        ? PALETTE.danger
        : this.bannerTone === "warning"
          ? PALETTE.gold
          : PALETTE.accent;

    this.bannerBg.clear();
    drawSurface(this.bannerBg, width, height, {
      fill: PALETTE.panel,
      alpha: 0.94,
      border: mixColor(PALETTE.line, color, 0.55),
      radius: 9,
    });
    this.bannerBg.position.set(x, y);
    this.bannerText.position.set(w / 2, y + height / 2);
  }

  private updateAimGuide(guide: AimGuide | null): void {
    const g = this.aimLine;
    const dx = guide ? guide.x1 - guide.x0 : 0;
    const dy = guide ? guide.y1 - guide.y0 : 0;
    const length = Math.hypot(dx, dy);

    if (!guide || length < 12) {
      if (this.aimLineKey !== "") {
        this.aimLineKey = "";
        g.clear();
      }
      return;
    }

    const key = `${Math.round(guide.x0)},${Math.round(guide.y0)},${Math.round(guide.x1)},${Math.round(guide.y1)},${guide.color}`;
    if (key === this.aimLineKey) return;
    this.aimLineKey = key;

    g.clear();
    const ux = dx / length;
    const uy = dy / length;
    const start = Math.min(24, length * 0.4);
    const dashes = Math.min(30, Math.max(5, Math.floor((length - start) / 15)));
    const step = (length - start) / dashes;
    const dash = Math.min(7, step * 0.5);

    for (let i = 0; i < dashes; i += 1) {
      const from = start + i * step;
      const to = from + dash;
      g.moveTo(guide.x0 + ux * from, guide.y0 + uy * from)
        .lineTo(guide.x0 + ux * to, guide.y0 + uy * to)
        .stroke({
          width: 1.5,
          color: guide.color,
          alpha: 0.42 - (i / dashes) * 0.24,
        });
    }

    g.circle(guide.x1, guide.y1, 3).stroke({
      width: 1.2,
      color: guide.color,
      alpha: 0.4,
    });
  }

  private updateFeedback(now: number): void {
    if (this.hitUntil > now) {
      const remaining = (this.hitUntil - now) / 170;
      this.hitmarker.alpha = Math.min(1, remaining);
    } else if (this.hitmarker.alpha > 0) {
      this.hitmarker.alpha = 0;
    }

    if (this.killUntil > now) {
      const remaining = (this.killUntil - now) / 1300;
      this.killConfirm.alpha = Math.min(1, remaining * 2.2);
      const scale = 1 + (1 - Math.max(0, remaining)) * 0.04;
      this.killConfirm.scale.set(scale);
    } else if (this.killConfirm.alpha > 0) {
      this.killConfirm.alpha = 0;
    }
  }

  private updateDamageDir(now: number): void {
    if (this.damageDirUntil <= now) {
      if (this.damageDir.alpha > 0) this.damageDir.alpha = 0;
      return;
    }
    const remaining = (this.damageDirUntil - now) / 900;
    this.damageDir.alpha = Math.min(1, remaining * 2.4);
  }

  private drawDamageDir(): void {
    const g = this.damageDir;
    const a = this.damageDirAngle;
    const halfW = this.viewW / 2;
    const halfH = this.viewH / 2;
    const ax = Math.abs(Math.cos(a));
    const ay = Math.abs(Math.sin(a));
    const edge =
      Math.min(
        ax > 1e-4 ? halfW / ax : Number.POSITIVE_INFINITY,
        ay > 1e-4 ? halfH / ay : Number.POSITIVE_INFINITY,
      ) - 34;

    g.clear();
    if (edge <= 8) return;
    g.arc(0, 0, edge, a - 0.3, a + 0.3).stroke({
      width: 5,
      color: PALETTE.danger,
      alpha: 0.85,
    });
    g.arc(0, 0, edge - 8, a - 0.24, a + 0.24).stroke({
      width: 2,
      color: PALETTE.danger,
      alpha: 0.35,
    });
    g.alpha = 1;
  }

  private updateRoom(frame: HudFrame): void {
    const statusLabel = frame.connected ? STATUS_LABEL[frame.status] : "重连中";
    const statusColor = frame.connected
      ? STATUS_COLOR[frame.status]
      : PALETTE.danger;
    const roomName = truncate(
      frame.roomName || "竞技场",
      this.compact ? 8 : 14,
    );
    const key = `${roomName}|${statusLabel}|${statusColor}|${this.compact}`;
    if (key === this.roomKey.value) return;
    this.roomKey.value = key;
    this.roomKey.color = statusColor;

    this.roomText.text = `${roomName} · ${statusLabel}`;
    this.roomText.style.fill =
      statusColor === PALETTE.danger ? PALETTE.danger : PALETTE.text;

    this.roomDot.clear();
    this.roomDot.circle(0, 0, 4).fill({ color: statusColor });

    this.roomPill.clear();
    const roomWidth = this.compact ? 142 : 206;
    drawSurface(this.roomPill, roomWidth, 30, {
      fill: PALETTE.panel,
      alpha: 0.78,
      radius: 8,
      border: mixColor(PALETTE.line, statusColor, 0.25),
    });
  }

  private updateCountdown(now: number): void {
    if (!this.countdownLayer.visible) return;
    const elapsed = (now - this.countdownShownAt) / 1000;
    const scale = 1.12 - Math.min(0.12, elapsed * 0.7);
    this.countdownText.scale.set(scale);
    this.countdownText.alpha = 0.6 + Math.min(0.4, elapsed * 1.8);
  }

  private updateTimer(snapshot: GameSnapshot, latencyMs: number | null): void {
    const color = snapshot.timeLeftMs <= 30_000 ? PALETTE.danger : PALETTE.text;
    const latency =
      latencyMs === null ? "" : ` · ${Math.min(999, latencyMs)}ms`;
    this.setTimer(
      formatTime(snapshot.timeLeftMs),
      `先到 ${snapshot.scoreLimit} 杀${latency}`,
      color,
    );
    this.drawTimerProgress(snapshot);
  }

  /** 计时卡底部细线：领跑者的击杀进度，让残局阶段一目了然。 */
  private drawTimerProgress(snapshot: GameSnapshot): void {
    let leaderKills = 0;
    for (const player of snapshot.players) {
      if (player.kills > leaderKills) leaderKills = player.kills;
    }
    const width = (this.compact ? 132 : 168) - 28;
    const key = `${leaderKills}|${width}`;
    if (key === this.lastTimerProgress) return;
    this.lastTimerProgress = key;

    const ratio = Math.max(
      0,
      Math.min(1, leaderKills / Math.max(1, snapshot.scoreLimit)),
    );
    this.timerProgress.clear();
    this.timerProgress
      .roundRect(0, 0, width, 3, 1.5)
      .fill({ color: PALETTE.line, alpha: 0.7 });
    if (ratio > 0) {
      this.timerProgress.roundRect(0, 0, width * ratio, 3, 1.5).fill({
        color:
          leaderKills >= snapshot.scoreLimit ? PALETTE.gold : PALETTE.accent,
        alpha: 0.95,
      });
    }
  }

  private updateScoreboard(
    snapshot: GameSnapshot,
    localId: string | null,
  ): void {
    if (this.compact || this.viewW < SHOW_SCORE_MIN_WIDTH) {
      for (const row of this.scoreRows) row.root.visible = false;
      return;
    }

    const sorted = [...snapshot.players].sort((a, b) => {
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      return a.name.localeCompare(b.name);
    });

    if (sorted.length !== this.lastScoreCount) {
      this.lastScoreCount = sorted.length;
      const shown = Math.min(sorted.length, SCORE_ROWS);
      const height = 36 + shown * 20 + 6;
      this.scorePanel.clear();
      drawSurface(this.scorePanel, SCORE_WIDTH, height, {
        fill: PALETTE.panel,
        alpha: 0.92,
        radius: 10,
        borderAlpha: 0.6,
      });
      this.lastScoreHeight = height;
      this.layoutFeed();
    }

    for (let i = 0; i < this.scoreRows.length; i += 1) {
      const row = this.scoreRows[i];
      const player = sorted[i];
      if (!player) {
        row.root.visible = false;
        continue;
      }

      row.root.visible = true;
      const targetAlpha = player.isDead ? 0.55 : 1;
      if (row.root.alpha !== targetAlpha) row.root.alpha = targetAlpha;

      const isLocal = player.id === localId;
      if (row.highlighted !== isLocal) {
        row.highlighted = isLocal;
        row.bg.clear();
        if (isLocal) {
          row.bg.roundRect(4, -2, SCORE_WIDTH - 8, 19, 4).fill({
            color: PALETTE.accent,
            alpha: 0.13,
          });
        }
      }

      const displayName = truncate(player.name, 11);
      if (row.name.text !== displayName) {
        row.name.text = displayName;
        row.name.style.fill = isLocal ? PALETTE.accent : PALETTE.text;
      }
      const kills = String(player.kills);
      if (row.kills.text !== kills) row.kills.text = kills;
      const deaths = String(player.deaths);
      if (row.deaths.text !== deaths) row.deaths.text = deaths;
    }
  }

  private layoutFeed(): void {
    const w = this.viewW;
    const top = 12 + this.lastScoreHeight + 12;
    this.feedTitle.position.set(w - 16, top);
    for (let i = 0; i < this.feedRows.length; i += 1) {
      this.feedRows[i].position.set(w - 16, top + 20 + i * 17);
    }
  }

  private updateFeed(
    snapshot: GameSnapshot,
    estimatedServerTime: number,
  ): void {
    if (this.compact || this.viewW < SHOW_SCORE_MIN_WIDTH) {
      this.clearFeed();
      return;
    }
    if (this.lastScoreHeight === 0) this.layoutFeed();

    const recent = [...snapshot.killFeed]
      .filter((entry) => estimatedServerTime - entry.at <= 8000)
      .sort((a, b) => b.at - a.at)
      .slice(0, FEED_ROWS);

    this.feedTitle.visible = recent.length > 0;
    for (let i = 0; i < this.feedRows.length; i += 1) {
      const row = this.feedRows[i];
      const entry = recent[i];
      if (!entry) {
        row.visible = false;
        continue;
      }
      row.visible = true;
      const text = `${truncate(entry.killerName, 8)} 击杀 ${truncate(entry.victimName, 8)}`;
      if (row.text !== text) row.text = text;
      const color = i === 0 ? PALETTE.text : PALETTE.textMuted;
      if (row.style.fill !== color) row.style.fill = color;
    }
  }

  private updateVitals(snapshot: GameSnapshot | null, frame: HudFrame): void {
    const local = snapshot?.players.find((p) => p.id === frame.localId) ?? null;

    if (!local) {
      this.setHpText("— / —");
      if (this.lastHpRatio !== -1) {
        this.lastHpRatio = -1;
        this.hpFill.clear();
      }
      this.setKdText("");
      this.setWeaponLabel("—");
      this.setAmmoText("--");
      this.reloadFill.clear();
      this.lastReloading = false;
      this.drawSlots(-1);
      return;
    }

    const ratio = Math.max(
      0,
      Math.min(1, local.health / Math.max(1, local.maxHealth)),
    );
    this.setHpText(`${Math.ceil(local.health)} / ${local.maxHealth}`);
    if (ratio !== this.lastHpRatio) {
      this.lastHpRatio = ratio;
      this.drawHp(ratio);
    }
    this.setKdText(`${local.kills} 杀 · ${local.deaths} 死`);

    const def = getWeapon(local.weaponIndex);
    this.setWeaponLabel(def.name);
    this.setAmmoText(
      local.ammo === -1 || def.maxAmmo === Number.POSITIVE_INFINITY
        ? "∞"
        : String(local.ammo),
    );

    if (local.weaponIndex !== this.lastWeaponIndex) {
      this.lastWeaponIndex = local.weaponIndex;
      this.drawSlots(local.weaponIndex);
    }

    if (local.reloading && !this.lastReloading) {
      this.reloadStartedAt = frame.now;
    }
    this.lastReloading = local.reloading;

    if (local.reloading) {
      const elapsed = frame.now - this.reloadStartedAt;
      const progress =
        def.reloadMs > 0
          ? Math.max(0, Math.min(1, elapsed / def.reloadMs))
          : 0.4;
      this.reloadVisible = true;
      this.reloadFill.clear();
      this.reloadFill
        .roundRect(0, 0, VITALS_BAR_W * progress, 3, 1.5)
        .fill({ color: PALETTE.gold });
    } else if (this.reloadVisible) {
      this.reloadVisible = false;
      this.reloadFill.clear();
    }
  }

  /** 分段血条：比一条纯色长条更易读，低血量时颜色同步变化。 */
  private drawHp(ratio: number): void {
    const g = this.hpFill;
    g.clear();
    if (ratio <= 0.001) return;

    const gap = 2;
    const segmentW = (VITALS_BAR_W - gap * (HP_SEGMENTS - 1)) / HP_SEGMENTS;
    const filled = Math.max(1, Math.ceil(ratio * HP_SEGMENTS));
    const color = healthColor(ratio);
    for (let i = 0; i < HP_SEGMENTS; i += 1) {
      g.roundRect(i * (segmentW + gap), 30, segmentW, 8, 3).fill({
        color: i < filled ? color : PALETTE.panelDeep,
        alpha: i < filled ? 0.95 : 0.9,
      });
    }
  }

  private updateRespawn(frame: HudFrame): void {
    const snapshot = frame.snapshot;
    const local =
      snapshot && frame.localId
        ? snapshot.players.find((p) => p.id === frame.localId)
        : undefined;

    if (!local || !local.isDead || frame.status === "finished") {
      this.respawnLayer.visible = false;
      return;
    }

    const remaining = Math.max(0, local.respawnAt - frame.estimatedServerTime);
    this.respawnLayer.visible = true;
    this.respawnText.text =
      remaining > 0 ? `${(remaining / 1000).toFixed(1)} 秒后复活` : "正在复活…";
  }

  private updateLowHealth(ratio: number, alive: boolean): void {
    const target = alive && ratio <= 0.3 ? 0.16 + (1 - ratio / 0.3) * 0.2 : 0;
    this.lowHealthAlpha += (target - this.lowHealthAlpha) * 0.2;
    this.lowHealth.alpha = this.lowHealthAlpha;
  }

  private updateChat(now: number): void {
    if (this.chatLines.length === 0) return;
    let changed = false;
    for (let i = this.chatLines.length - 1; i >= 0; i -= 1) {
      const line = this.chatLines[i];
      const age = now - line.at;
      if (age > 12_000) {
        line.node.removeFromParent();
        line.node.destroy();
        this.chatLines.splice(i, 1);
        changed = true;
      } else if (age > 9_000) {
        line.node.alpha = Math.max(0, 1 - (age - 9_000) / 3_000);
      } else {
        line.node.alpha = 1;
      }
    }
    if (changed) this.layoutChat();
  }

  private layoutChat(): void {
    this.chatFeed.visible = this.chatLines.length > 0;
    if (!this.chatFeed.visible) return;

    if (this.touchMode) {
      const startY = 166;
      for (let i = 0; i < this.chatLines.length; i += 1) {
        const line = this.chatLines[i];
        line.node.anchor.set(0, 0);
        line.node.style.fontSize = 11;
        line.node.position.set(12, startY + i * 16);
        line.node.visible = i >= this.chatLines.length - 4;
      }
      return;
    }

    const baseY = this.viewH - 132;
    for (let i = 0; i < this.chatLines.length; i += 1) {
      const line = this.chatLines[i];
      line.node.anchor.set(0, 1);
      line.node.style.fontSize = 12;
      line.node.visible = true;
      line.node.position.set(16, baseY - (this.chatLines.length - 1 - i) * 18);
    }
  }

  private drawHitmarker(color: number): void {
    const g = this.hitmarker;
    g.clear();
    const inner = 8;
    const outer = 16;
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      g.moveTo(sx * inner, sy * inner)
        .lineTo(sx * outer, sy * outer)
        .stroke({ width: 2.4, color: 0x000000, alpha: 0.4 });
      g.moveTo(sx * inner, sy * inner)
        .lineTo(sx * outer, sy * outer)
        .stroke({ width: 1.6, color, alpha: 1 });
    }
  }

  private drawSlots(activeIndex: number): void {
    this.slotBoxes.clear();
    const segmentW = (VITALS_BAR_W - SLOT_GAP * 4) / 5;
    for (let i = 0; i < 5; i += 1) {
      const x = i * (segmentW + SLOT_GAP);
      const active = i === activeIndex;
      this.slotBoxes.roundRect(x, 0, segmentW, 5, 2.5).fill({
        color: active ? PALETTE.accent : PALETTE.line,
        alpha: active ? 0.95 : 0.45,
      });
    }
  }

  private clearScores(): void {
    for (const row of this.scoreRows) row.root.visible = false;
    this.lastScoreCount = -1;
    this.lastScoreHeight = 0;
    this.scorePanel.clear();
  }

  private clearFeed(): void {
    this.feedTitle.visible = false;
    for (const row of this.feedRows) row.visible = false;
  }

  private clearChat(): void {
    for (const line of this.chatLines) {
      line.node.removeFromParent();
      line.node.destroy();
    }
    this.chatLines.length = 0;
    this.chatFeed.visible = false;
  }

  private setHpText(value: string): void {
    if (value === this.lastHpText) return;
    this.lastHpText = value;
    this.hpValue.text = value;
  }

  private setKdText(value: string): void {
    if (value === this.lastKdText) return;
    this.lastKdText = value;
    this.kdText.text = value;
  }

  private clearTimerProgress(): void {
    if (this.lastTimerProgress === "") return;
    this.lastTimerProgress = "";
    this.timerProgress.clear();
  }

  private setAmmoText(value: string): void {
    if (value === this.lastAmmoText) return;
    this.lastAmmoText = value;
    this.ammoText.text = value;
    this.ammoText.style.fill = value === "0" ? PALETTE.danger : PALETTE.gold;
  }

  private setWeaponLabel(value: string): void {
    if (value === this.lastWeaponLabel) return;
    this.lastWeaponLabel = value;
    this.weaponText.text = value;
  }

  private makeText(
    text: string,
    size: number,
    color: number,
    weight: "400" | "500" | "600" | "700" | "800" = "400",
    family: string = NETWORK_THEME.font.family,
  ): Text {
    return new Text({
      text,
      style: {
        fontFamily: family,
        fontSize: size,
        fontWeight: weight,
        fill: color,
      },
    });
  }
}
