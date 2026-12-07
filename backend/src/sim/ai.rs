use super::config::ARENA;
use super::geometry::{angle_difference, distance, distance_sq, normalize_angle};
use super::types::MoveInput;
use super::weapons::{get_weapon, WeaponKind};
use super::world::World;
use crate::rng;

const HEALTH_PACK_SEEK_RATIO: f64 = 0.55;
const HEALTH_PACK_SEEK_RANGE: f64 = 520.0;
const DODGE_RANGE: f64 = 280.0;
const DODGE_WIDTH: f64 = 48.0;
/// AI 的有效视野半径：与移动端加宽后的相机可视范围相匹配，
/// 避免 AI 隔着屏幕外开火。
const AI_SIGHT_RANGE: f64 = 400.0;
const REACTION_MIN_MS: f64 = 120.0;
const REACTION_MAX_MS: f64 = 260.0;
const STRAFE_MIN_MS: f64 = 550.0;
const STRAFE_MAX_MS: f64 = 1100.0;
const WEAPON_SWITCH_MIN_MS: f64 = 1600.0;
const WEAPON_SWITCH_MAX_MS: f64 = 2800.0;
const STEER_DISTANCE: f64 = 130.0;

#[derive(Clone, Debug)]
struct TargetInfo {
    id: String,
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
}

#[derive(Clone, Copy, Debug)]
struct PackInfo {
    x: f64,
    y: f64,
}

fn clear_action_input(input: &mut MoveInput) {
    input.move_x = 0.0;
    input.move_y = 0.0;
    input.attack = false;
    input.block = false;
    input.reload = false;
}

fn set_move(input: &mut MoveInput, dx: f64, dy: f64) {
    let length = (dx * dx + dy * dy).sqrt();
    if length < 1.0 {
        input.move_x = 0.0;
        input.move_y = 0.0;
        return;
    }
    let nx = dx / length;
    let ny = dy / length;
    input.move_x = if nx > 0.35 {
        1.0
    } else if nx < -0.35 {
        -1.0
    } else {
        0.0
    };
    input.move_y = if ny > 0.35 {
        1.0
    } else if ny < -0.35 {
        -1.0
    } else {
        0.0
    };
}

fn choose_weapon(ammo: &[f64], target_distance: f64) -> i32 {
    let has_ammo = |index: usize| ammo.get(index).copied().unwrap_or(0.0) > 0.0;

    if target_distance < 103.0 {
        return if target_distance < 82.0 { 1 } else { 0 };
    }
    if target_distance < 360.0 {
        if target_distance > 240.0 && has_ammo(3) {
            return 3;
        }
        return 2;
    }
    if has_ammo(4) {
        return 4;
    }
    2
}

impl World {
    /// 直线路径被墙挡住时，尝试左右偏转；简单但足够避免 AI 卡墙。
    fn steer_around_obstacles(&self, x: f64, y: f64, dx: f64, dy: f64) -> (f64, f64) {
        let length = (dx * dx + dy * dy).sqrt();
        if length < 1.0 {
            return (0.0, 0.0);
        }
        let nx = dx / length;
        let ny = dy / length;
        for angle in [0.0_f64, 0.65, -0.65, 1.3, -1.3, 1.95, -1.95] {
            let cos = angle.cos();
            let sin = angle.sin();
            let rx = nx * cos - ny * sin;
            let ry = nx * sin + ny * cos;
            if self.path_clear(
                x,
                y,
                x + rx * STEER_DISTANCE,
                y + ry * STEER_DISTANCE,
                ARENA.player_radius + 6.0,
            ) {
                return (rx, ry);
            }
        }
        (nx, ny)
    }

    fn steer_move(&self, x: f64, y: f64, input: &mut MoveInput, dx: f64, dy: f64) {
        let (sx, sy) = self.steer_around_obstacles(x, y, dx, dy);
        set_move(input, sx, sy);
    }

    fn find_nearest_target(&self, ai_index: usize) -> Option<TargetInfo> {
        let ai = &self.players[ai_index];
        let mut best: Option<TargetInfo> = None;
        let mut best_distance = f64::INFINITY;
        for (index, player) in self.players.iter().enumerate() {
            if index == ai_index || player.is_dead || !player.connected {
                continue;
            }
            let d = distance_sq(ai.x, ai.y, player.x, player.y);
            if d < best_distance {
                best_distance = d;
                best = Some(TargetInfo {
                    id: player.id.clone(),
                    x: player.x,
                    y: player.y,
                    vx: player.vx,
                    vy: player.vy,
                });
            }
        }
        best
    }

    fn find_nearest_pack(&self, ai_index: usize) -> Option<PackInfo> {
        let ai = &self.players[ai_index];
        let mut best: Option<PackInfo> = None;
        let mut best_distance = f64::INFINITY;
        for pack in &self.packs {
            let d = distance_sq(ai.x, ai.y, pack.x, pack.y);
            if d > HEALTH_PACK_SEEK_RANGE * HEALTH_PACK_SEEK_RANGE {
                continue;
            }
            if d < best_distance {
                best_distance = d;
                best = Some(PackInfo {
                    x: pack.x,
                    y: pack.y,
                });
            }
        }
        best
    }

    fn find_dodge_direction(&self, ai_index: usize) -> Option<(f64, f64)> {
        let ai = &self.players[ai_index];
        let mut best: Option<(f64, f64, f64)> = None;
        let mut best_time = f64::INFINITY;

        for bullet in &self.bullets {
            if bullet.owner_id == ai.id {
                continue;
            }
            let speed = (bullet.vx * bullet.vx + bullet.vy * bullet.vy).sqrt();
            if speed < 1.0 {
                continue;
            }
            let dir_x = bullet.vx / speed;
            let dir_y = bullet.vy / speed;
            let rel_x = ai.x - bullet.x;
            let rel_y = ai.y - bullet.y;
            let along = rel_x * dir_x + rel_y * dir_y;
            if !(0.0..=DODGE_RANGE).contains(&along) {
                continue;
            }
            let perpendicular = (rel_x * dir_y - rel_y * dir_x).abs();
            if perpendicular > ARENA.player_radius + DODGE_WIDTH {
                continue;
            }
            let time = along / speed;
            if time < best_time {
                best_time = time;
                best = Some((dir_x, dir_y, rel_x * dir_y - rel_y * dir_x));
            }
        }

        best.map(|(dir_x, dir_y, cross)| {
            let side = if cross >= 0.0 { 1.0 } else { -1.0 };
            (-dir_y * side, dir_x * side)
        })
    }

    pub fn update_ai(&mut self, delta_seconds: f64) {
        let dt = delta_seconds.clamp(0.0, 0.5);
        let player_count = self.players.len();

        for index in 0..player_count {
            if !self.players[index].is_ai {
                continue;
            }

            if self.players[index].is_dead || !self.players[index].connected {
                clear_action_input(&mut self.players[index].input);
                continue;
            }

            let target = self.find_nearest_target(index);
            let (ai_x, ai_y, health, max_health, ammo, ai_state, mut input) = {
                let ai = &self.players[index];
                (
                    ai.x,
                    ai.y,
                    ai.health,
                    ai.max_health,
                    ai.ammo.clone(),
                    ai.ai.clone(),
                    ai.input,
                )
            };
            clear_action_input(&mut input);

            let Some(target) = target else {
                self.players[index].input = input;
                continue;
            };

            let now = self.server_time;
            let mut ai_state = ai_state;

            if ai_state.target_id.as_deref() != Some(target.id.as_str()) {
                ai_state.target_id = Some(target.id.clone());
                ai_state.reaction_until =
                    now + REACTION_MIN_MS + rng::random() * (REACTION_MAX_MS - REACTION_MIN_MS);
                ai_state.strafe_until =
                    now + STRAFE_MIN_MS + rng::random() * (STRAFE_MAX_MS - STRAFE_MIN_MS);
                ai_state.decision_at = now + 400.0 + rng::random() * 400.0;
            }

            if now >= ai_state.strafe_until {
                ai_state.strafe_dir = if rng::random() < 0.5 { -1 } else { 1 };
                ai_state.strafe_until =
                    now + STRAFE_MIN_MS + rng::random() * (STRAFE_MAX_MS - STRAFE_MIN_MS);
            }

            if now >= ai_state.weapon_switch_at {
                input.weapon_index = choose_weapon(&ammo, distance(ai_x, ai_y, target.x, target.y));
                ai_state.weapon_switch_at = now
                    + WEAPON_SWITCH_MIN_MS
                    + rng::random() * (WEAPON_SWITCH_MAX_MS - WEAPON_SWITCH_MIN_MS);
            }

            let weapon = get_weapon(input.weapon_index);
            let target_distance = distance(ai_x, ai_y, target.x, target.y);
            let dx = target.x - ai_x;
            let dy = target.y - ai_y;

            let mut aim_x = target.x;
            let mut aim_y = target.y;
            if weapon.kind == WeaponKind::Projectile && weapon.projectile_speed > 0.0 {
                let travel = target_distance / weapon.projectile_speed;
                aim_x += target.vx * travel * 0.85;
                aim_y += target.vy * travel * 0.85;
            }

            ai_state.aim_jitter *= (-4.0 * dt).exp();
            if now >= ai_state.decision_at {
                ai_state.aim_jitter = (rng::random() - 0.5) * 0.12;
                ai_state.decision_at = now + 500.0 + rng::random() * 500.0;
            }
            input.aim = normalize_angle((aim_y - ai_y).atan2(aim_x - ai_x) + ai_state.aim_jitter);

            let health_ratio = health / max_health.max(1.0);
            let pack = if health_ratio < HEALTH_PACK_SEEK_RATIO {
                self.find_nearest_pack(index)
            } else {
                None
            };

            if let Some(pack) = pack {
                let pack_distance = distance(ai_x, ai_y, pack.x, pack.y);
                if pack_distance > 30.0 {
                    self.steer_move(ai_x, ai_y, &mut input, pack.x - ai_x, pack.y - ai_y);
                }
            } else if target_distance > weapon.preferred_range + 70.0 {
                self.steer_move(ai_x, ai_y, &mut input, dx, dy);
            } else if target_distance < weapon.preferred_range - 60.0 {
                self.steer_move(ai_x, ai_y, &mut input, -dx, -dy);
            } else {
                let length = (dx * dx + dy * dy).sqrt().max(f64::EPSILON);
                self.steer_move(
                    ai_x,
                    ai_y,
                    &mut input,
                    (-dy / length) * ai_state.strafe_dir as f64,
                    (dx / length) * ai_state.strafe_dir as f64,
                );
            }

            if let Some((dodge_x, dodge_y)) = self.find_dodge_direction(index) {
                set_move(&mut input, dodge_x, dodge_y);
                if rng::random() < 0.35 {
                    input.block = true;
                }
            }

            let current_ammo = ammo
                .get(input.weapon_index as usize)
                .copied()
                .unwrap_or(0.0);
            if current_ammo <= 0.0 && weapon.reload_ms > 0.0 {
                input.reload = true;
            }

            let low_health = health < max_health * 0.35;
            let reloading = self.players[index].reload_end_at > now
                || (current_ammo <= 0.0 && weapon.reload_ms > 0.0);
            if low_health && target_distance < 240.0 && reloading && rng::random() < 0.5 {
                input.block = true;
            }

            let angle_to_target = dy.atan2(dx);
            let aim_error = angle_difference(input.aim, angle_to_target);
            let in_range = target_distance <= weapon.range + ARENA.player_radius
                && target_distance <= AI_SIGHT_RANGE;
            let has_sight = self.path_clear(ai_x, ai_y, target.x, target.y, ARENA.bullet_radius);
            if in_range
                && has_sight
                && aim_error < 0.35
                && now >= ai_state.reaction_until
                && !input.block
                && current_ammo > 0.0
            {
                input.attack = true;
            }

            self.players[index].input = input;
            self.players[index].ai = ai_state;
        }
    }
}
