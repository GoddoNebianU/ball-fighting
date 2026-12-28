# 战场与界面渲染

- `Battlefield.ts` 管理帧和实例批次，角色与载具分别由 `PlayerModels.ts`、`VehicleModels.ts` 通过 ModelBrush 绘制。建筑剖面和坍塌计时归 `BuildingModels.ts`，切换地图时清理。`Surfaces.ts` 负责地形和材质，PixiJS 负责 HUD 和反馈。资源授权记录在 `public/models/CREDITS.txt`、`public/audio/CREDITS.txt`。
- 在实际对局视距下检查比例。人物相对载具保持小巧，让坦克有重量感。细化枪管、弹匣、刃口、履带、炮塔等有功能的结构，保留清晰轮廓。使用实例化并检查帧率。
- 镜头用逻辑尺寸和 `cameraScaleForViewport`。改视距同步 `WORLD_VIEW_AREA` 与测试，验证不同宽高比下世界可见面积一致。DPR 只影响清晰度。

## 大厅与表单

- WaitingRoom 管理房内视图。文案按功能写入 src/app/messages，英文在前、中文在后。BattleCamera 只对显示帧应用震动。DistrictModels 绘制街区，VitalsPanel 管理状态条。

- 按 [DESIGN.md](../../../../DESIGN.md) 检查桌面、窄竖屏和短横屏。LobbyUI 组合视图，CharacterPicker 保留焦点，menu.css 负责主页网格，lobby.css 负责公共控件与房间布局。
- Lucide 图标按名导入并配可读标签。RoomDialogs 和 SettingsDialogs 共用 DomModal 的焦点管理。验证 Tab、Shift+Tab、Escape、输入法组词与焦点恢复。

## 攻击表现

- 每种武器有可辨认的起手、运动轨迹和命中反馈。未命中也要看到出招，缺资源或缺前置条件给出原因。检验本地与远端，避免预测重复播放或吞掉确认事件。
- 刀斧锤按服务端角度、长度和宽度挥动。轨迹光效只能辅助辨识。分帧检查刀尖、身后、遮挡和同一目标多次接触。
- 即时攻击同步真实起终点和高度。连锁闪电逐跳显示，提前引雷显示施法者到各落点的路径，延迟攻击先预警再结算。投射物从各自发射点出发，禁止用固定长度的光束穿墙。
