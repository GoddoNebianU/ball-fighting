/**
 * 网络对战 HUD：
 * 计时/比分上限、房间状态、记分板、击杀信息、生命/武器/弹药/换弹、
 * 准星、复活倒计时、开局倒计时、连接/房间提示、受击红屏。
 */

import { Container, Graphics, Text } from "pixi.js";
import type { GameSnapshot, GameStatus } from "@shared/sim/types";
import { getWeapon } from "@shared/sim/weapons";

import { NETWORK_THEME, healthColor } from "./NetworkTheme";

const SCORE_ROWS = 10;
const FEED_ROWS = 5;
const PANEL_WIDTH = 250;
const ROW_HEIGHT = 20;

export interface HudFrame {
  snapshot: GameSnapshot | null;
  status: GameStatus;
  roomName: string;
  connected: boolean;
  localId: string | null;
  pointer: { x: number; y: number };
  estimatedServerTime: number;
  now: number;
}

interface ScoreRow {
  root: Container;
  bg: Graphics;
  name: Text;
  kills: Text;
  deaths: Text;
  highlighted: boolean;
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
  countdown: "倒计时",
  playing: "对战中",
  finished: "本局结束",
};

const STATUS_COLOR: Record<GameStatus, number> = {
  waiting: NETWORK_THEME.colors.textDim,
  countdown: NETWORK_THEME.colors.warning,
  playing: NETWORK_THEME.colors.success,
  finished: NETWORK_THEME.colors.danger,
};

export class NetworkHud extends Container {
  private viewW = 1280;
  private viewH = 720;
  private touchMode = false;
  private compact = false;
  private crosshairVisible = true;

  private readonly timerText: Text;
  private readonly scoreLimitText: Text;
  private readonly roomText: Text;
  private readonly statusText: Text;
  private readonly hintText: Text;

  private readonly scoreTitle: Text;
  private readonly scoreRows: ScoreRow[] = [];
  private readonly feedTitle: Text;
  private readonly feedRows: Text[] = [];

  private readonly vitals = new Container();
  private readonly hpFill = new Graphics();
  private hpLabel!: Text;
  private hpValue!: Text;
  private weaponText!: Text;
  private ammoText!: Text;
  private readonly reloadFill = new Graphics();
  private reloadLabel!: Text;
  private readonly slotBoxes = new Graphics();
  private readonly slotLabels: Text[] = [];

  private readonly crosshair = new Container();
  private readonly damageFlash = new Graphics();
  private readonly topScrim = new Graphics();
  private readonly bottomScrim = new Graphics();

  private readonly countdownLayer = new Container();
  private readonly countdownDim = new Graphics();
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
  private damageAlpha = 0;
  private lastWeaponIndex = -1;
  private lastHpRatio = -1;
  private reloadBarVisible = false;
  private lastReloading = false;
  private reloadStartedAt = 0;
  private lastHpText = "";
  private lastAmmoText = "";
  private lastWeaponLabel = "";
  private lastTimerText = "";
  private lastTimerColor = -1;
  private lastScoreLimitText = "";
  private lastStatusLabel = "";
  private lastRoomLabel = "";

  constructor() {
    super();

    this.timerText = this.makeText(
      "--:--",
      30,
      NETWORK_THEME.colors.text,
      "700",
      NETWORK_THEME.font.mono,
    );
    this.timerText.anchor.set(0.5);
    this.scoreLimitText = this.makeText(
      "等待开始",
      12,
      NETWORK_THEME.colors.textDim,
    );
    this.scoreLimitText.anchor.set(0.5);

    this.roomText = this.makeText(
      "房间 · --",
      14,
      NETWORK_THEME.colors.text,
      "700",
    );
    this.statusText = this.makeText("连接中", 12, NETWORK_THEME.colors.textDim);
    this.hintText = this.makeText(
      "WASD 移动 · 鼠标瞄准 · 左键/J 攻击 · 空格 格挡 · ESC 菜单\n1-5 切换武器 · R 换弹",
      14,
      NETWORK_THEME.colors.text,
      "600",
    );
    this.hintText.style.align = "center";
    this.hintText.anchor.set(0.5, 1);

    this.scoreTitle = this.makeText(
      "战绩 · K / D",
      14,
      NETWORK_THEME.colors.accent,
      "700",
    );
    this.scoreTitle.anchor.set(1, 0);

    for (let i = 0; i < SCORE_ROWS; i += 1) {
      const root = new Container();
      const bg = new Graphics();
      const name = this.makeText("", 13, NETWORK_THEME.colors.text);
      const kills = this.makeText(
        "",
        13,
        NETWORK_THEME.colors.text,
        "700",
        NETWORK_THEME.font.mono,
      );
      const deaths = this.makeText(
        "",
        13,
        NETWORK_THEME.colors.textDim,
        "500",
        NETWORK_THEME.font.mono,
      );
      name.anchor.set(0, 0.5);
      name.position.set(-PANEL_WIDTH + 10, 0);
      kills.anchor.set(1, 0.5);
      kills.position.set(-50, 0);
      deaths.anchor.set(1, 0.5);
      deaths.position.set(-10, 0);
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

    this.feedTitle = this.makeText(
      "击杀信息",
      12,
      NETWORK_THEME.colors.accent,
      "700",
    );
    this.feedTitle.anchor.set(1, 0);
    this.feedTitle.visible = false;
    this.addChild(this.feedTitle);

    for (let i = 0; i < FEED_ROWS; i += 1) {
      const row = this.makeText("", 12, NETWORK_THEME.colors.textDim);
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
      this.topScrim,
      this.bottomScrim,
      this.timerText,
      this.scoreLimitText,
      this.roomText,
      this.statusText,
      this.scoreTitle,
      this.vitals,
      this.hintText,
      this.crosshair,
      this.countdownLayer,
      this.respawnLayer,
      this.bannerLayer,
    );

    // 让顶部/底部渐暗条位于记分板与击杀信息之下。
    this.setChildIndex(this.damageFlash, 0);
    this.setChildIndex(this.topScrim, 1);
    this.setChildIndex(this.bottomScrim, 2);

    this.damageFlash.alpha = 0;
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

  /** 触摸设备使用紧凑 HUD，并让出底部摇杆区域。 */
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
    this.damageAlpha = Math.max(0, this.damageAlpha - dt * 1.8);
    this.damageFlash.alpha = this.damageAlpha;

    this.crosshair.position.set(frame.pointer.x, frame.pointer.y);

    this.updateRoom(frame);
    this.updateCountdown(frame.now);

    if (!frame.snapshot) {
      this.timerText.text = "--:--";
      this.lastTimerText = "--:--";
      this.setScoreLimitText(
        frame.status === "waiting" ? "等待房主开始" : "正在同步战场…",
      );
      this.clearScores();
      this.clearFeed();
      this.updateVitals(null, frame);
      this.respawnLayer.visible = false;
      return;
    }

    this.updateTimer(frame.snapshot);
    this.updateScoreboard(frame.snapshot, frame.localId);
    this.updateFeed(frame.snapshot, frame.estimatedServerTime);
    this.updateVitals(frame.snapshot, frame);
    this.updateRespawn(frame);

    const local =
      frame.snapshot.players.find((player) => player.id === frame.localId) ??
      null;
    this.setScoreLimitText(
      this.compact && local
        ? `击杀上限 ${frame.snapshot.scoreLimit} · 你 ${local.kills} / ${local.deaths}`
        : `击杀上限 ${frame.snapshot.scoreLimit}`,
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

  public flashDamage(): void {
    this.damageAlpha = 0.34;
    this.damageFlash.alpha = this.damageAlpha;
  }

  public reset(): void {
    this.lastWeaponIndex = -1;
    this.lastHpRatio = -1;
    this.reloadBarVisible = false;
    this.lastReloading = false;
    this.reloadStartedAt = 0;
    this.damageAlpha = 0;
    this.damageFlash.alpha = 0;
    this.lastHpText = "";
    this.lastAmmoText = "";
    this.lastWeaponLabel = "";
    this.lastTimerText = "";
    this.lastTimerColor = -1;
    this.lastScoreLimitText = "";
    this.lastStatusLabel = "";
    this.lastRoomLabel = "";

    this.timerText.text = "--:--";
    this.lastTimerText = "--:--";
    this.setScoreLimitText("等待开始");
    this.scoreTitle.text = "战绩 · K / D";
    this.clearScores();
    this.clearFeed();
    this.updateVitals(null, {
      snapshot: null,
      status: "waiting",
      roomName: "",
      connected: true,
      localId: null,
      pointer: this.crosshair.position,
      estimatedServerTime: 0,
      now: performance.now(),
    });
    this.hideCountdown();
    this.respawnLayer.visible = false;
    this.bannerKey = null;
    this.bannerLayer.visible = false;
  }

  private buildVitals(): void {
    const bg = new Graphics();
    bg.roundRect(0, 0, 264, 130, NETWORK_THEME.radius.panel).fill({
      color: NETWORK_THEME.colors.hudPanel,
      alpha: 0.9,
    });
    bg.roundRect(0, 0, 264, 130, NETWORK_THEME.radius.panel).stroke({
      width: 1,
      color: NETWORK_THEME.colors.hudBorder,
      alpha: 0.9,
    });
    bg.roundRect(10, 26, 244, 14, 4).fill({
      color: NETWORK_THEME.colors.arenaBase,
      alpha: 0.85,
    });
    bg.roundRect(10, 78, 244, 6, 3).fill({
      color: NETWORK_THEME.colors.arenaBase,
      alpha: 0.85,
    });

    this.hpLabel = this.makeText("生命", 12, NETWORK_THEME.colors.textDim);
    this.hpLabel.position.set(12, 8);
    this.hpValue = this.makeText(
      "-- / --",
      12,
      NETWORK_THEME.colors.text,
      "700",
      NETWORK_THEME.font.mono,
    );
    this.hpValue.anchor.set(1, 0);
    this.hpValue.position.set(252, 8);
    this.weaponText = this.makeText(
      "轻拳",
      15,
      NETWORK_THEME.colors.text,
      "700",
    );
    this.weaponText.position.set(12, 47);
    this.ammoText = this.makeText(
      "--",
      24,
      NETWORK_THEME.colors.gold,
      "700",
      NETWORK_THEME.font.mono,
    );
    this.ammoText.anchor.set(1, 0.5);
    this.ammoText.position.set(252, 58);
    this.reloadLabel = this.makeText(
      "换弹中",
      11,
      NETWORK_THEME.colors.warning,
    );
    this.reloadLabel.anchor.set(1, 0.5);
    this.reloadLabel.position.set(252, 91);
    this.reloadLabel.visible = false;
    this.slotBoxes.position.set(12, 100);

    this.vitals.addChild(
      bg,
      this.hpLabel,
      this.hpValue,
      this.hpFill,
      this.weaponText,
      this.ammoText,
      this.reloadLabel,
      this.reloadFill,
      this.slotBoxes,
    );

    for (let i = 0; i < 5; i += 1) {
      const label = this.makeText(
        String(i + 1),
        11,
        NETWORK_THEME.colors.textDim,
        "700",
        NETWORK_THEME.font.mono,
      );
      label.anchor.set(0.5);
      label.position.set(i * 48 + 21, 110);
      this.slotLabels.push(label);
      this.vitals.addChild(label);
    }
  }

  private buildCrosshair(): void {
    const g = new Graphics();
    g.circle(0, 0, 12).stroke({
      width: 3,
      color: 0x000000,
      alpha: 0.35,
    });
    g.circle(0, 0, 2.2).fill({ color: 0x000000, alpha: 0.6 });
    g.circle(0, 0, 1.8).fill({ color: NETWORK_THEME.colors.white });
    g.circle(0, 0, 11).stroke({
      width: 1.5,
      color: NETWORK_THEME.colors.accent,
      alpha: 0.95,
    });
    const arms: Array<[number, number, number, number]> = [
      [-17, 0, -7, 0],
      [7, 0, 17, 0],
      [0, -17, 0, -7],
      [0, 7, 0, 17],
    ];
    for (const [x1, y1, x2, y2] of arms) {
      g.moveTo(x1, y1).lineTo(x2, y2).stroke({
        width: 3.5,
        color: 0x000000,
        alpha: 0.35,
      });
    }
    for (const [x1, y1, x2, y2] of arms) {
      g.moveTo(x1, y1).lineTo(x2, y2).stroke({
        width: 1.5,
        color: NETWORK_THEME.colors.accent,
        alpha: 1,
      });
    }
    this.crosshair.addChild(g);
  }

  private buildCountdown(): void {
    this.countdownHint = this.makeText(
      "准备战斗",
      16,
      NETWORK_THEME.colors.textDim,
      "600",
    );
    this.countdownHint.anchor.set(0.5);
    this.countdownText = this.makeText(
      "3",
      92,
      NETWORK_THEME.colors.gold,
      "800",
      NETWORK_THEME.font.mono,
    );
    this.countdownText.anchor.set(0.5);

    this.countdownLayer.addChild(
      this.countdownDim,
      this.countdownText,
      this.countdownHint,
    );
  }

  private buildRespawn(): void {
    this.respawnTitle = this.makeText(
      "阵亡",
      30,
      NETWORK_THEME.colors.danger,
      "800",
    );
    this.respawnTitle.anchor.set(0.5);
    this.respawnText = this.makeText(
      "3 秒后复活",
      16,
      NETWORK_THEME.colors.text,
      "600",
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
    this.bannerText = this.makeText("", 14, NETWORK_THEME.colors.text, "700");
    this.bannerText.anchor.set(0.5);
    this.bannerLayer.addChild(this.bannerBg, this.bannerText);
  }

  private layout(): void {
    const w = this.viewW;
    const h = this.viewH;
    const compact = this.touchMode || w < 720;
    this.compact = compact;

    this.timerText.style.fontSize = compact ? 24 : 30;
    this.scoreLimitText.style.fontSize = compact ? 11 : 12;
    this.roomText.style.fontSize = compact ? 12 : 14;
    this.statusText.style.fontSize = compact ? 10 : 12;

    this.timerText.position.set(w / 2, compact ? 18 : 24);
    this.scoreLimitText.position.set(w / 2, compact ? 44 : 54);
    this.roomText.position.set(compact ? 12 : 18, compact ? 10 : 16);
    this.statusText.position.set(compact ? 12 : 18, compact ? 28 : 38);
    this.scoreTitle.position.set(w - 18, 16);
    this.vitals.position.set(compact ? 12 : 18, compact ? 96 : h - 148);
    this.hintText.visible = !compact;
    this.scoreTitle.visible = !compact;
    if (compact) {
      for (const row of this.scoreRows) row.root.visible = false;
      this.clearFeed();
    }
    if (w < 1100) {
      this.hintText.anchor.set(1, 1);
      this.hintText.style.align = "right";
      this.hintText.position.set(w - 18, h - 14);
    } else {
      this.hintText.anchor.set(0.5, 1);
      this.hintText.style.align = "center";
      this.hintText.position.set(w / 2, h - 18);
    }

    for (let i = 0; i < this.scoreRows.length; i += 1) {
      this.scoreRows[i].root.position.set(w - 18, 42 + i * ROW_HEIGHT);
    }
    this.feedTitle.position.set(w - 18, 42 + SCORE_ROWS * ROW_HEIGHT + 8);
    for (let i = 0; i < this.feedRows.length; i += 1) {
      this.feedRows[i].position.set(
        w - 18,
        42 + SCORE_ROWS * ROW_HEIGHT + 30 + i * 18,
      );
    }

    const scrimHeight = compact ? 60 : 96;
    this.topScrim.clear();
    this.topScrim.rect(0, 0, w, scrimHeight).fill({
      color: NETWORK_THEME.colors.hudPanel,
      alpha: compact ? 0.5 : 0.55,
    });
    this.topScrim.rect(0, scrimHeight, w, 18).fill({
      color: NETWORK_THEME.colors.hudPanel,
      alpha: 0.22,
    });
    const timerPanelWidth = compact ? 132 : 184;
    this.topScrim
      .roundRect(
        w / 2 - timerPanelWidth / 2,
        compact ? 4 : 8,
        timerPanelWidth,
        compact ? 52 : 62,
        10,
      )
      .fill({ color: NETWORK_THEME.colors.hudPanel, alpha: 0.82 });
    this.bottomScrim.clear();
    if (!compact) {
      this.bottomScrim.rect(0, h - 76, w, 76).fill({
        color: NETWORK_THEME.colors.hudPanel,
        alpha: 0.4,
      });
    }

    this.damageFlash.clear();
    this.damageFlash
      .rect(0, 0, w, h)
      .fill({ color: NETWORK_THEME.colors.danger });

    this.countdownDim.clear();
    this.countdownDim.rect(0, 0, w, h).fill({
      color: NETWORK_THEME.colors.hudOverlay,
      alpha: 0.42,
    });
    this.countdownText.position.set(w / 2, h / 2 - 18);
    this.countdownHint.position.set(w / 2, h / 2 + 54);

    this.respawnDim.clear();
    this.respawnDim.rect(0, 0, w, h).fill({
      color: NETWORK_THEME.colors.hudOverlay,
      alpha: 0.28,
    });
    const panelW = 340;
    const panelH = 132;
    const panelX = w / 2 - panelW / 2;
    const panelY = h / 2 - panelH / 2;
    this.respawnPanel.clear();
    this.respawnPanel
      .roundRect(panelX, panelY, panelW, panelH, NETWORK_THEME.radius.panel)
      .fill({ color: NETWORK_THEME.colors.hudPanel, alpha: 0.94 });
    this.respawnPanel
      .roundRect(panelX, panelY, panelW, panelH, NETWORK_THEME.radius.panel)
      .stroke({ width: 1, color: NETWORK_THEME.colors.danger, alpha: 0.7 });
    this.respawnTitle.position.set(w / 2, panelY + 42);
    this.respawnText.position.set(w / 2, panelY + 92);

    this.bannerText.position.set(w / 2, 106);
    this.drawBanner();
  }

  private drawBanner(): void {
    const w = this.viewW;
    const width = Math.min(520, w - 24);
    const height = this.compact ? 34 : 44;
    const x = w / 2 - width / 2;
    const y = this.compact ? 56 : 84;
    const color =
      this.bannerTone === "danger"
        ? NETWORK_THEME.colors.danger
        : this.bannerTone === "warning"
          ? NETWORK_THEME.colors.warning
          : NETWORK_THEME.colors.accent;

    this.bannerBg.clear();
    this.bannerBg
      .roundRect(x, y, width, height, NETWORK_THEME.radius.pill)
      .fill({
        color: NETWORK_THEME.colors.hudPanel,
        alpha: 0.94,
      });
    this.bannerBg
      .roundRect(x, y, width, height, NETWORK_THEME.radius.pill)
      .stroke({
        width: 1,
        color,
        alpha: 0.9,
      });
    this.bannerText.style.fontSize = this.compact ? 12 : 14;
    this.bannerText.position.set(w / 2, y + height / 2);
  }

  private updateRoom(frame: HudFrame): void {
    const roomName = frame.roomName || "未命名";
    const nameLimit = this.compact ? 6 : 14;
    const displayName =
      roomName.length > nameLimit
        ? `${roomName.slice(0, nameLimit - 1)}…`
        : roomName;
    const roomLabel = `房间 · ${displayName}`;
    if (roomLabel !== this.lastRoomLabel) {
      this.lastRoomLabel = roomLabel;
      this.roomText.text = roomLabel;
    }

    const label = frame.connected ? STATUS_LABEL[frame.status] : "连接中断";
    if (label !== this.lastStatusLabel) {
      this.lastStatusLabel = label;
      this.statusText.text = `● ${label}`;
      this.statusText.style.fill = frame.connected
        ? STATUS_COLOR[frame.status]
        : NETWORK_THEME.colors.danger;
    }
  }

  private updateCountdown(now: number): void {
    if (!this.countdownLayer.visible) return;
    const elapsed = (now - this.countdownShownAt) / 1000;
    const scale = 1.18 - Math.min(0.18, elapsed * 0.9);
    this.countdownText.scale.set(scale);
    this.countdownText.alpha = 0.55 + Math.min(0.45, elapsed * 1.6);
  }

  private updateTimer(snapshot: GameSnapshot): void {
    const text = formatTime(snapshot.timeLeftMs);
    if (text !== this.lastTimerText) {
      this.lastTimerText = text;
      this.timerText.text = text;
    }
    const timerColor =
      snapshot.timeLeftMs <= 30_000
        ? NETWORK_THEME.colors.danger
        : NETWORK_THEME.colors.text;
    if (timerColor !== this.lastTimerColor) {
      this.lastTimerColor = timerColor;
      this.timerText.style.fill = timerColor;
    }
  }

  private updateScoreboard(
    snapshot: GameSnapshot,
    localId: string | null,
  ): void {
    if (this.compact) {
      for (const row of this.scoreRows) row.root.visible = false;
      return;
    }

    const sorted = [...snapshot.players].sort((a, b) => {
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      return a.name.localeCompare(b.name);
    });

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
          row.bg.roundRect(-PANEL_WIDTH, -9, PANEL_WIDTH, 18, 4).fill({
            color: NETWORK_THEME.colors.accent,
            alpha: 0.16,
          });
          row.bg.roundRect(-PANEL_WIDTH, -9, PANEL_WIDTH, 18, 4).stroke({
            width: 1,
            color: NETWORK_THEME.colors.accent,
            alpha: 0.4,
          });
        }
      }

      const displayName = truncate(player.name, 12);
      if (row.name.text !== displayName) row.name.text = displayName;
      const nameColor = isLocal
        ? NETWORK_THEME.colors.accent
        : NETWORK_THEME.colors.text;
      if (row.name.style.fill !== nameColor) {
        row.name.style.fill = nameColor;
      }
      const killsText = String(player.kills);
      if (row.kills.text !== killsText) row.kills.text = killsText;
      const deathsText = `/${player.deaths}`;
      if (row.deaths.text !== deathsText) row.deaths.text = deathsText;
    }

    const visibleCount = Math.min(sorted.length, this.scoreRows.length);
    const feedTop = 42 + visibleCount * ROW_HEIGHT + 8;
    this.feedTitle.position.y = feedTop;
    for (let i = 0; i < this.feedRows.length; i += 1) {
      this.feedRows[i].position.y = feedTop + 22 + i * 18;
    }
  }

  private updateFeed(
    snapshot: GameSnapshot,
    estimatedServerTime: number,
  ): void {
    if (this.compact) {
      this.clearFeed();
      return;
    }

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
      const color =
        i === 0 ? NETWORK_THEME.colors.text : NETWORK_THEME.colors.textDim;
      if (row.style.fill !== color) {
        row.style.fill = color;
      }
    }
  }

  private updateVitals(snapshot: GameSnapshot | null, frame: HudFrame): void {
    const local = snapshot?.players.find((p) => p.id === frame.localId) ?? null;

    if (!local) {
      this.setHpText("-- / --");
      if (this.lastHpRatio !== -1) {
        this.lastHpRatio = -1;
        this.hpFill.clear();
      }
      this.setWeaponLabel("—");
      this.setAmmoText("--");
      this.reloadLabel.visible = false;
      this.reloadFill.clear();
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
      this.hpFill.clear();
      this.hpFill.roundRect(11, 27, 242 * ratio, 12, 4).fill({
        color: healthColor(ratio),
      });
    }

    const def = getWeapon(local.weaponIndex);
    this.setWeaponLabel(`${local.weaponIndex + 1} · ${def.name}`);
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

    const reloading = local.reloading;
    this.reloadLabel.visible = reloading;
    if (reloading) {
      this.reloadBarVisible = true;
      const elapsed = frame.now - this.reloadStartedAt;
      const progress =
        def.reloadMs > 0
          ? Math.max(0, Math.min(1, elapsed / def.reloadMs))
          : 0.3 + Math.abs(Math.sin(frame.now * 0.006)) * 0.5;
      this.reloadFill.clear();
      this.reloadFill.roundRect(11, 79, 242 * progress, 4, 2).fill({
        color: NETWORK_THEME.colors.warning,
      });
    } else if (this.reloadBarVisible) {
      this.reloadBarVisible = false;
      this.reloadFill.clear();
    }
  }

  private updateRespawn(frame: HudFrame): void {
    const snapshot = frame.snapshot;
    const status = frame.status;
    const local =
      snapshot && frame.localId
        ? snapshot.players.find((p) => p.id === frame.localId)
        : undefined;

    if (!local || !local.isDead || status === "finished") {
      this.respawnLayer.visible = false;
      return;
    }

    const remaining = Math.max(0, local.respawnAt - frame.estimatedServerTime);
    this.respawnLayer.visible = true;
    this.respawnText.text =
      remaining > 0 ? `${Math.ceil(remaining / 1000)} 秒后复活` : "正在复活…";
  }

  private drawSlots(activeIndex: number): void {
    this.slotBoxes.clear();
    for (let i = 0; i < 5; i += 1) {
      const x = i * 48;
      const active = i === activeIndex;
      this.slotBoxes.roundRect(x, 0, 42, 18, 4).fill({
        color: active
          ? NETWORK_THEME.colors.accent
          : NETWORK_THEME.colors.arenaBase,
        alpha: active ? 0.22 : 0.8,
      });
      this.slotBoxes.roundRect(x, 0, 42, 18, 4).stroke({
        width: 1,
        color: active
          ? NETWORK_THEME.colors.accent
          : NETWORK_THEME.colors.hudBorder,
        alpha: active ? 0.9 : 0.6,
      });
    }
    for (let i = 0; i < this.slotLabels.length; i += 1) {
      this.slotLabels[i].style.fill =
        i === activeIndex
          ? NETWORK_THEME.colors.accent
          : NETWORK_THEME.colors.textDim;
    }
  }

  private clearScores(): void {
    for (const row of this.scoreRows) row.root.visible = false;
    this.scoreTitle.text = "战绩 · K / D";
  }

  private clearFeed(): void {
    this.feedTitle.visible = false;
    for (const row of this.feedRows) row.visible = false;
  }

  private setScoreLimitText(value: string): void {
    if (value === this.lastScoreLimitText) return;
    this.lastScoreLimitText = value;
    this.scoreLimitText.text = value;
  }

  private setHpText(value: string): void {
    if (value === this.lastHpText) return;
    this.lastHpText = value;
    this.hpValue.text = value;
  }

  private setAmmoText(value: string): void {
    if (value === this.lastAmmoText) return;
    this.lastAmmoText = value;
    this.ammoText.text = value;
    this.ammoText.style.fill =
      value === "0" ? NETWORK_THEME.colors.danger : NETWORK_THEME.colors.gold;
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
