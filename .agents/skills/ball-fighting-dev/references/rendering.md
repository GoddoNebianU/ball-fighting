# 战场与界面渲染

- 在 `src/app/screens/fighting/network/` 中，Three.js 的 `Battlefield.ts` 绘制战场和动态实体，`Surfaces.ts` 管理材质与地形。PixiJS 绘制 HUD 和反馈。战场使用明亮、低饱和度的写实材质，保留角色轮廓与交互标记的辨识度。资产来源记录在 public/models/CREDITS.txt 和 public/audio/CREDITS.txt。
- `installTheme` 将主题变量同步到 DOM。大厅、等待室和对局共用 `openSettingsDialog`。
- `getResolution()` 通过 `resolutionForDevicePixelRatio(dpr)` 将分辨率限制在 1–2 倍。强制 1× 屏使用 2× 画布会让像素量增加到四倍。
- 用 `camera.test.ts` 和 `src/engine/utils/getResolution.test.ts` 验证不同宽高比下的可见面积为 1600 × 900，且 DPR 只影响清晰度。
- 检查 `Battlefield.ts` 根据 `searchedHouses` 绘制房屋。覆盖首帧空列表、搜索后和重开后的宝箱显示。若增加缓存，区分未初始化和空列表。
