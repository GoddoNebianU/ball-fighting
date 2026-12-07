# Ball Fighting · 球球乱斗

[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PixiJS](https://img.shields.io/badge/PixiJS-8-FF6F61)](https://pixijs.com/)
[![Rust](https://img.shields.io/badge/Rust-1.93+-000000?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Bun](https://img.shields.io/badge/Bun-1.4-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

一个服务器权威的俯视角多人竞技场。打开网页即进入联机大厅，与真人或服务器 AI 同场对战。

- 60Hz 权威模拟、30Hz 快照、60Hz 输入
- 客户端本地预测 + 按服务器确认序号回放，高延迟下不橡皮筋
- 全程序化美术：没有任何贴图、序列帧或音频文件，加载即玩
- 合成音效、命中标记、击杀提示、屏幕震动、出生保护
- 手机 / 平板双摇杆触屏操作，含对局内聊天

## 玩法

每局 3 分钟，先到 15 杀或时间结束时击杀最多者获胜；击杀、死亡相同时判平局。死亡 3 秒后满血复活，复活后 1.5 秒无敌（开火会立即解除保护）。

| 武器   | 伤害 | 射速 / 冷却 | 弹药 | 特点                  |
| ------ | ---: | ----------: | ---: | --------------------- |
| 轻拳   |   15 |        0.7s |    ∞ | 近战，击退 190        |
| 重拳   |   28 |        1.6s |    ∞ | 近战，击退 340        |
| 手枪   |   15 |       0.52s |   12 | 1.3s 换弹，中距离主力 |
| 机枪   |    3 |      0.095s |   30 | 2s 换弹，持续压制     |
| 狙击枪 |   50 |        4.2s |    3 | 4.2s 换弹，超远射程   |

地图 1920×1080，每局随机生成 16 块矩形掩体；子弹和近战都会被掩体阻挡，瞄准辅助线会在墙前截断。血包（回复 50）初始刷新 4 个，之后每 6 秒补充一个，最多同时存在 8 个，15 秒后消失。

## 操作

| 按键            | 功能                                      |
| --------------- | ----------------------------------------- |
| `W` `A` `S` `D` | 移动                                      |
| 鼠标            | 瞄准                                      |
| 鼠标左键 / `J`  | 攻击（按住持续开火）                      |
| `Space`         | 格挡                                      |
| `1`–`5`         | 切换武器                                  |
| `R`             | 换弹                                      |
| `Enter` / `T`   | 对局内聊天                                |
| `Esc`           | 对局菜单（继续 / 操作说明 / 设置 / 离开） |

大厅内点击昵称行修改昵称；底部输入框发送房间聊天。设置面板可调音效音量并保存在本机。

### 触屏

| 操作             | 功能                     |
| ---------------- | ------------------------ |
| 左摇杆           | 移动（模拟量）           |
| 右摇杆           | 瞄准，推离中心后自动开火 |
| 「格挡」「换弹」 | 按住生效                 |
| 右侧武器栏       | 直接切换武器             |
| 「聊天」         | 打开对局聊天输入         |
| 「菜单」         | 对局菜单                 |
| 右上角全屏按钮   | 进入 / 退出全屏          |

## 快速开始

```bash
bun install

# 终端 A：Rust 权威服务器（默认 3000）
bun run server:dev

# 终端 B：Vite 前端（默认 8080）
bun run dev
```

打开 `http://localhost:8080`，点击「快速开始」即可加入或创建房间。空位在开局时由服务器 AI 自动补足。

## 技术栈

| 层       | 技术                                    |
| -------- | --------------------------------------- |
| 前端渲染 | PixiJS 8（全程序化 Graphics / Text）    |
| 前端构建 | Vite 8                                  |
| 前端语言 | TypeScript 7                            |
| 后端     | Rust 1.93+、Axum、Tokio、原生 WebSocket |
| 共享逻辑 | `shared/sim` 移动常量、武器表、协议类型 |
| 部署     | Caddy、systemd、GitHub Actions          |
| 包管理   | Bun（前端）、Cargo（后端）              |

## 项目结构

```text
.
├── backend/
│   ├── Cargo.toml
│   └── src/
│       ├── main.rs          # Axum HTTP/WebSocket、静态托管、健康检查
│       ├── protocol.rs      # 线上事件与 payload
│       ├── room.rs          # 房间：60Hz 步进 + 30Hz 快照
│       ├── state.rs         # 房间/会话/断线重连/广播/心跳/聊天节流
│       ├── rng.rs
│       └── sim/             # 权威模拟：移动、武器、碰撞、AI、血包
├── shared/
│   ├── sim/                 # 客户端预测使用的常量、移动、武器、类型
│   └── net/protocol.ts      # WebSocket 事件与 payload 类型
├── src/
│   ├── app/
│   │   ├── audio/           # WebAudio 合成音效
│   │   ├── multiplayer/     # WebSocket 客户端、重连、聊天历史
│   │   ├── screens/lobby/   # 大厅、房间列表、等待房间
│   │   ├── screens/fighting/network/  # 快照渲染、HUD、输入、预测
│   │   └── ui/              # 统一设计令牌、DOM 弹窗
│   ├── engine/              # PixiJS 应用、导航、缩放
│   └── main.ts
├── deploy/                  # Caddy / systemd 生产配置
├── scripts/smoke-multiplayer.ts
└── public/
```

## 网络与延迟

```text
客户端                              服务器
  |  player:input (60Hz)              |
  | --------------------------------> |  60Hz 固定步长 World.step()
  |                                   |  武器/子弹/格挡/血包/AI/计分
  |  game:snapshot (30Hz)             |
  | <-------------------------------- |
  |  game:events（一次性特效）         |
  | <-------------------------------- |
```

- 客户端只发送输入意图，坐标、伤害、弹药、得分全部由服务器计算。
- 收到快照后从服务器位置开始，按 `lastProcessedSeq` 回放尚未确认的输入；输入按发送序号逐帧推进，不再每渲染帧重复回放。
- 页面刷新后从快照的确认序号继续发送，避免重连后输入全被当作过期丢弃。
- 远程实体在两个快照之间做最多 80ms 的航位推算，再平滑逼近。
- 服务器在 500ms 没有收到新输入时把该玩家视为静止，隐藏标签页或打开菜单不会继续移动/开火。
- 断线保留 30 秒会话：等待房间和进行中对局都可凭 token 恢复；宽限期内角色冻结且不可被伤害。
- 房间聊天在等待房间和对局内均可用，服务端 600ms 节流。

## 常用脚本

```bash
bun run dev            # Vite 开发服务器（8080）
bun run build          # 类型检查 + 构建到 dist/
bun run typecheck      # TypeScript 检查
bun run test           # 共享模拟单元测试
bun run smoke          # WebSocket 端到端冒烟测试（需先启动后端）
bun run server:dev     # Rust 服务器（3000）
bun run server:build   # release 二进制
bun run server:check   # cargo clippy -D warnings
bun run server:test    # Rust 单元测试
bun run format         # Prettier
```

冒烟测试覆盖：创建房间 → 第二人加入 → 房主开局 → AI 补位 → 输入/移动 → 子弹生成 → 进行中禁止重开 → 断线重连 → 离开。

## 生产运行

生产把静态前端、TLS WebSocket、Rust 服务拆成三个本地端口：

|    端口 | 角色                                    | 暴露方式                                                    |
| ------: | --------------------------------------- | ----------------------------------------------------------- |
| `43223` | Caddy 静态 `dist/`                      | Cloudflare Tunnel `play.goddonebianu.me -> localhost:43223` |
| `43224` | Caddy TLS 终止 + 反代 `127.0.0.1:43225` | 公网直连 `wss://ws.goddonebianu.me:43224`                   |
| `43225` | Rust HTTP/WS                            | 仅回环                                                      |

```bash
bun run build
bun run server:build
PORT=43225 STATIC_ROOT="$PWD/dist" ALLOWED_ORIGINS=https://play.goddonebianu.me \
  ./backend/target/release/ball-fighting-server
```

生产 Caddy：

```caddyfile
:43223 {
    root * /opt/ball-fighting/dist
    try_files {path} /index.html
    file_server
}

ws.goddonebianu.me:43224 {
    tls /etc/caddy/certs/ws.goddonebianu.me.crt /etc/caddy/certs/ws.goddonebianu.me.key
    reverse_proxy 127.0.0.1:43225
}
```

- 前端构建时注入 `VITE_SERVER_URL=https://ws.goddonebianu.me:43224`，浏览器连接 `wss://ws.goddonebianu.me:43224/ws`。
- `ws.goddonebianu.me` 的 A 记录必须是 **DNS only（灰云）** 指向 VPS。
- 证书使用 Let's Encrypt DNS-01（`deploy/setup-tls.sh`，需要 Cloudflare API Token）。
- 安全组只需放行 **TCP 43224**；WebSocket 走 TCP，不需要 UDP。
- `ALLOWED_ORIGINS` 必须包含 `https://play.goddonebianu.me`，否则 WebSocket 升级会 403。
- 页面仍走 Cloudflare Tunnel；只有游戏 WebSocket 直连 VPS。

### 自动部署

`.github/workflows/deploy.yml` 监听 CI 完成事件；只有 push 到 `master` 且 CI 全部通过时才部署（失败或仅文档改动的提交不会重启线上服务）：

1. Runner 构建前端（注入 `VITE_SERVER_URL`）和 Rust release 二进制；
2. rsync 上传 `bin/`、`dist/`、`deploy/` 到 VPS `/opt/ball-fighting`；
3. 启动 Rust（`43225`），验证 `/health`；
4. 安装 Caddy 静态站点（`43223`）并验证前端；
5. 创建 `ws.goddonebianu.me` A 记录、签发 DNS-01 证书；
6. 安装 TLS 反代（`43224`），验证 `wss://`；
7. 从 Runner 执行 `bun run smoke`；
8. 清理旧 Bun 后端、前端源码、`node_modules`。

需要的 Secrets：`VPS_HOST`、`VPS_USER`、`VPS_SSH_KEY`、`VPS_KNOWN_HOSTS`、`CLOUDFLARE_API_TOKEN`。

## 已知限制

- 快照仍是 JSON 全量广播；10 人以内足够，人数/子弹规模再大应换二进制或增量协议。
- WebSocket 基于 TCP；无 UDP 快速通道。
- AI 为规则式，只有简单的绕障转向和视线判断，不做完整寻路。
- 玩家之间没有实体碰撞，允许重叠（子弹只命中最近的目标）。
- 断线宽限期内角色冻结且不可被伤害。

## License

MIT
