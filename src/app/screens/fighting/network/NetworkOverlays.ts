/**
 * 对局覆盖层：对局菜单（继续/离开）与结束界面（比分、再来一局、离开）。
 */

import { Container, Graphics, Text } from "pixi.js";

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

class HudButton extends Container {
  private readonly bg = new Graphics();
  private readonly labelText: Text;
  private readonly color: number;
  private enabled = true;
  private hovered = false;
  private pressed = false;

  constructor(
    text: string,
    private readonly buttonWidth: number,
    private readonly buttonHeight: number,
    color: number,
    private readonly onPress: () => void,
  ) {
    super();
    this.color = color;
    this.eventMode = "static";
    this.cursor = "pointer";

    this.labelText = new Text({
      text,
      style: {
        fontFamily: NETWORK_THEME.font.family,
        fontSize: 15,
        fontWeight: "700",
        fill: NETWORK_THEME.colors.text,
      },
    });
    this.labelText.anchor.set(0.5);
    this.labelText.position.set(buttonWidth / 2, buttonHeight / 2);

    this.addChild(this.bg, this.labelText);
    this.draw();

    this.on("pointerover", () => {
      this.hovered = true;
      this.draw();
    });
    this.on("pointerout", () => {
      this.hovered = false;
      this.pressed = false;
      this.draw();
    });
    this.on("pointerdown", () => {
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
      if (this.enabled) this.onPress();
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
    const fillAlpha = this.pressed ? 0.42 : this.hovered ? 0.28 : 0.16;

    this.bg.clear();
    this.bg
      .roundRect(
        0,
        0,
        this.buttonWidth,
        this.buttonHeight,
        NETWORK_THEME.radius.pill,
      )
      .fill({
        color: this.color,
        alpha: fillAlpha * alpha,
      });
    this.bg
      .roundRect(
        0,
        0,
        this.buttonWidth,
        this.buttonHeight,
        NETWORK_THEME.radius.pill,
      )
      .stroke({
        width: 1.5,
        color: this.color,
        alpha: (this.hovered ? 0.95 : 0.7) * alpha,
      });
    this.labelText.alpha = alpha;
  }
}

export interface GameMenuOptions {
  onResume: () => void;
  onLeave: () => void;
}

/** ESC 打开的对局菜单。服务器对局不会暂停，只暂停本地输入。 */
export class GameMenuOverlay extends Container {
  private readonly dim = new Graphics();
  private readonly panel = new Graphics();
  private readonly title: Text;
  private readonly subtitle: Text;
  private readonly resumeButton: HudButton;
  private readonly leaveButton: HudButton;

  private viewW = 1280;
  private viewH = 720;

  constructor(options: GameMenuOptions) {
    super();

    this.dim.eventMode = "static";
    this.dim.cursor = "default";

    this.title = this.makeText(
      "对局菜单",
      24,
      NETWORK_THEME.colors.text,
      "800",
    );
    this.title.anchor.set(0.5);

    this.subtitle = this.makeText(
      "服务器对局仍在继续，离开后本局数据保留",
      12,
      NETWORK_THEME.colors.textDim,
    );
    this.subtitle.anchor.set(0.5);

    this.resumeButton = new HudButton(
      "继续游戏",
      200,
      44,
      NETWORK_THEME.colors.accent,
      options.onResume,
    );
    this.leaveButton = new HudButton(
      "离开房间",
      200,
      44,
      NETWORK_THEME.colors.danger,
      options.onLeave,
    );

    this.addChild(
      this.dim,
      this.panel,
      this.title,
      this.subtitle,
      this.resumeButton,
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
    const panelWidth = Math.min(420, w - 48);
    const panelHeight = 236;
    const panelX = (w - panelWidth) / 2;
    const panelY = Math.max(20, (h - panelHeight) / 2);

    this.dim.clear();
    this.dim.rect(0, 0, w, h).fill({
      color: NETWORK_THEME.colors.hudOverlay,
      alpha: 0.72,
    });

    this.panel.clear();
    this.panel
      .roundRect(
        panelX,
        panelY,
        panelWidth,
        panelHeight,
        NETWORK_THEME.radius.panel,
      )
      .fill({ color: NETWORK_THEME.colors.hudPanel, alpha: 0.98 });
    this.panel
      .roundRect(
        panelX,
        panelY,
        panelWidth,
        panelHeight,
        NETWORK_THEME.radius.panel,
      )
      .stroke({
        width: 1.5,
        color: NETWORK_THEME.colors.hudBorder,
        alpha: 0.9,
      });
    this.panel
      .roundRect(panelX + 10, panelY + 10, panelWidth - 20, 4, 2)
      .fill({ color: NETWORK_THEME.colors.accent, alpha: 0.5 });

    this.title.position.set(w / 2, panelY + 46);
    this.subtitle.position.set(w / 2, panelY + 80);
    this.resumeButton.position.set(w / 2 - 100, panelY + 112);
    this.leaveButton.position.set(w / 2 - 100, panelY + 170);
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

export class GameOverOverlay extends Container {
  private readonly dim = new Graphics();
  private readonly panel = new Graphics();
  private readonly title: Text;
  private readonly winner: Text;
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

    this.title = this.makeText(
      "对局结束",
      14,
      NETWORK_THEME.colors.textDim,
      "600",
    );
    this.title.anchor.set(0.5);
    const winnerName =
      options.winnerName.length > 18
        ? `${options.winnerName.slice(0, 17)}…`
        : options.winnerName;
    this.winner = this.makeText(
      winnerName,
      34,
      NETWORK_THEME.colors.gold,
      "800",
    );
    this.winner.anchor.set(0.5);
    this.subtitle = this.makeText(
      `${options.scores.length} 名玩家参赛`,
      12,
      NETWORK_THEME.colors.textDim,
    );
    this.subtitle.anchor.set(0.5);

    this.headerName = this.makeText(
      "玩家",
      11,
      NETWORK_THEME.colors.textDim,
      "600",
    );
    this.headerKills = this.makeText(
      "击杀",
      11,
      NETWORK_THEME.colors.textDim,
      "600",
    );
    this.headerKills.anchor.set(0.5, 0);
    this.headerDeaths = this.makeText(
      "死亡",
      11,
      NETWORK_THEME.colors.textDim,
      "600",
    );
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
      const name = this.makeText(
        `${i + 1}. ${score.name}`,
        13,
        NETWORK_THEME.colors.text,
      );
      const kills = this.makeText(
        String(score.kills),
        13,
        NETWORK_THEME.colors.text,
        "700",
        NETWORK_THEME.font.mono,
      );
      const deaths = this.makeText(
        String(score.deaths),
        13,
        NETWORK_THEME.colors.textDim,
        "500",
        NETWORK_THEME.font.mono,
      );
      name.anchor.set(0, 0.5);
      kills.anchor.set(0.5, 0.5);
      deaths.anchor.set(0.5, 0.5);
      root.addChild(bg, name, kills, deaths);
      root.visible = false;
      this.rows.push({ root, bg, name, kills, deaths, local: false });
    }

    this.waitingText = this.makeText(
      "等待房主开始新一局…",
      13,
      NETWORK_THEME.colors.textDim,
    );
    this.waitingText.anchor.set(0.5);
    this.waitingText.visible = !options.isHost;

    this.restartButton = options.isHost
      ? new HudButton("再来一局", 150, 40, NETWORK_THEME.colors.success, () => {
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
      NETWORK_THEME.colors.danger,
      options.onLeave,
    );

    this.addChild(this.dim, this.panel, this.title, this.winner, this.subtitle);
    this.addChild(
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
      row.name.style.fill = local
        ? NETWORK_THEME.colors.accent
        : NETWORK_THEME.colors.text;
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
    const panelWidth = Math.min(560, w - 48);
    const panelHeight = 214 + visibleRows * rowHeight + 84;
    const panelX = w / 2 - panelWidth / 2;
    const panelY = Math.max(20, h / 2 - panelHeight / 2);

    this.dim.clear();
    this.dim.rect(0, 0, w, h).fill({
      color: NETWORK_THEME.colors.hudOverlay,
      alpha: 0.68,
    });

    this.panel.clear();
    this.panel
      .roundRect(
        panelX,
        panelY,
        panelWidth,
        panelHeight,
        NETWORK_THEME.radius.panel,
      )
      .fill({ color: NETWORK_THEME.colors.hudPanel, alpha: 0.98 });
    this.panel
      .roundRect(
        panelX,
        panelY,
        panelWidth,
        panelHeight,
        NETWORK_THEME.radius.panel,
      )
      .stroke({
        width: 1.5,
        color: NETWORK_THEME.colors.hudBorder,
        alpha: 0.9,
      });
    this.panel
      .roundRect(panelX + 10, panelY + 10, panelWidth - 20, 4, 2)
      .fill({ color: NETWORK_THEME.colors.gold, alpha: 0.5 });

    this.title.position.set(w / 2, panelY + 20);
    this.winner.position.set(w / 2, panelY + 58);
    this.subtitle.position.set(w / 2, panelY + 92);

    const headerY = panelY + 116;
    this.headerName.position.set(panelX + 28, headerY);
    this.headerKills.position.set(panelX + panelWidth - 118, headerY);
    this.headerDeaths.position.set(panelX + panelWidth - 58, headerY);

    const rowsTop = panelY + 138;
    for (let i = 0; i < this.rows.length; i += 1) {
      const row = this.rows[i];
      const y = rowsTop + i * rowHeight;
      row.root.position.set(panelX, y);
      row.bg.clear();
      if (row.local) {
        row.bg.roundRect(16, -11, panelWidth - 32, 22, 4).fill({
          color: NETWORK_THEME.colors.accent,
          alpha: 0.14,
        });
      }
      row.name.position.set(24, 0);
      row.kills.position.set(panelWidth - 118, 0);
      row.deaths.position.set(panelWidth - 58, 0);
    }

    const buttonY = panelY + panelHeight - 56;
    this.waitingText.position.set(w / 2, buttonY - 18);

    if (this.restartButton) {
      this.restartButton.position.set(w / 2 - 160, buttonY);
      this.leaveButton.position.set(w / 2 + 10, buttonY);
    } else {
      this.leaveButton.position.set(w / 2 - 75, buttonY);
    }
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
