import { Container, Graphics, Text, type TextStyleOptions } from "pixi.js";

/** Shared visual tokens for every lobby surface. */
export const PALETTE = {
  bg0: 0x05080f,
  bg1: 0x0a1120,
  panel: 0x0d1728,
  panelRaised: 0x14233a,
  panelDeep: 0x071120,
  line: 0x233754,
  lineBright: 0x54d6ff,
  accent: 0x54d6ff,
  accentDim: 0x2f94b8,
  gold: 0xffc857,
  danger: 0xff6b7a,
  success: 0x63e6a8,
  text: 0xeaf4ff,
  textDim: 0x93a9c4,
  textMuted: 0x5b7089,
  white: 0xffffff,
  darkText: 0x04121c,
} as const;

export const FONT_FAMILY =
  "Noto Sans SC, PingFang SC, Microsoft YaHei, system-ui, -apple-system, Segoe UI, sans-serif";

export const NAME_COLORS = [
  0x5ad2ff, 0xff8fab, 0xffd166, 0x87f5b3, 0xc9a2ff, 0xffa46b, 0x78e3e0,
  0xf78fb3,
] as const;

export function lobbyText(value: string, style: TextStyleOptions = {}): Text {
  return new Text({
    text: value,
    style: {
      fontFamily: FONT_FAMILY,
      fontSize: 16,
      fill: PALETTE.text,
      ...style,
    },
  });
}

export function colorForName(name: string): number {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return NAME_COLORS[hash % NAME_COLORS.length];
}

export function mixColor(from: number, to: number, amount: number): number {
  const t = Math.min(1, Math.max(0, amount));
  const r = Math.round(
    ((from >> 16) & 0xff) * (1 - t) + ((to >> 16) & 0xff) * t,
  );
  const g = Math.round(((from >> 8) & 0xff) * (1 - t) + ((to >> 8) & 0xff) * t);
  const b = Math.round((from & 0xff) * (1 - t) + (to & 0xff) * t);
  return (r << 16) | (g << 8) | b;
}

export function clearContainer(container: Container): void {
  const children = container.removeChildren();
  for (const child of children) {
    child.destroy({ children: true });
  }
}

export interface PanelOptions {
  fill?: number;
  border?: number;
  radius?: number;
  alpha?: number;
  borderAlpha?: number;
}

export function drawPanel(
  graphics: Graphics,
  width: number,
  height: number,
  options: PanelOptions = {},
): void {
  const fill = options.fill ?? PALETTE.panel;
  const border = options.border ?? PALETTE.line;
  const radius = options.radius ?? 16;
  const alpha = options.alpha ?? 0.94;
  const borderAlpha = options.borderAlpha ?? 0.8;

  graphics.clear();
  graphics
    .roundRect(0, 0, Math.max(1, width), Math.max(1, height), radius)
    .fill({ color: fill, alpha });
  graphics
    .roundRect(
      0.5,
      0.5,
      Math.max(1, width) - 1,
      Math.max(1, height) - 1,
      radius,
    )
    .stroke({ width: 1, color: border, alpha: borderAlpha });
  graphics
    .roundRect(
      1.5,
      1.5,
      Math.max(1, width) - 3,
      Math.max(1, height) - 3,
      radius,
    )
    .stroke({ width: 1, color: PALETTE.white, alpha: 0.035 });
}

export function drawPill(
  graphics: Graphics,
  width: number,
  height: number,
  color: number,
  fillAlpha = 0.16,
): void {
  graphics.clear();
  graphics
    .roundRect(0, 0, Math.max(1, width), Math.max(1, height), height / 2)
    .fill({ color, alpha: fillAlpha });
  graphics
    .roundRect(
      0.5,
      0.5,
      Math.max(1, width) - 1,
      Math.max(1, height) - 1,
      height / 2,
    )
    .stroke({ width: 1, color, alpha: 0.55 });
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

  constructor(options: LobbyButtonOptions) {
    super();
    this.options = options;
    this.buttonWidth = options.width;
    this.buttonHeight = options.height ?? 56;
    this.disabledState = options.disabled ?? false;
    this.handleClick = options.onClick;

    this.caption = lobbyText(options.text, {
      fontSize: options.fontSize ?? 17,
      fontWeight: "700",
      fill: PALETTE.darkText,
      letterSpacing: 1,
    });
    this.caption.anchor.set(0.5);

    this.addChild(this.background, this.caption);
    this.eventMode = "static";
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
    this.draw();
  };

  private readonly handlePointerOut = (): void => {
    this.hovered = false;
    this.pressed = false;
    this.draw();
  };

  private readonly handlePointerDown = (event: {
    stopPropagation?: () => void;
  }): void => {
    if (this.disabledState) return;
    event.stopPropagation?.();
    this.pressed = true;
    this.draw();
    this.handleClick();
  };

  private readonly handlePointerUp = (): void => {
    if (this.pressed) {
      this.pressed = false;
      this.draw();
    }
  };

  private draw(): void {
    const width = this.buttonWidth;
    const height = this.buttonHeight;
    const radius = Math.min(14, height / 2);
    const offset = this.pressed ? 1 : 0;
    const variant = this.options.variant ?? "secondary";

    let fill: number = PALETTE.panel;
    let border: number = PALETTE.line;
    let textColor: number = PALETTE.text;

    switch (variant) {
      case "primary":
        fill = this.hovered ? 0x7fe8ff : PALETTE.accent;
        border = 0xc7f6ff;
        textColor = PALETTE.darkText;
        break;
      case "danger":
        fill = this.hovered ? 0x3a1721 : 0x241019;
        border = PALETTE.danger;
        textColor = 0xffd7dc;
        break;
      case "ghost":
        fill = this.hovered ? PALETTE.panelRaised : PALETTE.panelDeep;
        border = this.hovered ? PALETTE.lineBright : PALETTE.line;
        textColor = this.hovered ? PALETTE.text : PALETTE.textDim;
        break;
      case "secondary":
      default:
        fill = this.hovered ? PALETTE.panelRaised : PALETTE.panel;
        border = this.hovered ? PALETTE.accent : PALETTE.line;
        break;
    }

    const background = this.background;
    background.clear();
    if (!this.disabledState) {
      background
        .roundRect(0, 4, width, height, radius)
        .fill({ color: 0x000000, alpha: 0.34 });
    }
    background
      .roundRect(0, offset, width, height, radius)
      .fill({
        color: fill,
        alpha: this.disabledState ? 0.42 : 0.97,
      })
      .stroke({
        width: 1,
        color: border,
        alpha: this.disabledState ? 0.3 : 0.85,
      });
    background
      .roundRect(1, offset + 1, width - 2, height - 2, Math.max(1, radius - 1))
      .stroke({ width: 1, color: PALETTE.white, alpha: 0.06 });

    this.caption.style.fill = textColor;
    this.caption.position.set(width / 2, height / 2 + offset);
    this.caption.alpha = this.disabledState ? 0.55 : 1;
    this.alpha = this.disabledState ? 0.75 : 1;
    this.scale.set(this.pressed && !this.disabledState ? 0.985 : 1);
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
