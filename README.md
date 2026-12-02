# Ball Fighting

[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PixiJS](https://img.shields.io/badge/PixiJS-8-FF6F61)](https://pixijs.com/)
[![Bun](https://img.shields.io/badge/Bun-1.4-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

一个俯视角多人格斗游戏。前端基于 PixiJS 渲染，后端使用 Bun 原生的 `Bun.serve` + WebSocket，前后端共享部分战斗与物理逻辑。

## 功能特性

- 单人对战 CPU：1 名人类玩家 + 5 名规则式 AI 对手
- 5 种武器：轻拳、重拳、手枪、机枪、狙击枪
- 血包、子弹、碰撞、伤害、死亡与回合胜负判定
- AI 决策：状态机、目标选择、武器策略、子弹躲避、血包行为
- 多人房间：创建/加入/房间列表/密码校验/人数上限/房主开始
- 房间开局时自动用 AI 补足人数
- 服务器 60 FPS 逻辑循环，20 Hz 状态广播
- 远程玩家插值平滑、血条与名称显示
- 原生 WebSocket 通信，JSON 事件协议
- 声音、暂停、设置与加载界面

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端渲染 | PixiJS 8、@pixi/ui、@pixi/sound、Spine |
| 前端动画 | Motion |
| 构建工具 | Vite 8、AssetPack |
| 语言 | TypeScript 7 |
| 后端 | Bun 1.4、`Bun.serve`、原生 WebSocket |
| 包管理与运行时 | Bun |
| 代码格式 | Prettier |

## 项目结构

```text
.
├── src/                         # 前端源码
│   ├── app/
│   │   ├── screens/
│   │   │   ├── main/            # 主菜单
│   │   │   ├── fighting/        # 单人对战、AI、武器、战斗系统
│   │   │   ├── lobby/           # 多人房间大厅
│   │   │   └── ...
│   │   ├── popups/              # 暂停、设置弹窗
│   │   └── getEngine.ts
│   └── engine/                  # PixiJS 应用封装（音频、导航、缩放）
├── shared/                      # 前后端共享逻辑
│   ├── ai/                      # AI 决策
│   ├── game/                    # 子弹、战斗、血包
│   ├── physics/                 # 碰撞与物理
│   └── rendering/               # 动画与渲染配置
├── backend/                     # 多人游戏服务器
│   └── src/
│       ├── server.ts            # Bun.serve 入口
│       ├── network/             # Bun 原生 WebSocket 适配层
│       ├── managers/            # 房间管理与事件处理
│       └── rooms/               # 房间逻辑、游戏循环、状态广播
├── scripts/                     # AssetPack 的 Vite 插件
├── raw-assets/                  # 原始美术与音频资源
└── public/                      # 静态资源
```

## 环境要求

- Bun >= 1.4.5
- 现代浏览器（支持原生 WebSocket、WebGL/WebGPU）

## 快速开始

```bash
# 1. 安装前端依赖
bun install

# 2. 安装后端依赖
cd backend
bun install
cd ..

# 3. 终端 A：启动后端
cd backend
bun run dev
# 服务器：http://localhost:3000
# WebSocket：ws://localhost:3000/ws

# 4. 终端 B：启动前端
bun run dev
# 打开 http://localhost:8080
```

Vite 开发服务器默认监听 `8080` 并自动打开浏览器。

## 操作说明

### 玩家 1

| 按键 | 功能 |
| --- | --- |
| `W` / `A` / `S` / `D` | 上 / 左 / 下 / 右移动 |
| `J` | 攻击 |
| `Space` | 格挡 |
| `H` | 切换到轻拳 |
| `U` | 切换到重拳 |
| `K` | 切换到手枪 |
| `L` | 切换到机枪 |
| `I` | 切换到狙击枪 |

### 玩家 2（本地双人时）

| 按键 | 功能 |
| --- | --- |
| `5` / `1` / `2` / `3` | 上 / 左 / 下 / 右移动 |
| `0` | 攻击 |
| `.` | 格挡 |
| `7` | 切换到轻拳 |
| `8` | 切换到重拳 |
| `9` | 切换到手枪 |
| `4` | 切换到机枪 |
| `6` | 切换到狙击枪 |

## 多人联机

- WebSocket 地址：`ws://localhost:3000/ws`
- 通信格式：`{ "event": string, "data"?: unknown }`
- 客户端上行事件：`room:create`、`room:join`、`room:leave`、`room:list`、`game:start`、`game:restart`、`player:input`、`player:action`、`chat:message`
- 服务端下行事件：`session`、`room:created`、`room:joined`、`room:error`、`room:player_joined`、`room:player_left`、`room:list`、`room:closed`、`game:starting`、`game:started`、`game:state_update`、`game:over` 等
- 房间广播使用 Bun 的 topic：服务端对每个房间执行 `ws.subscribe(roomId)`，通过 `server.publish(roomId, payload, false)` 推送
- 服务器只接受白名单内的客户端事件，并在握手阶段校验 `Origin`

多人测试流程：

1. 打开 `http://localhost:8080`
2. 点击主菜单的“多人对战”
3. 创建房间或从房间列表加入
4. 房主点击开始游戏，空位由 AI 补齐

更多说明见：

- [多人联机总览](MULTIPLAYER_SUMMARY.md)
- [多人联机进度](MULTIPLAYER_PROGRESS.md)
- [多人联机测试](MULTIPLAYER_TEST.md)
- [自定义输入更新](CUSTOM_INPUT_UPDATE.md)

## 常用脚本

### 根目录

| 命令 | 说明 |
| --- | --- |
| `bun run dev` | 启动 Vite 开发服务器 |
| `bun run build` | 类型检查并构建到 `dist/` |
| `bun run typecheck` | 仅执行 TypeScript 类型检查 |
| `bun run format` | 使用 Prettier 格式化 |
| `bun run format:check` | 检查格式 |

### `backend/`

| 命令 | 说明 |
| --- | --- |
| `bun run dev` | 监听文件变化并启动服务器 |
| `bun run start` | 直接启动服务器 |
| `bun run typecheck` | TypeScript 类型检查 |
| `bun run build` | 类型检查（Bun 直接运行 TS，无需产物） |

## 构建

```bash
bun run build
```

构建产物输出到 `dist/`。后端由 Bun 直接运行 TypeScript，无需单独的编译产物。

## 已知限制

- 网络模式采用“客户端输入 + 服务器广播”，不是严格服务器权威，反作弊能力有限
- 断线重连会建立新连接，当前不会自动恢复原房间会话
- 聊天网络事件与服务端广播已存在（`chat:message`），但客户端事件名尚未统一，完整聊天界面未实现
- 多人战斗逻辑仍是简化版本，完整的武器与子弹同步仍在完善中
- 部署到公网时需修改 `backend/src/server.ts` 中的 `Origin` 白名单，并建议通过反向代理启用 `wss`
