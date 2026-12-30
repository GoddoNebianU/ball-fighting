# 载具

保留十种有独立操作与战术用途的强力载具，合并仅有数值差别的变种。

## 模型与协议

- 载具类型在 backend/src/sim/types/vehicles.rs。车体和设备参数在 shared/sim/vehicleCatalog.json 和 rigCatalog.json。车位、改装与维修在 world/garage.rs，设备操作与攻击在 world/fleet.rs 和 world/fleet/attack.rs。改动后检查 world/tests/vehicles.rs 和 fleet.rs。

- `VehicleModels.ts` 的 drawVehicle 绘制基础车体，drawRig 绘制设备。检查车头朝向与独立瞄准。
- `shared/sim/vehicles.ts` 的 VEHICLE_KINDS 也是快照线序。调整顺序会改变解码结果，需与 Rust 编码器和字节测试一起更新。

## 输入与预测

- 左摇杆和 WASD 的 `MoveInput.moveX/moveY` 表示期望的世界移动方向。让 `shared/sim/movement.ts` 的 `stepVehicleMotion` 与 Rust 运动逻辑保持一致。
- 将单位方向投影到车体坐标系，按摇杆幅度计算 `throttle = dot(dir, forward) * mag` 和 `steer = dot(dir, right) * mag`。倒车按速度符号翻转转向。检查加减速、转向惯性和障碍碰撞，避免车体横移。
- 本地预测使用 `VehicleSnapshot` 的 `speed`、`turnRate` 和车头方向 `aim`。`PlayerSnapshot.aim` 表示乘员武器瞄准方向。
- 坦克司机用坦克炮，有专属设备的驾驶位按 `operate_rig` 处理，乘客使用个人武器。司机离开且无人接任时清零速度和转向率，确保空车静止。

## 撞击回归检查

- 在 `backend/src/sim/world/ram.rs` 检查 `update_vehicle_rams`。达到最低速度后按车型对敌人和野怪造成伤害，队友与受保护目标免伤。
- 分别测前进和倒车。击退沿实际移动方向，力度和野怪所受伤害随车速增大。重型野怪通过 `MonsterKind::ram_knockback_multiplier` 减少击退。
- 检查 `Monster.push_vx/push_vy` 写入及 `update_monsters` 中的阻尼位移。持续接触时每 tick 顶推车头前的敌人和野怪，伤害冷却期间也要测试。
