import {
  Container,
  Graphics,
  Rectangle,
  Text,
  type DestroyOptions,
} from "pixi.js";

import { i18n, t, type Language } from "../i18n";
import {
  INK,
  PAPER,
  PAPER_DIM,
  PAPER_MUTED,
  RED_DEEP,
  YELLOW,
  uiText,
} from "./theme";

export const LANGUAGE_SWITCH_WIDTH = 76;
export const LANGUAGE_SWITCH_HEIGHT = 26;

export interface LanguageSwitchOptions {
  tone?: "paper" | "ink";
}

/**
 * Two-segment EN / 中文 switch drawn with the same paper-and-ink tokens as
 * the rest of the UI. The live language comes from the shared dictionary.
 */
export class LanguageSwitch extends Container {
  private readonly background = new Graphics();
  private readonly enLabel: Text;
  private readonly zhLabel: Text;
  private readonly tone: "paper" | "ink";
  private readonly unsubscribe: () => void;

  constructor(options: LanguageSwitchOptions = {}) {
    super();
    this.tone = options.tone ?? "paper";

    this.enLabel = this.makeLabel(t("lang.en"), LANGUAGE_SWITCH_WIDTH * 0.25);
    this.zhLabel = this.makeLabel(t("lang.zh"), LANGUAGE_SWITCH_WIDTH * 0.75);
    this.addChild(this.background, this.enLabel, this.zhLabel);

    this.eventMode = "static";
    this.cursor = "pointer";
    this.hitArea = new Rectangle(
      0,
      0,
      LANGUAGE_SWITCH_WIDTH,
      LANGUAGE_SWITCH_HEIGHT,
    );
    this.on("pointertap", (event) => {
      const local = event.getLocalPosition(this);
      i18n.setLanguage(local.x < LANGUAGE_SWITCH_WIDTH / 2 ? "en" : "zh");
    });

    this.redraw();
    this.unsubscribe = i18n.onLanguageChange(() => this.redraw());
  }

  public override destroy(options?: DestroyOptions): void {
    this.unsubscribe();
    super.destroy(options);
  }

  private makeLabel(value: string, x: number): Text {
    const label = uiText(value, {
      fontSize: 11,
      fontWeight: "800",
      fill: INK,
      letterSpacing: 0.4,
    });
    label.anchor.set(0.5);
    label.position.set(x, LANGUAGE_SWITCH_HEIGHT / 2);
    return label;
  }

  private redraw(): void {
    const paper = this.tone === "paper";
    const active: Language = i18n.language;
    const background = this.background;

    background.clear();
    background
      .roundRect(0, 0, LANGUAGE_SWITCH_WIDTH, LANGUAGE_SWITCH_HEIGHT, 2)
      .fill({ color: paper ? PAPER : INK, alpha: paper ? 1 : 0.88 })
      .stroke({
        width: 2,
        color: paper ? INK : PAPER,
        alpha: paper ? 1 : 0.4,
      });

    const segmentX = active === "en" ? 3 : LANGUAGE_SWITCH_WIDTH / 2 + 1;
    background
      .roundRect(segmentX, 3, LANGUAGE_SWITCH_WIDTH / 2 - 4, 20, 1)
      .fill({ color: paper ? PAPER_DIM : RED_DEEP });

    const activeColor = paper ? RED_DEEP : YELLOW;
    const idleColor = paper ? INK : PAPER_MUTED;
    this.enLabel.style.fill = active === "en" ? activeColor : idleColor;
    this.zhLabel.style.fill = active === "zh" ? activeColor : idleColor;
  }
}
