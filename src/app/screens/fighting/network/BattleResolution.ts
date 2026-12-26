// Reduce overlay bandwidth only on large, GPU-bound high-refresh displays.
// Keep small text at native CSS resolution on mobile and smaller windows.
export function overlayResolution(
  native: number,
  ratio: number,
  pixels: number,
  target: number,
) {
  if (target < 120) return native;
  const minimum = Math.min(1, Math.max(0.75, Math.sqrt((1440 * 810) / pixels)));
  return Math.min(native, Math.max(minimum, ratio * 1.125));
}

// Camera, HUD layout and input stay in logical pixels.
export class BattleResolution {
  private elapsed = 0;
  private longest = 0;
  private frames = 0;
  private fastWindows = 0;
  private ratio: number;

  constructor(
    private readonly ceiling: number,
    private readonly target = 60,
    private readonly floor = 0.7,
  ) {
    this.ratio = ceiling;
  }

  sample(dt: number): number | undefined {
    if (dt <= 0 || dt > 0.15) return;
    this.elapsed += dt;
    this.longest = Math.max(this.longest, dt);
    this.frames++;
    if (this.elapsed < 1) return;
    // Ignore one isolated hitch (for example a shader compilation).
    const mean = (this.elapsed - this.longest) / (this.frames - 1);
    this.longest = 0;
    this.elapsed = this.frames = 0;
    // Recover slowly to avoid repeated canvas reallocations near the target.
    const budget = 1 / this.target;
    this.fastWindows = mean < budget * 1.04 ? this.fastWindows + 1 : 0;
    let next = this.ratio;
    if (mean > budget * 1.07) next = Math.max(this.floor, next * 0.8);
    else if (this.fastWindows >= 6) next = Math.min(this.ceiling, next * 1.1);
    if (next === this.ratio) return;
    this.fastWindows = 0;
    this.ratio = next;
    return next;
  }
}
