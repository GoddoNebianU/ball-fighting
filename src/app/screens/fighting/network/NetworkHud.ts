import { Container, Graphics, Text, type DestroyOptions } from "pixi.js";
import type { ChatMessagePayload } from "@shared/net/protocol";
import type {
  GameSnapshot,
  GameStatus,
  PlayerSnapshot,
} from "@shared/sim/types";
import { VEHICLE_SPECS, VEHICLE_WEAPON_INDEX } from "@shared/sim/vehicles";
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
import { NETWORK_THEME } from "./NetworkTheme";

const FEED_ROWS = 3;
const CHAT_ROWS = 2;
const NOTICE_LIFETIME_MS = 4500;
type NoticeTone = "info" | "warning" | "danger";
const SHOW_SCORE_MIN_WIDTH = 880;
/** Ink fills sit at partial opacity so the arena stays readable behind them. */
const PANEL_FILL_ALPHA = 0.76;
const PANEL_FILL_ALPHA_SOFT = 0.8;

const TIMER_W = 152;
const TIMER_H = 50;
const TIMER_W_COMPACT = 122;
const TIMER_H_COMPACT = 46;

const VITALS_W = 250;
const VITALS_H = 106;
const VITALS_PAD = 12;
const VITALS_BAR_W = VITALS_W - VITALS_PAD * 2;
const VITALS_SCALE = 0.78;
const VITALS_SCALE_COMPACT = 0.68;
const HP_SEGMENTS = 10;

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
  transport: "websocket" | "webtransport";
  now: number;
  aimGuide?: AimGuide | null;
}

interface ChatLine {
  node: Text;
  at: number;
}

interface NoticeEntry {
  text: string;
  tone: NoticeTone;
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

  private readonly feedRows: Text[] = [];
  private readonly notices: NoticeEntry[] = [];

  private readonly vitals = new Container();
  private readonly vitalsBg = new Graphics();
  private readonly hpFill = new Graphics();
  private hpValue!: Text;
  private walletText!: Text;
  private weaponText!: Text;
  private ammoText!: Text;
  private readonly reloadFill = new Graphics();
  private vehicleText!: Text;
  private readonly vehicleBar = new Graphics();
  private readonly fuelBar = new Graphics();
  private lastWalletText = "";
  private lastHpRatio = -1;
  private lastHpText = "";
  private lastAmmoText = "";
  private lastWeaponLabel = "";
  private lastVehicleText = "";
  private lastVehicleHealth = -1;
  private lastVehicleFuel = -1;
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
  private readonly respawnPanel = new Graphics();
  private respawnTitle!: Text;
  private respawnText!: Text;

  private readonly bannerLayer = new Container();
  private readonly bannerBg = new Graphics();
  private bannerText!: Text;
  private bannerKey: string | null = null;
  private bannerTone: "danger" | "warning" | "info" = "danger";

  private readonly unsubscribeLanguage: () => void;
  private killVictim = "";

  private readonly chatFeed = new Container();
  private readonly chatLines: ChatLine[] = [];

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

    this.killText = this.makeText("", 13, PAPER, "800");
    this.killText.anchor.set(0.5);
    this.killConfirm.addChild(this.killStamp, this.killText);
    this.killConfirm.visible = true;
    this.killConfirm.alpha = 0;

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
      this.vitals,
      this.chatFeed,
      this.crosshair,
      this.hitmarker,
      this.killConfirm,
      this.countdownLayer,
      this.respawnLayer,
      this.bannerLayer,
    );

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
    this.countdownHint.text = t("hud.ready");
    this.respawnTitle.text = t("hud.respawnTitle");
    this.timerSub.text = t("hud.statusWaiting");
    this.lastTimerText = "";
    this.lastWalletText = "";
    this.lastWeaponLabel = "";
    this.lastVehicleText = "";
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
    const playing = frame.status === "playing";
    this.timerPanel.visible =
      this.timerText.visible =
      this.timerSub.visible =
      this.timerProgress.visible =
        playing;
    this.vitals.visible = playing;
    this.damageAlpha = Math.max(0, this.damageAlpha - dt * 1.9);
    this.damageFlash.alpha = this.damageAlpha;
    this.crosshair.position.set(frame.pointer.x, frame.pointer.y);
    this.hitmarker.position.set(frame.pointer.x, frame.pointer.y);
    this.updateFeedback(frame.now);
    this.updateDamageDir(frame.now);
    this.updateAimGuide(frame.aimGuide ?? null);
    this.updateCountdownFrame(frame.now);
    this.updateChat(frame.now);
    this.updateNotices(frame.now);

    if (!frame.snapshot) {
      this.setTimer("--:--", t("hud.statusWaiting"), PAPER_MUTED);
      this.clearTimerProgress();
      this.updateVitals(null, frame);
      this.updateLowHealth(1, false);
      this.respawnLayer.visible = false;
      return;
    }

    this.updateTimer(
      frame.snapshot,
      frame.latencyMs,
      frame.localId,
      frame.transport,
    );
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

  /** Compact screens have no feed. Larger screens already show the kill there. */
  public showKillConfirm(victimName: string): void {
    if (!this.compact && this.viewW >= SHOW_SCORE_MIN_WIDTH) return;
    this.killVictim = victimName;
    this.killText.text = t("hud.killConfirm", {
      name: truncate(localizedPlayerName(victimName), 12),
    });
    const width = this.killText.width + 24;
    this.killStamp
      .clear()
      .roundRect(-width / 2, -13, width, 26, 9)
      .fill({ color: INK, alpha: 0.78 });
    this.killUntil = performance.now() + 950;
    this.killConfirm.alpha = 1;
  }

  public pushNotice(text: string, tone: NoticeTone = "info"): void {
    if (!text) return;
    this.notices.push({ text, tone, at: performance.now() });
    if (this.notices.length > 12) this.notices.shift();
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

    this.setTimer("--:--", t("hud.statusWaiting"), PAPER_MUTED);
    this.notices.length = 0;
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
      transport: "websocket",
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
      radius: 9,
      shadow: false,
      shadowOffset: 5,
      inner: false,
      alpha: PANEL_FILL_ALPHA,
    });
    this.hpFill.position.set(VITALS_PAD, 0);
    this.hpValue = this.makeDisplay("- / -", 24, PAPER);
    this.hpValue.position.set(VITALS_PAD, 4);

    this.walletText = this.makeText("", 14, YELLOW, "700");
    this.walletText.anchor.set(1, 0);
    this.walletText.position.set(VITALS_W - VITALS_PAD, 9);

    this.weaponText = this.makeText("-", 15, PAPER_DIM, "700");
    this.weaponText.position.set(VITALS_PAD, 49);

    this.ammoText = this.makeDisplay("--", 22, YELLOW);
    this.ammoText.anchor.set(1, 0);
    this.ammoText.position.set(VITALS_W - VITALS_PAD, 45);

    this.reloadFill.position.set(VITALS_PAD, 70);

    this.vehicleText = this.makeText("", 11, PAPER_DIM, "700");
    this.vehicleText.position.set(VITALS_PAD, 76);

    this.vehicleBar.position.set(VITALS_PAD, 92);
    this.fuelBar.position.set(VITALS_PAD, 98);

    this.vitals.addChild(
      this.vitalsBg,
      this.hpFill,
      this.hpValue,
      this.walletText,
      this.weaponText,
      this.ammoText,
      this.reloadFill,
      this.vehicleText,
      this.vehicleBar,
      this.fuelBar,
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
      18,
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
      radius: 9,
      shadow: false,
      shadowOffset: 4,
      inner: false,
      alpha: PANEL_FILL_ALPHA_SOFT,
    });
    this.timerText.style.fontSize = compact ? 18 : 20;
    this.timerText.position.set(w / 2, timerY + 2);
    this.timerSub.style.fontSize = compact ? 10 : 12;
    this.timerSub.position.set(w / 2, timerY + (compact ? 22 : 24));
    this.timerProgress.position.set(timerX + 16, timerY + timerHeight - 7);

    const scale = compact ? VITALS_SCALE_COMPACT : VITALS_SCALE;
    this.vitals.scale.set(scale);
    this.vitals.position.set(
      compact ? 10 : 16,
      this.touchMode
        ? w < 520
          ? timerY + timerHeight + 8
          : timerY
        : h - 16 - VITALS_H * scale,
    );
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
    this.killConfirm.position.set(w / 2, w < 520 ? 153 : 76);
    this.bannerText.position.set(w / 2, 84);
    this.layoutFeed();
    this.drawBanner();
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
    const panelW = 220;
    const panelH = 64;
    const x = w / 2 - panelW / 2;
    const y = h - panelH - 20;
    drawSurface(this.respawnPanel, panelW, panelH, {
      fill: INK,
      border: INK,
      radius: 9,
      shadow: false,
      shadowOffset: 6,
      accent: RED,
    });
    this.respawnPanel.position.set(x, y);
    this.respawnTitle.position.set(w / 2, y + 21);
    this.respawnText.position.set(w / 2, y + 45);
  }

  private drawBanner(): void {
    const w = this.viewW;
    const width = Math.min(this.compact ? 340 : 520, w - 24);
    const height = 36;
    const x = w / 2 - width / 2;
    const y = this.compact ? 112 : 88;
    const color =
      this.bannerTone === "danger"
        ? RED_BRIGHT
        : this.bannerTone === "warning"
          ? YELLOW
          : PAPER;

    drawSurface(this.bannerBg, width, height, {
      fill: INK,
      border: color,
      radius: 9,
      shadow: false,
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
      const remaining = (this.killUntil - now) / 950;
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

  private updateCountdownFrame(now: number): void {
    if (!this.countdownLayer.visible) return;
    const elapsed = (now - this.countdownShownAt) / 1000;
    const scale = 1.08 - Math.min(0.08, elapsed * 0.4);
    this.countdownText.scale.set(scale);
    this.countdownShadow.scale.set(scale);
    this.countdownText.alpha = 0.72 + Math.min(0.28, elapsed * 1.8);
    this.countdownShadow.alpha = this.countdownText.alpha;
  }

  private updateTimer(
    snapshot: GameSnapshot,
    latencyMs: number | null,
    id: string | null,
    transport: "websocket" | "webtransport",
  ): void {
    const zh = i18n.language === "zh";
    const team = snapshot.players.find((p) => p.id === id)?.team;
    const side = team === 1 ? (zh ? "红队" : "Red") : zh ? "蓝队" : "Blue";
    const link = transport === "webtransport" ? "UDP" : "WS";
    if (snapshot.mode === "bomb") {
      const b = snapshot.bomb;
      const action = b.planted
        ? team === 1
          ? zh
            ? "守住炸弹"
            : "Guard bomb"
          : zh
            ? "拆除炸弹"
            : "Defuse"
        : team === 1
          ? zh
            ? "安装炸弹"
            : "Plant"
          : zh
            ? "防守爆破点"
            : "Defend";
      this.setTimer(
        formatTime(
          b.planted ? b.explodesAt - snapshot.serverTime : snapshot.timeLeftMs,
        ),
        side + " · " + action + " · " + link,
        b.planted ? 0xff9676 : PAPER,
      );
      this.clearTimerProgress();
      return;
    }
    if (snapshot.mode === "team") {
      this.setTimer(
        formatTime(snapshot.timeLeftMs),
        side +
          "   ·   " +
          snapshot.teamScores.join("  –  ") +
          "    / " +
          snapshot.scoreLimit +
          " · " +
          link,
        PAPER,
      );
      this.clearTimerProgress();
      return;
    }

    const color = snapshot.timeLeftMs <= 30_000 ? RED_BRIGHT : PAPER;
    const latency =
      latencyMs === null ? "" : ` · ${Math.min(999, latencyMs)}ms`;
    this.setTimer(
      formatTime(snapshot.timeLeftMs),
      t("hud.timerSub", {
        limit: snapshot.scoreLimit,
        latency: `${latency} · ${link}`,
      }),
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

  private layoutFeed(): void {
    const w = this.viewW;
    const wide = !this.compact && w >= SHOW_SCORE_MIN_WIDTH;
    const x = wide ? w - 16 : w / 2;
    const top = wide ? 68 : this.compact ? 58 : 64;
    for (let i = 0; i < this.feedRows.length; i += 1) {
      const row = this.feedRows[i];
      row.anchor.set(wide ? 1 : 0.5, 0);
      row.style.align = wide ? "right" : "center";
      row.position.set(x, top + i * 16);
    }
  }

  private updateNotices(now: number): void {
    while (
      this.notices.length > 0 &&
      now - this.notices[0].at > NOTICE_LIFETIME_MS
    ) {
      this.notices.shift();
    }
    const recent = this.notices.slice(-FEED_ROWS).reverse();
    for (let i = 0; i < this.feedRows.length; i += 1) {
      const row = this.feedRows[i];
      const entry = recent[i];
      if (!entry) {
        row.visible = false;
        continue;
      }
      row.visible = true;
      if (row.text !== entry.text) row.text = entry.text;
      const color =
        entry.tone === "danger"
          ? RED_DEEP
          : entry.tone === "warning"
            ? 0x8a5a00
            : INK;
      if (row.style.fill !== color) row.style.fill = color;
      const age = now - entry.at;
      row.alpha =
        age > 3200
          ? Math.max(0, 1 - (age - 3200) / (NOTICE_LIFETIME_MS - 3200))
          : 1;
    }
  }

  private updateVehicle(
    local: PlayerSnapshot | null,
    snapshot: GameSnapshot | null,
  ): void {
    const vehicle = local
      ? snapshot?.vehicles.find(
          (entry) =>
            entry.driverId === local.id || entry.passengerId === local.id,
        )
      : undefined;
    const kind = vehicle?.kind ?? local?.vehicleKind ?? null;
    if (!local || !kind || !vehicle) {
      if (this.lastVehicleText !== "") {
        this.lastVehicleText = "";
        this.vehicleText.text = "";
      }
      if (this.lastVehicleHealth !== -1) {
        this.lastVehicleHealth = -1;
        this.vehicleBar.clear();
      }
      if (this.lastVehicleFuel !== -1) {
        this.lastVehicleFuel = -1;
        this.fuelBar.clear();
      }
      this.vehicleBar.visible = false;
      this.fuelBar.visible = false;
      return;
    }
    const isHeli = kind === "heli";
    const durability = Math.max(
      0,
      Math.min(1, vehicle.health / Math.max(1, vehicle.maxHealth)),
    );
    let text = t(`vehicle.${kind}` as TranslationKey);
    text += "  ·  " + Math.round(durability * 100) + "%";
    if (isHeli) {
      const seconds = Math.max(
        0,
        local.vehicleFuel * VEHICLE_SPECS.heli.flightSeconds,
      );
      text += "  ·  " + t("hud.fuel", { seconds: seconds.toFixed(1) });
    }
    if (text !== this.lastVehicleText) {
      this.lastVehicleText = text;
      this.vehicleText.text = text;
    }
    if (Math.abs(durability - this.lastVehicleHealth) > 0.002) {
      this.lastVehicleHealth = durability;
      this.vehicleBar.clear();
      this.vehicleBar
        .rect(0, 0, VITALS_BAR_W * durability, 4)
        .fill({ color: healthColor(durability) });
    }
    this.vehicleBar.visible = true;
    if (isHeli) {
      const fuel = Math.max(0, Math.min(1, local.vehicleFuel));
      if (Math.abs(fuel - this.lastVehicleFuel) > 0.002) {
        this.lastVehicleFuel = fuel;
        this.fuelBar.clear();
        this.fuelBar
          .rect(0, 0, VITALS_BAR_W * fuel, 4)
          .fill({ color: fuel > 0.25 ? YELLOW : RED_BRIGHT });
      }
      this.fuelBar.visible = true;
    } else {
      if (this.lastVehicleFuel !== -1) {
        this.lastVehicleFuel = -1;
        this.fuelBar.clear();
      }
      this.fuelBar.visible = false;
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
      this.setWalletText("");
      this.setWeaponLabel("-");
      this.setAmmoText("--");
      this.reloadFill.clear();
      this.lastReloading = false;
      this.updateVehicle(null, null);
      return;
    }

    const ratio = Math.max(
      0,
      Math.min(1, local.health / Math.max(1, local.maxHealth)),
    );
    this.setHpText(
      local.isDead && snapshot?.mode === "bomb"
        ? i18n.language === "zh"
          ? "观战中"
          : "Watching"
        : `${Math.ceil(local.health)} / ${local.maxHealth}`,
    );
    if (ratio !== this.lastHpRatio) {
      this.lastHpRatio = ratio;
      this.drawHp(ratio);
    }
    this.setWalletText(
      local.gold +
        (i18n.language === "zh" ? " 金币" : " gold") +
        "  ·  Lv." +
        local.level,
    );

    const tankDriver =
      local.vehicleKind === "tank" && local.vehicleSeat === "driver";
    const shownWeaponIndex = tankDriver
      ? VEHICLE_WEAPON_INDEX
      : local.weaponIndex;
    const def = getWeapon(shownWeaponIndex);
    this.setWeaponLabel(weaponName(shownWeaponIndex));
    this.setAmmoText(
      tankDriver ||
        local.ammo === -1 ||
        def.maxAmmo === Number.POSITIVE_INFINITY
        ? "∞"
        : String(local.ammo),
    );

    const reloading = local.reloading && !tankDriver;
    if (reloading && !this.lastReloading) {
      this.reloadStartedAt = frame.now;
    }
    this.lastReloading = reloading;

    if (reloading) {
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
    this.updateVehicle(local, snapshot);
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

    if (
      !local ||
      !local.isDead ||
      frame.status === "finished" ||
      snapshot?.mode === "bomb"
    ) {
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
      if (age > 4500) {
        line.node.removeFromParent();
        line.node.destroy();
        this.chatLines.splice(i, 1);
        changed = true;
      } else if (age > 3200) {
        line.node.alpha = Math.max(0, 1 - (age - 3200) / 1300);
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
      const startY = this.viewW < 520 ? 120 : 70;
      for (let i = 0; i < this.chatLines.length; i += 1) {
        const line = this.chatLines[i];
        line.node.anchor.set(0, 0);
        line.node.style.fontSize = 11;
        line.node.position.set(12, startY);
        line.node.visible = i === this.chatLines.length - 1;
      }
      return;
    }

    const baseY = this.vitals.y - 10;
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

  private clearFeed(): void {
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

  private setWalletText(value: string): void {
    if (value === this.lastWalletText) return;
    this.lastWalletText = value;
    this.walletText.text = value;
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
