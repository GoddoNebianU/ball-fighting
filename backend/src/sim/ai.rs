#[cfg(test)]
use super::world::training::Action;
mod defense;
mod navigation;
mod perception;
pub(crate) mod policy;
mod style;
mod weapons;
use super::config::ARENA;
use super::geometry::{angle_difference, distance, distance_sq, normalize_angle};
use super::types::{AiDifficulty, AiState, MoveInput};
use super::weapons::*;
use super::world::World;
use style::Style;
use weapons::{fire_tolerance, intercept_time};

/// How long a bot keeps chasing a target it can no longer see.
const TARGET_MEMORY_MS: f64 = 3_500.0;
const TARGET_LOCK_MS: f64 = 650.0;
const PERCEPTION_MIN_MS: f64 = 90.0;
const PERCEPTION_JITTER_MS: f64 = 110.0;
const STRAFE_MIN_MS: f64 = 450.0;
const STRAFE_MAX_MS: f64 = 1_100.0;
const WEAPON_SWITCH_MIN_MS: f64 = 520.0;
const WEAPON_SWITCH_MAX_MS: f64 = 900.0;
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
                reaction_min_ms: 125.0,
                reaction_max_ms: 210.0,
                aim_sigma: 0.032,
                lead_accuracy: 0.94,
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

impl World {
    fn style(&self, index: usize) -> Style {
        let p = &self.players[index];
        let slot = if p.team == 0 {
            p.spawn_index
        } else {
            self.players
                .iter()
                .filter(|ally| ally.team == p.team && ally.spawn_index < p.spawn_index)
                .count()
        };
        Style::for_slot(self.style_offset, slot)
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

            let style = self.style(index);
            let profile = AiProfile::for_difficulty(self.players[index].ai.difficulty);
            #[cfg(test)]
            let tactic = self.tactic(index);
            #[cfg(test)]
            let profile = if let Some([aggression, _, lead_accuracy, dodge_chance]) = tactic.genes {
                AiProfile {
                    aggression,
                    // Preserve difficulty-specific motor skills outside the training tier.
                    lead_accuracy: if self.players[index].ai.difficulty == AiDifficulty::Normal {
                        lead_accuracy
                    } else {
                        profile.lead_accuracy
                    },
                    dodge_chance: if self.players[index].ai.difficulty == AiDifficulty::Normal {
                        dodge_chance
                    } else {
                        profile.dodge_chance
                    },
                    ..profile
                }
            } else {
                profile
            };
            // Target scoring reads the previous lock from every bot, including
            // this one. Move the navigation buffer without hiding that lock.
            let path = std::mem::take(&mut self.players[index].ai.path);
            let (ai_x, ai_y, health, max_health, mut ai_state, mut input) = {
                let ai = &self.players[index];
                (
                    ai.x,
                    ai.y,
                    ai.health,
                    ai.max_health,
                    ai.ai.clone(),
                    ai.input,
                )
            };
            ai_state.path = path;
            clear_action_input(&mut input);
            input.slope = 0.;
            input.throw_range = 0.;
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
                    leader_id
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
                        candidate.index != current.index
                            && candidate.score > current_score + advantage
                    }
                    (Some(_), None) => true,
                    _ => false,
                };

                if switch {
                    if let Some(candidate) = best {
                        ai_state.target_id = Some(self.players[candidate.index].id.clone());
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
                        let duration =
                            STRAFE_MIN_MS + self.rng.random() * (STRAFE_MAX_MS - STRAFE_MIN_MS);
                        ai_state.strafe_until = now
                            + if style == Style::Skirmisher {
                                duration * 0.6
                            } else {
                                duration
                            };
                        ai_state.path.clear();
                        ai_state.path_goal = None;
                        target = Some(candidate);
                    }
                } else if let Some(candidate) = best {
                    if self.players[candidate.index].id
                        == ai_state.target_id.as_deref().unwrap_or_default()
                    {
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
                let duration = STRAFE_MIN_MS + self.rng.random() * (STRAFE_MAX_MS - STRAFE_MIN_MS);
                ai_state.strafe_until = now
                    + if style == Style::Skirmisher {
                        duration * 0.6
                    } else {
                        duration
                    };
            }

            let health_ratio = health / max_health.max(1.0);
            let leading = my_kills >= leader_kills + 2;
            let behind = leader_kills > my_kills;
            let late_game = time_left < 45_000.0;
            let safe_mode = leading && late_game;
            // Hold perception errors between decisions so tracking is imperfect even at 60Hz.
            ai_state.aim_jitter *= (-1.4 * dt).exp();
            if target.as_ref().is_some_and(|t| t.visible) && now >= ai_state.aim_noise_at {
                ai_state.aim_jitter =
                    (self.rng.random() + self.rng.random() - 1.) * profile.aim_sigma;
                ai_state.lead_error =
                    (self.rng.random() * 2. - 1.) * (0.08 + profile.aim_sigma * 2.);
                ai_state.range_error =
                    (self.rng.random() * 2. - 1.) * (0.09 + profile.aim_sigma * 1.5);
                ai_state.aim_noise_at = now + 320. + self.rng.random() * 410.;
            }
            let lead = (profile.lead_accuracy + ai_state.lead_error).clamp(0., 1.15);
            // ---- Weapon choice ----
            let bot = &self.players[index];
            let skin = bot.skin;
            let policy = bot.policy();
            let trigger = target
                .as_ref()
                .is_some_and(|t| t.visible && self.bot_trigger(index, t.index));
            if trigger {
                input.weapon_index = DISCHARGE;
            } else if skin != 0 {
                if let Some(t) = target.as_ref().filter(|t| t.visible) {
                    let channel = matches!(bot.channel, Some((MAGIC_MISSILE, _)) if t.distance < 210.)
                        || matches!(bot.channel, Some((BLOOD_RITE, _)) if t.distance < 165. && health > 30.);
                    if !channel
                        && bot.draw_start.is_none()
                        && bot.swing.is_none()
                        && now >= ai_state.weapon_switch_at
                        && now + 160. >= bot.next_attack_at
                    {
                        input.weapon_index =
                            self.bot_skill(index, t.index, t.distance, profile.target_noise);
                        ai_state.weapon_switch_at = now + 260.;
                    }
                }
            } else if let Some(current_target) = target.as_ref() {
                let current_weapon_index = self.players[index].weapon_index;
                let current_weapon = get_weapon(current_weapon_index);
                let current_ammo = self.players[index]
                    .ammo
                    .get(current_weapon_index as usize)
                    .copied()
                    .unwrap_or(0.0);
                let current_usable = current_ammo > 0.0
                    && current_target.distance <= current_weapon.range + ARENA.player_radius;
                if now >= ai_state.weapon_switch_at || !current_usable {
                    let best = self.best_weapon_index(index, current_target, &profile, now);
                    if best != current_weapon_index && current_usable {
                        ai_state.reaction_until = ai_state
                            .reaction_until
                            .max(now + profile.reaction_ms(self.rng.random()));
                    }
                    input.weapon_index = best;
                    if best != current_weapon_index || now >= ai_state.weapon_switch_at {
                        ai_state.weapon_switch_at = now
                            + WEAPON_SWITCH_MIN_MS
                            + self.rng.random() * (WEAPON_SWITCH_MAX_MS - WEAPON_SWITCH_MIN_MS);
                    }
                }
            }

            #[cfg(test)]
            if let Some(lock) = tactic.lock {
                input.weapon_index = lock;
            }
            let switching = input.weapon_index != self.players[index].weapon_index;
            let reloading = !switching && self.players[index].reload_end_at > now;
            let weapon = get_weapon(input.weapon_index);
            let current_ammo = self.players[index]
                .ammo
                .get(input.weapon_index as usize)
                .copied()
                .unwrap_or(0.0);

            // ---- Aim ----
            if let Some(current_target) = target.as_ref() {
                let (mut aim_x, mut aim_y) = (current_target.x, current_target.y);
                input.slope = (super::terrain::elevation(aim_x, aim_y)
                    - super::terrain::elevation(ai_x, ai_y)
                    + self.players[current_target.index].z
                    - self.players[index].z)
                    / current_target.distance.max(1.);
                if weapon.index == 6 && current_target.visible {
                    let flight = super::weapons::grenade_flight_ms(current_target.distance) / 1000.;
                    aim_x += current_target.vx * flight * lead;
                    aim_y += current_target.vy * flight * lead;
                    // Depth is estimated separately from the horizontal aim angle.
                    input.throw_range =
                        distance(ai_x, ai_y, aim_x, aim_y) * (1. + ai_state.range_error);
                } else if weapon.kind == WeaponKind::Projectile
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
                        aim_x += (lead_x - aim_x) * lead;
                        aim_y += (lead_y - aim_y) * lead;
                    }
                }

                if matches!(
                    weapon.index,
                    FIREBALL | FIRE_WALL | STORM_RING | SNARE | COMMAND | METEOR
                ) {
                    if weapon.index == SNARE {
                        aim_x += current_target.vx * 0.4 * lead;
                        aim_y += current_target.vy * 0.4 * lead;
                    }
                    input.throw_range =
                        distance(ai_x, ai_y, aim_x, aim_y) * (1. + ai_state.range_error);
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
            #[cfg(test)]
            let want_pack = want_pack || tactic.action == Action::Heal;
            let pack = if want_pack {
                self.find_best_pack(index, &profile, target.as_ref())
            } else {
                None
            };
            let need_cover = target.is_some()
                && (outnumbered
                    || (health_ratio < 0.34)
                    || (reloading && current_ammo <= 0.0 && health_ratio < 0.8));

            #[cfg(test)]
            let need_cover = need_cover || tactic.action == Action::Cover;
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
                        let preferred = match skin {
                            NINJA | BERSERKER | WARDEN => 50.,
                            DRUID => 195.,
                            TEMPEST => 265.,
                            _ => weapon.preferred_range * style.reach(),
                        } * f64::from(policy.reach)
                            / 100.;
                        #[cfg(test)]
                        let preferred = preferred * tactic.genes.map_or(1., |g| g[1]);
                        // Learned distances must remain inside perception and
                        // effective reach. Otherwise a ranged bot repeatedly
                        // backs out of sight and pays reaction time again.
                        let pursuit = if current_target.health <= 2. * weapon.damage {
                            0.65
                        } else {
                            1.
                        };
                        let preferred =
                            preferred.min(profile.sight_range * 0.8).min(weapon.range) * pursuit;
                        let pressure = if behind {
                            60.0 * profile.aggression
                        } else {
                            0.0
                        };
                        let engage_range = (preferred + 80.0 + (1.0 - profile.aggression) * 70.0
                            - pressure)
                            .min(weapon.range);
                        let engage_range = if matches!(skin, BERSERKER | NINJA | WARDEN) {
                            // A ranged opener must not strand a brawler just beyond melee reach.
                            preferred.min(weapon.range)
                        } else if style == Style::Brawler && health_ratio > 0.5 {
                            engage_range.min(120.)
                        } else {
                            engage_range
                        };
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

            #[cfg(test)]
            if tactic.action == Action::Regroup && !retreating && !want_pack {
                if let Some(ally) = self.players.iter().find(|p| {
                    p.team == self.players[index].team
                        && !p.is_dead
                        && p.id != self.players[index].id
                        && distance(ai_x, ai_y, p.x, p.y) > 180.
                }) {
                    goal = Some((ally.x, ally.y));
                }
            }
            if goal.is_none() && !strafe {
                goal = Some(self.patrol_goal(index, &profile));
            }

            if self.mode == super::types::GameMode::Zombie {
                let slot = self.players[index].spawn_index;
                goal = Some((
                    self.defense.base.x - 175. - 85. * (slot / 3) as f64,
                    (slot % 3) as f64 * 95. - 95.,
                ));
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

            let dodging = self.respond_to_threat(index, &profile, &mut ai_state, &mut input);

            // ---- Reload discipline ----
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
                // Measure error relative to the predicted intercept. A deliberate
                // lead on a strafing enemy isn't an aiming mistake.
                let aim_error = ai_state.aim_jitter.abs();
                let tolerance = fire_tolerance(weapon, current_target.distance, &profile);
                let reach = match weapon.index {
                    HEW => 320.,
                    EXECUTE => 240.,
                    COMMAND | BLOOM => get_weapon(COMMAND).placement_range.unwrap(),
                    DISCHARGE if trigger => profile.sight_range,
                    _ => weapon.range + ARENA.player_radius,
                };
                let in_range = current_target.distance <= reach
                    && current_target.distance <= profile.sight_range;
                let has_sight = current_target.visible;
                if in_range
                    && has_sight
                    && (aim_error < tolerance || matches!(weapon.index, 6 | FIREBALL))
                    && now >= ai_state.reaction_until
                    && !input.block
                    && !current_target.protected
                    && current_ammo > 0.0
                    && !reloading
                {
                    input.attack = match weapon.index {
                        HEW => bot_charge(
                            &self.players[index],
                            now,
                            ((current_target.distance - 120.) / 0.19).clamp(90., 1000.),
                        ),
                        DRAW => bot_charge(
                            &self.players[index],
                            now,
                            if current_target.health <= weapon.damage {
                                50.
                            } else {
                                1000.
                            },
                        ),
                        AEGIS => bot_charge(&self.players[index], now, 350.),
                        MAGIC_MISSILE => {
                            current_target.distance < 210. || self.players[index].channel.is_none()
                        }
                        BLOOD_RITE => health > 30.,
                        _ => true,
                    };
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
                if !input.block && self.bot_can_heal_ally(index) {
                    input.weapon_index = BLOOM;
                    input.attack = true;
                } else if let Some(m) = self
                    .monsters
                    .iter()
                    .filter(|m| {
                        m.health > 0.
                            && !self.allied_summon(&self.players[index].id, m)
                            && distance(ai_x, ai_y, m.x, m.y) < 460.
                            && self.path_clear(ai_x, ai_y, m.x, m.y, ARENA.bullet_radius)
                    })
                    .min_by_key(|m| distance(ai_x, ai_y, m.x, m.y) as u32)
                {
                    input.aim = (m.y - ai_y).atan2(m.x - ai_x);
                    let d = distance(ai_x, ai_y, m.x, m.y);
                    input.throw_range = d;
                    input.weapon_index = match skin {
                        FIRE_MAGE => FIRE_BOLT,
                        NINJA if d < 150. => SHADOW_THRUST,
                        BERSERKER => HURL_AXE,
                        WARDEN if d > 130. => SEAL,
                        DRUID if d < 310. => DRAIN,
                        0 if d < 110. => 5,
                        _ => starting_weapon(skin),
                    };
                    input.reload = false;
                    input.attack = true;
                }
            }
            let bot = &self.players[index];
            input.upgrade = bot.level < 3
                && bot.gold >= 10 * (1 + u32::from(bot.level))
                && self.near_shop(ai_x, ai_y);
            input.interact = false;
            #[cfg(test)]
            if let Some(lock) = tactic.lock {
                input.weapon_index = lock;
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

fn bot_charge(p: &super::types::SimPlayer, now: f64, hold: f64) -> bool {
    p.draw_start.is_none_or(|start| now - start < hold)
}
