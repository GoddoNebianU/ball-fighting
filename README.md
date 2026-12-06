# Ball Fighting · 球球乱斗

[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PixiJS](https://img.shields.io/badge/PixiJS-8-FF6F61)](https://pixijs.com/)
[![Bun](https://img.shields.io/badge/Bun-1.4-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

一个俯视角多人竞技场游戏。**默认进入联机大厅**，玩家与服务器端 AI 同场竞技；服务端以固定 60Hz 运行权威模拟，客户端只发送输入意图并渲染服务器快照。

## 功能特性

- **服务器端权威**：位置、瞄准、移动、武器冷却、弹药、换弹、伤害、格挡、血包、击杀与胜负全部由服务器计算，客户端无法伪造坐标/伤害/分数
- **默认联机大厅**：启动后直接进入大厅，可快速开始、创建房间、浏览房间列表、密码加入
- **玩家 + AI**：房间开局时自动用服务器 AI 补足空位，AI 会选目标、选武器、走位、预判瞄准、躲子弹、找血包
- **5 种武器**：轻拳、重拳、手枪、机枪、狙击枪；含近战判定、投射物、弹药与换弹
- **死斗规则**：击杀数先到 15 或 3 分钟结束时结算；死亡 3 秒后复活，击杀/死亡计入计分板
- **完整对局 HUD**：计时、击杀上限、比分板、击杀信息、生命、武器、弹药、换弹条、准星、复活倒计时
- **联机体验**：20Hz 快照、远程实体插值、本地移动/瞄准预测与柔性校正、摄像机、受击/开火/死亡特效
- **房间系统**：创建/加入/离开、房间名、密码、2–10 人、房主开始、房主迁移、等待房间聊天
- **断线重连**：30 秒重连宽限期，使用 session token 恢复同一玩家身份
- **单机模式保留**：大厅返回主菜单后仍可进入原有的 `FIGHT!` 单人对 AI 模式
- **移动端支持（联机对战）**：手机/平板使用双摇杆触屏操作（左移动、右瞄准并自动开火），提供格挡、换弹、武器栏、全屏与菜单按钮；HUD、大厅和主菜单自适应竖屏/横屏

## 技术栈

| 层       | 技术                                     |
| -------- | ---------------------------------------- |
| 前端渲染 | PixiJS 8、@pixi/ui、@pixi/sound          |
| 前端构建 | Vite 8、AssetPack                        |
| 语言     | TypeScript 7                             |
| 后端     | Bun 1.4、`Bun.serve`、原生 WebSocket     |
| 共享逻辑 | `shared/sim` 权威模拟、`shared/net` 协议 |
| 包管理   | Bun                                      |
| 代码格式 | Prettier                                 |

## 项目结构

```text
.
├── shared/
│   ├── sim/                     # 前后端共享、无 DOM/Bun 依赖
│   │   ├── config.ts            # 场地、速度、复活、比赛规则
│   │   ├── weapons.ts           # 武器目录
│   │   ├── types.ts             # 玩家/子弹/血包/快照/事件
│   │   ├── movement.ts          # 服务端移动 + 客户端预测复用
│   │   ├── geometry.ts          # 角度、扫掠碰撞
│   │   ├── world.ts             # 权威 World：移动、战斗、AI、计分
│   │   └── ai.ts                # 服务器 AI 输入生成
│   └── net/protocol.ts          # WebSocket 事件与 payload 类型
├── backend/
│   └── src/
│       ├── server.ts            # Bun.serve、Origin、健康检查、静态托管
│       ├── network/BunSocket.ts # 房间广播、心跳、限流
│       ├── managers/RoomManager.ts
│       └── rooms/GameRoom.ts    # 房间适配器：60Hz 步进 + 20Hz 快照
├── src/
│   ├── app/
│   │   ├── multiplayer/NetworkClient.ts   # 客户端连接/重连/状态
│   │   ├── screens/lobby/                 # 默认联机大厅
│   │   ├── screens/fighting/network/      # 快照渲染、HUD、输入、预测
│   │   └── screens/fighting/              # 单机模式
│   ├── engine/                  # PixiJS 应用封装
│   └── main.ts                  # 启动后进入 LobbyScreen
├── scripts/
│   ├── smoke-multiplayer.ts     # 无头 WebSocket 端到端冒烟测试
│   └── assetpack-vite-plugin.ts
└── public/                      # 静态资源与样式
```

## 环境要求

- Bun >= 1.4.5
- 现代浏览器（WebGL/WebGPU、原生 WebSocket）

## 快速开始

```bash
# 1. 安装前端依赖
bun install

# 2. 安装后端依赖
cd backend
bun install
cd ..

# 3. 终端 A：启动权威服务器
cd backend
bun run dev
# HTTP:      http://localhost:3000
# WebSocket: ws://localhost:3000/ws
# 健康检查:  http://localhost:3000/health

# 4. 终端 B：启动前端
bun run dev
# 默认打开 http://localhost:8080 的联机大厅
# Vite 会把 /ws 与 /health 代理到 3000，浏览器只需访问 8080
```

## 单端口运行（生产 / 公网）

```bash
# 构建前端到 dist/
bun run build

# 后端在同一端口托管前端、WebSocket 与健康检查
cd backend
bun run start
# 打开 http://localhost:3000
```

此时 `/` 返回 `dist/` 的前端，`/ws` 是 WebSocket，`/health` 是健康检查。客户端默认走同源地址，不需要配置 `VITE_SERVER_URL`；挂 Cloudflare Tunnel 或反向代理时也只需要暴露 3000 这一个端口：

```bash
cloudflared tunnel --url http://localhost:3000
```

公网部署仍需把站点 Origin 加入服务器白名单（例如 `https://game.example.com`），否则 WebSocket 升级会被 403：

```bash
cd backend
ALLOWED_ORIGINS=https://game.example.com bun run start
```

只有前后端分离部署（前端与后端不同源）时，才需要显式指定服务器地址：

```bash
VITE_SERVER_URL=http://192.168.1.10:3000 bun run dev
```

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

## 网络架构

```text
客户端                        服务器
  |  input{seq, move, aim, ...}  |
  | ---------------------------> |  60Hz 固定步长 World.step()
  |                              |  武器/子弹/格挡/血包/AI/计分
  |  game:snapshot (20Hz)        |
  | <--------------------------- |
  |  game:events (一次性特效)     |
  | <--------------------------- |
```

- 客户端输入不包含权威坐标/伤害/分数；服务器根据 socket + session token 确定玩家身份
- 客户端对本地移动/瞄准做预测，收到快照后柔性校正；远程玩家/子弹做时间插值
- 快照包含每名玩家的 `lastProcessedSeq`，便于客户端对齐输入
- 房间广播使用 Bun 的 `server.publish(topic, payload, false)`；服务器每 10 秒心跳、30 秒无响应断开
- 模拟步长上限与每帧补步上限用于避免长卡顿后的“死亡螺旋”

## 常用脚本

### 根目录

| 命令                   | 说明                                    |
| ---------------------- | --------------------------------------- |
| `bun run dev`          | 启动 Vite 开发服务器（默认 8080）       |
| `bun run build`        | 类型检查并构建到 `dist/`                |
| `bun run typecheck`    | 前端 + 共享代码类型检查                 |
| `bun run test`         | 运行 `shared/sim` 单元测试              |
| `bun run smoke`        | 运行 WebSocket 冒烟测试（需先启动后端） |
| `bun run format`       | Prettier 格式化                         |
| `bun run format:check` | Prettier 检查                           |

### `backend/`

| 命令                | 说明                     |
| ------------------- | ------------------------ |
| `bun run dev`       | 监听文件变化并启动服务器 |
| `bun run start`     | 直接启动服务器           |
| `bun run typecheck` | 后端类型检查             |

### 单元测试

```bash
bun run test
```

覆盖移动与边界约束、扫掠碰撞几何、输入序号、伤害/格挡/击杀/复活、比分上限、健康包、重开重置与弹药消耗。

### 冒烟测试

```bash
# 终端 A
cd backend && bun run dev

# 终端 B
bun run smoke
# 或指定地址
WS_URL=ws://localhost:3000/ws bun run smoke
```

测试覆盖：创建房间 → 第二名玩家加入 → 房主开局 → AI 补位 → 输入/移动 → 子弹生成 → 重开 → 断线重连 → 离开。

## 已知限制

- 快照使用 JSON 全量广播；玩家人数/子弹数很大时可进一步改为二进制或增量协议
- 对局内暂无聊天输入框，聊天位于等待房间
- 狙击枪每局 3 发且不能换弹，复活后恢复
- AI 为规则式 AI，不包含寻路/掩体系统
- 断线宽限期内角色会冻结且不可被伤害；宽限期后移除
- 公网部署需要自行处理 TLS/`wss`、反向代理与 Origin 白名单

## License

[MIT](LICENSE)
