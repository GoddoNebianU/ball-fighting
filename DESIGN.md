# 玩个球 · Ball Fighting

[桌面](screenshots/lobby-zh.jpg) · [手机](screenshots/mobile-zh.jpg) · [对局](screenshots/match-zh.jpg) · [横屏](screenshots/match-landscape.jpg) · [竖屏](screenshots/match-portrait.jpg) · [切换](screenshots/mobile-slots.jpg)

## 统一样式

- DOM 与 Pixi 共用 [主题](src/app/ui/theme.ts)。米白 `#F6F6EF` 底，深蓝 `#192F40` 正文，海绿 `#087565` 主操作，金黄 `#F0B429` 标资源，红色留给危险状态。
- 面板、输入框、按钮、摇杆、状态条一律直角。球形角色和战场射程圈保持原形。
- 每屏突出一个主操作。按钮用动词，数值配单位。删除重复标题、成功提示和常驻教程。图标按钮保留无障碍名称。
- 触控热区至少 44 × 44 CSS 像素。选中和焦点有明显描边。尊重减少动态效果设置。
- 对话框约束焦点，关闭后还原。输入法组词期间保留 Enter 和 Escape。

## 大厅与房间

宽屏左侧预览，右侧选角和匹配。竖屏上下排列，短横屏缩小插图。建房与房间设置共用表单，逐个配置 AI、职业说明和商品参数按需展开。

## 对局

[布局](src/app/screens/fighting/network/hudLayout.ts) 以 CSS 像素和安全区定位。小地图居左，计时与目标在上方，菜单居右。战绩、聊天、设置、房间管理和性能数据收进菜单。点金币进商店。

| 视口     | 状态                     | 操作                   |
| -------- | ------------------------ | ---------------------- |
| 桌面     | 左下角                   | 保留键鼠快捷键         |
| 手机横屏 | 计时与菜单之间，窄屏换行 | 左移右攻，动作贴右杆   |
| 手机竖屏 | 菜单下方靠右             | 双杆靠底，中央留给战场 |

- 低对比半透明底，文字保持清晰。触屏同时只留一条战况。载具和交互随场景出现，阵亡时才展示选角。
- 切换面板替换右侧动作区。施放方式由[共享规则](shared/sim/weapons.ts)决定。需要落点或蓄力时提示松手，拖到 × 取消。
- Three.js、Pixi 和小地图共用服务端地图。用逻辑视口与 cameraScaleForViewport 保持 WORLD_VIEW_AREA 恒定。像素密度只影响清晰度。

### [野怪轮廓](screenshots/wildlife.jpg)与[实战预警](screenshots/wild-hydra.jpg)

[WildModels](src/app/screens/fighting/network/WildModels.ts) 复用战场实例批次，按物种绘制关节、骨甲和口器。收钳、翼展、头颈探出等动作与服务器出招同步。[WildWarnings](src/app/screens/fighting/network/WildWarnings.ts) 以锁定点绘制冲锋通道、扇区、环带和连续落点。红色表示危险边界，金色表示出招进度，青绿色表示安全内圈或可追打的破绽。触屏优先显示反制动作。

小地图用蓝盾、绿十字和紫点区分营地。野怪死亡后，标记改为从营地原点开始计时的金色圆弧。刷新前最后 3 秒在地面显示收缩环。丧尸和树灵沿用各自的标记。

## 验收

检查中英文、长昵称、十人结算、刘海和底部安全区。覆盖 320 × 568、390 × 844、568 × 320、844 × 390 和桌面。验证双杆、两种开火、取消、换武器、商店、复活和返回大厅。
