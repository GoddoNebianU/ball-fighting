/**
 * Match overlays: pause menu and game-over scorecard, printed on paper.
 */

import { Container, Graphics, Text, type DestroyOptions } from "pixi.js";

import { gameAudio } from "../../../audio/gameAudio";
import { i18n, localizedPlayerName, t } from "../../../i18n";
import {
  FONT_DISPLAY,
  INK,
  PAPER,
  PAPER_DIM,
  RED,
  RED_DEEP,
  drawSurface,
  uiText,
} from "../../../ui/theme";
import { LanguageSwitch } from "../../../ui/LanguageSwitch";

export interface GameOverScore {
  id: string;
  name: string;
  kills: number;
  deaths: number;
}

export interface GameOverOptions {
  winnerName: string;
  localId: string | null;
  scores: GameOverScore[];
  isHost: boolean;
  onRestart: () => void;
  onLeave: () => void;
}

export interface GameMenuOptions {
  onResume: () => void;
  onLeave: () => void;
  onHelp: () => void;
  onSettings: () => void;
}

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

class HudButton extends Container {
  private readonly bg = new Graphics();
  private readonly labelText: Text;
  private readonly variant: ButtonVariant;
  private enabled = true;
  private hovered = false;
  private pressed = false;

  constructor(
    text: string,
    private readonly buttonWidth: number,
    private readonly buttonHeight: number,
    variant: ButtonVariant,
    private readonly onPress: () => void,
  ) {
    super();
    this.variant = variant;
    this.eventMode = "static";
    this.cursor = "pointer";

    this.labelText = uiText(text, {
      fontSize: 15,
      fontWeight: "800",
      fill: PAPER,
    });
    this.labelText.anchor.set(0.5);
    this.labelText.position.set(buttonWidth / 2, buttonHeight / 2);

    this.addChild(this.bg, this.labelText);
    this.draw();

    this.on("pointerover", () => {
      if (!this.enabled) return;
      this.hovered = true;
      gameAudio.play("hover");
      this.draw();
    });
    this.on("pointerout", () => {
      this.hovered = false;
      this.pressed = false;
      this.draw();
    });
    this.on("pointerdown", () => {
      if (!this.enabled) return;
      this.pressed = true;
      this.draw();
    });
    this.on("pointerup", () => {
      this.pressed = false;
      this.draw();
    });
    this.on("pointerupoutside", () => {
      this.pressed = false;
      this.draw();
    });
    this.on("pointertap", () => {
      if (!this.enabled) return;
      gameAudio.play("click");
      this.onPress();
    });
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.eventMode = enabled ? "static" : "none";
    this.cursor = enabled ? "pointer" : "default";
    this.draw();
  }

  public setLabel(text: string): void {
    this.labelText.text = text;
  }

  private draw(): void {
    const alpha = this.enabled ? 1 : 0.45;
    const radius = 3;
    const shift = this.pressed ? 1 : 0;
    const offset = this.pressed ? 1 : 4;
    let fill: number = PAPER;
    let border: number = INK;
    let text: number = INK;
    let ghost = false;

    switch (this.variant) {
      case "primary":
        fill = this.hovered ? RED : RED_DEEP;
        border = INK;
        text = PAPER;
        break;
      case "danger":
        fill = this.hovered ? RED_DEEP : PAPER;
        border = RED_DEEP;
        text = this.hovered ? PAPER : RED_DEEP;
        break;
      case "ghost":
        ghost = true;
        text = this.hovered ? RED_DEEP : INK;
        break;
      case "secondary":
      default:
        fill = this.hovered ? PAPER_DIM : PAPER;
        border = INK;
        text = INK;
        break;
    }

    this.bg.clear();
    if (ghost) {
      this.bg
        .rect(0, 0, this.buttonWidth, this.buttonHeight)
        .fill({ color: PAPER, alpha: 0.001 });
      if (this.hovered) {
        this.bg
          .rect(0, this.buttonHeight - 2, this.buttonWidth, 2)
          .fill({ color: RED_DEEP });
      }
    } else {
      if (this.enabled) {
        this.bg
          .roundRect(
            offset,
            offset,
            this.buttonWidth,
            this.buttonHeight,
            radius,
          )
          .fill({ color: INK, alpha: 0.9 });
      }
      this.bg
        .roundRect(shift, shift, this.buttonWidth, this.buttonHeight, radius)
        .fill({ color: fill, alpha: this.enabled ? 1 : 0.4 })
        .stroke({
          width: 2,
          color: border,
          alpha: this.enabled ? 1 : 0.4,
        });
    }

    this.labelText.style.fill = text;
    this.labelText.alpha = alpha;
    this.labelText.position.set(
      this.buttonWidth / 2,
      this.buttonHeight / 2 + shift,
    );
  }
}

/** ESC menu. The server match keeps running; only local input pauses. */
export class GameMenuOverlay extends Container {
  private readonly dim = new Graphics();
  private readonly panel = new Graphics();
  private readonly title: Text;
  private readonly subtitle: Text;
  private readonly resumeButton: HudButton;
  private readonly helpButton: HudButton;
  private readonly settingsButton: HudButton;
  private readonly leaveButton: HudButton;
  private readonly language = new LanguageSwitch();
  private readonly unsubscribeLanguage: () => void;

  private viewW = 1280;
  private viewH = 720;

  constructor(options: GameMenuOptions) {
    super();

    this.dim.eventMode = "static";
    this.dim.cursor = "default";

    this.title = uiText(t("overlay.menuTitle"), {
      fontSize: 26,
      fontWeight: "900",
      fill: INK,
      fontFamily: FONT_DISPLAY,
    });
    this.title.anchor.set(0.5);

    this.subtitle = uiText(t("overlay.menuSubtitle"), {
      fontSize: 12,
      fontWeight: "600",
      fill: 0x6b5a44,
    });
    this.subtitle.anchor.set(0.5);

    this.resumeButton = new HudButton(
      t("overlay.resume"),
      320,
      50,
      "primary",
      options.onResume,
    );
    this.helpButton = new HudButton(
      t("overlay.help"),
      155,
      42,
      "secondary",
      options.onHelp,
    );
    this.settingsButton = new HudButton(
      t("overlay.settings"),
      155,
      42,
      "secondary",
      options.onSettings,
    );
    this.leaveButton = new HudButton(
      t("overlay.leave"),
      320,
      42,
      "danger",
      options.onLeave,
    );

    this.addChild(
      this.dim,
      this.panel,
      this.title,
      this.subtitle,
      this.resumeButton,
      this.helpButton,
      this.settingsButton,
      this.leaveButton,
      this.language,
    );

    this.unsubscribeLanguage = i18n.onLanguageChange(() =>
      this.refreshLanguage(),
    );
  }

  public override destroy(options?: DestroyOptions): void {
    this.unsubscribeLanguage();
    super.destroy(options);
  }

  public refreshLanguage(): void {
    this.title.text = t("overlay.menuTitle");
    this.subtitle.text = t("overlay.menuSubtitle");
    this.resumeButton.setLabel(t("overlay.resume"));
    this.helpButton.setLabel(t("overlay.help"));
    this.settingsButton.setLabel(t("overlay.settings"));
    this.leaveButton.setLabel(t("overlay.leave"));
  }

  public setViewport(width: number, height: number): void {
    this.viewW = Math.max(1, width);
    this.viewH = Math.max(1, height);
    this.layout();
  }

  private layout(): void {
    const w = this.viewW;
    const h = this.viewH;
    const panelW = Math.min(440, w - 32);
    const panelH = 350;
    const x = (w - panelW) / 2;
    const y = Math.max(16, (h - panelH) / 2);

    this.dim.clear();
    this.dim.rect(0, 0, w, h).fill({ color: INK, alpha: 0.55 });

    this.panel.position.set(x, y);
    drawSurface(this.panel, panelW, panelH, {
      fill: PAPER,
      border: INK,
      radius: 4,
      shadow: true,
      shadowOffset: 8,
    });
    this.panel.rect(24, 70, panelW - 48, 2).fill({ color: INK, alpha: 0.18 });

    this.title.position.set(w / 2, y + 36);
    this.subtitle.position.set(w / 2, y + 56);

    this.resumeButton.position.set(w / 2 - 160, y + 88);
    this.helpButton.position.set(w / 2 - 160, y + 154);
    this.settingsButton.position.set(w / 2 + 5, y + 154);
    this.leaveButton.position.set(w / 2 - 160, y + panelH - 84);
    this.language.position.set(x + 24, y + panelH - 40);
  }
}

function winnerLabel(name: string): string {
  if (name === "平局") return t("result.draw");
  if (name.length === 0) return t("result.noWinner");
  const localized = localizedPlayerName(name);
  return localized.length > 18 ? `${localized.slice(0, 17)}…` : localized;
}

function winnerSubtitle(name: string, count: number): string {
  return name === "平局" || name.length === 0
    ? t("result.drawSubtitle", { count })
    : t("result.winnerSubtitle", { count });
}

export class GameOverOverlay extends Container {
  private readonly dim = new Graphics();
  private readonly panel = new Graphics();
  private readonly eyebrow: Text;
  private readonly title: Text;
  private readonly subtitle: Text;
  private readonly headerName: Text;
  private readonly headerKills: Text;
  private readonly headerDeaths: Text;
  private readonly waitingText: Text;
  private readonly restartButton: HudButton | null;
  private readonly leaveButton: HudButton;
  private readonly language = new LanguageSwitch();
  private readonly unsubscribeLanguage: () => void;
  private readonly rows: Array<{
    root: Container;
    bg: Graphics;
    name: Text;
    kills: Text;
    deaths: Text;
    local: boolean;
  }> = [];

  private viewW = 1280;
  private viewH = 720;
  private restartRequested = false;

  constructor(private readonly options: GameOverOptions) {
    super();

    this.eyebrow = uiText(t("overlay.gameOverEyebrow"), {
      fontSize: 11,
      fontWeight: "800",
      fill: 0x6b5a44,
      letterSpacing: 2,
    });
    this.eyebrow.anchor.set(0.5);

    this.title = uiText(winnerLabel(options.winnerName), {
      fontSize: 38,
      fontWeight: "900",
      fill: RED_DEEP,
      fontFamily: FONT_DISPLAY,
    });
    this.title.anchor.set(0.5);

    this.subtitle = uiText(
      winnerSubtitle(options.winnerName, options.scores.length),
      {
        fontSize: 12,
        fontWeight: "600",
        fill: 0x6b5a44,
      },
    );
    this.subtitle.anchor.set(0.5);

    this.headerName = uiText(t("overlay.playerHeader"), {
      fontSize: 10,
      fontWeight: "800",
      fill: 0x6b5a44,
    });
    this.headerKills = uiText(t("overlay.killsHeader"), {
      fontSize: 10,
      fontWeight: "800",
      fill: 0x6b5a44,
    });
    this.headerKills.anchor.set(0.5, 0);
    this.headerDeaths = uiText(t("overlay.deathsHeader"), {
      fontSize: 10,
      fontWeight: "800",
      fill: 0x6b5a44,
    });
    this.headerDeaths.anchor.set(0.5, 0);

    const scores = [...options.scores].sort((a, b) => {
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      return a.name.localeCompare(b.name);
    });

    for (let i = 0; i < scores.length; i += 1) {
      const score = scores[i];
      const root = new Container();
      const bg = new Graphics();
      const name = uiText(`${i + 1}. ${score.name}`, {
        fontSize: 13,
        fontWeight: "700",
        fill: INK,
      });
      const kills = uiText(String(score.kills), {
        fontSize: 14,
        fontWeight: "900",
        fill: INK,
        fontFamily: FONT_DISPLAY,
      });
      const deaths = uiText(String(score.deaths), {
        fontSize: 13,
        fontWeight: "700",
        fill: 0x6b5a44,
        fontFamily: FONT_DISPLAY,
      });
      name.anchor.set(0, 0.5);
      kills.anchor.set(0.5, 0.5);
      deaths.anchor.set(0.5, 0.5);
      root.addChild(bg, name, kills, deaths);
      root.visible = false;
      this.rows.push({ root, bg, name, kills, deaths, local: false });
    }

    this.waitingText = uiText(t("overlay.waitingNext"), {
      fontSize: 12,
      fontWeight: "600",
      fill: 0x6b5a44,
    });
    this.waitingText.anchor.set(0.5);
    this.waitingText.visible = !options.isHost;

    this.restartButton = options.isHost
      ? new HudButton(t("overlay.restart"), 150, 44, "primary", () => {
          if (this.restartRequested) return;
          this.restartRequested = true;
          this.restartButton?.setLabel(t("overlay.restartRequested"));
          this.restartButton?.setEnabled(false);
          options.onRestart();
        })
      : null;

    this.leaveButton = new HudButton(
      t("overlay.leave"),
      150,
      44,
      "danger",
      options.onLeave,
    );

    this.addChild(
      this.dim,
      this.panel,
      this.eyebrow,
      this.title,
      this.subtitle,
      this.headerName,
      this.headerKills,
      this.headerDeaths,
      this.waitingText,
    );
    for (const row of this.rows) this.addChild(row.root);
    if (this.restartButton) this.addChild(this.restartButton);
    this.addChild(this.leaveButton, this.language);

    this.unsubscribeLanguage = i18n.onLanguageChange(() =>
      this.refreshLanguage(),
    );
    this.setScores(scores);
  }

  public override destroy(options?: DestroyOptions): void {
    this.unsubscribeLanguage();
    super.destroy(options);
  }

  public refreshLanguage(): void {
    const count = this.options.scores.length;
    this.eyebrow.text = t("overlay.gameOverEyebrow");
    this.title.text = winnerLabel(this.options.winnerName);
    this.subtitle.text = winnerSubtitle(this.options.winnerName, count);
    this.headerName.text = t("overlay.playerHeader");
    this.headerKills.text = t("overlay.killsHeader");
    this.headerDeaths.text = t("overlay.deathsHeader");
    this.waitingText.text = t("overlay.waitingNext");
    if (this.restartButton) {
      this.restartButton.setLabel(
        this.restartRequested
          ? t("overlay.restartRequested")
          : t("overlay.restart"),
      );
    }
    this.leaveButton.setLabel(t("overlay.leave"));
    this.setScores(this.options.scores);
  }

  public setViewport(width: number, height: number): void {
    this.viewW = Math.max(1, width);
    this.viewH = Math.max(1, height);
    this.layout();
  }

  private setScores(
    scores: Array<{ name: string; kills: number; deaths: number; id: string }>,
  ): void {
    const sorted = [...scores].sort((a, b) => {
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      return a.name.localeCompare(b.name);
    });

    for (let i = 0; i < this.rows.length; i += 1) {
      const row = this.rows[i];
      const score = sorted[i];
      if (!score) {
        row.root.visible = false;
        continue;
      }
      row.root.visible = true;
      const local = score.id === this.options.localId;
      const localized = localizedPlayerName(score.name);
      const displayName =
        localized.length > 18 ? `${localized.slice(0, 17)}…` : localized;
      row.name.text = `${i + 1}. ${displayName}`;
      row.name.style.fill = local ? RED_DEEP : INK;
      row.kills.text = String(score.kills);
      row.deaths.text = String(score.deaths);
      row.local = local;
    }
  }

  private layout(): void {
    const w = this.viewW;
    const h = this.viewH;
    const rowHeight = 26;
    const visibleRows = this.rows.filter((row) => row.root.visible).length;
    const panelW = Math.min(580, w - 32);
    const panelH = 274 + visibleRows * rowHeight;
    const x = w / 2 - panelW / 2;
    const y = Math.max(14, h / 2 - panelH / 2);

    this.dim.clear();
    this.dim.rect(0, 0, w, h).fill({ color: INK, alpha: 0.6 });

    this.panel.position.set(x, y);
    drawSurface(this.panel, panelW, panelH, {
      fill: PAPER,
      border: INK,
      radius: 4,
      shadow: true,
      shadowOffset: 8,
    });
    this.panel.rect(24, 110, panelW - 48, 2).fill({ color: INK, alpha: 0.7 });

    this.eyebrow.position.set(w / 2, y + 24);
    this.title.position.set(w / 2, y + 62);
    this.subtitle.position.set(w / 2, y + 94);

    const headerY = y + 122;
    this.headerName.position.set(x + 28, headerY);
    this.headerKills.position.set(x + panelW - 76, headerY);
    this.headerDeaths.position.set(x + panelW - 28, headerY);

    const rowsTop = y + 146;
    for (let i = 0; i < this.rows.length; i += 1) {
      const row = this.rows[i];
      const rowY = rowsTop + i * rowHeight;
      row.root.position.set(x, rowY);
      row.bg.clear();
      if (row.local) {
        row.bg.rect(16, -13, panelW - 32, 26).fill({ color: PAPER_DIM });
      }
      row.name.position.set(28, 0);
      row.kills.position.set(panelW - 76, 0);
      row.deaths.position.set(panelW - 28, 0);
    }

    const buttonY = y + panelH - 96;
    this.waitingText.position.set(w / 2, buttonY - 18);
    this.language.position.set(x + 24, y + panelH - 40);

    if (this.restartButton) {
      this.restartButton.position.set(w / 2 - 160, buttonY);
      this.leaveButton.position.set(w / 2 + 10, buttonY);
    } else {
      this.leaveButton.position.set(w / 2 - 75, buttonY);
    }
  }
}
