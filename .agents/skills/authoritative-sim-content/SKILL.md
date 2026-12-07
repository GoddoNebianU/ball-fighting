---
name: authoritative-sim-content
description: 给服务器权威的游戏添加随机地图、障碍物、拾取物等共享内容：服务端生成并广播，客户端只消费；碰撞、预测、AI、渲染与测试同步修改。触发词：随机地图、生成障碍物、地图道具多一点、加掩体、health pack、server authoritative、client prediction、netcode content。
---

# 服务器权威的共享内容

适用于：多人游戏要新增“每局随机地图 / 障碍物 / 道具 / 可碰撞场景物”，且服务器跑物理、客户端做预测。

## 核心原则

1. **随机内容只生成一次，归服务器所有。** 客户端绝不自己跑一套随机算法；跨语言（Rust/TS）复刻 RNG 迟早漂移。
2. **一份数据，多处消费。** 服务端生成 `GameMap { obstacles[] }`，广播给客户端；客户端用同一份矩形做渲染、预测和瞄准线截断。
3. **常量必须双端镜像。** `shared/sim/config.ts` 与 `backend/src/sim/config.rs` 的地图尺寸、物品上限、半径、刷新间隔要逐项对齐，最好在 review 时并排 diff。
4. **碰撞算法双端一致。** 服务器与预测共用同一套规则（分轴回退/滑动、圆-矩形判定），否则玩家会看到“客户端穿墙、服务器拉回”。

## 落地步骤

### 1. 定义共享类型

```ts
// shared/sim/types.ts
export interface Obstacle {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface GameMap {
  width: number;
  height: number;
  obstacles: Obstacle[];
}
```

Rust 侧同名同字段，`serde(rename_all = "camelCase")`；坐标统一用**矩形中心**，避免前后端各按左上角解释。

### 2. 生成时机与传输

- 在倒计时开始时生成（不是每帧、不是客户端进房间时），这样倒计时界面就能渲染地图。
- 把 map 放进 `game:starting`、`game:started`、`room:resumed` 三种 payload：
  - 新开局走 starting/started；
  - 断线重连只有 resumed 能拿到地图。
- 客户端 `NetworkClient` 缓存 `map`；进入对局时先 `applyMap(cachedMap)`，再处理第一份 snapshot。不要假设游戏界面能收到 `game:started` 事件（动态加载可能晚于事件）。
- 换房间时清空缓存；同一房间重开时用新 payload 覆盖，避免渲染上一局的地图。

### 3. 服务端生成规则

- 拒绝采样：避开出生点、中心区域、已有障碍（留 gap）、地图边界 margin。
- 每局重新生成；`World::new` 默认空地图，只有房间 `reset_for_match` 才生成。这样旧单测/固定场景测试不会随机失败。
- 尺寸/数量从配置读，别把 16、135 之类魔法数散落在生成器和客户端。

### 4. 碰撞

- 玩家：轴分离移动，撞墙的轴回退、另一轴继续 → 自然贴墙滑行。服务器与客户端预测调用同一逻辑。
- 预测器要持有障碍列表，并在**重放历史输入**时也使用它；地图晚到时，下一次 snapshot 校正即可。
- 子弹：线段 vs 外扩矩形的 slab 检测，取最近 `t`；与玩家命中比较时注意 `INFINITY <= INFINITY` 为真，必须 `obstacle_t.is_finite() && obstacle_t <= player_t`。
- 近战也做视线判断，否则会出现“隔墙拳”。
- 击退/推挤位移同样要过碰撞，不要只在输入移动时处理。

### 5. 道具

- 生成点做拒绝采样：不在墙内、不在玩家脚下、不与其他道具重叠。
- 开局给一批初始道具（例如 4 个），再按间隔补充到上限；否则新地图前期空荡。
- 同步更新 README 与配置，避免文档还写旧数量/旧地图尺寸。

### 6. AI

- 直线朝目标走会被墙卡死。先做“前向射线是否畅通”，不通就依次尝试 ±角度转向（0、±0.65、±1.3、±1.95 rad）。
- 攻击前做目标视线判断；否则 AI 会对着墙打空。
- 拾取/撤退/侧移都走同一套转向 helper。

### 7. 渲染与瞄准

- 障碍单独一层（地表之上、实体之下），随机地图用 `setObstacles()` 重绘，不要每帧重建。
- 瞄准辅助线用射线与矩形求最近距离，在墙前截断；否则辅助线会穿墙误导玩家。
- 子弹撞墙发 `impact` 事件做火花，比凭空消失更有反馈。

## 测试清单

- Rust：无地图的固定 fixture 保持确定性；另加“墙挡子弹”“墙挡玩家/滑行”“生成物避开出生点、互不重叠”“开局道具不在墙内”。
- 共享层：`stepMovement` 撞墙停止、斜向滑行；`rayRectDistance` 命中/未命中。
- Protocol/流程：create → start → 收到 map → 移动/开火；断线重连走 `room:resumed` 也能拿到地图。
- E2E：真浏览器进对局截图，确认掩体、道具数量、辅助线截断、相机跟随。

## 常见坑

- **RNG 从未真正随机**：检查种子初始化是否真的写回共享状态；CAS 失败后可能永久返回 0。生成器上线前用连续两次采样断言不相等。
- 客户端在游戏界面创建前错过 map 事件：从 `NetworkClient.map` 读缓存。
- 重开一局仍显示旧地图：换房间清缓存，重开用新 payload。
- 预测器不知道新地图：`setObstacles` 未接入 `stepMovement` 的 options。
- 子弹穿透薄墙：必须用扫掠检测，不要只测终点。
- 新地图把出生点埋了：生成后加断言/测试，出生圆与矩形保持 clearance。
- 只改服务器漏了客户端渲染：玩家会“撞空气墙”；两边都跑一次可视验证。
