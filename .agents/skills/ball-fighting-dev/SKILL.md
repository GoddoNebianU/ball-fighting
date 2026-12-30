---
name: ball-fighting-dev
description: 球球乱斗职业、武器、战斗反馈和跨端开发。用于玩法设计、快照、房间、输入、渲染与实机验收。
---

# 跨端开发与联机验收

按改动查阅[载具](references/vehicles.md)、[武器与触控](references/weapons.md)、[渲染](references/rendering.md)或[地图与碰撞](../authoritative-sim-content/SKILL.md)。

## 设计顺序

1. 先想清玩家要做的决定、失误代价、对手如何反制。主动提出能与现有地形、资源或其他招式互动的方案。用户给的例子表达方向，可从经典作品研究机制，转化为本项目的原创玩法。
2. 逐职业比较操作、时机、目标、状态变化和效果。每个职业至少五种不同攻击，避免统一套用近战、远程、增益模板。改名、换色、只调伤害和冷却、纯治疗或加盾都不能单独算新攻击。一个职业保留一个外观，用轮廓和装备表达身份。
3. 连招要算清切换锁、公共冷却和触发窗口。写出至少一个可以成功的操作和一个会失败的边界场景。例如雷阵落下前能够引雷，隔墙不能传导，圣印只能由命中同一目标的锤击消耗。
4. 先用现有引擎和成熟库解决向量、路径和渲染问题。服务器决定命中和状态，客户端显示过程。沿用用户指定的素材来源，背景音乐使用已授权的现成录音，记录作者、来源、许可和改动。

## 快照

1. 新增动态状态时同步 `backend/src/sim/types/snapshot.rs` 和 `shared/sim/types.ts`。检查 `NetworkFightingGame`、`NetworkHud` 和 `Battlefield` 中相关消费者，补充 `scripts/smoke-multiplayer.ts` 断言。
2. 布局变化时更新 `backend/src/snapshot_codec.rs` 的编码和 `VERSION`，以及 `shared/net/snapshotCodec.ts` 的解码和 `SNAPSHOT_CODEC_VERSION`。
3. 对齐 Rust 的 `fixture_snapshot`、`snapshot_binary_fixture_matches_client_decoder` 中的十六进制字节、`shared/net/snapshotFixture.ts` 的 `FIXTURE_HEX` 和 `shared/net/snapshotCodec.test.ts` 的解码期望。运行 `bun run server:test` 和 `bun test`。

## 事件与房间

- 模拟事件沿 `backend/src/sim/types/events.rs` 的 `SimEvent`、`shared/sim/types.ts`、`NetworkFightingGame.handleEvents`、`combatFeedback.presentCombatEvents` 传到 HUD。进出房、击杀、载具和交互提示使用 `localizedPlayerName` 和 `t`。
- 房间规则放在 `backend/src/room.rs`。改成员绑定和续连查 `state/membership.rs`，改投递查 `state/delivery.rs`，改倒计时、宽限与帧循环查 `state/tasks.rs`。不要跨 await 持有状态锁。
- 列表、房间状态、成员进出、关闭、错误与聊天先对齐 Rust protocol.rs 和 shared/net/roomMessages.ts。Valibot 推导消息类型，NetworkClient 校验后更新缓存，再通知订阅者。补充坏消息与兼容默认值测试。二进制快照走独立编解码器。
- `LobbyScreen.ts` 快速匹配先找公开等待房，再找可顶替 AI 的对局。均不可用时通过 `RoomDialogs.ts` 打开建房弹窗，让玩家选择模式和容量，避免自动建房。
- 新增事件或字段时检查 `README.md`、`README.zh-CN.md` 和 `DESIGN.md`，同步受影响的说明。

- 最后一帧可能落在两次常规快照之间。修改 room.rs 时检查终局事件只发送一次，客户端收到快照与 game:over 后只展示一次结算。房主变化时重新检查重开权限。
- 重连凭据由 RoomSession 管理。验证禁用存储时同页重连、等待中短暂掉线保留房主、战斗中掉线转移房主。

## CrazyGames 发布

- 默认 `bun run build` 必须保持自有域名行为不变；CrazyGames 只用 `bun run build:cg` 和 CI 工件 `crazygames-build-<sha>.zip`。后端仍由本项目 Rust 服务承担，并放行 `*.game-files.crazygames.com`、`*.crazygames.com`、`capacitor://*.crazygames.com`。
- 门户操作、QA 预览、代理绕过和当前阻塞见[提交说明](../../../docs/crazygames/README.md)，可复制字段见 [submission.md](../../../docs/crazygames/submission.md)，封面与预览视频在 `docs/crazygames/media/`。
- 更新客户端 SDK 行为后，在 CrazyGames QA 预览里验证 Instant Multiplayer 自动进入私密房间、邀请按钮、Disable Chat 和 SDK 能力检测；不要用脚本伪造 QA 结果或绕过门户暂停。

## 联机验收

测试中重新调用 `start_match()` 会重置出生保护。玩家初始生命读取 `ARENA.max_health`。测伤害和载具爆炸前设置 `protected_until = 0.0`，清除无关野怪和树。

默认命令见 [AGENTS.md](../../../AGENTS.md#testing)。需要独立端口时，在两个终端分别运行以下命令。

```bash
PORT=3010 UDP_PORT=3011 bun run server:dev
WS_URL=ws://localhost:3010/ws bun run smoke
```

## 实机验收

- 检查当前服务的端口和构建。Rust 改动需要重启，先确认房间空闲。有活动比赛时使用独立端口并通过 `VITE_SERVER_URL` 直连，确保页面地址在允许的 origin 内。结束后只清理本次的临时进程。
- 在浏览器分别用键盘、鼠标和真实触屏事件验证。沿着输入、服务器接受、快照回传、画面和下一次操作检查。调用按钮的 `.click()` 或只看发包不能证明玩法可用。
- 对局内检查相关模式、重开、断线恢复和两种语言。涉及视觉改动保留相同机位的前后截图。武器操作见[触控验收](references/weapons.md#触控验收)。
