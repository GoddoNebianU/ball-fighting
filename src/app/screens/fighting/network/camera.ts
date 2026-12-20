/**
 * 相机取景不变量：所有屏幕尺寸、像素密度与宽高比看到的世界面积相同。
 *
 * 以 1600×900 世界单位作为基准面积。每帧按逻辑视口面积反推缩放：
 *   可见世界宽 × 可见世界高 = (viewportW / scale) × (viewportH / scale)
 *                            = WORLD_VIEW_AREA
 * 设备像素比只影响渲染分辨率，不参与该公式。
 */
export const WORLD_VIEW_AREA = 1600 * 900;

export function cameraScaleForViewport(width: number, height: number): number {
  const w = Number.isFinite(width) && width > 0 ? width : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  return Math.sqrt((w * h) / WORLD_VIEW_AREA);
}
