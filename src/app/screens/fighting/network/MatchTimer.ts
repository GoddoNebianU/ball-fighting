import { TIMER_W, TIMER_W_COMPACT, TIMER_H_COMPACT } from "./hudLayout";
import type { HudFrame } from "./NetworkHud";
import { Container, Graphics, type Text } from "pixi.js";
import type { GameSnapshot, PlayerSnapshot } from "@shared/sim/types";
import { t } from "../../../i18n";
import {
  INK,
  PAPER,
  PAPER_MUTED,
  RED,
  RED_BRIGHT,
  YELLOW,
  drawSurface,
} from "../../../ui/theme";
import { makeText, makeDisplay } from "./hudText";
const PANEL_FILL_ALPHA_SOFT = 0.8;

const TIMER_H = 50;

function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export class MatchTimer extends Container {
  private compact = false;
  private readonly stats = makeText("", 10, PAPER, "600");
  private readonly statsBg = new Graphics();
  private frames = 0;
  private since?: number;
  private readonly timerText: Text;
  private readonly timerSub: Text;
  private readonly timerPanel = new Graphics();
  private readonly timerProgress = new Graphics();
  private lastTimerProgress = "";
  private lastTimerText = "";
  private lastTimerColor = -1;

  constructor() {
    super();
    this.timerText = makeDisplay("--:--", 30, PAPER);
    this.timerText.anchor.set(0.5, 0);
    this.timerSub = makeText(t("hud.statusWaiting"), 10, PAPER_MUTED, "600");
    this.timerSub.anchor.set(0.5, 0);

    this.addChild(
      this.statsBg,
      this.stats,
      this.timerPanel,
      this.timerProgress,
      this.timerText,
      this.timerSub,
    );
  }
  public layout(w: number, compact: boolean, stacked: boolean): void {
    this.compact = compact;
    const timerWidth = compact ? TIMER_W_COMPACT : TIMER_W;
    const timerHeight = compact ? TIMER_H_COMPACT : TIMER_H;
    const timerX = w / 2 - timerWidth / 2;
    const timerY = compact ? 8 : 10;
    this.stats.anchor.set(0.5, 0);
    this.stats.style.align = "center";
    const statsX = stacked ? w - timerWidth - 6 : timerX;
    const statsY = timerY + timerHeight + (stacked ? 8 : 2);
    this.stats.position.set(statsX + timerWidth / 2, statsY + 1);
    this.statsBg
      .clear()
      .roundRect(statsX, statsY, timerWidth, 28, 6)
      .fill({ color: INK, alpha: 0.8 });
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
    this.fitSubtitle();
    this.timerProgress.position.set(timerX + 16, timerY + timerHeight - 7);
  }
  private fitSubtitle() {
    this.timerSub.scale.set(1);
    const width = (this.compact ? TIMER_W_COMPACT : TIMER_W) - 8;
    this.timerSub.scale.set(
      Math.min(1, width / Math.max(1, this.timerSub.width)),
    );
  }
  public monitor(frame: HudFrame) {
    if (this.since === undefined) this.since = frame.now;
    const elapsed = frame.now - this.since;
    if (elapsed >= 1000 || this.frames === 0) {
      const fps = elapsed ? Math.round((this.frames * 1000) / elapsed) : "--";
      const stale = frame.snapshotAge > 1000;
      this.stats.text = t("hud.performance", {
        fps,
        ping: stale ? "--" : (frame.latencyMs ?? "--"),
        jitter: stale ? "--" : Math.round(frame.jitterMs),
        tick: stale ? "--" : (frame.tickHz ?? "--"),
      });
      this.stats.scale.set(1);
      const width = (this.compact ? TIMER_W_COMPACT : TIMER_W) - 6;
      this.stats.scale.set(Math.min(1, width / Math.max(1, this.stats.width)));
      this.frames = 0;
      this.since = frame.now;
    }
    this.frames++;
  }

  public reset(): void {
    this.since = undefined;
    this.frames = 0;
    this.setTimer("--:--", t("hud.statusWaiting"), PAPER_MUTED);
    this.clearTimerProgress();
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
    if (this.timerSub.text !== sub) {
      this.timerSub.text = sub;
      this.fitSubtitle();
    }
  }

  public sync(
    snapshot: GameSnapshot,
    team: PlayerSnapshot["team"] | undefined,
  ): void {
    const side = t(team === 1 ? "roomSettings.red" : "roomSettings.blue");
    if (snapshot.mode === "zombie") {
      const { wave, waves, health, pending, nextWaveAt } = snapshot.defense;
      const seconds = Math.ceil((nextWaveAt - snapshot.serverTime) / 1000);
      const status =
        seconds > 0
          ? t(wave + 1 === waves ? "hud.finalWave" : "hud.nextWave", {
              wave: wave + 1,
              time: seconds,
            })
          : t("hud.wave", {
              wave,
              waves,
              left: snapshot.monsters.reduce(
                (count, m) => count + Number(m.kind === "zombie"),
                pending,
              ),
            });
      this.setTimer(
        formatTime(snapshot.timeLeftMs),
        status + " · " + t("hud.base", { health }),
        health <= 30 || snapshot.timeLeftMs < 30000 ? RED_BRIGHT : PAPER,
      );
      this.drawProgress(health, 100, health <= 30 ? RED_BRIGHT : YELLOW);
      return;
    }
    if (snapshot.mode === "team") {
      this.setTimer(
        formatTime(snapshot.timeLeftMs),
        side +
          "   ·   " +
          snapshot.teamScores.join("  –  ") +
          "    / " +
          snapshot.scoreLimit,
        PAPER,
      );
      this.clearTimerProgress();
      return;
    }

    const color = snapshot.timeLeftMs <= 30_000 ? RED_BRIGHT : PAPER;
    this.setTimer(
      formatTime(snapshot.timeLeftMs),
      t("hud.timerSub", {
        limit: snapshot.scoreLimit,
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
    this.drawProgress(
      leaderKills,
      snapshot.scoreLimit,
      leaderKills >= snapshot.scoreLimit ? YELLOW : RED,
    );
  }

  private drawProgress(value: number, limit: number, color: number): void {
    const width = (this.compact ? TIMER_W_COMPACT : TIMER_W) - 32;
    const key = `${value}|${limit}|${color}|${width}`;
    if (key === this.lastTimerProgress) return;
    this.lastTimerProgress = key;

    const ratio = Math.max(0, Math.min(1, value / Math.max(1, limit)));
    this.timerProgress.clear();
    this.timerProgress.rect(0, 0, width, 4).fill({ color: PAPER, alpha: 0.2 });
    if (ratio > 0) {
      this.timerProgress.rect(0, 0, width * ratio, 4).fill({
        color,
        alpha: 1,
      });
    }
  }

  private clearTimerProgress(): void {
    if (this.lastTimerProgress === "") return;
    this.lastTimerProgress = "";
    this.timerProgress.clear();
  }
}
