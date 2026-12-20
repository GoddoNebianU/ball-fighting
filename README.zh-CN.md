# 球球乱斗 · Ball Fighting

[English](README.md)

[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PixiJS](https://img.shields.io/badge/PixiJS-8-FF6F61)](https://pixijs.com/)
[![Rust](https://img.shields.io/badge/Rust-1.93+-000000?logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Bun](https://img.shields.io/badge/Bun-1.4-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

一个服务器权威的俯视角多人竞技场。打开网页即进入联机大厅，与真人或服务器 AI 同场对战。

- 60Hz 权威模拟、30Hz 二进制快照、60Hz 输入
- 客户端本地预测 + 按服务器确认序号回放，高延迟下不橡皮筋
- 米白、深蓝和青绿色界面，四款可选角色，程序绘制的双季岛屿
- 合成音效、命中标记、击杀提示、屏幕震动、出生保护
- 手机 / 平板双摇杆触屏操作，含对局内聊天
- 英文 / 简体中文界面切换，立即生效并保存在本机
- 邀请链接一键分享；房主可开关「AI 顶替」，允许玩家中途加入对局

![大厅与房间操作](screenshots/lobby.png)

![对局中的竞技场与记分板](screenshots/gameplay.png)

![手机上的双摇杆触屏操作](screenshots/mobile.png)

## 玩法

房主创建房间时选择地图和模式。每局基础时长 3 分钟。

- **混战**。先到 15 杀或时间结束时击杀最多的玩家获胜。
- **团队战**。红蓝两队累计击杀，先到 15 杀或时间结束时领先的一队获胜。队友间无伤害。混战和团队战中，死亡后 3 秒满血复活，复活保护持续 1.5 秒，攻击会解除保护。
- **爆破**。单回合，每人一条命。红队到 A 点停止攻击，按住 E 安装炸弹 3 秒。蓝队在 35 秒内按住 E 拆弹 5 秒。红队全灭蓝队或引爆炸弹即可取胜。安装前，蓝队消灭红队或守到超时即可获胜。阵亡后可观战。

| 武器   | 伤害 | 射速 / 冷却 | 弹药 | 特点                          |
| ------ | ---: | ----------: | ---: | ----------------------------- |
| 轻拳   |   15 |        0.7s |    ∞ | 近战，击退 190                |
| 重拳   |   28 |        1.6s |    ∞ | 近战，击退 340                |
| 手枪   |   15 |       0.52s |   12 | 1.3s 换弹，中距离主力         |
| 机枪   |    3 |      0.095s |   30 | 2s 换弹，持续压制             |
| 狙击枪 |   50 |        4.2s |    3 | 4.2s 换弹，超远射程           |
| 武士刀 |   42 |       1.05s |    ∞ | 前方扇形斩击                  |
| 榴弹炮 |   55 |        1.8s |    2 | 3.2s 换弹，范围伤害随距离衰减 |

夏日岛与冬雪岛均为 3840×2400，海岸、山地、房屋、树木和道路布局固定。小地图标出车辆、盟友、爆破点和唯一的交易点（黄色菱形）。上下车按 E，驾驶速度为步行的 1.8 倍。

近战和远程野怪会巡逻并主动攻击，死亡掉落 10 金币，靠近即可拾取。击杀对手获得其全部未消费金币。在岛中央按 F，每次消耗 10 金币提升 20% 武器伤害，最高三级。新一局会重置装备和金币。

创建房间时可选择 AI 难度（简单 / 普通 / 困难）。AI 会按视线和记忆选择目标、换用合适的武器、绕墙寻路、利用掩体、预判弹道并闪避子弹；难度只调整反应、瞄准误差和感知范围，不修改伤害或移速。

房间默认开启「AI 顶替」：对局进行中进入房间的玩家会顶替一名 AI（优先存活且击杀最少的那名），继承它的位置、血量与战绩。房间列表提供「顶替 AI」入口。快速匹配优先加入等待中的公开房间，其次顶替公开对局的 AI。房主可在等待、对局或结算时打开「房间设置」，调整 AI 难度、顶替开关和队伍。团队及爆破模式支持为真人和 AI 分队，实战中红蓝双方需各留至少一人。等待房间的「邀请好友」会生成 `?room=<房间号>` 链接，对方打开后自动加入同一房间；密码房会先提示输入密码。

## 操作

| 按键            | 功能                                      |
| --------------- | ----------------------------------------- |
| `W` `A` `S` `D` | 移动                                      |
| 鼠标            | 瞄准                                      |
| 鼠标左键 / `J`  | 攻击（按住持续开火）                      |
| `Space`         | 格挡                                      |
| `1`–`7`         | 切换武器                                  |
| E               | 上下车，长按安装或拆弹                    |
| F               | 交易点升级                                |
| M               | 切换小地图                                |
| Tab             | 按住查看排行榜                            |
| `R`             | 换弹                                      |
| `Enter` / `T`   | 对局内聊天                                |
| `Esc`           | 对局菜单（继续 / 操作说明 / 设置 / 离开） |

大厅内点击昵称行修改昵称；底部输入框发送房间聊天。设置面板可调音效音量并保存在本机。

### 触屏

| 操作             | 功能                                       |
| ---------------- | ------------------------------------------ |
| 左摇杆           | 移动（模拟量）                             |
| 右摇杆           | 瞄准，推离中心后自动开火                   |
| 「格挡」「换弹」 | 按住生效                                   |
| 「切枪」         | 展开武器选择，选中后收起                   |
| 右上角菜单       | 排行榜、小地图、聊天、设置、全屏和房主管理 |

## 视觉

浏览器首选语言为中文时默认使用简体中文，其他情况使用英文。手动选择的语言优先，并在本机保存。大厅提供昵称、皮肤和匹配入口。选房页显示地图和模式，设置中可更改音量与语言。对局中按需展开排行榜，靠近交互点才显示对应操作。详见 [视觉说明](DESIGN.md)。

## 快速开始

```bash
bun install

# 终端 A：Rust 权威服务器（默认 3000）
bun run server:dev

# 终端 B：Vite 前端（默认 8080）
bun run dev
```

打开 `http://localhost:8080`，点击「直接开打」即可加入或创建房间。空位在开局时由服务器 AI 自动补足。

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
│       ├── snapshot_codec.rs # game:snapshot 二进制编码
│       ├── rng.rs
│       └── sim/             # 权威模拟：移动、武器、碰撞、寻路、AI、血包
├── shared/
│   ├── sim/                 # 客户端预测使用的常量、移动、武器、类型
│   └── net/
│       ├── protocol.ts      # WebSocket 事件与 payload 类型
│       └── snapshotCodec.ts # 二进制快照解码器，与服务端编码器共用测试样例
├── src/
│   ├── app/
│   │   ├── audio/           # WebAudio 合成音效
│   │   ├── multiplayer/     # WebSocket 客户端、重连、聊天历史
│   │   ├── screens/lobby/   # 大厅、房间列表、等待房间
│   │   ├── screens/fighting/network/  # 快照渲染、HUD、输入、预测
│   │   └── ui/              # 统一设计令牌、DOM 弹窗、语言开关
│   ├── engine/              # PixiJS 应用、导航、缩放
│   └── main.ts
├── deploy/                  # Caddy / systemd 生产配置
├── scripts/smoke-multiplayer.ts
├── DESIGN.md                # 视觉方向、色板、动效与验收项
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
  |  game:events（一次性特效）        |
  | <-------------------------------- |
```

- 客户端只发送输入意图，坐标、伤害、弹药、得分全部由服务器计算。
- 收到快照后从服务器位置开始，按 `lastProcessedSeq` 回放尚未确认的输入；输入按发送序号逐帧推进，不再每渲染帧重复回放。小误差在后续帧平滑收敛，大偏差才立即对齐。
- 页面刷新后从快照的确认序号继续发送，避免重连后输入全被当作过期丢弃。
- 远程玩家延迟约 100ms，在带服务器时间戳的快照缓冲之间线性插值；断档最多外推 250ms 后停住，延迟到达的批次通过平滑加速播放头追上。
- 快照在 WebTransport 和 WebSocket 回退路径上都使用紧凑二进制帧（6 名玩家约 1.1KB，替代约 4.3KB 的 JSON）。HUD 计时器会显示当前链路是 UDP 还是 WS，回退原因输出到控制台。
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

冒烟测试覆盖：创建房间 → 第二人加入 → 房主开局 → AI 补位 → 输入/移动 → 子弹生成 → 进行中禁止重开 → 房间设置权限/开关 → 中途加入顶替 AI → 关闭顶替后拒绝加入 → 断线重连 → 离开。

## 部署

生产部署只使用两个端口号。

| 入口      | 用途                                                                  |
| --------- | --------------------------------------------------------------------- |
| TCP 43223 | Cloudflare Tunnel 回源到 Caddy，提供前端页面和管理 API 代理           |
| TCP 43224 | Rust 直接处理 HTTPS、WSS 和健康检查，管理 API 代理通过本机 HTTPS 回源 |
| UDP 43224 | 浏览器通过后端域名直连 Rust WebTransport                              |

后端域名使用 DNS Only。安全组需同时允许 TCP 和 UDP 43224。部署脚本先安装 DNS-01 证书，再移除 Caddy 的旧后端监听并重启 Rust。续期后通过 SIGHUP 热加载证书。

```bash
bun install --frozen-lockfile
bun run build            # 构建时注入 VITE_SERVER_URL；未设置则使用同源地址
bun run server:build
```

运行时环境变量由部署环境提供，不写死在文档里：

- `PORT` 为后端 TCP 和默认 UDP 端口。生产环境同时配置 `TLS_CERT` 和 `TLS_KEY`，本地两者都不设时使用 HTTP/WS。
- `ALLOWED_ORIGINS`：逗号分隔的前端 origin，必须与实际访问地址一致，否则 WebSocket 升级返回 403
- `ADMIN_PASSWORD`：设置后开启 `/admin` 管理后台；未设置时后台登录返回 503，游戏本身不受影响
- `GEOIP_ENDPOINT`：IP 归属地批量查询地址，默认使用 ip-api.com；自建服务需接收 JSON 字符串数组，返回带 `status`、`query`、`country`、`regionName`、`city`、`isp` 的数组
- `GEOIP_DISABLED=1`：只关闭归属地查询，后台仍显示在线列表

部署时把 `dist/` 和 release 二进制上传到目标主机，配置 systemd / Caddy 之类的常驻与反代即可。仓库里的 `deploy/` 与 `.github/workflows/deploy.yml` 是参考实现，其中的域名、目录和端口都应按自己的环境替换。

### 管理后台

设置 `ADMIN_PASSWORD` 后打开 `https://<前端域名>/admin/`（`/admin` 会 308 到带斜杠的地址）。后台页面随前端一起构建，发布在 `dist/admin/`；只有 `/admin/api/*` 由边缘反代到 Rust 服务。Rust 服务没有任何静态文件路由，直连后端端口（含 IP）只能拿到 JSON API 与 WebSocket，不会返回 HTML。输入密码即可看到实时在线情况：

- 会话是 12 小时 HttpOnly Cookie；同一 IP 连续输错 10 次锁定 5 分钟。
- 页面每 2 秒接收一次在线快照：连接数、独立 IP、房间数、运行时长，以及每条连接的 IP、归属地、运营商、玩家名、房间、在线时长与 RTT。
- 客户端 IP 优先取反代写入的 `X-Forwarded-For`；只有本机或内网反代对端才被信任，公网直连时忽略伪造的转发头。
- 归属地只查公网地址，内存缓存 6 小时，查询失败显示“未知”，不影响在线统计。IP 会发送到所配置的 `GEOIP_ENDPOINT`；默认接口走明文 HTTP，在意的话指向自建的 HTTPS 服务，或者设置 `GEOIP_DISABLED=1` 完全关闭外发。

开发时启动后台（两个终端）：

```bash
ADMIN_PASSWORD=dev bun run server:dev   # 终端 A：API 与 WebSocket
bun run dev                             # 终端 B：页面，/admin/api 代理到 3000
# 打开 http://localhost:8080/admin/
```

### 自动部署

`.github/workflows/deploy.yml` 监听 CI 完成事件，只有 push 到 `master` 且 CI 全部通过时才部署：

- 与上一次成功部署比较，只用文档改动的提交会跳过；
- 已被更新的绿色提交取代的过期运行会跳过；
- 构建、上传、重启与健康检查全部通过才算部署成功。

需要的仓库 Secrets：`VPS_HOST`、`VPS_USER`、`VPS_SSH_KEY`、`VPS_KNOWN_HOSTS`、`CLOUDFLARE_API_TOKEN`、`PUBLIC_FRONTEND`、`PUBLIC_BACKEND`、`PUBLIC_ZONE`、`ORIGIN_IP`，以及可选的 `ADMIN_PASSWORD`（留空则不开启后台）。具体值只存在于仓库设置中；`deploy/render-config.sh` 会在构建时把它们渲染到忽略提交的 `deploy/generated/`。

## 对局网络

房间、聊天、开局、结算和重连仍走 WebSocket/TCP。支持 WebTransport 的浏览器在对局中用 QUIC 数据报传输入和紧凑二进制快照。新快照组装完成后丢弃未收齐的旧帧。战斗事件通过独立的 QUIC 有序可靠流传输，实现 UDP 上的可靠送达。链路异常时，服务器通过 WebSocket 补发未确认事件，并以二进制快照继续走 TCP。

- Rust 默认监听与 TCP 相同端口号的 UDP 端口（本地为 3000）。可用 `UDP_PORT` 指定其他端口，设为 `0` 则只启用 TCP。
- 前端需使用 HTTPS 或 localhost。浏览器默认直连 WebSocket 主机的 UDP 端口。域名经过代理时，可在前端构建时设置 `VITE_UDP_HOST` 指向能直达后端的主机名。启用 UDP 需放行对应端口并保持内外端口号一致，HTTP 反代不会转发这些数据报。
- 每局开场、中途加入或重连时，服务端通过 WebSocket 下发一次性票据和证书指纹，短期证书每周自动轮换。浏览器不支持或 UDP 被拦截时仍可用 WebSocket 游玩。

## 已知限制

- 快照仍是全量状态广播（紧凑二进制，6 名玩家 30Hz 约 1.1KB）；人数或子弹规模很大时仍应改用增量编码。
- AI 仍是规则式策略，不学习玩家习惯；难度是固定档位，不做动态匹配。
- 玩家之间没有实体碰撞，允许重叠（子弹只命中最近的目标）。
- 断线宽限期内角色冻结且不可被伤害。

## License

MIT
