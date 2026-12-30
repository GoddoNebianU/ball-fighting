# 玩个球

[在线玩](https://bf.lernu.cc) · [备用入口](https://hansolo.best) · [English](README.md)

选一个职业，快速匹配或建房邀请好友。每房 2–10 人，空位可由 AI 补齐。浏览器需支持 WebGL 2。

- 混战或团队战先拿 15 次击杀获胜，3 分钟到时看比分。
- 丧尸生存在 10 分钟内守住基地，清完 20 波。
- 阵亡后有 3 秒换职业，点角色卡或按 `1–8`。

[大厅](screenshots/lobby-zh.jpg) · [手机](screenshots/mobile-zh.jpg) · [对局](screenshots/match-zh.jpg) · [界面规范](DESIGN.md)

## 操作

| 操作       | 键鼠            | 触屏         |
| ---------- | --------------- | ------------ |
| 移动、瞄准 | WASD、鼠标      | 左、右摇杆   |
| 攻击       | 左键或 J        | 推右杆       |
| 格挡、换弹 | 空格、R         | 格挡、换弹   |
| 切换武器   | 1–7             | 切换后选武器 |
| 转动视角   | Q、C 或右键拖动 | 在空处横滑   |
| 交互、商店 | E、F            | 交互键、金币 |
| 战绩、聊天 | Tab、Enter 或 T | 右上角菜单   |
| 菜单       | Esc             | 右上角菜单   |

看到「松手」时，拖动瞄准，松手施放。拖到 × 取消。鼠标右键可取消投掷。

### 驾驶

按住格挡急刹转向，武器独立瞄准。按 E 上下车。详见[载具指南](VEHICLES.zh-CN.md)。

### 交易站与改装

点金币预购一件商品，跟随箭头到店结算。再点取消，阵亡清空预购。攻防模组各装一件，换装保留等级和冷却。购物时对局继续。

## 快速开始

```sh
bun install --frozen-lockfile
bun run server:dev  # A · 3000
bun run dev         # B · 8080
```

打开 [localhost:8080](http://localhost:8080)。触屏自测见 [/scripts/smoke-touch.html](http://localhost:8080/scripts/smoke-touch.html)。

### 修改入口

- 界面由 [LobbyScreen](src/app/screens/lobby) 管理导航，LobbyUI 组装大厅，CharacterPicker 更新预览，WaitingRoom 管理名单与聊天。[通用组件](src/app/ui) 负责对话框和主题。[文案](src/app/messages) 按英文、中文配对。
- [对局](src/app/screens/fighting/network) 中 Battlefield 调度模型，BattleCamera 跟随玩家，aimGuide 计算瞄准，combatFeedback 分发反馈。hudLayout 统一定位 DOM 和 Pixi，matchResult 计算排名。
- [房间消息](shared/net/roomMessages.ts) 经校验后进入 NetworkClient 缓存。RoomSession 保存当前标签页的重连凭据，RoomPresence 报告连接变化。
- [服务端](backend/src) 的 room 管理房间，state 下的 membership、delivery、tasks 分别管理成员、广播和循环。[模拟](backend/src/sim) 决定位置、伤害和经济。[共享规则](shared/sim) 用于预测。

### 常用脚本

```sh
bun run typecheck
bun run format:check
bun test
bun run server:test
bun run server:check
bun run smoke
```

运行 smoke 前先启动服务端。用 `bun run ai:cycle` 评估职业对战，`bun run ai:maps` 生成地图报告。详见 [AI 平衡测试](AI-BALANCE.md) 和 [脚本列表](package.json)。

## 对局网络

服务端每秒模拟 60 次，发送 30 次二进制快照。客户端按 lastProcessedSeq 回放未确认输入。房间和聊天走 WebSocket。对局优先用 WebTransport 传输输入、快照和事件，失败后回退到 WebSocket。客户端与服务端须同步发布。

## 部署

`bun run build` 输出静态目录 dist，`bun run server:build` 构建 Rust 服务。构建时指定 VITE_SERVER_URL，默认同源。[CrazyGames 构建](docs/crazygames/README.md) 输出 dist-cg。

- 前端由 Vercel 提供，Caddy 备用端口为 TCP 43223。域名切回 Tunnel 可回退到备用站点。两个前端域名均需列入 [ALLOWED_ORIGINS](deploy/ball-fighting.env.template)。
- Rust 直连 TCP 和 UDP 43224。PORT 指定监听端口，TLS_CERT 和 TLS_KEY 成对配置。UDP_PORT 默认跟随 PORT，设为 0 可禁用。若域名经过代理，用 VITE_UDP_HOST 指定直连主机。

### 管理后台

设置 ADMIN_PASSWORD 后访问 `/admin/`。静态页面通过 `/admin/api/*` 访问 Rust。会话使用 12 小时 HttpOnly Cookie，同一 IP 连续输错 10 次锁定 5 分钟。只信任来自本机和内网代理的转发头。

公网 IP 默认经 HTTP 发往 ip-api.com，结果缓存 6 小时。设 GEOIP_DISABLED=1 可关闭外部查询，或用 GEOIP_ENDPOINT 换成兼容的 HTTPS 批量接口。

### 自动部署

[部署流程](.github/workflows/deploy.yml) 在 master 推送通过 CI 后运行，跳过纯文档变更和过期版本。后端健康检查通过后发布前端。密钥保存在仓库设置中，由 [脚本](deploy/render-config.sh) 生成本地配置。

`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`, `CLOUDFLARE_API_TOKEN`, `PUBLIC_FRONTEND`, `PUBLIC_BACKEND`, `PUBLIC_ZONE`, `ORIGIN_IP`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`.

## License

MIT

BGM — Exhilarate · Electrodoodle · Kick Shock · Five Armies — Kevin MacLeod · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [音频来源](public/audio/CREDITS.txt) · [模型来源](public/models/CREDITS.txt)
