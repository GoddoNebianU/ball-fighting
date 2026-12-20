---
name: ball-fighting-dev
description: 开发与验收 ball-fighting（Rust 权威服务器 + TypeScript/PixiJS 客户端）时使用：修改武器、载具、克苏鲁野怪、怪树、可进入房屋、商店、房间匹配、快照协议或 HUD 提示，或排查前后端不同步、快照解码、联机 smoke 和浏览器验收。触发词：ball-fighting、球球乱斗、snapshot codec、smoke-multiplayer、Pixi 多人对战。
---

# Ball Fighting 开发与验收

## 架构速查

- 权威模拟在 `backend/src/sim/`；网络房间、匹配、AI 顶替、聊天在 `backend/src/state.rs`、`room.rs`、`protocol.rs`。
- 前后端共享数值与类型在 `shared/sim/`、`shared/net/`；客户端用于预测/解锁的常量必须与 Rust 侧对齐。
- 客户端入口与大厅在 `src/app/screens/lobby/`；对局渲染在 `src/app/screens/fighting/network/`；所有文案集中在 `src/app/i18n.ts`（en/zh 两套 key 必须同时补）。
- 地图生成：`backend/src/sim/map.rs` 生成固定障碍和 `houses`（墙 + 门洞），`map.rs` 测试保证每栋房屋可达；客户端 `NetworkArena` 画玩法地形/墙/地板，`IslandMinimap` 画小地图，`IslandEntities` 画车辆、野怪、树、宝箱、金币等动态实体，`LocalPredictor` 使用同一份 `map.obstacles`。
- 服务端事件：`SimEvent`（`backend/src/sim/types.rs` → `shared/sim/types.ts` → `NetworkFightingGame.handleSimEvent` → `NetworkHud`/`i18n.ts`）；房间级事件由 `state.rs` 广播，再由 `NetworkClient`/`NetworkFightingGame` 处理。

## 改动不变量

- 服务器权威：客户端只发输入/意图；坐标、伤害、金币、车辆耐久、怪物/树/宝箱状态都以服务端快照和事件为准。
- 视野公平：相机缩放使用 `cameraScaleForViewport(viewportW, viewportH)`，按 `WORLD_VIEW_AREA = 1600×900` 保持可见世界面积恒定；传给屏幕的视口必须是逻辑 CSS 像素（`app.screen`），不能让 DPR/物理像素改变视野。
- 渲染性能：`getResolution()` 按 `resolutionForDevicePixelRatio(dpr)` 在 1–2× DPR 取值，不能强制 1× 屏使用 2× 画布；否则 1440p/4K 高刷屏像素量翻 4 倍，会把 120Hz 掉到 30–40 FPS。
- 新动态世界状态（如野怪、树、`searchedHouses`、`VehicleSnapshot.health/maxHealth/speed/turnRate`）必须同时进入：Rust 快照类型与编码、TS 快照类型与解码、`NetworkFightingGame`/`NetworkHud`/`IslandEntities` 消费、smoke 断言。
- 二进制快照布局改变时，同步修改 `backend/src/snapshot_codec.rs` 和 `shared/net/snapshotCodec.ts`（含协议版本号、fixture hex 与测试期望），并更新 Rust 侧 fixture hex 与 `shared/net/snapshotCodec.test.ts` 的 `FIXTURE_HEX`；跑 `cargo test` 和 `bun test` 保证 fixture 完全一致。
- 地图来自 `backend/src/sim/map/{orchard,glacier}.rs` 的固定布局，包含 20 只野怪、14 棵怪树和 8 个轮换补给点。按 authoritative-sim-content 验证路线、点位和出生区。
- 初始生命 120。武器 0 保留给野怪伤害，玩家选择 1–6，1 为霰弹枪（每次消耗一发，七枚弹丸）。改武器检查 AI、数字键、触控、音效、弹药、服务端选择校验及手持模型。
- 界面以 `src/app/ui/theme.ts` 的颜色、字型和尺寸为准。installTheme 将变量同步给 DOM。大厅、等待室、对局统一调用 openSettingsDialog。触屏默认摇杆开火，独立按键模式下瞄准和开火分别跟踪指针。
- 房间/匹配逻辑：`LobbyScreen.ts` 快速匹配先找可加入的公开等待房，再找允许顶替 AI 的对局；没有可加入房间时打开建房弹窗让玩家选模式/地图等（见 `DomModal.ts`），不要顺手建房。
- 载具规则：司机与乘客都不能被禁止攻击（坦克司机用坦克炮，其余车型用个人武器）；`MoveInput.moveX/moveY`（左摇杆/WASD）是期望的世界移动方向而非油门/转向轴：`stepVehicleMotion` 与 Rust 镜像按车体 heading 投影得到 `throttle = dot(dir, forward) * mag`、`steer = dot(dir, right) * mag`（倒车由速度符号翻转转向），再负责加减速、转向惯性与障碍碰撞，载具不能横移；本地预测使用快照下发的 `VehicleSnapshot.speed/turnRate` 与车体朝向 `aim`（`PlayerSnapshot.aim` 仍是乘员武器瞄准）；只有达到最小速度的载具通过 `update_vehicle_rams` 按车型造成撞击伤害，可撞玩家也可撞野怪（野怪伤害随车速增大，重型野怪用 `MonsterKind::ram_knockback_multiplier` 减小击退，撞击把野怪 push 速度写入 `Monster.push_vx/push_vy` 并在 `update_monsters` 中按阻尼位移），击退方向取实际移动向量（倒车为车尾方向）并随车速增大，每 tick 还要把接触中的敌人和野怪钉在车头前方持续顶推（即使冷却中），队友与受保护目标免伤；司机离开且无乘客接任时清零速度和转向率（手刹），无人载具保持静止。
- 玩家加入/离开、击杀、炸弹、车辆耗尽/爆炸、搜索房屋、砍树、击杀野怪等反馈必须走本地化消息（`localizedPlayerName`/`t`），不能直接写中文或英文硬编码字符串。

## 验证命令

```bash
bun run typecheck
bun run test
bun run build
cd backend && cargo fmt && cargo test && cargo clippy -- -D warnings
```

联机 smoke（先启动后端；注意 `PORT/UDP_PORT` 与 `ALLOWED_ORIGINS`）：

```bash
PORT=3010 UDP_PORT=3011 cargo run --manifest-path backend/Cargo.toml
WS_URL=ws://localhost:3010/ws bun scripts/smoke-multiplayer.ts
```

浏览器视觉验收：

1. 启动后端并设置允许的 origin，例如 `PORT=3002 UDP_PORT=3003 ALLOWED_ORIGINS=http://127.0.0.1:8091 cargo run --manifest-path backend/Cargo.toml`。
2. 启动 Vite 时把客户端直连后端：`VITE_SERVER_URL=http://127.0.0.1:3002 bun run dev -- --port 8091 --strictPort --host 127.0.0.1 --bypass-lock`。
3. 浏览器检查大厅快速匹配空房 → 建房弹窗、对局 HUD（生命、车辆耐久/燃料、提示流）、房屋宝箱、野怪外形与死亡提示。开发代理指向 `localhost:3000` 在本环境可能因 IPv6 解析失败，优先用显式 `VITE_SERVER_URL`；`ALLOWED_ORIGINS` 不含页面 origin 会 403。

## 本仓库常见坑

- `IslandEntities` 的宝箱缓存键必须用 `null` 区分“还没画过”和“快照的 searchedHouses 为空字符串”；用 `""` 会导致宝箱永远不渲染。
- 测试里重新调用 `start_match()` 会重置出生保护；测伤害/车辆爆炸前设 `protected_until = 0.0`，并清掉不需要的野怪/树避免相互干扰。
- 新增事件/字段后同步更新 `README.md`、`README.zh-CN.md`、`DESIGN.md`，否则文档中的数量、按钮和机制会过期。
- 清理自己启动的服务按 PID/服务名操作（`o2ctl services stop <name>` 或记录的 PID），不要用无保护的 `pkill -f`。

4. Vite 打开 `/scripts/smoke-touch.html`，横竖屏都应显示 PASS。进对局切换开火方式，检查松开摇杆不打断独立开火、打开菜单停止射击、刷新后设置保留。
