import { Text } from "pixi.js";
import { FONT_DISPLAY } from "../../../ui/theme";
import { NETWORK_THEME } from "./NetworkTheme";
export function makeText(
  text: string,
  size: number,
  color: number,
  weight: "400" | "500" | "600" | "700" | "800" | "900" = "400",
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

export function makeDisplay(text: string, size: number, color: number): Text {
  return makeText(text, size, color, "900", FONT_DISPLAY);
}
