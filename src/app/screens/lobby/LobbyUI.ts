import { Container, Graphics, Text, type TextStyleOptions } from "pixi.js";

import { gameAudio } from "../../audio/gameAudio";
import { PALETTE, RADIUS, drawSurface, uiText } from "../../ui/theme";

export {
  PALETTE,
  FONT_FAMILY,
  RADIUS,
  TYPE,
  drawPill,
  drawSurface,
  mixColor,
} from "../../ui/theme";

/** Kept for call sites that used the lobby-specific panel helper. */
export function drawPanel(
  graphics: Graphics,
  width: number,
  height: number,
  options: {
    fill?: number;
    border?: number;
    radius?: number;
    alpha?: number;
    borderAlpha?: number;
    accent?: number;
  } = {},
): void {
  drawSurface(graphics, width, height, options);
}

export const NAME_COLORS = [
  0x5ee7ff, 0xff8fab, 0xffca6b, 0x87f5b3, 0xc9a2ff, 0xffa46b, 0x78e3e0,
  0xf78fb3,
] as const;

export function lobbyText(value: string, style: TextStyleOptions = {}): Text {
  return uiText(value, style);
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

/** The single button primitive for every menu surface. */
export class LobbyButton extends Container {
  private readonly background = new Graphics();
  private readonly glow = new Graphics();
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
      fontWeight: "700",
      fill: PALETTE.darkText,
      letterSpacing: 0.5,
    });
    this.caption.anchor.set(0.5);

    this.addChild(this.glow, this.background, this.caption);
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
    const radius = Math.min(RADIUS.control, height / 2);
    const offset = this.pressed ? 1 : 0;
    const variant = this.options.variant ?? "secondary";

    let fill: number = PALETTE.panelRaised;
    let border: number = PALETTE.line;
    let textColor: number = PALETTE.text;
    let glow = false;

    switch (variant) {
      case "primary":
        fill = this.hovered ? 0x83efff : PALETTE.accent;
        border = 0xc9f9ff;
        textColor = PALETTE.darkText;
        glow = true;
        break;
      case "danger":
        fill = this.hovered ? 0x351722 : 0x221019;
        border = this.hovered ? PALETTE.danger : 0x7a3040;
        textColor = 0xffd7dc;
        break;
      case "ghost":
        fill = this.hovered ? PALETTE.panelRaised : PALETTE.panel;
        border = this.hovered ? PALETTE.lineBright : PALETTE.lineSoft;
        textColor = this.hovered ? PALETTE.text : PALETTE.textDim;
        break;
      case "secondary":
      default:
        fill = this.hovered ? PALETTE.panelRaised : PALETTE.panel;
        border = this.hovered ? PALETTE.accent : PALETTE.line;
        break;
    }

    this.glow.clear();
    if (glow && !this.disabledState) {
      this.glow
        .roundRect(4, 8, width - 8, height, radius)
        .fill({ color: PALETTE.accent, alpha: this.hovered ? 0.2 : 0.12 });
    }

    const background = this.background;
    background.clear();
    background
      .roundRect(0, offset, width, height, radius)
      .fill({
        color: fill,
        alpha: this.disabledState ? 0.38 : 0.98,
      })
      .stroke({
        width: 1,
        color: border,
        alpha: this.disabledState ? 0.28 : 0.9,
      });
    background
      .roundRect(1, offset + 1, width - 2, height - 2, Math.max(1, radius - 1))
      .stroke({ width: 1, color: PALETTE.white, alpha: 0.05 });

    this.caption.style.fill = textColor;
    this.caption.position.set(width / 2, height / 2 + offset);
    this.caption.alpha = this.disabledState ? 0.5 : 1;
    this.alpha = this.disabledState ? 0.72 : 1;
    this.scale.set(this.pressed && !this.disabledState ? 0.99 : 1);
    this.cursor = this.disabledState ? "default" : "pointer";
  }
}

export function formatRoomStatus(status: string): string {
  switch (status) {
    case "waiting":
      return "等待中";
    case "countdown":
      return "倒计时";
    case "playing":
      return "游戏中";
    case "finished":
      return "已结束";
    default:
      return status;
  }
}

export function formatStatusColor(status: string): number {
  switch (status) {
    case "waiting":
      return PALETTE.success;
    case "countdown":
      return PALETTE.gold;
    case "playing":
      return PALETTE.accent;
    case "finished":
      return PALETTE.textMuted;
    default:
      return PALETTE.textDim;
  }
}

export function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}
