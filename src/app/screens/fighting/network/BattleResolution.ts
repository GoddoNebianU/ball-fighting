const TOUCH_PIXEL_BUDGET = 1_800_000;

export function battleResolutionLimits(
  native: number,
  pixels: number,
  target: number,
  touch: boolean,
) {
  const budget = touch ? TOUCH_PIXEL_BUDGET : 2_100_000;
  const ceiling = Math.min(native, Math.max(0.7, Math.sqrt(budget / pixels)));
  if (touch) {
    // Keep detail on phones under load without forcing 1.5x on large tablets.
    const floor = Math.min(
      ceiling,
      1.5,
      Math.max(0.7, Math.sqrt(900_000 / pixels)),
    );
    return { ceiling, floor };
  }
  // Allow an extra step on large 120 Hz displays while retaining 720p.
  const floor =
    target === 120
      ? Math.min(0.7, Math.max(0.6, Math.sqrt((1280 * 720) / pixels)))
      : 0.7;
  return { ceiling, floor };
}

export function overlayResolution(
  native: number,
  ratio: number,
  pixels: number,
  target: number,
  touch = false,
) {
  // Keep phone text sharp even when the 3D scene misses its frame target.
  if (touch) {
    const minimum = target === 120 ? 1 : 1.5;
    return Math.min(
      native,
      Math.max(minimum, Math.sqrt(TOUCH_PIXEL_BUDGET / pixels)),
    );
  }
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
