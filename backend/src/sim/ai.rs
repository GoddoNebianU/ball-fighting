use super::config::ARENA;
use super::geometry::{angle_difference, distance, distance_sq, normalize_angle};
use super::types::{AiDifficulty, AiState, MoveInput};
use super::weapons::{get_weapon, WeaponDef, WeaponKind, WEAPONS};
use super::world::World;

/// How long a bot keeps chasing a target it can no longer see.
const TARGET_MEMORY_MS: f64 = 3_500.0;
const TARGET_LOCK_MS: f64 = 650.0;
const PERCEPTION_MIN_MS: f64 = 90.0;
const PERCEPTION_JITTER_MS: f64 = 110.0;
const STRAFE_MIN_MS: f64 = 450.0;
const STRAFE_MAX_MS: f64 = 1_100.0;
const WEAPON_SWITCH_MIN_MS: f64 = 520.0;
const WEAPON_SWITCH_MAX_MS: f64 = 900.0;
const STEER_DISTANCE: f64 = 150.0;
const PATH_REPLAN_MS: f64 = 450.0;
const PATH_GOAL_TOLERANCE: f64 = 80.0;
const WAYPOINT_RADIUS: f64 = 28.0;
const STUCK_WINDOW_MS: f64 = 650.0;
const STUCK_DISTANCE: f64 = 14.0;
const UNSTUCK_MS: f64 = 320.0;
const COVER_HOLD_MS: f64 = 1_800.0;
const COVER_SEARCH_RANGE: f64 = 560.0;
const DODGE_LOOKAHEAD: f64 = 360.0;

#[derive(Clone, Copy, Debug)]
struct AiProfile {
    reaction_min_ms: f64,
    reaction_max_ms: f64,
    aim_sigma: f64,
    lead_accuracy: f64,
    dodge_chance: f64,
    block_chance: f64,
    sight_range: f64,
    target_noise: f64,
    aggression: f64,
    pack_threshold: f64,
    pack_range: f64,
    fire_tolerance: f64,
}

impl AiProfile {
    fn for_difficulty(difficulty: AiDifficulty) -> Self {
        match difficulty {
            AiDifficulty::Easy => Self {
                reaction_min_ms: 220.0,
                reaction_max_ms: 400.0,
                aim_sigma: 0.105,
                lead_accuracy: 0.6,
                dodge_chance: 0.35,
                block_chance: 0.4,
                sight_range: 380.0,
                target_noise: 0.3,
                aggression: 0.35,
                pack_threshold: 0.65,
                pack_range: 620.0,
                fire_tolerance: 1.7,
            },
            AiDifficulty::Normal => Self {
                reaction_min_ms: 140.0,
                reaction_max_ms: 260.0,
                aim_sigma: 0.06,
                lead_accuracy: 0.85,
                dodge_chance: 0.6,
                block_chance: 0.5,
                sight_range: 520.0,
                target_noise: 0.18,
                aggression: 0.6,
                pack_threshold: 0.55,
                pack_range: 780.0,
                fire_tolerance: 1.35,
            },
            AiDifficulty::Hard => Self {
                reaction_min_ms: 90.0,
                reaction_max_ms: 170.0,
                aim_sigma: 0.032,
                lead_accuracy: 1.0,
                dodge_chance: 0.8,
                block_chance: 0.6,
                sight_range: 700.0,
                target_noise: 0.08,
                aggression: 0.8,
                pack_threshold: 0.45,
                pack_range: 900.0,
                fire_tolerance: 1.1,
            },
        }
    }

    fn reaction_ms(&self, roll: f64) -> f64 {
        self.reaction_min_ms + roll * (self.reaction_max_ms - self.reaction_min_ms)
    }
}

#[derive(Clone, Debug)]
struct TargetInfo {
    index: usize,
    id: String,
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
    health: f64,
    protected: bool,
    visible: bool,
    distance: f64,
    score: f64,
    weapon_index: i32,
}

#[derive(Clone, Copy, Debug)]
struct PackInfo {
    x: f64,
    y: f64,
}

#[derive(Clone, Debug)]
struct IncomingThreat {
    id: String,
    dir_x: f64,
    dir_y: f64,
    cross: f64,
    time: f64,
}

fn clear_action_input(input: &mut MoveInput) {
    input.move_x = 0.0;
    input.move_y = 0.0;
    input.attack = false;
    input.block = false;
    input.reload = false;
}

/// Continuous, normalised movement. The old eight-direction quantisation made
/// strafes and dodges land 22.5 degrees off.
fn set_move(input: &mut MoveInput, dx: f64, dy: f64) {
    let length = (dx * dx + dy * dy).sqrt();
    if length < 1e-6 {
        input.move_x = 0.0;
        input.move_y = 0.0;
        return;
    }
    input.move_x = dx / length;
    input.move_y = dy / length;
}

fn hash_unit(id: &str, salt: u64) -> f64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64 ^ salt;
    for byte in id.bytes() {
        hash ^= byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    let unit = (hash >> 11) as f64 / (1u64 << 53) as f64;
    unit * 2.0 - 1.0
}

/// Flight time to the first intercept point, solving
/// `|target + velocity * t| = projectile_speed * t`.
fn intercept_time(rel_x: f64, rel_y: f64, vx: f64, vy: f64, speed: f64) -> f64 {
    let a = vx * vx + vy * vy - speed * speed;
    let b = 2.0 * (rel_x * vx + rel_y * vy);
    let c = rel_x * rel_x + rel_y * rel_y;
    if a.abs() < 1e-6 {
        if b.abs() < 1e-6 {
            return 0.0;
        }
        let t = -c / b;
        return if t.is_finite() && t > 0.0 { t } else { 0.0 };
    }
    let discriminant = b * b - 4.0 * a * c;
    if discriminant < 0.0 {
        return 0.0;
    }
    let root = discriminant.sqrt();
    let near = (-b - root) / (2.0 * a);
    let far = (-b + root) / (2.0 * a);
    let mut best = f64::INFINITY;
    for t in [near, far] {
        if t.is_finite() && t > 0.0 && t < best {
            best = t;
        }
    }
    if best.is_finite() {
        best
    } else {
        0.0
    }
}

fn weapon_spread(weapon: WeaponDef) -> f64 {
    match weapon.index {
        3 => 1.35,
        4 => 0.45,
        _ => 1.0,
    }
}

fn weapon_hit_probability(weapon: WeaponDef, distance: f64, sigma: f64) -> f64 {
    if weapon.kind == WeaponKind::Melee {
        return 1.0;
    }
    let hit_radius = (ARENA.player_radius + ARENA.bullet_radius).max(1.0);
    let lateral = distance * (sigma * weapon_spread(weapon)).max(0.004);
    (-0.5 * (lateral / hit_radius).powi(2))
        .exp()
        .clamp(0.02, 1.0)
}

/// Rough expected value of a weapon at a given distance: probability of
/// landing the shots needed to kill, divided by the time that takes.
fn weapon_score(
    weapon: WeaponDef,
    ammo: f64,
    distance: f64,
    target_hp: f64,
    sigma: f64,
    current_and_reloading: bool,
) -> f64 {
    if distance > weapon.range + ARENA.player_radius {
        return 0.0;
    }
    let finite = weapon.max_ammo.is_finite() && weapon.max_ammo > 0.0;
    if finite && ammo <= 0.0 {
        return 0.0;
    }
    if weapon.damage <= 0.0 {
        return 0.0;
    }

    let shots = (target_hp / weapon.damage).ceil().max(1.0);
    let reloads = if finite {
        ((shots - 1.0) / weapon.max_ammo).floor().max(0.0)
    } else {
        0.0
    };
    let time_to_kill = ((shots - 1.0) * weapon.cooldown_ms / 1000.0
        + reloads * weapon.reload_ms / 1000.0)
        .max(0.2);
    let hit = weapon_hit_probability(weapon, distance, sigma);
    // Cap exposure to three shots so a 67-round machine-gun burst does not
    // dominate the score through exponent underflow.
    let kill_chance = hit.powf(shots.min(3.0));
    let mut score = kill_chance / time_to_kill;
    if weapon.kind == WeaponKind::Melee {
        score *= 1.8;
    }
    if finite {
        score *= (ammo / weapon.max_ammo).sqrt().clamp(0.35, 1.0);
    }
    if current_and_reloading {
        score *= 0.35;
    }
    score
}

fn fire_tolerance(weapon: WeaponDef, distance: f64, profile: &AiProfile) -> f64 {
    if weapon.kind == WeaponKind::Melee {
        return 0.55;
    }
    let hit_radius = (ARENA.player_radius + ARENA.bullet_radius).max(1.0);
    ((hit_radius / distance.max(1.0)).atan() * profile.fire_tolerance).clamp(0.012, 0.6)
}

impl World {
    fn steer_around_obstacles(&self, x: f64, y: f64, dx: f64, dy: f64) -> (f64, f64) {
        let length = (dx * dx + dy * dy).sqrt();
        if length < 1.0 {
            return (0.0, 0.0);
        }
        let nx = dx / length;
        let ny = dy / length;
        for angle in [
            0.0_f64, 0.42, -0.42, 0.84, -0.84, 1.26, -1.26, 1.68, -1.68, 2.1, -2.1,
        ] {
            let cos = angle.cos();
            let sin = angle.sin();
            let rx = nx * cos - ny * sin;
            let ry = nx * sin + ny * cos;
            if self.path_clear(
                x,
                y,
                x + rx * STEER_DISTANCE,
                y + ry * STEER_DISTANCE,
                ARENA.player_radius + 5.0,
            ) {
                return (rx, ry);
            }
        }
        (nx, ny)
    }

    fn patrol_goal(&self, index: usize) -> (f64, f64) {
        let player = &self.players[index];
        let phase = index as f64 * 2.399_963_229_728_653;
        let radius = 260.0 + (index % 4) as f64 * 70.0;
        let target = (phase.cos() * radius, phase.sin() * radius);
        if distance(player.x, player.y, target.0, target.1) < 140.0 {
            (
                player.x + (phase + 1.7).cos() * 240.0,
                player.y + (phase + 1.7).sin() * 240.0,
            )
        } else {
            target
        }
    }

    fn count_visible_enemies(&self, index: usize, profile: &AiProfile) -> usize {
        let ai = &self.players[index];
        let sight_sq = profile.sight_range * profile.sight_range;
        self.players
            .iter()
            .enumerate()
            .filter(|(other_index, other)| {
                *other_index != index
                    && (ai.team == 0 || ai.team != other.team)
                    && !other.is_dead
                    && other.connected
                    && distance_sq(ai.x, ai.y, other.x, other.y) <= sight_sq
                    && self.path_clear(ai.x, ai.y, other.x, other.y, ARENA.bullet_radius)
            })
            .count()
    }

    fn refresh_target(
        &self,
        index: usize,
        ai_state: &mut AiState,
        profile: &AiProfile,
        now: f64,
    ) -> Option<TargetInfo> {
        let id = ai_state.target_id.clone()?;
        let Some(target_index) = self.players.iter().position(|p| p.id == id) else {
            ai_state.target_id = None;
            ai_state.target_visible = false;
            return None;
        };
        let target = &self.players[target_index];
        if target.is_dead || !target.connected {
            ai_state.target_id = None;
            ai_state.target_visible = false;
            return None;
        }

        let live_distance = distance(
            self.players[index].x,
            self.players[index].y,
            target.x,
            target.y,
        );
        let visible = live_distance <= profile.sight_range
            && self.path_clear(
                self.players[index].x,
                self.players[index].y,
                target.x,
                target.y,
                ARENA.bullet_radius,
            );
        if visible {
            if !ai_state.target_visible {
                ai_state.reaction_until = ai_state
                    .reaction_until
                    .max(now + profile.reaction_min_ms * 0.7);
            }
            ai_state.target_visible = true;
            ai_state.last_seen_x = target.x;
            ai_state.last_seen_y = target.y;
            ai_state.last_seen_at = now;
        } else {
            ai_state.target_visible = false;
        }

        if !visible && now - ai_state.last_seen_at > TARGET_MEMORY_MS {
            ai_state.target_id = None;
            return None;
        }

        let (x, y, vx, vy) = if visible {
            (target.x, target.y, target.vx, target.vy)
        } else {
            (ai_state.last_seen_x, ai_state.last_seen_y, 0.0, 0.0)
        };

        Some(TargetInfo {
            index: target_index,
            id: target.id.clone(),
            x,
            y,
            vx,
            vy,
            health: target.health,
            protected: target.protected_until > now,
            visible,
            distance: distance(self.players[index].x, self.players[index].y, x, y),
            score: ai_state.target_score,
            weapon_index: target.weapon_index,
        })
    }

    fn find_best_target(
        &self,
        index: usize,
        profile: &AiProfile,
        ai_state: &AiState,
        now: f64,
        leader_id: Option<&str>,
    ) -> Option<TargetInfo> {
        let ai = &self.players[index];
        let mut best: Option<TargetInfo> = None;

        for (other_index, other) in self.players.iter().enumerate() {
            if other_index == index
                || (ai.team != 0 && ai.team == other.team)
                || other.is_dead
                || !other.connected
            {
                continue;
            }
            let live_distance = distance(ai.x, ai.y, other.x, other.y);
            let visible = live_distance <= profile.sight_range
                && self.path_clear(ai.x, ai.y, other.x, other.y, ARENA.bullet_radius);
            let remembered = ai_state.target_id.as_deref() == Some(other.id.as_str())
                && now - ai_state.last_seen_at <= TARGET_MEMORY_MS;
            if !visible && !remembered {
                continue;
            }

            let (x, y, vx, vy) = if visible {
                (other.x, other.y, other.vx, other.vy)
            } else {
                (ai_state.last_seen_x, ai_state.last_seen_y, 0.0, 0.0)
            };
            let d = distance(ai.x, ai.y, x, y);
            let health_ratio = other.health / other.max_health.max(1.0);
            let protected = other.protected_until > now;
            let focus = self
                .players
                .iter()
                .filter(|ally| {
                    ally.is_ai
                        && ally.id != other.id
                        && ally.ai.target_id.as_deref() == Some(other.id.as_str())
                })
                .count() as f64;
            let aimed_at_me = {
                let to_me = (ai.y - other.y).atan2(ai.x - other.x);
                angle_difference(other.aim, to_me) < 0.45
            };

            let proximity = (1.0 - d / profile.sight_range.max(1.0)).clamp(0.0, 1.0);
            let mut score = 0.5 * proximity + 0.3 * (1.0 - health_ratio);
            if visible {
                score += 0.2;
            } else {
                score += 0.04;
            }
            if protected {
                score -= 0.5;
            }
            if aimed_at_me && visible {
                score += 0.12;
            }
            if other.reload_end_at > now {
                score += 0.08;
            }
            if leader_id == Some(other.id.as_str()) {
                score += 0.15;
            }
            score -= focus * 0.12;
            if ai_state.target_id.as_deref() == Some(other.id.as_str()) {
                score += 0.18;
            }
            score += hash_unit(&other.id, index as u64 * 7_919 + 31) * profile.target_noise;
            let score = score.min(2.0);

            if best.as_ref().is_none_or(|current| score > current.score) {
                best = Some(TargetInfo {
                    index: other_index,
                    id: other.id.clone(),
                    x,
                    y,
                    vx,
                    vy,
                    health: other.health,
                    protected,
                    visible,
                    distance: d,
                    score,
                    weapon_index: other.weapon_index,
                });
            }
        }

        best
    }

    fn find_best_pack(
        &self,
        index: usize,
        profile: &AiProfile,
        target: Option<&TargetInfo>,
    ) -> Option<PackInfo> {
        let ai = &self.players[index];
        if ai.health >= ai.max_health - 1.0 {
            return None;
        }
        let deficit = 1.0 - ai.health / ai.max_health.max(1.0);
        let mut best: Option<(PackInfo, f64)> = None;

        for pack in &self.packs {
            let d = distance(ai.x, ai.y, pack.x, pack.y);
            if d > profile.pack_range {
                continue;
            }
            let mut score = deficit * 0.6 + (1.0 - d / profile.pack_range).clamp(0.0, 1.0) * 0.4;
            // Grabbing a pack that expires in a second is usually a mistake.
            if pack.expires_at - self.server_time > 1_200.0 {
                score += 0.05;
            }
            if let Some(target) = target {
                let enemy_to_pack = distance(target.x, target.y, pack.x, pack.y);
                if enemy_to_pack < 160.0 {
                    score -= 0.25;
                }
            }
            if best
                .as_ref()
                .is_none_or(|(_, best_score)| score > *best_score)
            {
                best = Some((
                    PackInfo {
                        x: pack.x,
                        y: pack.y,
                    },
                    score,
                ));
            }
        }

        best.filter(|(_, score)| *score > 0.05)
            .map(|(pack, _)| pack)
    }

    fn find_cover(
        &self,
        index: usize,
        threat: (f64, f64),
        now: f64,
        ai_state: &mut AiState,
    ) -> Option<(f64, f64)> {
        if now < ai_state.cover_until {
            return Some((ai_state.cover_x, ai_state.cover_y));
        }
        let ai = &self.players[index];
        let padding = ARENA.player_radius + 20.0;
        let mut best: Option<(f64, f64, f64)> = None;

        for obstacle in &self.obstacles {
            let hw = obstacle.width / 2.0;
            let hh = obstacle.height / 2.0;
            for (sx, sy) in [(-1.0, -1.0), (-1.0, 1.0), (1.0, -1.0), (1.0, 1.0)] {
                let x = obstacle.x + sx * (hw + padding);
                let y = obstacle.y + sy * (hh + padding);
                let d = distance(ai.x, ai.y, x, y);
                if d > COVER_SEARCH_RANGE || !self.ai_walkable(x, y) {
                    continue;
                }
                // The point must actually break line of sight from the threat.
                if self.path_clear(threat.0, threat.1, x, y, ARENA.bullet_radius) {
                    continue;
                }
                let enemy_distance = distance(threat.0, threat.1, x, y);
                let score = d - enemy_distance * 0.25;
                if best
                    .as_ref()
                    .is_none_or(|(_, _, best_score)| score < *best_score)
                {
                    best = Some((x, y, score));
                }
            }
        }

        let chosen = best.map(|(x, y, _)| (x, y)).or_else(|| {
            let dx = ai.x - threat.0;
            let dy = ai.y - threat.1;
            let length = (dx * dx + dy * dy).sqrt().max(1.0);
            let x = ai.x + dx / length * 160.0;
            let y = ai.y + dy / length * 160.0;
            self.ai_walkable(x, y).then_some((x, y))
        });

        if let Some((x, y)) = chosen {
            ai_state.cover_x = x;
            ai_state.cover_y = y;
            ai_state.cover_until = now + COVER_HOLD_MS;
        }
        chosen
    }

    fn find_incoming_threat(&self, index: usize) -> Option<IncomingThreat> {
        let ai = &self.players[index];
        let mut best: Option<IncomingThreat> = None;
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
            if !(0.0..=DODGE_LOOKAHEAD).contains(&along) {
                continue;
            }
            let cross = rel_x * dir_y - rel_y * dir_x;
            let hit_radius = ARENA.player_radius + bullet.radius;
            if cross.abs() > hit_radius + 10.0 {
                continue;
            }
            let time = along / speed;
            if time < best_time {
                best_time = time;
                best = Some(IncomingThreat {
                    id: bullet.id.clone(),
                    dir_x,
                    dir_y,
                    cross,
                    time,
                });
            }
        }

        best
    }

    fn ai_walkable(&self, x: f64, y: f64) -> bool {
        self.nav.is_walkable(x, y)
    }

    fn move_towards(
        &self,
        index: usize,
        goal: (f64, f64),
        ai_state: &mut AiState,
        now: f64,
        input: &mut MoveInput,
    ) {
        let ai = &self.players[index];
        let padding = (ARENA.player_radius - 1.0).max(1.0);
        if self.path_clear(ai.x, ai.y, goal.0, goal.1, padding) {
            ai_state.path.clear();
            ai_state.path_goal = None;
            let (sx, sy) = self.steer_around_obstacles(ai.x, ai.y, goal.0 - ai.x, goal.1 - ai.y);
            set_move(input, sx, sy);
            return;
        }

        let needs_plan = ai_state.path.is_empty()
            || ai_state
                .path_goal
                .is_none_or(|old| distance(old.0, old.1, goal.0, goal.1) > PATH_GOAL_TOLERANCE)
            || now >= ai_state.path_at + PATH_REPLAN_MS;
        if needs_plan {
            ai_state.path = self.nav.path((ai.x, ai.y), goal, &self.obstacles);
            ai_state.path_index = 0;
            ai_state.path_at = now;
            ai_state.path_goal = Some(goal);
        }

        while ai_state.path_index < ai_state.path.len() {
            let waypoint = ai_state.path[ai_state.path_index];
            if distance(ai.x, ai.y, waypoint.0, waypoint.1) <= WAYPOINT_RADIUS {
                ai_state.path_index += 1;
            } else {
                break;
            }
        }

        let waypoint = ai_state
            .path
            .get(ai_state.path_index)
            .copied()
            .unwrap_or(goal);
        let (sx, sy) =
            self.steer_around_obstacles(ai.x, ai.y, waypoint.0 - ai.x, waypoint.1 - ai.y);
        set_move(input, sx, sy);
    }

    fn set_strafe_move(
        &self,
        index: usize,
        target: &TargetInfo,
        ai_state: &AiState,
        input: &mut MoveInput,
    ) {
        let ai = &self.players[index];
        let dx = target.x - ai.x;
        let dy = target.y - ai.y;
        let length = (dx * dx + dy * dy).sqrt().max(f64::EPSILON);
        let dir = ai_state.strafe_dir as f64;
        let (sx, sy) = self.steer_around_obstacles(
            ai.x,
            ai.y,
            -dy / length * dir * STEER_DISTANCE,
            dx / length * dir * STEER_DISTANCE,
        );
        set_move(input, sx, sy);
    }

    fn best_weapon_index(
        &self,
        index: usize,
        target: Option<&TargetInfo>,
        profile: &AiProfile,
        now: f64,
    ) -> i32 {
        let player = &self.players[index];
        let Some(target) = target else {
            return player.weapon_index;
        };
        let mut best_index = player.weapon_index;
        let mut best_score = f64::NEG_INFINITY;
        for (weapon_index, weapon) in WEAPONS.iter().enumerate() {
            if weapon.vehicle_only {
                continue;
            }
            let ammo = player.ammo.get(weapon_index).copied().unwrap_or(0.0);
            let mut score = weapon_score(
                *weapon,
                ammo,
                target.distance,
                target.health.max(1.0),
                profile.aim_sigma,
                player.weapon_index == weapon_index as i32 && player.reload_end_at > now,
            );
            if player.weapon_index == weapon_index as i32 {
                score *= 1.12;
            }
            if score > best_score {
                best_score = score;
                best_index = weapon_index as i32;
            }
        }

        if best_score <= 0.0 {
            // Everything is out of range or empty: close the gap with the
            // fastest melee option instead of standing still with an empty gun.
            return 1;
        }
        best_index
    }

    fn match_context(&self, index: usize) -> (u32, u32, f64, Option<String>) {
        let me = &self.players[index];
        let my_kills = me.kills;
        let mut leader_kills = 0u32;
        let mut leader_id = None;
        for player in &self.players {
            if player.id != me.id && player.kills > leader_kills {
                leader_kills = player.kills;
                leader_id = Some(player.id.clone());
            }
        }
        let time_left = (ARENA.match_duration_ms - self.server_time).max(0.0);
        (my_kills, leader_kills, time_left, leader_id)
    }

    pub fn update_ai(&mut self, delta_seconds: f64) {
        let dt = delta_seconds.clamp(0.0, 0.25);
        let now = self.server_time;
        let player_count = self.players.len();

        for index in 0..player_count {
            if !self.players[index].is_ai {
                continue;
            }
            if self.players[index].is_dead || !self.players[index].connected {
                clear_action_input(&mut self.players[index].input);
                continue;
            }

            let profile = AiProfile::for_difficulty(self.players[index].ai.difficulty);
            let (ai_x, ai_y, health, max_health, ammo, mut ai_state, mut input) = {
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
            if ai_state.stuck_since == 0.0 {
                ai_state.stuck_x = ai_x;
                ai_state.stuck_y = ai_y;
                ai_state.stuck_since = now;
            }

            let (my_kills, leader_kills, time_left, leader_id) = self.match_context(index);
            input.weapon_index = self.players[index].weapon_index;

            // ---- Perception: refresh the locked target every tick, score
            // alternatives at ~10Hz. ----
            let mut target = self.refresh_target(index, &mut ai_state, &profile, now);
            if now >= ai_state.decision_at {
                let focus_leader = if leader_kills > my_kills {
                    leader_id.as_deref()
                } else {
                    None
                };
                let best = self.find_best_target(index, &profile, &ai_state, now, focus_leader);
                let current_score = target.as_ref().map_or(-1.0, |t| t.score);
                let advantage = if now >= ai_state.target_locked_until {
                    0.05
                } else {
                    0.15
                };
                let switch = match (&best, &target) {
                    (Some(candidate), Some(current)) => {
                        candidate.id != current.id && candidate.score > current_score + advantage
                    }
                    (Some(_), None) => true,
                    _ => false,
                };

                if switch {
                    if let Some(candidate) = best {
                        ai_state.target_id = Some(candidate.id.clone());
                        ai_state.target_score = candidate.score;
                        ai_state.target_visible = candidate.visible;
                        if candidate.visible {
                            ai_state.last_seen_x = candidate.x;
                            ai_state.last_seen_y = candidate.y;
                            ai_state.last_seen_at = now;
                        }
                        ai_state.reaction_until = now
                            + profile.reaction_ms(self.rng.random())
                            + if candidate.visible { 0.0 } else { 140.0 };
                        ai_state.target_locked_until = now + TARGET_LOCK_MS;
                        ai_state.strafe_until = now
                            + STRAFE_MIN_MS
                            + self.rng.random() * (STRAFE_MAX_MS - STRAFE_MIN_MS);
                        ai_state.path.clear();
                        ai_state.path_goal = None;
                        target = Some(candidate);
                    }
                } else if let Some(candidate) = best {
                    if candidate.id == ai_state.target_id.as_deref().unwrap_or_default() {
                        ai_state.target_score = candidate.score;
                        ai_state.target_visible = candidate.visible;
                    }
                }
                ai_state.decision_at =
                    now + PERCEPTION_MIN_MS + self.rng.random() * PERCEPTION_JITTER_MS;
            }

            // ---- Personality / pacing ----
            if now >= ai_state.strafe_until {
                ai_state.strafe_dir = if self.rng.random() < 0.5 { -1 } else { 1 };
                ai_state.strafe_until =
                    now + STRAFE_MIN_MS + self.rng.random() * (STRAFE_MAX_MS - STRAFE_MIN_MS);
            }

            let health_ratio = health / max_health.max(1.0);
            let leading = my_kills >= leader_kills + 2;
            let behind = leader_kills > my_kills;
            let late_game = time_left < 45_000.0;
            let safe_mode = leading && late_game;
            // ---- Weapon choice ----
            if let Some(current_target) = target.as_ref() {
                let current_weapon_index = self.players[index].weapon_index;
                let current_weapon = get_weapon(current_weapon_index);
                let current_ammo = ammo
                    .get(current_weapon_index as usize)
                    .copied()
                    .unwrap_or(0.0);
                let current_usable = current_ammo > 0.0
                    && current_target.distance <= current_weapon.range + ARENA.player_radius;
                if now >= ai_state.weapon_switch_at || !current_usable {
                    let best = self.best_weapon_index(index, target.as_ref(), &profile, now);
                    input.weapon_index = best;
                    if best != current_weapon_index || now >= ai_state.weapon_switch_at {
                        ai_state.weapon_switch_at = now
                            + WEAPON_SWITCH_MIN_MS
                            + self.rng.random() * (WEAPON_SWITCH_MAX_MS - WEAPON_SWITCH_MIN_MS);
                    }
                }
            }

            let switching = input.weapon_index != self.players[index].weapon_index;
            let reloading = !switching && self.players[index].reload_end_at > now;
            let weapon = get_weapon(input.weapon_index);
            let current_ammo = ammo
                .get(input.weapon_index as usize)
                .copied()
                .unwrap_or(0.0);

            // ---- Aim ----
            if let Some(current_target) = target.as_ref() {
                let (mut aim_x, mut aim_y) = (current_target.x, current_target.y);
                if weapon.kind == WeaponKind::Projectile
                    && weapon.projectile_speed > 0.0
                    && current_target.visible
                {
                    let flight = intercept_time(
                        current_target.x - ai_x,
                        current_target.y - ai_y,
                        current_target.vx,
                        current_target.vy,
                        weapon.projectile_speed,
                    );
                    if flight > 0.0 {
                        let lead_x = current_target.x + current_target.vx * flight;
                        let lead_y = current_target.y + current_target.vy * flight;
                        aim_x += (lead_x - aim_x) * profile.lead_accuracy;
                        aim_y += (lead_y - aim_y) * profile.lead_accuracy;
                    }
                }

                ai_state.aim_jitter *= (-6.0 * dt).exp();
                if now >= ai_state.aim_noise_at {
                    let roll = (self.rng.random() + self.rng.random() - 1.0).clamp(-1.0, 1.0);
                    ai_state.aim_jitter = roll * profile.aim_sigma;
                    ai_state.aim_noise_at = now + 450.0 + self.rng.random() * 600.0;
                }
                input.aim =
                    normalize_angle((aim_y - ai_y).atan2(aim_x - ai_x) + ai_state.aim_jitter);
            }

            // ---- Objective selection ----
            let visible_enemies = self.count_visible_enemies(index, &profile);
            let outnumbered = visible_enemies >= 2 && health_ratio < 0.72;
            let want_pack = health_ratio < profile.pack_threshold
                || (target.is_none() && health_ratio < 0.95)
                || (safe_mode && health_ratio < 0.9);
            let pack = if want_pack {
                self.find_best_pack(index, &profile, target.as_ref())
            } else {
                None
            };
            let need_cover = target.is_some()
                && (outnumbered
                    || (health_ratio < 0.34)
                    || (reloading && current_ammo <= 0.0 && health_ratio < 0.8));

            let mut goal: Option<(f64, f64)> = None;
            let mut retreating = false;
            let mut strafe = false;

            if let Some(current_target) = target.as_ref() {
                if need_cover || share_risk(current_target, outnumbered, health_ratio, safe_mode) {
                    if let Some((cx, cy)) = self.find_cover(
                        index,
                        (current_target.x, current_target.y),
                        now,
                        &mut ai_state,
                    ) {
                        goal = Some((cx, cy));
                        retreating = true;
                    }
                }
            }

            if goal.is_none() {
                if let Some(pack) = pack {
                    let pack_distance = distance(ai_x, ai_y, pack.x, pack.y);
                    let target_near_pack = target
                        .as_ref()
                        .is_some_and(|t| t.visible && distance(t.x, t.y, pack.x, pack.y) < 220.0);
                    if (!retreating || pack_distance < 240.0)
                        && !(target_near_pack && health_ratio > 0.4 && pack_distance > 200.0)
                    {
                        goal = Some((pack.x, pack.y));
                    }
                }
            }

            if goal.is_none() {
                if let Some(current_target) = target.as_ref() {
                    if !current_target.visible {
                        goal = Some((ai_state.last_seen_x, ai_state.last_seen_y));
                    } else {
                        let preferred = weapon.preferred_range;
                        let pressure = if behind {
                            60.0 * profile.aggression
                        } else {
                            0.0
                        };
                        let engage_range =
                            preferred + 80.0 + (1.0 - profile.aggression) * 70.0 - pressure;
                        if current_target.distance > engage_range {
                            if !safe_mode || current_target.distance < 360.0 {
                                goal = Some((current_target.x, current_target.y));
                            }
                        } else if current_target.distance < preferred - 60.0 {
                            let dx = ai_x - current_target.x;
                            let dy = ai_y - current_target.y;
                            let length = (dx * dx + dy * dy).sqrt().max(1.0);
                            goal = Some((ai_x + dx / length * 160.0, ai_y + dy / length * 160.0));
                        } else {
                            strafe = true;
                        }
                    }
                }
            }

            if goal.is_none() && !strafe {
                goal = Some(self.patrol_goal(index));
            }

            // Plan exactly one path. A second path to the site after patrol
            // would replace the cached destination twice on every tick.
            let site = self.bomb.site;
            let site_distance = distance(ai_x, ai_y, site.x, site.y);
            let bomb_mode = self.mode == super::types::GameMode::Bomb;
            let active =
                bomb_mode && self.players[index].team == if self.bomb.planted { 2 } else { 1 };
            if bomb_mode && (active || site_distance > 175.) {
                goal = Some((site.x, site.y));
            }
            // ---- Move towards the objective ----
            let used_cover = retreating;
            if let Some(goal) = goal {
                self.move_towards(index, goal, &mut ai_state, now, &mut input);
            } else if strafe {
                if let Some(current_target) = target.as_ref() {
                    self.set_strafe_move(index, current_target, &ai_state, &mut input);
                }
            }

            // ---- Melee anticipation: back off from a committed swing ----
            let mut evading_melee = false;
            if !used_cover {
                if let Some(current_target) = target.as_ref() {
                    let target_player = &self.players[current_target.index];
                    if current_target.visible
                        && current_target.distance < 145.0
                        && target_player.attack_until > now
                        && get_weapon(current_target.weapon_index).kind == WeaponKind::Melee
                    {
                        let dx = ai_x - current_target.x;
                        let dy = ai_y - current_target.y;
                        let (sx, sy) = self.steer_around_obstacles(ai_x, ai_y, dx, dy);
                        set_move(&mut input, sx, sy);
                        if self.rng.random() < profile.block_chance * 0.5 {
                            input.block = true;
                        }
                        evading_melee = true;
                    }
                }
            }

            // ---- Dodge or block the soonest bullet ----
            let mut dodging = false;
            if let Some(threat) = self.find_incoming_threat(index) {
                if ai_state.dodge_threat_id.as_deref() != Some(threat.id.as_str()) {
                    ai_state.dodge_threat_id = Some(threat.id.clone());
                    ai_state.dodge_react_at = now + profile.reaction_min_ms * 0.35;
                    ai_state.dodge_will = self.rng.random() < profile.dodge_chance;
                    ai_state.block_will = self.rng.random() < profile.block_chance;
                }
                if now >= ai_state.dodge_react_at {
                    let time = threat.time.max(0.02);
                    let need = ARENA.player_radius + ARENA.bullet_radius + 8.0;
                    let available = ARENA.player_speed * time;
                    let first_side = if threat.cross >= 0.0 { 1.0 } else { -1.0 };
                    let mut chosen = None;
                    for side in [first_side, -first_side] {
                        let dx = -threat.dir_y * side;
                        let dy = threat.dir_x * side;
                        let probe = (available.min(need + 24.0)).max(12.0);
                        if self.path_clear(
                            ai_x,
                            ai_y,
                            ai_x + dx * probe,
                            ai_y + dy * probe,
                            ARENA.player_radius - 1.0,
                        ) {
                            chosen = Some((dx, dy));
                            break;
                        }
                    }
                    if let Some((dx, dy)) = chosen {
                        if ai_state.dodge_will && available >= need * 0.75 {
                            set_move(&mut input, dx, dy);
                            input.block = false;
                            dodging = true;
                        }
                    }
                    if !dodging && ai_state.block_will && time < 0.28 {
                        if now >= ai_state.block_until {
                            ai_state.block_until = now + (time * 1000.0).max(120.0);
                        }
                        input.block = true;
                    }
                }
            } else {
                ai_state.dodge_threat_id = None;
            }

            // ---- Reload discipline ----
            let weapon = get_weapon(input.weapon_index);
            let current_ammo = ammo
                .get(input.weapon_index as usize)
                .copied()
                .unwrap_or(0.0);
            if weapon.reload_ms > 0.0
                && current_ammo < weapon.max_ammo
                && self.players[index].reload_end_at <= now
                && !input.block
                && target
                    .as_ref()
                    .is_none_or(|t| !t.visible || t.distance > weapon.range * 0.85)
            {
                input.reload = true;
            }

            // ---- Fire control ----
            if let Some(current_target) = target.as_ref() {
                let angle_to_target = (current_target.y - ai_y).atan2(current_target.x - ai_x);
                let aim_error = angle_difference(input.aim, angle_to_target);
                let tolerance = fire_tolerance(weapon, current_target.distance, &profile);
                let in_range = current_target.distance <= weapon.range + ARENA.player_radius
                    && current_target.distance <= profile.sight_range;
                let has_sight = current_target.visible;
                if in_range
                    && has_sight
                    && aim_error < tolerance
                    && now >= ai_state.reaction_until
                    && !input.block
                    && !current_target.protected
                    && current_ammo > 0.0
                    && !reloading
                {
                    input.attack = true;
                }
            }

            // ---- Stuck detection: if the bot has not moved, sidestep and
            // force a fresh path. ----
            if distance(ai_x, ai_y, ai_state.stuck_x, ai_state.stuck_y) > STUCK_DISTANCE {
                ai_state.stuck_x = ai_x;
                ai_state.stuck_y = ai_y;
                ai_state.stuck_since = now;
            } else if now - ai_state.stuck_since > STUCK_WINDOW_MS {
                ai_state.path.clear();
                ai_state.path_goal = None;
                ai_state.stuck_x = ai_x;
                ai_state.stuck_y = ai_y;
                ai_state.stuck_since = now;
                ai_state.unstuck_until = now + UNSTUCK_MS;
                ai_state.unstuck_dir = if self.rng.random() < 0.5 { -1 } else { 1 };
            }
            if now < ai_state.unstuck_until && !dodging && !evading_melee {
                let (mx, my) = (input.move_x, input.move_y);
                if mx.abs() + my.abs() > 0.01 {
                    let dir = ai_state.unstuck_dir as f64;
                    set_move(&mut input, -my * dir, mx * dir);
                }
            }

            // Engage nearby wildlife when no enemy player is in sight.
            if target.as_ref().is_none_or(|t| !t.visible) {
                if let Some(m) = self
                    .monsters
                    .iter()
                    .filter(|m| {
                        m.health > 0.
                            && distance(ai_x, ai_y, m.x, m.y) < 460.
                            && self.path_clear(ai_x, ai_y, m.x, m.y, ARENA.bullet_radius)
                    })
                    .min_by_key(|m| distance(ai_x, ai_y, m.x, m.y) as u32)
                {
                    input.aim = (m.y - ai_y).atan2(m.x - ai_x);
                    input.weapon_index = if distance(ai_x, ai_y, m.x, m.y) < 110. {
                        5
                    } else {
                        2
                    };
                    input.reload = false;
                    input.attack = true;
                }
            }
            input.upgrade = ai_x.hypot(ai_y) < 100. && self.players[index].gold >= 10;
            input.interact = false;
            if active
                && (site_distance < 40.
                    || (self.bomb.actor_id == self.players[index].id && site_distance < 100.))
                && (self.bomb.actor_id.is_empty() || self.bomb.actor_id == self.players[index].id)
            {
                input.move_x = 0.;
                input.move_y = 0.;
                input.attack = false;
                input.interact = true;
            }
            self.players[index].input = input;
            self.players[index].ai = ai_state;
        }
    }
}

fn share_risk(target: &TargetInfo, outnumbered: bool, health_ratio: f64, safe_mode: bool) -> bool {
    if outnumbered {
        return true;
    }
    if health_ratio < 0.34 && target.visible {
        return true;
    }
    safe_mode && target.visible && target.distance > 260.0
}
