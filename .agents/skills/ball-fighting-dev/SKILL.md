---
name: ball-fighting-dev
description: 球球乱斗跨端开发与联机验收。用于快照编解码、模拟事件、房间匹配、前后端不同步、多人 smoke 和浏览器联调。
---

# 跨端开发与联机验收

按改动查阅[载具](references/vehicles.md)、[武器与触控](references/weapons.md)、[渲染](references/rendering.md)或[地图与碰撞](../authoritative-sim-content/SKILL.md)。

## 快照

1. 快照 v7 的 defense 同步丧尸模式基地位置、耐久、当前及总波数、待生成数量与下一波时间。新增动态状态时同步 Rust 和 TS 快照类型。检查 `NetworkFightingGame`、`NetworkHud` 和 `Battlefield` 中相关消费者，补充 `scripts/smoke-multiplayer.ts` 断言。
2. 布局变化时更新 `backend/src/snapshot_codec.rs` 的编码和 `VERSION`，以及 `shared/net/snapshotCodec.ts` 的解码和 `SNAPSHOT_CODEC_VERSION`。
3. 对齐 Rust 的 `fixture_snapshot`、`snapshot_binary_fixture_matches_client_decoder` 中的十六进制字节、`shared/net/snapshotFixture.ts` 的 `FIXTURE_HEX` 和 `shared/net/snapshotCodec.test.ts` 的解码期望。运行 `bun run server:test` 和 `bun test`。

## 事件与房间

- 模拟事件沿 `backend/src/sim/types.rs` 的 `SimEvent`、`shared/sim/types.ts`、`NetworkFightingGame.handleSimEvent` 传到 HUD。进出房、击杀、载具和交互提示使用 `localizedPlayerName` 和 `t`。
- 房间事件检查 `backend/src/room.rs`、`protocol.rs`、`state.rs` 的广播及 `NetworkClient` 和 `NetworkFightingGame` 的处理。
- `LobbyScreen.ts` 快速匹配先找公开等待房，再找可顶替 AI 的对局。均不可用时通过 `DomModal.ts` 打开建房弹窗，让玩家选择模式和地图，避免自动建房。
- 新增事件或字段时检查 `README.md`、`README.zh-CN.md` 和 `DESIGN.md`，同步受影响的说明。

## 联机验收

测试中重新调用 `start_match()` 会重置出生保护。玩家初始生命为 100。测伤害和载具爆炸前设置 `protected_until = 0.0`，清除无关野怪和树。

默认命令见 [AGENTS.md](../../../AGENTS.md#testing)。需要独立端口时，在两个终端分别运行以下命令。

```bash
PORT=3010 UDP_PORT=3011 bun run server:dev
WS_URL=ws://localhost:3010/ws bun run smoke
```

浏览器视觉验收：

1. 启动后端并设置允许的 origin，例如 `PORT=3002 UDP_PORT=3003 ALLOWED_ORIGINS=http://127.0.0.1:8091 cargo run --manifest-path backend/Cargo.toml`。
2. 启动 Vite 时把客户端直连后端：`VITE_SERVER_URL=http://127.0.0.1:3002 bun run dev -- --port 8091 --strictPort --host 127.0.0.1`。
3. 浏览器检查大厅快速匹配空房 → 建房弹窗、对局 HUD（生命、车辆耐久/燃料、提示流）、房屋宝箱、野怪外形与死亡提示。开发代理指向 `localhost:3000` 在本环境可能因 IPv6 解析失败，优先用显式 `VITE_SERVER_URL`；`ALLOWED_ORIGINS` 不含页面 origin 会 403。
4. 触控改动按[触控验收](references/weapons.md#触控验收)检查。结束后按记录的 PID 或服务名清理本次启动的进程，避免使用宽泛的 `pkill -f`。
