/**
 * Match overlays: pause menu, game-over scoreboard and their buttons.
 */

import { Container, Graphics, Text } from "pixi.js";

import { gameAudio } from "../../../audio/gameAudio";
import { PALETTE, drawSurface, uiText } from "../../../ui/theme";

import { NETWORK_THEME } from "./NetworkTheme";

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
      fontSize: 13,
      fontWeight: "700",
      fill: PALETTE.text,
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
    const alpha = this.enabled ? 1 : 0.4;
    const radius = 10;
    let fill: number = PALETTE.panelRaised;
    let border: number = PALETTE.line;
    let text: number = PALETTE.text;

    switch (this.variant) {
      case "primary":
        fill = this.hovered ? 0x83efff : PALETTE.accent;
        border = 0xc9f9ff;
        text = PALETTE.darkText;
        break;
      case "danger":
        fill = this.hovered ? 0x351722 : 0x221019;
        border = this.hovered ? PALETTE.danger : 0x7a3040;
        text = 0xffd7dc;
        break;
      case "ghost":
        fill = this.hovered ? PALETTE.panelRaised : PALETTE.panel;
        border = this.hovered ? PALETTE.accent : PALETTE.lineSoft;
        text = this.hovered ? PALETTE.text : PALETTE.textDim;
        break;
      case "secondary":
      default:
        fill = this.hovered ? PALETTE.panelRaised : PALETTE.panel;
        border = this.hovered ? PALETTE.accent : PALETTE.line;
        break;
    }

    this.bg.clear();
    this.bg
      .roundRect(
        0,
        this.pressed ? 1 : 0,
        this.buttonWidth,
        this.buttonHeight,
        radius,
      )
      .fill({ color: fill, alpha: this.enabled ? 0.98 : 0.35 })
      .stroke({
        width: 1,
        color: border,
        alpha: this.enabled ? 0.9 : 0.3,
      });
    this.labelText.style.fill = text;
    this.labelText.alpha = alpha;
    this.labelText.position.set(
      this.buttonWidth / 2,
      this.buttonHeight / 2 + (this.pressed ? 1 : 0),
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

  private viewW = 1280;
  private viewH = 720;

  constructor(options: GameMenuOptions) {
    super();

    this.dim.eventMode = "static";
    this.dim.cursor = "default";

    this.title = uiText("对局菜单", {
      fontSize: 22,
      fontWeight: "800",
      fill: PALETTE.text,
    });
    this.title.anchor.set(0.5);

    this.subtitle = uiText("对局仍在继续", {
      fontSize: 12,
      fill: PALETTE.textMuted,
    });
    this.subtitle.anchor.set(0.5);

    this.resumeButton = new HudButton(
      "继续游戏",
      320,
      46,
      "primary",
      options.onResume,
    );
    this.helpButton = new HudButton(
      "操作说明",
      155,
      38,
      "secondary",
      options.onHelp,
    );
    this.settingsButton = new HudButton(
      "设置",
      155,
      38,
      "secondary",
      options.onSettings,
    );
    this.leaveButton = new HudButton(
      "离开房间",
      320,
      40,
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
    );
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
    const panelH = 292;
    const x = (w - panelW) / 2;
    const y = Math.max(16, (h - panelH) / 2);

    this.dim.clear();
    this.dim.rect(0, 0, w, h).fill({ color: PALETTE.bg0, alpha: 0.78 });

    this.panel.clear();
    this.panel.position.set(x, y);
    drawSurface(this.panel, panelW, panelH, {
      fill: PALETTE.panel,
      alpha: 0.98,
      accent: PALETTE.accent,
    });

    this.title.position.set(w / 2, y + 36);
    this.subtitle.position.set(w / 2, y + 62);

    const resumeY = y + 86;
    this.resumeButton.position.set(w / 2 - 160, resumeY);

    const smallY = resumeY + 60;
    this.helpButton.position.set(w / 2 - 160, smallY);
    this.settingsButton.position.set(w / 2 + 5, smallY);

    this.leaveButton.position.set(w / 2 - 160, y + panelH - 58);
  }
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

    this.eyebrow = uiText("对局结束", {
      fontSize: 11,
      fontWeight: "700",
      fill: PALETTE.textMuted,
      letterSpacing: 2,
    });
    this.eyebrow.anchor.set(0.5);

    const winnerName =
      options.winnerName.length > 18
        ? `${options.winnerName.slice(0, 17)}…`
        : options.winnerName;
    this.title = uiText(winnerName, {
      fontSize: 32,
      fontWeight: "800",
      fill: PALETTE.gold,
      stroke: { color: 0x030710, width: 4 },
    });
    this.title.anchor.set(0.5);

    this.subtitle = uiText(
      options.winnerName === "平局"
        ? `本局平局 · ${options.scores.length} 名玩家参赛`
        : `胜者 · ${options.scores.length} 名玩家参赛`,
      {
        fontSize: 11,
        fill: PALETTE.textMuted,
      },
    );
    this.subtitle.anchor.set(0.5);

    this.headerName = uiText("玩家", {
      fontSize: 10,
      fontWeight: "700",
      fill: PALETTE.textMuted,
    });
    this.headerKills = uiText("击杀", {
      fontSize: 10,
      fontWeight: "700",
      fill: PALETTE.textMuted,
    });
    this.headerKills.anchor.set(0.5, 0);
    this.headerDeaths = uiText("死亡", {
      fontSize: 10,
      fontWeight: "700",
      fill: PALETTE.textMuted,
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
        fontSize: 12,
        fill: PALETTE.text,
      });
      const kills = uiText(String(score.kills), {
        fontSize: 12,
        fontWeight: "700",
        fill: PALETTE.text,
        fontFamily: NETWORK_THEME.font.mono,
      });
      const deaths = uiText(String(score.deaths), {
        fontSize: 12,
        fontWeight: "500",
        fill: PALETTE.textMuted,
        fontFamily: NETWORK_THEME.font.mono,
      });
      name.anchor.set(0, 0.5);
      kills.anchor.set(0.5, 0.5);
      deaths.anchor.set(0.5, 0.5);
      root.addChild(bg, name, kills, deaths);
      root.visible = false;
      this.rows.push({ root, bg, name, kills, deaths, local: false });
    }

    this.waitingText = uiText("等待房主开始新一局…", {
      fontSize: 12,
      fill: PALETTE.textMuted,
    });
    this.waitingText.anchor.set(0.5);
    this.waitingText.visible = !options.isHost;

    this.restartButton = options.isHost
      ? new HudButton("再来一局", 150, 40, "primary", () => {
          if (this.restartRequested) return;
          this.restartRequested = true;
          this.restartButton?.setLabel("已请求…");
          this.restartButton?.setEnabled(false);
          options.onRestart();
        })
      : null;

    this.leaveButton = new HudButton(
      "离开房间",
      150,
      40,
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
    this.addChild(this.leaveButton);

    this.setScores(scores);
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
      const displayName =
        score.name.length > 18 ? `${score.name.slice(0, 17)}…` : score.name;
      row.name.text = `${i + 1}. ${displayName}`;
      row.name.style.fill = local ? PALETTE.accent : PALETTE.text;
      row.kills.text = String(score.kills);
      row.deaths.text = String(score.deaths);
      row.local = local;
    }
  }

  private layout(): void {
    const w = this.viewW;
    const h = this.viewH;
    const rowHeight = 24;
    const visibleRows = this.rows.filter((row) => row.root.visible).length;
    const panelW = Math.min(560, w - 32);
    const panelH = 222 + visibleRows * rowHeight;
    const x = w / 2 - panelW / 2;
    const y = Math.max(14, h / 2 - panelH / 2);

    this.dim.clear();
    this.dim.rect(0, 0, w, h).fill({ color: PALETTE.bg0, alpha: 0.8 });

    this.panel.clear();
    this.panel.position.set(x, y);
    drawSurface(this.panel, panelW, panelH, {
      fill: PALETTE.panel,
      alpha: 0.98,
      accent: PALETTE.gold,
    });

    this.eyebrow.position.set(w / 2, y + 22);
    this.title.position.set(w / 2, y + 58);
    this.subtitle.position.set(w / 2, y + 88);

    const headerY = y + 118;
    this.headerName.position.set(x + 24, headerY);
    this.headerKills.position.set(x + panelW - 88, headerY);
    this.headerDeaths.position.set(x + panelW - 40, headerY);

    const rowsTop = y + 140;
    for (let i = 0; i < this.rows.length; i += 1) {
      const row = this.rows[i];
      const rowY = rowsTop + i * rowHeight;
      row.root.position.set(x, rowY);
      row.bg.clear();
      if (row.local) {
        row.bg.roundRect(14, -11, panelW - 28, 22, 4).fill({
          color: PALETTE.accent,
          alpha: 0.1,
        });
      }
      row.name.position.set(22, 0);
      row.kills.position.set(panelW - 88, 0);
      row.deaths.position.set(panelW - 40, 0);
    }

    const buttonY = y + panelH - 54;
    this.waitingText.position.set(w / 2, buttonY - 16);

    if (this.restartButton) {
      this.restartButton.position.set(w / 2 - 160, buttonY);
      this.leaveButton.position.set(w / 2 + 10, buttonY);
    } else {
      this.leaveButton.position.set(w / 2 - 75, buttonY);
    }
  }
}
