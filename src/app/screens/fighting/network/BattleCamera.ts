import { cameraScaleForViewport } from "./camera";
import { screenPoint } from "./aim3d";
import { elevation } from "@shared/sim/terrain";
import type { Vec2 } from "@shared/sim/types";

const TOUCH_CAMERA_LEAD = 130;
export class BattleCamera {
  private focus: Vec2 | null = null;
  private shakeRemaining = 0;
  private shakeDuration = 0;
  private shakeIntensity = 0;

  snap(position: Vec2) {
    this.focus = { x: position.x, y: position.y };
    this.shakeRemaining = 0;
  }
  follow(
    base: Vec2,
    z: number,
    yaw: number,
    touchAim: number | null,
    dt: number,
  ) {
    const lead = touchAim === null ? 0 : TOUCH_CAMERA_LEAD;
    const aim = touchAim ?? 0;
    const lift = 0.75 * (z + elevation(base.x, base.y));
    const x = base.x + Math.cos(aim) * lead + Math.sin(yaw) * lift;
    const y = base.y + Math.sin(aim) * lead - Math.cos(yaw) * lift;
    this.shakeRemaining = Math.max(0, this.shakeRemaining - dt);
    if (!this.focus) {
      this.focus = { x, y };
      return;
    }
    const t = 1 - Math.exp(-9 * dt);
    this.focus.x += (x - this.focus.x) * t;
    this.focus.y += (y - this.focus.y) * t;
  }
  // Aiming uses the stable camera. Shake is only applied to the displayed frame.
  offset(
    fallback: Vec2,
    width: number,
    height: number,
    yaw: number,
    shake = false,
  ) {
    const focus = this.focus ?? fallback;
    const scale = cameraScaleForViewport(width, height) / Math.sqrt(0.8);
    const center = screenPoint(focus.x, focus.y, 0, yaw);
    return {
      scale,
      x: width / 2 - center.x * scale + (shake ? this.jitter() : 0),
      y: height / 2 - center.y * scale + (shake ? this.jitter() : 0),
    };
  }
  resetShake() {
    this.shakeRemaining = 0;
  }
  readonly shake = (intensity: number, duration: number): void => {
    this.shakeIntensity = intensity;
    this.shakeDuration = duration;
    this.shakeRemaining = duration;
  };

  private jitter(): number {
    if (this.shakeRemaining <= 0 || this.shakeDuration <= 0) return 0;
    const falloff = this.shakeRemaining / this.shakeDuration;
    return (Math.random() * 2 - 1) * this.shakeIntensity * falloff;
  }
}
