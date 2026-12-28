export type Shape =
  | "glass"
  | "box"
  | "round"
  | "ball"
  | "rock"
  | "cone"
  | "crater"
  | "ring"
  | "jelly"
  | "asphalt"
  | "water"
  | "panel"
  | "tire"
  | "dust";

export type DrawPart = (
  color: number,
  x: number,
  y: number,
  z: number,
  width: number,
  depth: number,
  height: number,
  shape?: Shape,
  turn?: number,
  tilt?: number,
) => void;
export type SetOrigin = (
  x: number,
  y: number,
  yaw?: number,
  z?: number,
  ground?: number,
) => void;

export const steel = 0x495259,
  rubber = 0x363b40,
  olive = 0x899579,
  brass = 0xffb932;
export interface ModelBrush {
  readonly part: DrawPart;
  yaw: number;
}
