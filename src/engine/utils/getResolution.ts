/**
 * Backing-store resolution for the HUD and battlefield canvases.
 *
 * Logical viewport size stays in CSS pixels so camera area is unchanged; this
 * value only controls sharpness. Never force a minimum of 2× on 1× displays:
 * that quadruples rendered pixels and can drop a 120 Hz screen to ~30–40 FPS.
 */
export function resolutionForDevicePixelRatio(
  dpr: number,
  maxResolution = 2,
): number {
  if (!Number.isFinite(dpr) || dpr <= 0) return 1;
  return Math.max(1, Math.min(maxResolution, dpr));
}

export function getResolution(maxResolution = 2): number {
  return resolutionForDevicePixelRatio(window.devicePixelRatio, maxResolution);
}
