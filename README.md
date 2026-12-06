# Ball Fighting · 球球乱斗

[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PixiJS](https://img.shields.io/badge/PixiJS-8-FF6F61)](https://pixijs.com/)
[![Rust](https://img.shields.io/badge/Rust-1.93+-000000?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Bun](https://img.shields.io/badge/Bun-1.4-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

一个俯视角多人竞技场游戏。**默认进入联机大厅**，玩家与服务器端 AI 同场竞技；Rust 服务端以固定 60Hz 运行权威模拟，客户端只发送输入意图并渲染服务器快照。

## 功能特性

- **服务器端权威**：位置、瞄准、移动、武器冷却、弹药、换弹、伤害、格挡、血包、击杀与胜负全部由服务器计算，客户端无法伪造坐标/伤害/分数
- **默认联机大厅**：启动后直接进入大厅，可快速开始、创建房间、浏览房间列表、密码加入
- **玩家 + AI**：房间开局时自动用服务器 AI 补足空位，AI 会选目标、选武器、走位、预判瞄准、躲子弹、找血包
- **5 种武器**：轻拳、重拳、手枪、机枪、狙击枪；含近战判定、投射物、弹药与换弹
- **死斗规则**：击杀数先到 15 或 3 分钟结束时结算；死亡 3 秒后复活，击杀/死亡计入计分板
- **完整对局 HUD**：计时、击杀上限、比分板、击杀信息、生命、武器、弹药、换弹条、准星、复活倒计时
- **低延迟联机**：30Hz 快照、60Hz 输入、本地移动预测 + 输入回放、开火即时反馈、远程实体有上限的航位推算
- **房间系统**：创建/加入/离开、房间名、密码、2–10 人、房主开始、房主迁移、等待房间聊天
- **断线重连**：30 秒重连宽限期，使用 session token 恢复同一玩家身份
- **单机模式保留**：大厅返回主菜单后仍可进入原有的 `FIGHT!` 单人对 AI 模式
- **移动端支持（联机对战）**：手机/平板使用双摇杆触屏操作（左移动、右瞄准并自动开火），提供格挡、换弹、武器栏、全屏与菜单按钮；HUD、大厅和主菜单自适应竖屏/横屏

## 技术栈

| 层       | 技术                                           |
| -------- | ---------------------------------------------- |
| 前端渲染 | PixiJS 8、@pixi/ui、@pixi/sound                |
| 前端构建 | Vite 8、AssetPack                              |
| 前端语言 | TypeScript 7                                   |
| 后端     | Rust 1.93+、Axum、Tokio、原生 WebSocket        |
| 共享逻辑 | `shared/sim` 客户端预测、`shared/net` 协议类型 |
| 部署     | Caddy（TLS / HTTP/3）、systemd、GitHub Actions |
| 包管理   | Bun（前端）、Cargo（后端）                     |

## 项目结构

```text
.
├── backend/                     # Rust 权威服务器
│   ├── Cargo.toml
│   └── src/
│       ├── main.rs              # Axum HTTP/WebSocket、静态托管、健康检查
│       ├── protocol.rs          # 线上事件与 payload
│       ├── room.rs              # 房间：60Hz 步进 + 30Hz 快照
│       ├── state.rs             # 房间/会话/断线重连/广播/心跳
│       ├── rng.rs
│       └── sim/                 # 与前端数值一致的权威模拟
│           ├── config.rs
│           ├── weapons.rs
│           ├── movement.rs
│           ├── geometry.rs
│           ├── world.rs
│           └── ai.rs
├── shared/
│   ├── sim/                     # 客户端预测使用的共享模拟与常量
│   └── net/protocol.ts          # WebSocket 事件与 payload 类型
├── src/
│   ├── app/
│   │   ├── multiplayer/NetworkClient.ts   # 客户端连接/重连/状态
│   │   ├── screens/lobby/                 # 默认联机大厅
│   │   ├── screens/fighting/network/      # 快照渲染、HUD、输入、预测
│   │   └── screens/fighting/              # 单机模式
│   ├── engine/                  # PixiJS 应用封装
│   └── main.ts                  # 启动后进入 LobbyScreen
├── deploy/                      # Caddy / systemd 生产配置
├── scripts/
│   ├── smoke-multiplayer.ts     # 无头 WebSocket 端到端冒烟测试
│   └── assetpack-vite-plugin.ts
└── public/                      # 静态资源与样式
```

## 环境要求

- Bun >= 1.4.5
- Rust >= 1.93（含 `cargo`、`rustfmt`、`clippy`）
- 现代浏览器（WebGL/WebGPU、原生 WebSocket）

## 快速开始

```bash
# 1. 安装前端依赖
bun install

# 2. 终端 A：启动 Rust 权威服务器（默认 3000）
bun run server:dev
# HTTP:      http://localhost:3000
# WebSocket: ws://localhost:3000/ws
# 健康检查:  http://localhost:3000/health

# 3. 终端 B：启动前端
bun run dev
# 默认打开 http://localhost:8080 的联机大厅
# Vite 会把 /ws 与 /health 代理到 3000
```

## 单端口运行（生产 / 公网）

前后端在同一个 Rust 端口上提供：`/` 是前端，`/ws` 是 WebSocket，`/health` 是健康检查。

```bash
bun run build
bun run server:build
PORT=3000 STATIC_ROOT="$PWD/dist" ALLOWED_ORIGINS=https://play.goddonebianu.me \
  ./backend/target/release/ball-fighting-server
```

生产环境用 Caddy 终止 TLS 并反代到该端口：

```caddyfile
play.goddonebianu.me {
    encode zstd gzip
    reverse_proxy 127.0.0.1:43223
}
```

- `deploy/Caddyfile` 开启 `h1 h2 h3`，因此静态资源/HTTP 请求可走 UDP 443 的 HTTP/3。
- **WebSocket 仍然走 TCP**：浏览器 WebSocket 不支持 QUIC/HTTP/3。游戏实时流量要完全走 UDP 需要 WebTransport，属于另一套前后端协议，当前不采用。
- `ALLOWED_ORIGINS` 必须包含公网 HTTPS Origin，否则 WebSocket 升级会 403。
- 公网部署需要把域名 A 记录指向 VPS，并放行 80/443（Caddy 会自动申请证书）。

## 自动部署

`.github/workflows/deploy.yml` 在 push 到 `master` 后：

1. GitHub Runner 构建前端 `dist/`；
2. rsync 只同步 `backend/`、`deploy/`、`dist/` 到 VPS `/opt/ball-fighting`；
3. VPS 上 `cargo build --release --locked`，安装二进制到 `/opt/ball-fighting/bin`；
4. 安装 systemd unit 与 Caddy 配置，重启 `ball-fighting.service`；
5. 先验证 `127.0.0.1:43223/health`，再验证 `https://play.goddonebianu.me/health`。

VPS 运行时只需要 `bin/`、`dist/`、`backend/`、`deploy/`；旧 Bun 后端、前端源码、`node_modules` 由部署脚本清理。`cloudflared` 仍服务于其他 `lernu.cc` 域名，本项目的 `play.goddonebianu.me` 已改为 DNS 直连 Caddy，不再依赖 Tunnel。

## 操作说明

| 按键                        | 功能                                   |
| --------------------------- | -------------------------------------- |
| `W` / `A` / `S` / `D`       | 移动                                   |
| 鼠标移动                    | 瞄准（世界坐标）                       |
| 鼠标左键 / `J`              | 攻击（按住可按武器冷却连续攻击）       |
| `Space`                     | 格挡（减伤并降低移动速度）             |
| `1`–`5`                     | 切换轻拳 / 重拳 / 手枪 / 机枪 / 狙击枪 |
| `H` / `U` / `K` / `L` / `I` | 武器切换别名                           |
| `R`                         | 换弹（机枪等有弹药的武器）             |
| `Esc`                       | 打开对局菜单（继续游戏 / 离开房间）    |

大厅内：点击玩家名可修改昵称；等待房间底部输入框发送聊天（Enter 发送）。

### 触屏操作（联机对战，手机 / 平板）

| 操作                    | 功能                                 |
| ----------------------- | ------------------------------------ |
| 左摇杆                  | 移动（支持模拟量，推得越远走得越快） |
| 右摇杆                  | 瞄准；推离中心后自动开火             |
| 「格挡」                | 按住格挡（减伤并降低移动速度）       |
| 「换弹」                | 按住换弹（有弹药的武器）             |
| 底部武器栏（轻拳…狙击） | 直接切换武器                         |
| 右上角「菜单」          | 打开对局菜单（继续游戏 / 离开房间）  |

## 联机流程

1. 打开 `http://localhost:8080`，默认进入联机大厅
2. 点击「快速开始」：加入第一个可加入的房间；没有则自动创建
3. 或「创建房间」：设置房间名、最大人数（2–10）、可选密码
4. 或「房间列表」：刷新并加入房间；密码房会弹出密码输入
5. 房主在等待房间点击「开始游戏」，3 秒倒计时后开局
6. 空位由服务器 AI 自动补足；击杀先到 15 或 3 分钟结束
7. 对局结束后房主可「再来一局」，所有人也可「离开房间」
8. 断线后 30 秒内会自动恢复原房间与玩家身份

## 网络架构与延迟处理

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

- 客户端输入不包含权威坐标/伤害/分数；服务器根据 socket + session token 确定玩家身份
- **本地移动预测按 `lastProcessedSeq` 回放未确认输入**，不再把预测位置缓慢拉回旧快照，避免高延迟下的橡皮筋
- **开火即时反馈**：本地按下攻击先画枪口特效，服务器事件随后确认伤害；同一发的延迟事件不会重复播放
- **远程实体航位推算**：在两个快照之间最多外推 80ms，再以较短时间常数逼近，减少“看到的是 80ms 前”的感觉
- **输入 60Hz**：瞄准/移动意图每 16.7ms 上行一次；攻击、格挡、换弹、切枪等离散输入变化立即发送
- **30Hz 快照**：比旧的 20Hz 少约 25ms 的平均快照等待
- 模拟步长上限与每帧补步上限用于避免长卡顿后的“死亡螺旋”
- 心跳每 10 秒一次，30 秒无上行流量断开；服务端同时据 pong 估算 RTT

## 常用脚本

### 根目录

| 命令                   | 说明                                    |
| ---------------------- | --------------------------------------- |
| `bun run dev`          | 启动 Vite 开发服务器（默认 8080）       |
| `bun run server:dev`   | 启动 Rust 服务器（默认 3000）           |
| `bun run server:build` | 构建 release 二进制                     |
| `bun run server:check` | `cargo clippy -D warnings`              |
| `bun run server:test`  | Rust 单元测试                           |
| `bun run build`        | 前端类型检查并构建到 `dist/`            |
| `bun run typecheck`    | 前端 + 共享代码类型检查                 |
| `bun run test`         | 运行 `shared/sim` 单元测试              |
| `bun run smoke`        | 运行 WebSocket 冒烟测试（需先启动后端） |
| `bun run format`       | Prettier 格式化                         |
| `bun run format:check` | Prettier 检查                           |

### 后端

```bash
cargo fmt --manifest-path backend/Cargo.toml
cargo clippy --manifest-path backend/Cargo.toml --locked -- -D warnings
cargo test --manifest-path backend/Cargo.toml --locked
cargo run --manifest-path backend/Cargo.toml
```

### 冒烟测试

```bash
# 终端 A
bun run server:dev

# 终端 B
bun run smoke
# 或指定地址
WS_URL=ws://localhost:3000/ws bun run smoke
```

测试覆盖：创建房间 → 第二名玩家加入 → 房主开局 → AI 补位 → 输入/移动 → 子弹生成 → 重开 → 断线重连 → 离开。

## 已知限制

- 快照使用 JSON 全量广播；玩家人数/子弹数很大时可进一步改为二进制或增量协议
- WebSocket 基于 TCP；HTTP/3/UDP 只覆盖 HTTP 静态资源，不覆盖游戏 WebSocket
- 对局内暂无聊天输入框，聊天位于等待房间
- 狙击枪每局 3 发且不能换弹，复活后恢复
- AI 为规则式 AI，不包含寻路/掩体系统
- 断线宽限期内角色会冻结且不可被伤害；宽限期后移除

## License

MIT
