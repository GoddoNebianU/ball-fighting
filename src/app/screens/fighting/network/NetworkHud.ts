/**
 * In-match HUD: an ink scorebug printed over a paper court.
 *
 * Paper cards would vanish on the court, so the HUD inverts: ink panels,
 * paper type, vermilion state marks. Every panel earns its place with
 * information (room, timer, score, vitals, respawn, feed).
 */

import { Container, Graphics, Text, type DestroyOptions } from "pixi.js";
import type { ChatMessagePayload } from "@shared/net/protocol";
import type { GameSnapshot, GameStatus } from "@shared/sim/types";
import { getWeapon } from "@shared/sim/weapons";

import {
  i18n,
  localizedPlayerName,
  t,
  weaponName,
  type TranslationKey,
} from "../../../i18n";
import {
  FONT_DISPLAY,
  FONT_FAMILY,
  INK,
  PAPER,
  PAPER_DIM,
  PAPER_MUTED,
  RED,
  RED_BRIGHT,
  RED_DEEP,
  YELLOW,
  drawSurface,
  healthColor,
} from "../../../ui/theme";
import {
  LANGUAGE_SWITCH_WIDTH,
  LanguageSwitch,
} from "../../../ui/LanguageSwitch";

import { NETWORK_THEME } from "./NetworkTheme";

const SCORE_ROWS = 10;
const FEED_ROWS = 5;
const CHAT_ROWS = 5;
const SHOW_SCORE_MIN_WIDTH = 880;
const SCORE_WIDTH = 244;
const SCORE_ROW_H = 20;
const SCORE_HEADER_H = 32;
const SCORE_BOTTOM_PAD = 6;

/** Ink fills sit at partial opacity so the arena stays readable behind them. */
const PANEL_FILL_ALPHA = 0.76;
const PANEL_FILL_ALPHA_SOFT = 0.8;

const TIMER_W = 176;
const TIMER_H = 64;
const TIMER_W_COMPACT = 150;
const TIMER_H_COMPACT = 58;

const ROOM_W = 180;
const ROOM_H = 26;
const ROOM_W_COMPACT = 136;
const ROOM_H_COMPACT = 24;

const VITALS_W = 250;
const VITALS_H = 106;
const VITALS_PAD = 12;
const VITALS_BAR_W = VITALS_W - VITALS_PAD * 2;
const VITALS_SCALE = 0.82;
const VITALS_SCALE_COMPACT = 0.78;
const HP_SEGMENTS = 20;
const SLOT_GAP = 4;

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

const STATUS_KEY: Record<GameStatus, TranslationKey> = {
  waiting: "hud.statusWaiting",
  countdown: "hud.statusCountdown",
  playing: "hud.statusPlaying",
  finished: "hud.statusFinished",
};

const STATUS_COLOR: Record<GameStatus, number> = {
  waiting: PAPER_MUTED,
  countdown: YELLOW,
  playing: PAPER,
  finished: RED_BRIGHT,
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
  private lastTimerText = "";
  private lastTimerColor = -1;

  private readonly roomPanel = new Graphics();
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
  private readonly killConfirm = new Container();
  private readonly killStamp = new Graphics();
  private readonly killText: Text;
  private killUntil = 0;

  private readonly damageFlash = new Graphics();
  private readonly damageDir = new Graphics();
  private damageDirAngle = 0;
  private damageDirUntil = 0;
  private readonly lowHealth = new Graphics();
  private damageAlpha = 0;
  private lowHealthAlpha = 0;

  private readonly countdownLayer = new Container();
  private readonly countdownDim = new Graphics();
  private readonly countdownRules = new Graphics();
  private countdownText!: Text;
  private countdownShadow!: Text;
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

  private readonly language = new LanguageSwitch({ tone: "ink" });
  private readonly unsubscribeLanguage: () => void;
  private killVictim = "";

  private readonly chatFeed = new Container();
  private readonly chatLines: ChatLine[] = [];
  private lastScoreHeight = 0;

  constructor() {
    super();

    this.timerText = this.makeDisplay("--:--", 30, PAPER);
    this.timerText.anchor.set(0.5, 0);
    this.timerSub = this.makeText(
      t("hud.statusWaiting"),
      10,
      PAPER_MUTED,
      "600",
    );
    this.timerSub.anchor.set(0.5, 0);

    this.roomText = this.makeText("", 11, PAPER, "700");
    this.roomText.anchor.set(0, 0.5);

    this.killText = this.makeText("", 20, INK, "800");
    this.killText.anchor.set(0.5);
    this.killConfirm.addChild(this.killStamp, this.killText);
    this.killConfirm.visible = true;
    this.killConfirm.alpha = 0;

    this.scoreHeader = this.makeText(
      t("hud.scoreboard"),
      9,
      PAPER_MUTED,
      "800",
    );
    this.scoreHeaderK = this.makeText(
      t("hud.killsShort"),
      9,
      PAPER_MUTED,
      "700",
    );
    this.scoreHeaderK.anchor.set(0.5, 0);
    this.scoreHeaderD = this.makeText(
      t("hud.deathsShort"),
      9,
      PAPER_MUTED,
      "700",
    );
    this.scoreHeaderD.anchor.set(0.5, 0);

    for (let i = 0; i < SCORE_ROWS; i += 1) {
      const root = new Container();
      const bg = new Graphics();
      const name = this.makeText("", 11, PAPER, "700");
      const kills = this.makeDisplay("", 12, PAPER);
      const deaths = this.makeDisplay("", 11, PAPER_MUTED);
      name.anchor.set(0, 0.5);
      kills.anchor.set(0.5, 0.5);
      deaths.anchor.set(0.5, 0.5);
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

    this.feedTitle = this.makeText(t("hud.killFeed"), 10, INK, "800");
    this.feedTitle.style.stroke = { color: PAPER, width: 3 };
    this.feedTitle.anchor.set(1, 0);
    this.feedTitle.visible = false;
    this.addChild(this.feedTitle);

    for (let i = 0; i < FEED_ROWS; i += 1) {
      const row = this.makeText("", 11, INK, "700");
      row.style.stroke = { color: PAPER, width: 3 };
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
      this.aimLine,
      this.timerPanel,
      this.timerProgress,
      this.timerText,
      this.timerSub,
      this.roomPanel,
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
      this.language,
    );

    for (const row of this.scoreRows) this.addChild(row.root);
    this.addChild(this.feedTitle);
    for (const row of this.feedRows) this.addChild(row);

    this.damageFlash.alpha = 0;
    this.damageDir.alpha = 0;
    this.lowHealth.alpha = 0;
    this.hitmarker.alpha = 0;
    this.countdownLayer.visible = false;
    this.respawnLayer.visible = false;
    this.bannerLayer.visible = false;
    this.crosshair.visible = this.crosshairVisible;
    this.unsubscribeLanguage = i18n.onLanguageChange(() =>
      this.refreshLanguage(),
    );
  }

  public override destroy(options?: DestroyOptions): void {
    this.unsubscribeLanguage();
    super.destroy(options);
  }

  public refreshLanguage(): void {
    this.scoreHeader.text = t("hud.scoreboard");
    this.scoreHeaderK.text = t("hud.killsShort");
    this.scoreHeaderD.text = t("hud.deathsShort");
    this.feedTitle.text = t("hud.killFeed");
    this.countdownHint.text = t("hud.ready");
    this.respawnTitle.text = t("hud.respawnTitle");
    this.timerSub.text = t("hud.statusWaiting");
    this.lastTimerText = "";
    this.lastKdText = "";
    this.lastWeaponLabel = "";
    this.roomKey.value = "";
    this.bannerKey = null;
    if (this.killVictim.length > 0) {
      this.killText.text = t("hud.killConfirm", {
        name: truncate(localizedPlayerName(this.killVictim), 12),
      });
    }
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
    this.updateCountdownFrame(frame.now);
    this.updateChat(frame.now);

    if (!frame.snapshot) {
      this.setTimer("--:--", t("hud.statusWaiting"), PAPER_MUTED);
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
    const text = String(Math.max(0, Math.ceil(value)));
    this.countdownText.text = text;
    this.countdownShadow.text = text;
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

  /** Flash the crosshair hit marker; killing blows turn it red/paper. */
  public showHitmarker(kill = false): void {
    this.hitUntil = performance.now() + (kill ? 320 : 170);
    this.drawHitmarker(kill ? RED : PAPER);
  }

  /** Centre-screen kill stamp. */
  public showKillConfirm(victimName: string): void {
    this.killVictim = victimName;
    this.killText.text = t("hud.killConfirm", {
      name: truncate(localizedPlayerName(victimName), 12),
    });
    const width = Math.max(170, Math.ceil(this.killText.width) + 48);
    this.killStamp.clear();
    this.killStamp
      .roundRect(8, 8, width, 52, 3)
      .fill({ color: INK, alpha: 0.32 });
    this.killStamp
      .roundRect(0, 0, width, 52, 3)
      .fill({ color: PAPER })
      .stroke({ width: 3, color: RED_DEEP });
    this.killStamp
      .roundRect(6, 6, width - 12, 40, 1)
      .stroke({ width: 1, color: RED_DEEP, alpha: 0.55 });
    this.killText.position.set(width / 2, 26);
    this.killConfirm.pivot.set(width / 2, 26);
    this.killConfirm.rotation = -0.04;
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
        fontFamily: FONT_FAMILY,
        fontSize: 12,
        fontWeight: own ? "800" : "600",
        fill: own ? RED_DEEP : INK,
        stroke: { color: PAPER, width: 3.5 },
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

    this.setTimer("--:--", t("hud.statusWaiting"), PAPER_MUTED);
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
    drawSurface(this.vitalsBg, VITALS_W, VITALS_H, {
      fill: INK,
      border: INK,
      radius: 3,
      shadow: true,
      shadowOffset: 5,
      inner: false,
      alpha: PANEL_FILL_ALPHA,
    });
    this.vitalsBg
      .moveTo(VITALS_PAD, 46)
      .lineTo(VITALS_W - VITALS_PAD, 46)
      .stroke({ width: 2, color: PAPER, alpha: 0.18 });

    this.hpValue = this.makeDisplay("- / -", 24, PAPER);
    this.hpValue.position.set(VITALS_PAD, 4);

    this.kdText = this.makeText("", 9, PAPER_MUTED, "700");
    this.kdText.anchor.set(1, 0);
    this.kdText.position.set(VITALS_W - VITALS_PAD, 9);

    this.weaponText = this.makeText("-", 11, PAPER_DIM, "700");
    this.weaponText.position.set(VITALS_PAD, 53);

    this.ammoText = this.makeDisplay("--", 28, YELLOW);
    this.ammoText.anchor.set(1, 0);
    this.ammoText.position.set(VITALS_W - VITALS_PAD, 48);

    this.reloadFill.position.set(VITALS_PAD, 70);
    this.slotBoxes.position.set(VITALS_PAD, 86);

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
    const arms: Array<[number, number, number, number]> = [
      [-18, 0, -8, 0],
      [8, 0, 18, 0],
      [0, -18, 0, -8],
      [0, 8, 0, 18],
    ];

    for (const [x1, y1, x2, y2] of arms) {
      g.moveTo(x1, y1).lineTo(x2, y2).stroke({
        width: 5,
        color: INK,
        alpha: 0.9,
      });
    }
    g.circle(0, 0, 3).fill({ color: INK });
    for (const [x1, y1, x2, y2] of arms) {
      g.moveTo(x1, y1).lineTo(x2, y2).stroke({
        width: 2.5,
        color: RED,
        alpha: 1,
      });
    }
    g.circle(0, 0, 1.6).fill({ color: PAPER });

    this.crosshair.addChild(g);
  }

  private buildCountdown(): void {
    this.countdownHint = this.makeText(t("hud.ready"), 14, INK, "800");
    this.countdownHint.anchor.set(0.5);
    this.countdownShadow = this.makeDisplay("3", 150, RED);
    this.countdownShadow.anchor.set(0.5);
    this.countdownText = this.makeDisplay("3", 150, INK);
    this.countdownText.anchor.set(0.5);

    this.countdownLayer.addChild(
      this.countdownDim,
      this.countdownRules,
      this.countdownShadow,
      this.countdownText,
      this.countdownHint,
    );
  }

  private buildRespawn(): void {
    this.respawnTitle = this.makeText(
      t("hud.respawnTitle"),
      30,
      RED_BRIGHT,
      "900",
    );
    this.respawnTitle.anchor.set(0.5);
    this.respawnText = this.makeText(
      t("hud.respawnIn", { seconds: "3.0" }),
      14,
      PAPER,
      "700",
    );
    this.respawnText.anchor.set(0.5);

    this.respawnLayer.addChild(
      this.respawnDim,
      this.respawnPanel,
      this.respawnTitle,
      this.respawnText,
    );
  }

  private buildBanner(): void {
    this.bannerText = this.makeText("", 12, PAPER, "800");
    this.bannerText.anchor.set(0.5);
    this.bannerLayer.addChild(this.bannerBg, this.bannerText);
  }

  private layout(): void {
    const w = this.viewW;
    const h = this.viewH;
    const compact = this.touchMode || w < 720;
    this.compact = compact;

    const timerWidth = compact ? TIMER_W_COMPACT : TIMER_W;
    const timerHeight = compact ? TIMER_H_COMPACT : TIMER_H;
    const timerX = w / 2 - timerWidth / 2;
    const timerY = compact ? 8 : 10;
    this.timerPanel.position.set(timerX, timerY);
    drawSurface(this.timerPanel, timerWidth, timerHeight, {
      fill: INK,
      border: INK,
      radius: 3,
      shadow: true,
      shadowOffset: 4,
      inner: false,
      alpha: PANEL_FILL_ALPHA_SOFT,
    });
    this.timerText.style.fontSize = compact ? 24 : 30;
    this.timerText.position.set(w / 2, timerY + (compact ? 5 : 6));
    this.timerSub.style.fontSize = compact ? 9 : 10;
    this.timerSub.position.set(w / 2, timerY + (compact ? 33 : 37));
    this.timerProgress.position.set(timerX + 16, timerY + timerHeight - 9);

    const roomWidth = compact ? ROOM_W_COMPACT : ROOM_W;
    const roomHeight = compact ? ROOM_H_COMPACT : ROOM_H;
    this.roomPanel.position.set(16, 12);
    drawSurface(this.roomPanel, roomWidth, roomHeight, {
      fill: INK,
      border: INK,
      radius: 2,
      shadow: true,
      shadowOffset: 3,
      inner: false,
      alpha: PANEL_FILL_ALPHA_SOFT,
    });
    this.roomDot.position.set(26, 12 + roomHeight / 2 - 3.5);
    this.roomText.position.set(38, 12 + roomHeight / 2);
    this.roomPanel.visible = !this.touchMode;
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
    this.scoreHeader.position.set(w - 16 - SCORE_WIDTH + 12, 18);
    this.scoreHeaderK.position.set(w - 16 - SCORE_WIDTH + SCORE_WIDTH - 56, 18);
    this.scoreHeaderD.position.set(w - 16 - SCORE_WIDTH + SCORE_WIDTH - 20, 18);
    for (let i = 0; i < this.scoreRows.length; i += 1) {
      const row = this.scoreRows[i];
      row.root.position.set(
        w - 16 - SCORE_WIDTH,
        12 + SCORE_HEADER_H + i * SCORE_ROW_H,
      );
      row.name.position.set(14, 10);
      row.kills.position.set(SCORE_WIDTH - 56, 10);
      row.deaths.position.set(SCORE_WIDTH - 20, 10);
    }
    this.layoutFeed();

    this.vitals.position.set(
      compact ? 12 : 16,
      this.touchMode ? 76 : h - 16 - VITALS_H * VITALS_SCALE,
    );
    this.vitals.scale.set(compact ? VITALS_SCALE_COMPACT : VITALS_SCALE);

    this.layoutChat();

    this.drawEdgeBands(this.damageFlash, RED_BRIGHT, 0.42);
    this.drawEdgeBands(this.lowHealth, RED, 0.5);
    this.damageDir.position.set(w / 2, h / 2);

    this.countdownDim.clear();
    this.countdownDim.rect(0, 0, w, h).fill({
      color: PAPER,
      alpha: 0.82,
    });
    this.countdownRules.clear();
    this.countdownRules
      .rect(w / 2 - 118, h / 2 - 114, 236, 7)
      .fill({ color: RED, alpha: 1 });
    this.countdownRules
      .rect(w / 2 - 118, h / 2 + 106, 236, 7)
      .fill({ color: RED, alpha: 1 });
    this.countdownText.position.set(w / 2, h / 2);
    this.countdownShadow.position.set(w / 2 + 8, h / 2 + 7);
    this.countdownHint.position.set(w / 2, h / 2 + 92);

    this.layoutRespawn();
    this.killConfirm.position.set(w / 2, h * 0.3);
    this.bannerText.position.set(w / 2, 84);
    this.drawBanner();
    this.language.position.set(
      this.touchMode ? w - 12 - LANGUAGE_SWITCH_WIDTH : 16,
      this.touchMode ? 72 : 44,
    );
  }

  /** Hard-edged damage frame. No radial gradient, no glow. */
  private drawEdgeBands(g: Graphics, color: number, strength: number): void {
    const w = this.viewW;
    const h = this.viewH;
    g.clear();
    const edge = Math.min(56, Math.min(w, h) * 0.12);
    const bands = 4;
    for (let i = 0; i < bands; i += 1) {
      const alpha = strength * (1 - i / bands);
      const band = edge / bands + 1;
      const inset = (edge * i) / bands;
      g.rect(0, inset, w, band).fill({ color, alpha });
      g.rect(0, h - inset - band, w, band).fill({ color, alpha });
      g.rect(inset, 0, band, h).fill({ color, alpha: alpha * 0.85 });
      g.rect(w - inset - band, 0, band, h).fill({
        color,
        alpha: alpha * 0.85,
      });
    }
  }

  private layoutRespawn(): void {
    const w = this.viewW;
    const h = this.viewH;
    const panelW = 300;
    const panelH = 110;
    const x = w / 2 - panelW / 2;
    const y = h / 2 - panelH / 2;

    this.respawnDim.clear();
    this.respawnDim.rect(0, 0, w, h).fill({
      color: PAPER,
      alpha: 0.45,
    });
    drawSurface(this.respawnPanel, panelW, panelH, {
      fill: INK,
      border: INK,
      radius: 3,
      shadow: true,
      shadowOffset: 6,
      accent: RED,
    });
    this.respawnPanel.position.set(x, y);
    this.respawnTitle.position.set(w / 2, y + 42);
    this.respawnText.position.set(w / 2, y + 80);
  }

  private drawBanner(): void {
    const w = this.viewW;
    const width = Math.min(this.compact ? 340 : 520, w - 24);
    const height = 36;
    const x = w / 2 - width / 2;
    const y = this.compact ? 72 : 88;
    const color =
      this.bannerTone === "danger"
        ? RED_BRIGHT
        : this.bannerTone === "warning"
          ? YELLOW
          : PAPER;

    drawSurface(this.bannerBg, width, height, {
      fill: INK,
      border: color,
      radius: 3,
      shadow: true,
      shadowOffset: 4,
      inner: false,
    });
    this.bannerBg.position.set(x, y);
    this.bannerText.position.set(w / 2, y + height / 2);
    this.bannerText.style.fill = color;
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

    const key = `${Math.round(guide.x0)},${Math.round(guide.y0)},${Math.round(guide.x1)},${Math.round(guide.y1)}`;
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
          width: 2,
          color: RED_DEEP,
          alpha: 0.55 - (i / dashes) * 0.25,
        });
    }

    g.circle(guide.x1, guide.y1, 4)
      .fill({ color: PAPER })
      .stroke({ width: 2, color: RED_DEEP, alpha: 0.8 });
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
      width: 9,
      color: INK,
      alpha: 0.35,
    });
    g.arc(0, 0, edge, a - 0.3, a + 0.3).stroke({
      width: 5,
      color: RED_BRIGHT,
      alpha: 0.95,
    });
    g.alpha = 1;
  }

  private updateRoom(frame: HudFrame): void {
    const statusLabel = frame.connected
      ? t(STATUS_KEY[frame.status])
      : t("hud.statusReconnecting");
    const statusColor = frame.connected
      ? STATUS_COLOR[frame.status]
      : RED_BRIGHT;
    const roomName = truncate(
      frame.roomName || t("hud.arena"),
      this.compact ? 6 : 14,
    );
    const key = `${roomName}|${statusLabel}|${statusColor}|${this.compact}`;
    if (key === this.roomKey.value) return;
    this.roomKey.value = key;
    this.roomKey.color = statusColor;

    this.roomText.text = `${roomName} · ${statusLabel}`;
    this.roomText.style.fill = statusColor === RED_BRIGHT ? RED_BRIGHT : PAPER;

    this.roomDot.clear();
    this.roomDot.rect(0, 0, 7, 7).fill({
      color:
        statusColor === RED_BRIGHT
          ? RED_BRIGHT
          : statusColor === YELLOW
            ? YELLOW
            : 0x7f9b57,
    });
  }

  private updateCountdownFrame(now: number): void {
    if (!this.countdownLayer.visible) return;
    const elapsed = (now - this.countdownShownAt) / 1000;
    const scale = 1.08 - Math.min(0.08, elapsed * 0.4);
    this.countdownText.scale.set(scale);
    this.countdownShadow.scale.set(scale);
    this.countdownText.alpha = 0.72 + Math.min(0.28, elapsed * 1.8);
    this.countdownShadow.alpha = this.countdownText.alpha;
  }

  private updateTimer(snapshot: GameSnapshot, latencyMs: number | null): void {
    const color = snapshot.timeLeftMs <= 30_000 ? RED_BRIGHT : PAPER;
    const latency =
      latencyMs === null ? "" : ` · ${Math.min(999, latencyMs)}ms`;
    this.setTimer(
      formatTime(snapshot.timeLeftMs),
      t("hud.timerSub", { limit: snapshot.scoreLimit, latency }),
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
    const width = (this.compact ? TIMER_W_COMPACT : TIMER_W) - 32;
    const key = `${leaderKills}|${width}`;
    if (key === this.lastTimerProgress) return;
    this.lastTimerProgress = key;

    const ratio = Math.max(
      0,
      Math.min(1, leaderKills / Math.max(1, snapshot.scoreLimit)),
    );
    this.timerProgress.clear();
    this.timerProgress.rect(0, 0, width, 4).fill({ color: PAPER, alpha: 0.2 });
    if (ratio > 0) {
      this.timerProgress.rect(0, 0, width * ratio, 4).fill({
        color: leaderKills >= snapshot.scoreLimit ? YELLOW : RED,
        alpha: 1,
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
      const height = SCORE_HEADER_H + shown * SCORE_ROW_H + SCORE_BOTTOM_PAD;
      drawSurface(this.scorePanel, SCORE_WIDTH, height, {
        fill: INK,
        border: INK,
        radius: 3,
        shadow: true,
        shadowOffset: 5,
        inner: false,
        alpha: PANEL_FILL_ALPHA,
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
          row.bg.rect(8, 2, SCORE_WIDTH - 16, 18).fill({ color: PAPER });
        }
        row.name.style.fill = isLocal ? INK : PAPER;
        row.kills.style.fill = isLocal ? INK : PAPER;
        row.deaths.style.fill = isLocal ? 0x5c4a36 : PAPER_MUTED;
      }

      const displayName = truncate(localizedPlayerName(player.name), 16);
      if (row.name.text !== displayName) {
        row.name.text = displayName;
        if (isLocal) row.name.style.fill = INK;
      }
      const kills = String(player.kills);
      if (row.kills.text !== kills) row.kills.text = kills;
      const deaths = String(player.deaths);
      if (row.deaths.text !== deaths) row.deaths.text = deaths;
      if (!isLocal && i === 0) {
        row.kills.style.fill = YELLOW;
      } else if (!isLocal) {
        row.kills.style.fill = PAPER;
      }
    }
  }

  private layoutFeed(): void {
    const w = this.viewW;
    const top = 12 + this.lastScoreHeight + 12;
    this.feedTitle.position.set(w - 16, top);
    for (let i = 0; i < this.feedRows.length; i += 1) {
      this.feedRows[i].position.set(w - 16, top + 19 + i * 17);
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
      const text = t("hud.killFeedEntry", {
        killer: truncate(localizedPlayerName(entry.killerName), 12),
        victim: truncate(localizedPlayerName(entry.victimName), 12),
      });
      if (row.text !== text) row.text = text;
      const color = i === 0 ? RED_DEEP : INK;
      if (row.style.fill !== color) row.style.fill = color;
    }
  }

  private updateVitals(snapshot: GameSnapshot | null, frame: HudFrame): void {
    const local = snapshot?.players.find((p) => p.id === frame.localId) ?? null;

    if (!local) {
      this.setHpText("- / -");
      if (this.lastHpRatio !== -1) {
        this.lastHpRatio = -1;
        this.hpFill.clear();
      }
      this.setKdText("");
      this.setWeaponLabel("-");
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
    this.setKdText(t("hud.kd", { kills: local.kills, deaths: local.deaths }));

    const def = getWeapon(local.weaponIndex);
    this.setWeaponLabel(weaponName(local.weaponIndex));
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
        .rect(0, 0, VITALS_BAR_W * progress, 4)
        .fill({ color: YELLOW });
    } else if (this.reloadVisible) {
      this.reloadVisible = false;
      this.reloadFill.clear();
    }
  }

  /** 分段血条：纸色段，低血量转红。 */
  private drawHp(ratio: number): void {
    const g = this.hpFill;
    g.clear();
    if (ratio <= 0.001) return;

    const gap = 2;
    const segmentW = (VITALS_BAR_W - gap * (HP_SEGMENTS - 1)) / HP_SEGMENTS;
    const filled = Math.max(1, Math.ceil(ratio * HP_SEGMENTS));
    const color = healthColor(ratio);
    for (let i = 0; i < HP_SEGMENTS; i += 1) {
      g.rect(i * (segmentW + gap), 34, segmentW, 8).fill({
        color: i < filled ? color : INK,
        alpha: i < filled ? 1 : 0.45,
      });
      if (i >= filled) {
        g.rect(i * (segmentW + gap), 34, segmentW, 8).stroke({
          width: 1,
          color: PAPER,
          alpha: 0.16,
        });
      }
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
      remaining > 0
        ? t("hud.respawnIn", { seconds: (remaining / 1000).toFixed(1) })
        : t("hud.respawning");
  }

  private updateLowHealth(ratio: number, alive: boolean): void {
    const target = alive && ratio <= 0.3 ? 0.24 + (1 - ratio / 0.3) * 0.22 : 0;
    this.lowHealthAlpha += (target - this.lowHealthAlpha) * 0.16;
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
      const startY = 176;
      for (let i = 0; i < this.chatLines.length; i += 1) {
        const line = this.chatLines[i];
        line.node.anchor.set(0, 0);
        line.node.style.fontSize = 11;
        line.node.position.set(12, startY + i * 17);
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
    const outer = 17;
    const arms: Array<[number, number, number, number]> = [
      [-inner, -inner, -outer, -outer],
      [inner, -inner, outer, -outer],
      [-inner, inner, -outer, outer],
      [inner, inner, outer, outer],
    ];
    for (const [x1, y1, x2, y2] of arms) {
      g.moveTo(x1, y1).lineTo(x2, y2).stroke({
        width: 5,
        color: INK,
        alpha: 0.5,
      });
    }
    for (const [x1, y1, x2, y2] of arms) {
      g.moveTo(x1, y1).lineTo(x2, y2).stroke({
        width: 2.5,
        color,
        alpha: 1,
      });
    }
  }

  private drawSlots(activeIndex: number): void {
    this.slotBoxes.clear();
    const segmentW = (VITALS_BAR_W - SLOT_GAP * 4) / 5;
    for (let i = 0; i < 5; i += 1) {
      const x = i * (segmentW + SLOT_GAP);
      const active = i === activeIndex;
      this.slotBoxes
        .rect(x, 0, segmentW, 13)
        .fill({ color: active ? RED_DEEP : INK, alpha: 1 })
        .stroke({
          width: 1.5,
          color: active ? PAPER : PAPER,
          alpha: active ? 1 : 0.22,
        });
      if (active) {
        this.slotBoxes
          .rect(x + 4, 3, segmentW - 8, 3)
          .fill({ color: PAPER, alpha: 0.9 });
      }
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
    this.ammoText.style.fill = value === "0" ? RED_BRIGHT : YELLOW;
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
    weight: "400" | "500" | "600" | "700" | "800" | "900" = "400",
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

  private makeDisplay(text: string, size: number, color: number): Text {
    return this.makeText(text, size, color, "900", FONT_DISPLAY);
  }
}
