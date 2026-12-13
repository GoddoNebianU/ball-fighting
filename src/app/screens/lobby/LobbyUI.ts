import { Container, Graphics, Text, type TextStyleOptions } from "pixi.js";

import { gameAudio } from "../../audio/gameAudio";
import { t } from "../../i18n";
import {
  FONT_DISPLAY,
  INK,
  PAPER,
  PAPER_DIM,
  RADIUS,
  RED_DEEP,
  YELLOW,
  uiText,
} from "../../ui/theme";

export { PALETTE, drawPill, drawSurface } from "../../ui/theme";

/** Ball colours: each must survive a 2px ink outline on paper. */
export const NAME_COLORS = [
  0xd6402c, 0x2d6fa8, 0x4f7a3a, 0xe0a01e, 0x7a4e9e, 0xc2477a, 0x2e7f7a,
  0xc96a24,
] as const;

export function lobbyText(value: string, style: TextStyleOptions = {}): Text {
  return uiText(value, style);
}

export function lobbyDisplay(
  value: string,
  style: TextStyleOptions = {},
): Text {
  return uiText(value, {
    fontFamily: FONT_DISPLAY,
    fontWeight: "900",
    ...style,
  });
}

export function colorForName(name: string): number {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return NAME_COLORS[hash % NAME_COLORS.length];
}

export function clearContainer(container: Container): void {
  const children = container.removeChildren();
  for (const child of children) {
    child.destroy({ children: true });
  }
}

export type LobbyButtonVariant = "primary" | "secondary" | "danger" | "ghost";

export interface LobbyButtonOptions {
  text: string;
  width: number;
  height?: number;
  variant?: LobbyButtonVariant;
  fontSize?: number;
  onClick: () => void;
  disabled?: boolean;
}

/** The single button primitive: a printed paper slip with a hard shadow. */
export class LobbyButton extends Container {
  private readonly background = new Graphics();
  private readonly caption: Text;
  private readonly options: LobbyButtonOptions;
  private readonly buttonWidth: number;
  private readonly buttonHeight: number;
  private hovered = false;
  private pressed = false;
  private disabledState: boolean;
  private readonly handleClick: () => void;
  private hoverState = false;

  constructor(options: LobbyButtonOptions) {
    super();
    this.options = options;
    this.buttonWidth = options.width;
    this.buttonHeight = options.height ?? 52;
    this.disabledState = options.disabled ?? false;
    this.handleClick = options.onClick;

    this.caption = lobbyText(options.text, {
      fontSize: options.fontSize ?? 16,
      fontWeight: "800",
      fill: PAPER,
      letterSpacing: 0.4,
    });
    this.caption.anchor.set(0.5);

    this.addChild(this.background, this.caption);
    this.eventMode = "static";
    this.cursor = "pointer";
    this.on("pointerover", this.handlePointerOver);
    this.on("pointerout", this.handlePointerOut);
    this.on("pointerdown", this.handlePointerDown);
    this.on("pointerup", this.handlePointerUp);
    this.on("pointerupoutside", this.handlePointerUp);
    this.draw();
  }

  public setDisabled(disabled: boolean): void {
    if (this.disabledState === disabled) return;
    this.disabledState = disabled;
    this.cursor = disabled ? "default" : "pointer";
    this.draw();
  }

  public setText(value: string): void {
    this.caption.text = value;
  }

  public get disabled(): boolean {
    return this.disabledState;
  }

  private readonly handlePointerOver = (): void => {
    if (this.disabledState) return;
    this.hovered = true;
    this.cursor = "pointer";
    if (!this.hoverState) {
      this.hoverState = true;
      gameAudio.play("hover");
    }
    this.draw();
  };

  private readonly handlePointerOut = (): void => {
    this.hovered = false;
    this.hoverState = false;
    this.pressed = false;
    this.draw();
  };

  private readonly handlePointerDown = (event: {
    stopPropagation?: () => void;
  }): void => {
    if (this.disabledState) return;
    event.stopPropagation?.();
    this.pressed = true;
    gameAudio.play("click");
    this.draw();
    this.handleClick();
  };

  private readonly handlePointerUp = (): void => {
    if (!this.pressed) return;
    this.pressed = false;
    this.draw();
  };

  private draw(): void {
    const width = this.buttonWidth;
    const height = this.buttonHeight;
    const radius = RADIUS.control;
    const variant = this.options.variant ?? "secondary";
    const shift = this.pressed ? 2 : 0;
    const shadowOffset = this.pressed ? 1 : this.hovered ? 5 : 4;

    let fill: number = PAPER;
    let border: number = INK;
    let textColor: number = INK;
    let ghost = false;

    switch (variant) {
      case "primary":
        fill = RED_DEEP;
        border = this.hovered ? YELLOW : INK;
        textColor = PAPER;
        break;
      case "danger":
        fill = this.hovered ? RED_DEEP : PAPER;
        border = RED_DEEP;
        textColor = this.hovered ? PAPER : RED_DEEP;
        break;
      case "ghost":
        ghost = true;
        fill = PAPER;
        border = INK;
        textColor = this.hovered ? RED_DEEP : INK;
        break;
      case "secondary":
      default:
        fill = this.hovered ? PAPER_DIM : PAPER;
        border = INK;
        textColor = INK;
        break;
    }

    const background = this.background;
    background.clear();

    if (ghost) {
      background.rect(0, 0, width, height).fill({ color: PAPER, alpha: 0.001 });
      if (this.hovered && !this.disabledState) {
        background
          .rect(0, height - 2, width, 2)
          .fill({ color: RED_DEEP, alpha: 1 });
      }
    } else {
      if (!this.disabledState) {
        background
          .roundRect(shadowOffset, shadowOffset, width, height, radius)
          .fill({ color: INK, alpha: 0.92 });
      }
      background
        .roundRect(0, shift, width, height, radius)
        .fill({
          color: fill,
          alpha: this.disabledState ? 0.4 : 1,
        })
        .stroke({
          width: 2,
          color: border,
          alpha: this.disabledState ? 0.4 : 1,
        });
    }

    this.caption.style.fill = textColor;
    this.caption.position.set(width / 2, height / 2 + shift);
    this.caption.alpha = this.disabledState ? 0.5 : 1;
    this.alpha = this.disabledState ? 0.65 : 1;
    this.cursor = this.disabledState ? "default" : "pointer";
  }
}

export function formatRoomStatus(status: string): string {
  switch (status) {
    case "waiting":
      return t("status.waiting");
    case "countdown":
      return t("status.countdown");
    case "playing":
      return t("status.playing");
    case "finished":
      return t("status.finished");
    default:
      return status;
  }
}

export function formatStatusColor(status: string): number {
  switch (status) {
    case "waiting":
      return 0x3f632e;
    case "countdown":
      return 0x8a5a00;
    case "playing":
      return RED_DEEP;
    case "finished":
      return 0x6b5a44;
    default:
      return 0x6b5a44;
  }
}

export function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}
