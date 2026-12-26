// Only scale the 3D buffer. HUD, camera and input stay in logical pixels.
export class BattleResolution {
  private elapsed = 0;
  private frames = 0;
  private fastWindows = 0;
  private ratio: number;

  constructor(private readonly ceiling: number) {
    this.ratio = ceiling;
  }

  sample(dt: number): number | undefined {
    if (dt <= 0 || dt > 0.15) return;
    this.elapsed += dt;
    this.frames++;
    if (this.elapsed < 1) return;
    const mean = this.elapsed / this.frames;
    this.elapsed = this.frames = 0;
    // Recover slowly to avoid repeated canvas reallocations near the target.
    this.fastWindows = mean < 0.018 ? this.fastWindows + 1 : 0;
    let next = this.ratio;
    if (mean > 0.022) next = Math.max(0.7, next * 0.8);
    else if (this.fastWindows >= 6) next = Math.min(this.ceiling, next * 1.1);
    if (next === this.ratio) return;
    this.fastWindows = 0;
    this.ratio = next;
    return next;
  }
}
