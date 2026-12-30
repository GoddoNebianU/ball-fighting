import { AimLine } from "./AimLine";
import type { AimGuide } from "./aimGuide";
import { truncateText } from "../../../ui/text";
import { Container, Graphics, Text, type DestroyOptions } from "pixi.js";
import type { ChatMessagePayload } from "@shared/net/protocol";
import type {
  GameSnapshot,
  GameStatus,
  PlayerSnapshot,
} from "@shared/sim/types";

import { combatName, i18n, t } from "../../../i18n";
import {
  FONT_FAMILY,
  INK,
  PAPER,
  RED,
  RED_BRIGHT,
  RED_DEEP,
  YELLOW,
  drawSurface,
} from "../../../ui/theme";
import { makeText, makeDisplay } from "./hudText";
import { hudLayout } from "./hudLayout";
import { MatchTimer } from "./MatchTimer";

const FEED_ROWS = 2;
const CHAT_ROWS = 2;
const NOTICE_LIFETIME_MS = 3200;
type NoticeTone = "info" | "warning" | "danger";
const SHOW_SCORE_MIN_WIDTH = 880;

export interface HudFrame {
  snapshot: GameSnapshot | null;
  status: GameStatus;
  local: PlayerSnapshot | null;
  pointer: { x: number; y: number };
  latencyMs: number | null;
  tickHz: number | null;
  jitterMs: number;
  snapshotAge: number;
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

export class NetworkHud extends Container {
  private viewW = 1280;
  private viewH = 720;
  private slots = hudLayout(1280, 720, false);
  private compact = false;
  private crosshairVisible = true;

  private readonly timer = new MatchTimer();
  private readonly feedRows: Text[] = [];
  private readonly notices: NoticeEntry[] = [];

  private readonly crosshair = new Container();
  private readonly aimLine = new AimLine();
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
  private countdownText!: Text;
  private countdownShadow!: Text;
  private countdownHint!: Text;
  private countdownShownAt = 0;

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

    this.killText = makeText("", 13, PAPER, "800");
    this.killText.anchor.set(0.5);
    this.killConfirm.addChild(this.killStamp, this.killText);
    this.killConfirm.visible = true;
    this.killConfirm.alpha = 0;

    for (let i = 0; i < FEED_ROWS; i += 1) {
      const row = makeText("", 11, INK, "700");
      row.style.stroke = { color: PAPER, width: 3 };
      row.anchor.set(1, 0);
      row.visible = false;
      this.addChild(row);
      this.feedRows.push(row);
    }

    this.buildCrosshair();
    this.buildCountdown();
    this.buildBanner();

    this.addChild(
      this.damageFlash,
      this.damageDir,
      this.lowHealth,
      this.aimLine,
      this.timer,
      this.chatFeed,
      this.crosshair,
      this.hitmarker,
      this.killConfirm,
      this.countdownLayer,
      this.bannerLayer,
    );

    for (const row of this.feedRows) this.addChild(row);

    this.damageFlash.alpha = 0;
    this.damageDir.alpha = 0;
    this.lowHealth.alpha = 0;
    this.hitmarker.alpha = 0;
    this.countdownLayer.visible = false;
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
    this.timer.reset();
    this.bannerKey = null;
    if (this.killVictim.length > 0) {
      this.killText.text = t("hud.killConfirm", {
        name: combatName(this.killVictim),
      });
    }
  }

  public get performanceText() {
    return this.timer.performanceText;
  }
  public setViewport(
    width: number,
    height: number,
    slots: ReturnType<typeof hudLayout>,
    scale: number,
  ): void {
    this.viewW = width;
    this.viewH = height;
    this.slots = slots;
    this.timer.scale.set(scale);
    this.layout();
  }

  public setCrosshairVisible(visible: boolean): void {
    this.crosshairVisible = visible;
    this.crosshair.visible = visible;
  }

  public update(dt: number, frame: HudFrame): void {
    const playing = frame.status === "playing";
    this.timer.visible = playing;
    this.damageAlpha = Math.max(0, this.damageAlpha - dt * 1.9);
    this.damageFlash.alpha = this.damageAlpha;
    this.crosshair.position.set(frame.pointer.x, frame.pointer.y);
    this.hitmarker.position.set(frame.pointer.x, frame.pointer.y);
    this.updateFeedback(frame.now);
    this.updateDamageDir(frame.now);
    this.aimLine.drawGuide(frame.aimGuide ?? null);
    this.updateCountdownFrame(frame.now);
    this.updateChat(frame.now);
    this.chatFeed.visible =
      this.chatLines.length > 0 && !this.bannerLayer.visible;
    this.killConfirm.visible = !this.bannerLayer.visible;
    this.updateNotices(frame.now);

    if (!frame.snapshot) {
      this.timer.reset();
      this.updateLowHealth(1, false);
      return;
    }

    this.timer.sync(frame.snapshot, frame.local?.team);
    if (playing) this.timer.monitor(frame);

    const { local } = frame;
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

  /** Use a short confirmation in place of the compact feed. */
  public showKillConfirm(victimName: string): void {
    if (!this.compact && this.viewW >= SHOW_SCORE_MIN_WIDTH) return;
    this.killVictim = victimName;
    this.killText.text = t("hud.killConfirm", {
      name: combatName(victimName),
    });
    const width = this.killText.width + 24;
    this.killStamp
      .clear()
      .rect(-width / 2, -13, width, 26)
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
      text: `${truncateText(message.playerName, 8)}：${truncateText(
        message.message,
        this.compact ? 18 : 42,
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
    this.timer.reset();
    this.notices.length = 0;
    this.clearFeed();
    this.clearChat();
    this.hideCountdown();
    this.bannerKey = null;
    this.bannerLayer.visible = false;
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
    this.countdownHint = makeText(t("hud.ready"), 14, INK, "800");
    this.countdownHint.anchor.set(0.5);
    this.countdownShadow = makeDisplay("3", 96, RED);
    this.countdownShadow.anchor.set(0.5);
    this.countdownText = makeDisplay("3", 96, INK);
    this.countdownText.anchor.set(0.5);

    this.countdownLayer.addChild(
      this.countdownDim,
      this.countdownShadow,
      this.countdownText,
      this.countdownHint,
    );
  }

  private buildBanner(): void {
    this.bannerText = makeText("", 12, PAPER, "800");
    this.bannerText.anchor.set(0.5);
    this.bannerLayer.addChild(this.bannerBg, this.bannerText);
  }

  private layout(): void {
    const w = this.viewW;
    const h = this.viewH;
    const { compact } = this.slots;
    this.compact = compact;

    this.timer.layout(this.slots);

    this.drawEdgeBands(this.damageFlash, RED_BRIGHT, 0.42);
    this.drawEdgeBands(this.lowHealth, RED, 0.5);
    this.damageDir.position.set(w / 2, h / 2);

    this.countdownDim.clear();
    this.countdownDim.rect(0, 0, w, h).fill({
      color: PAPER,
      alpha: 0.5,
    });
    this.countdownText.position.set(w / 2, h / 2);
    this.countdownShadow.position.set(w / 2 + 2, h / 2 + 2);
    this.countdownHint.position.set(w / 2, h / 2 + 60);

    this.layoutMessages();
  }

  private vitalsHeight = 48;
  public setVitalsHeight(height: number) {
    this.vitalsHeight = height;
    this.layoutMessages();
  }

  private layoutMessages() {
    this.layoutChat();
    this.killConfirm.position.set(this.feedX, this.feedY + 12);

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

  private get feedX() {
    return (
      (this.slots.feedRight - this.slots.feedWidth / 2) * this.timer.scale.x
    );
  }
  private get feedY() {
    const extra = this.slots.stacked ? Math.max(0, this.vitalsHeight - 48) : 0;
    return (this.slots.feedTop + extra) * this.timer.scale.y;
  }
  private drawBanner(): void {
    const width = this.compact
      ? Math.min(310, this.slots.feedWidth * this.timer.scale.x)
      : Math.min(440, this.viewW - 24);
    const height = 32;
    const x = (this.compact ? this.feedX : this.viewW / 2) - width / 2;
    const y = this.feedY;
    const color =
      this.bannerTone === "danger"
        ? RED_BRIGHT
        : this.bannerTone === "warning"
          ? YELLOW
          : PAPER;

    drawSurface(this.bannerBg, width, height, {
      fill: INK,
      border: color,
      alpha: 0.85,
    });
    this.bannerBg.position.set(x, y);
    this.fitLine(this.bannerText, width - 12);
    this.bannerText.position.set(x + width / 2, y + height / 2);
    this.bannerText.style.fill = color;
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
      const scale = Math.min(
        this.slots.feedWidth / (this.killText.width + 24),
        1 + (1 - Math.max(0, remaining)) * 0.04,
      );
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

  private layoutFeed(): void {
    const { compact, feedRight, feedWidth } = this.slots;
    this.feedRows.forEach((row, i) => {
      row.anchor.set(compact ? 0.5 : 1, 0);
      row.position.set(
        compact ? this.feedX : feedRight * this.timer.scale.x,
        this.feedY + i * 18,
      );
      this.fitLine(row, feedWidth * this.timer.scale.x);
    });
  }

  private fitLine(line: Text, width: number) {
    line.scale.set(1);
    line.scale.set(Math.min(1, width / Math.max(1, line.width)));
  }

  private updateNotices(now: number): void {
    while (
      this.notices.length > 0 &&
      now - this.notices[0].at > NOTICE_LIFETIME_MS
    ) {
      this.notices.shift();
    }
    const recent = this.notices.slice(this.compact ? -1 : -FEED_ROWS).reverse();
    for (let i = 0; i < this.feedRows.length; i += 1) {
      const row = this.feedRows[i];
      const entry = recent[i];
      if (!entry || this.killConfirm.alpha > 0 || this.bannerLayer.visible) {
        row.visible = false;
        continue;
      }
      row.visible = true;
      if (row.text !== entry.text) {
        row.text = entry.text;
        this.fitLine(row, this.slots.feedWidth * this.timer.scale.x);
      }
      const color =
        entry.tone === "danger"
          ? RED_DEEP
          : entry.tone === "warning"
            ? 0x8a5a00
            : INK;
      if (row.style.fill !== color) row.style.fill = color;
      const age = now - entry.at;
      row.alpha =
        age > 2300
          ? Math.max(0, 1 - (age - 2300) / (NOTICE_LIFETIME_MS - 2300))
          : 1;
    }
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
    if (!this.chatLines.length) return;

    if (this.compact) {
      const startY = this.feedY + 18 * this.timer.scale.y;
      for (let i = 0; i < this.chatLines.length; i += 1) {
        const line = this.chatLines[i];
        line.node.anchor.set(0, 0);
        line.node.style.fontSize = 11;
        this.fitLine(line.node, this.slots.chatWidth * this.timer.scale.x);
        line.node.position.set(
          this.feedX - (this.slots.chatWidth * this.timer.scale.x) / 2,
          startY,
        );
        line.node.visible = i === this.chatLines.length - 1;
      }
      return;
    }

    const baseY = this.slots.chatTop * this.timer.scale.y;
    for (let i = 0; i < this.chatLines.length; i += 1) {
      const line = this.chatLines[i];
      line.node.anchor.set(0, 1);
      line.node.style.fontSize = 12;
      this.fitLine(line.node, this.slots.chatWidth * this.timer.scale.x);
      line.node.visible = true;
      line.node.position.set(
        this.slots.vitalsX * this.timer.scale.x,
        baseY - (this.chatLines.length - 1 - i) * 18,
      );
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

  public clearChat(): void {
    for (const line of this.chatLines) {
      line.node.removeFromParent();
      line.node.destroy();
    }
    this.chatLines.length = 0;
    this.chatFeed.visible = false;
  }
}
