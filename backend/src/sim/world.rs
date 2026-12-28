use super::terrain::elevation;
#[cfg(test)]
mod arena;
mod classes;
mod collision;
mod combat;
mod damage;
mod defense;
mod fleet;
mod flight;
mod melee;
mod player_tick;
mod projectiles;
mod supplies;
mod techniques;
use super::types::{Buff, Equipment, Rig};
mod fields;
mod island_rules;
mod magic;
#[cfg(test)]
mod metrics;
mod shop;
mod snapshot;
mod strikes;
use fields::*;
mod structures;
mod summons;
#[cfg(test)]
pub(crate) mod training;
mod vehicles;

use super::config::{get_spawn_point, ARENA};
use super::geometry::{
    angle_difference, circle_rect_overlap, distance, normalize_angle, segment_circle_hit,
    segment_rect_t,
};
use super::map::{island, pack_position};
use super::movement::{resolve_obstacles, step_movement, step_vehicle_motion, MovementOptions};
use super::nav::NavGrid;
use super::types::{
    AiDifficulty, AiState, BulletSnapshot, Defense, GameMap, GameMode, GameSnapshot, GameStatus,
    House, KillFeedEntry, Monster, MonsterKind, MoveInput, Obstacle, PackSnapshot, PlayerAnimState,
    PlayerSnapshot, Point, SimBullet, SimEvent, SimPack, SimPlayer, Strike, Tree, TreeKind,
    TreeSnapshot, Vehicle, VehicleKind, VehicleSeat, VehicleSnapshot,
};
use super::weapons::*;
use crate::rng::Rng;

const SWITCH_LOCK_MS: f64 = 120.0;
const HIT_FLASH_MS: f64 = 150.0;
const KILL_FEED_LIMIT: usize = 8;
const MAX_STEP_SECONDS: f64 = 0.1;

pub struct AddPlayerOptions {
    pub id: String,
    pub name: String,
    pub color: u32,
    pub is_ai: bool,
    pub is_host: Option<bool>,
    pub connected: Option<bool>,
    pub spawn_index: Option<usize>,
}

fn create_ai_state(difficulty: AiDifficulty) -> AiState {
    AiState {
        difficulty,
        strafe_dir: 1,
        ..AiState::default()
    }
}

fn sanitize_axis(value: f64) -> f64 {
    if !value.is_finite() {
        return 0.0;
    }
    value.clamp(-1.0, 1.0)
}

pub fn sanitize_input(input: &MoveInput) -> MoveInput {
    let weapon_index = input.weapon_index;
    MoveInput {
        respawn_skin: None,
        slope: if input.slope.is_finite() {
            input.slope.clamp(-6., 6.)
        } else {
            0.
        },
        move_x: sanitize_axis(input.move_x),
        move_y: sanitize_axis(input.move_y),
        aim: if input.aim.is_finite() {
            normalize_angle(input.aim)
        } else {
            0.0
        },
        attack: input.attack,
        touch_draw: input.touch_draw,
        block: input.block,
        weapon_index: if (FIREBALL..=METEOR).contains(&weapon_index) {
            weapon_index
        } else {
            weapon_index.clamp(1, PLAYER_WEAPON_COUNT as i32)
        },
        reload: input.reload,
        interact: input.interact,
        upgrade: input.upgrade,
        throw_range: if input.throw_range.is_finite() {
            input.throw_range.clamp(0., get_weapon(6).range)
        } else {
            0.
        },
    }
}

pub struct World {
    #[cfg(test)]
    metrics: Option<metrics::Metrics>,
    #[cfg(test)]
    pub(crate) tactics: [training::Tactic; 2],
    pub(crate) style_offset: usize,
    pub mode: GameMode,
    pub(crate) defense: Defense,
    next_spawn_at: f64,
    pub(crate) monsters: Vec<Monster>,
    pub(crate) trees: Vec<Tree>,
    pub(crate) houses: Vec<House>,
    pub(crate) searched_houses: Vec<String>,
    coins: Vec<Point>,
    strikes: Vec<Strike>,
    pub(crate) vehicles: Vec<Vehicle>,
    team_scores: [u32; 2],
    pub players: Vec<SimPlayer>,
    pub bullets: Vec<SimBullet>,
    pub packs: Vec<SimPack>,
    pub obstacles: Vec<Obstacle>,
    pub status: GameStatus,
    pub tick: u64,
    pub server_time: f64,
    pub winner_id: Option<String>,
    pub winner_name: Option<String>,
    pub events: Vec<SimEvent>,
    pub kill_feed: Vec<KillFeedEntry>,

    max_players: usize,
    spawn_counter: usize,
    bullet_serial: u64,
    pack_serial: u64,
    vehicle_serial: u64,
    next_pack_at: f64,
    pub(crate) rng: Rng,
    pub(crate) nav: NavGrid,
}

impl World {
    pub(crate) fn near_shop(&self, x: f64, y: f64) -> bool {
        self.shops()
            .iter()
            .any(|s| distance(x, y, s.x, s.y) <= 100.)
    }

    pub fn new(max_players: usize) -> Self {
        Self::with_seed(max_players, Rng::from_entropy().next_u64())
    }

    /// Deterministic world used by tests and the AI benchmark.
    pub fn with_seed(max_players: usize, seed: u64) -> Self {
        Self {
            #[cfg(test)]
            metrics: None,
            #[cfg(test)]
            tactics: Default::default(),
            style_offset: (seed % 5) as usize,
            mode: GameMode::Ffa,
            defense: Defense::default(),
            next_spawn_at: 0.,
            monsters: Vec::new(),
            trees: Vec::new(),
            houses: Vec::new(),
            searched_houses: Vec::new(),
            coins: vec![],
            strikes: vec![],
            vehicles: Vec::new(),
            team_scores: [0, 0],
            players: Vec::new(),
            bullets: Vec::new(),
            packs: Vec::new(),
            obstacles: Vec::new(),
            status: GameStatus::Waiting,
            tick: 0,
            server_time: 0.0,
            winner_id: None,
            winner_name: None,
            events: Vec::new(),
            kill_feed: Vec::new(),
            max_players: max_players.clamp(1, ARENA.max_players),
            spawn_counter: 0,
            bullet_serial: 0,
            pack_serial: 0,
            vehicle_serial: 0,
            next_pack_at: 0.0,
            rng: Rng::new(seed),
            nav: NavGrid::empty(),
        }
    }

    pub fn add_player(&mut self, options: AddPlayerOptions) -> Option<usize> {
        if self.players.iter().any(|p| p.id == options.id) {
            return None;
        }
        if self.players.len() >= self.max_players {
            if options.is_ai {
                return None;
            }
            // A finished room keeps its AI roster until the host restarts.
            // Replace one AI so humans can still join the next match.
            let ai_index = self.players.iter().position(|p| p.is_ai)?;
            self.players.remove(ai_index);
        }

        let spawn_index = options.spawn_index.unwrap_or_else(|| {
            let mut candidate = 0usize;
            while self.players.iter().any(|p| p.spawn_index == candidate) {
                candidate += 1;
            }
            candidate
        });
        self.spawn_counter = self.spawn_counter.max(spawn_index + 1);
        let spawn = get_spawn_point(spawn_index);
        let wants_host = options.is_host.unwrap_or(false);
        let is_host = wants_host && self.get_host_id().is_none();

        let team = if self.mode == GameMode::Ffa {
            0
        } else {
            let red = self.players.iter().filter(|p| p.team == 1).count();
            if self.mode == GameMode::Zombie || red * 2 <= self.players.len() {
                1
            } else {
                2
            }
        };
        let player = SimPlayer {
            flight: None,
            z: 0.,
            climb: 0,
            team,
            level: 0,
            gold: 0,
            driving: false,
            skin: 0,
            mana: MAX_MANA,
            missiles_left: 0,
            next_missile_at: 0.,
            shield: 0,
            frenzy: 0,
            barrage: 0,
            storm: 0,
            buff: Buff::None,
            buff_until: 0.,
            vitality_level: 0,
            vehicle_id: None,
            vehicle_kind: None,
            vehicle_seat: None,
            vehicle_fuel: 0.0,
            interacting: false,
            upgrading: false,
            was_blocking: false,
            parry_until: 0.,
            parry_ready: 0.,
            spin_until: 0.,
            draw_start: None,
            swing: None,
            seal: None,
            id: options.id,
            name: options.name,
            color: options.color,
            is_ai: options.is_ai,
            connected: options.connected.unwrap_or(true),
            is_host,
            x: spawn.x,
            y: spawn.y,
            vx: 0.0,
            vy: 0.0,
            push_vx: 0.0,
            push_vy: 0.0,
            aim: 0.0,
            spawn_index,
            health: ARENA.max_health,
            max_health: ARENA.max_health,
            weapon_index: DEFAULT_WEAPON_INDEX,
            ammo: WEAPONS.iter().map(|w| w.max_ammo).collect(),
            next_attack_at: 0.0,
            burst_count: 0,
            last_burst_at: 0.,
            attack_until: 0.0,
            reload_end_at: 0.0,
            hit_until: 0.0,
            protected_until: self.server_time + ARENA.spawn_protection_ms,
            last_input_at: self.server_time,
            state: PlayerAnimState::Idle,
            is_dead: false,
            respawn_at: 0.0,
            kills: 0,
            deaths: 0,
            input: MoveInput::default(),
            last_processed_seq: -1,
            ai: create_ai_state(AiDifficulty::Normal),
        };

        self.players.push(player);
        Some(self.players.len() - 1)
    }

    /// 真人与 AI 双向接管槽位：保留位置、血量与战绩，只替换身份。
    /// 用于“允许中途加入”的房间，不打断进行中的对局。
    pub fn transfer_slot(
        &mut self,
        old_id: &str,
        id: String,
        name: String,
        color: u32,
        bot: Option<AiDifficulty>,
    ) -> Option<usize> {
        let index = self
            .players
            .iter()
            .position(|player| player.id == old_id && player.is_ai == bot.is_none())?;
        if self.players.iter().any(|player| player.id == id) {
            return None;
        }
        for v in &mut self.vehicles {
            for seat in [&mut v.driver_id, &mut v.passenger_id] {
                if seat.as_deref() == Some(old_id) {
                    *seat = Some(id.clone());
                }
            }
        }
        for s in &mut self.strikes {
            if s.owner == old_id {
                s.owner = id.clone();
            }
        }
        // 原玩家在飞的子弹不能无主：否则命中结算找不到攻击者。
        self.bullets.retain(|bullet| bullet.owner_id != old_id);

        let server_time = self.server_time;
        let player = &mut self.players[index];
        let difficulty = bot.unwrap_or(player.ai.difficulty);
        player.id = id;
        player.name = name;
        player.color = color;
        player.is_ai = bot.is_some();
        if player.skin != 0 {
            player.set_skin(0);
        }
        player.connected = true;
        player.is_host = false;
        player.input = MoveInput::default();
        player.last_processed_seq = -1;
        player.last_input_at = server_time;
        player.ai = create_ai_state(difficulty);
        Some(index)
    }

    /// 加载固定岛屿（倒计时阶段即广播给客户端）。
    pub fn regenerate_map(&mut self) {
        let map = island();
        self.obstacles = map.obstacles;
        self.houses = map.houses;
        self.refresh_navigation();
    }

    fn destroy_cover(&mut self, index: usize) {
        let o = self.obstacles.remove(index);
        self.events.push(SimEvent::CoverDestroyed {
            kind: o.kind,
            x: o.x,
            y: o.y,
        });
        self.refresh_navigation();
    }

    fn refresh_navigation(&mut self) {
        self.nav = NavGrid::build(&self.obstacles);
        for player in &mut self.players {
            player.ai.path.clear();
            player.ai.path_index = 0;
            player.ai.path_goal = None;
            player.ai.cover_until = 0.0;
        }
    }

    pub fn map(&self) -> GameMap {
        GameMap {
            season: super::map::MAP_ID.into(),
            roads: super::map::roads(),
            width: ARENA.width,
            height: ARENA.height,
            obstacles: self.obstacles.clone(),
            houses: self.houses.clone(),
        }
    }

    /// 两点之间是否没有障碍物阻挡（AI 视线/寻路使用）。
    pub fn path_clear(&self, x1: f64, y1: f64, x2: f64, y2: f64, padding: f64) -> bool {
        !self
            .obstacles
            .iter()
            .any(|obstacle| segment_rect_t(x1, y1, x2, y2, obstacle, padding).is_some())
    }

    pub fn remove_player(&mut self, player_id: &str) {
        if let Some(index) = self.get_player_index(player_id) {
            self.leave_vehicle(index);
        }
        let before = self.players.len();
        self.players.retain(|p| p.id != player_id);
        if self.players.len() == before {
            return;
        }
        self.strikes.retain(|s| s.owner != player_id);
        self.bullets.retain(|b| b.owner_id != player_id);
    }

    pub fn get_player_index(&self, player_id: &str) -> Option<usize> {
        self.players.iter().position(|p| p.id == player_id)
    }

    pub fn get_player(&self, player_id: &str) -> Option<&SimPlayer> {
        self.players.iter().find(|p| p.id == player_id)
    }

    pub fn get_human_count(&self) -> usize {
        self.players.iter().filter(|p| !p.is_ai).count()
    }

    pub fn get_host_id(&self) -> Option<&str> {
        self.players
            .iter()
            .find(|p| p.is_host)
            .map(|p| p.id.as_str())
    }

    pub fn set_host(&mut self, player_id: &str, is_host: bool) {
        if is_host {
            for player in &mut self.players {
                player.is_host = player.id == player_id;
            }
            return;
        }
        if let Some(player) = self.players.iter_mut().find(|p| p.id == player_id) {
            player.is_host = false;
        }
    }

    pub fn update_roster(
        &mut self,
        difficulty: AiDifficulty,
        teams: &std::collections::HashMap<String, u8>,
    ) {
        for player in &mut self.players {
            if let Some(&team) = teams.get(&player.id).filter(|&&team| team != player.team) {
                player.team = team;
                // Shots fired before a switch must not score for the new side.
                self.bullets.retain(|b| b.owner_id != player.id);
            }
            if player.is_ai {
                if let Some((name, _)) = player.name.split_once('·') {
                    player.name = format!("{}·{}", name, difficulty.label());
                }
                // A cached target may now be an ally. Re-evaluate immediately.
                player.ai = create_ai_state(difficulty);
            }
        }
    }

    pub fn set_connected(&mut self, player_id: &str, connected: bool) {
        if let Some(player) = self.players.iter_mut().find(|p| p.id == player_id) {
            player.connected = connected;
        }
    }

    pub fn set_input(&mut self, player_id: &str, seq: i64, input: &MoveInput) -> bool {
        let Some(player) = self.players.iter_mut().find(|p| p.id == player_id) else {
            return false;
        };
        if seq <= player.last_processed_seq {
            return false;
        }
        if player.input.touch_draw == Some(true) && input.touch_draw.is_none() {
            player.draw_start = None;
        }
        player.input = sanitize_input(input);
        if !player.can_equip(player.input.weapon_index) {
            player.input.weapon_index = player.weapon_index;
        }
        if player.is_dead {
            if let Some(skin @ (0 | FIRE_MAGE..=TEMPEST)) = input.respawn_skin {
                player.set_skin(skin);
                player.color = [
                    0xffa65e, 0, 0, 0, 0xff784e, 0x454875, 0x449770, 0xc55b46, 0x6489bc, 0x89b64b,
                    0x8867ce,
                ][skin as usize];
            }
            player.input = MoveInput {
                weapon_index: player.weapon_index,
                ..Default::default()
            };
        }
        player.last_processed_seq = seq;
        player.last_input_at = self.server_time;
        true
    }

    pub fn start_match(&mut self) {
        self.reset_round(GameStatus::Playing);
        self.next_pack_at = ARENA.health_pack_spawn_ms;

        for player in &mut self.players {
            player.gold = 10;
            player.protected_until = ARENA.spawn_protection_ms;
        }
        self.start_island();
        for _ in 0..ARENA.initial_health_packs {
            self.spawn_pack();
        }
    }

    pub fn reset_to_waiting(&mut self) {
        self.reset_round(GameStatus::Waiting);
        self.next_pack_at = 0.0;
        self.defense = Defense::default();
    }

    fn reset_round(&mut self, status: GameStatus) {
        self.status = status;
        self.tick = 0;
        self.server_time = 0.0;
        self.winner_id = None;
        self.winner_name = None;
        self.events.clear();
        self.kill_feed.clear();
        self.bullets.clear();
        self.packs.clear();
        self.bullet_serial = 0;
        self.pack_serial = 0;
        self.coins.clear();
        self.strikes.clear();
        self.monsters.clear();
        self.trees.clear();
        self.searched_houses.clear();
        self.vehicles.clear();
        self.team_scores = [0, 0];
        self.vehicle_serial = 0;

        for player in &mut self.players {
            reset_player(player);
        }
    }

    pub fn step(&mut self, delta_seconds: f64) {
        if self.status != GameStatus::Playing {
            return;
        }
        if !delta_seconds.is_finite() || delta_seconds <= 0.0 {
            return;
        }
        let dt = delta_seconds.min(MAX_STEP_SECONDS);
        self.tick += 1;
        let previous = self.server_time;
        self.server_time += dt * 1000.0;
        if (previous / 20000.).floor() < (self.server_time / 20000.).floor() {
            for p in &mut self.players {
                if p.connected && !p.is_dead {
                    p.gold += 5;
                }
            }
        }
        // Run the AI every tick: cheap target decisions are rate-limited
        // inside `update_ai`, while aim/dodge/steering need every frame.
        self.update_ai(dt);

        let mut index = 0;
        while index < self.players.len() {
            if self.players[index].buff_until <= self.server_time {
                self.players[index].buff = Buff::None;
                self.players[index].buff_until = 0.;
            }
            if self.players[index].is_dead {
                let player = &mut self.players[index];
                player.vx = 0.0;
                player.vy = 0.0;
                player.push_vx = 0.0;
                player.push_vy = 0.0;
                player.state = PlayerAnimState::Idle;
                if self.server_time >= player.respawn_at {
                    self.respawn_player(index);
                }
                index += 1;
                continue;
            }

            if !self.players[index].connected {
                let player = &mut self.players[index];
                player.vx = 0.0;
                player.vy = 0.0;
                player.push_vx = 0.0;
                player.push_vy = 0.0;
                player.state = PlayerAnimState::Idle;
                index += 1;
                continue;
            }

            if !self.players[index].is_ai
                && self.server_time - self.players[index].last_input_at > ARENA.input_timeout_ms
            {
                let weapon_index = self.players[index].weapon_index;
                self.players[index].input = MoveInput {
                    weapon_index,
                    ..MoveInput::default()
                };
            }

            if self.players[index].uses_mana() {
                self.update_magic(index, dt);
            }
            if self.step_flight(index, dt) {
                if self.is_finished() {
                    return;
                }
                index += 1;
                continue;
            }
            self.interactions(index);
            if !self.step_ladder(index, dt) {
                self.update_player(index, dt);
                self.advance_swing(index);
            }
            if self.status != GameStatus::Playing {
                return;
            }
            index += 1;
        }
        if self.status != GameStatus::Playing {
            return;
        }
        self.resolve_strikes();
        if self.is_finished() {
            return;
        }
        self.tick_equipment();
        self.tick_vehicles(dt);
        self.update_vehicle_rams();
        if self.status != GameStatus::Playing {
            return;
        }
        self.update_trees();

        self.update_monsters(dt);
        self.update_bullets(dt);
        if self.status != GameStatus::Playing {
            return;
        }
        self.collect_coins();
        self.update_packs();
        if self.mode == GameMode::Ffa {
            self.check_match_end();
        } else {
            self.check_teams();
        }
    }

    pub fn drain_events(&mut self) -> Vec<SimEvent> {
        std::mem::take(&mut self.events)
    }

    pub fn is_playing(&self) -> bool {
        self.status == GameStatus::Playing
    }

    pub fn is_finished(&self) -> bool {
        self.status == GameStatus::Finished
    }

    fn check_match_end(&mut self) {
        if self.server_time >= ARENA.match_duration_ms {
            self.finish_match();
            return;
        }
        if self.players.iter().any(|p| p.kills >= ARENA.score_limit) {
            self.finish_match();
        }
    }

    fn finish_match(&mut self) {
        if self.status != GameStatus::Playing {
            return;
        }
        self.status = GameStatus::Finished;

        let mut winner_index: Option<usize> = None;
        let mut tied = false;
        for (index, player) in self.players.iter().enumerate() {
            match winner_index {
                None => {
                    winner_index = Some(index);
                    tied = false;
                }
                Some(current_index) => {
                    let current = &self.players[current_index];
                    if player.kills > current.kills
                        || (player.kills == current.kills && player.deaths < current.deaths)
                    {
                        winner_index = Some(index);
                        tied = false;
                    } else if player.kills == current.kills && player.deaths == current.deaths {
                        tied = true;
                    }
                }
            }
        }

        let winner = if tied {
            None
        } else {
            winner_index.map(|index| &self.players[index])
        };
        self.winner_id = winner.map(|p| p.id.clone());
        self.winner_name = winner.map(|p| p.name.clone()).or_else(|| {
            if tied {
                Some("平局".to_string())
            } else {
                None
            }
        });
        self.events.push(SimEvent::MatchOver {
            winner_id: self.winner_id.clone().unwrap_or_default(),
            winner_name: self.winner_name.clone().unwrap_or_default(),
        });
    }
}

fn reset_player(player: &mut SimPlayer) {
    player.shield = 0;
    player.frenzy = 0;
    player.barrage = 0;
    player.storm = 0;
    player.buff = Buff::None;
    player.buff_until = 0.;
    player.was_blocking = false;
    player.parry_until = 0.;
    player.parry_ready = 0.;
    player.spin_until = 0.;
    player.draw_start = None;
    player.swing = None;
    player.seal = None;
    player.level = 0;
    player.gold = 0;
    player.interacting = false;
    player.upgrading = false;
    let spawn = get_spawn_point(player.spawn_index);
    player.z = 0.;
    player.climb = 0;
    player.flight = None;
    player.x = spawn.x;
    player.y = spawn.y;
    player.vx = 0.0;
    player.vy = 0.0;
    player.push_vx = 0.0;
    player.push_vy = 0.0;
    player.aim = 0.0;
    player.weapon_index = starting_weapon(player.skin);
    player.ammo = WEAPONS.iter().map(|w| w.max_ammo).collect();
    player.mana = MAX_MANA;
    player.missiles_left = 0;
    player.next_attack_at = 0.0;
    player.burst_count = 0;
    player.last_burst_at = 0.;
    player.attack_until = 0.0;
    player.reload_end_at = 0.0;
    player.hit_until = 0.0;
    player.protected_until = 0.0;
    player.last_input_at = 0.0;
    player.state = PlayerAnimState::Idle;
    player.is_dead = false;
    player.respawn_at = 0.0;
    player.kills = 0;
    player.deaths = 0;
    player.vitality_level = 0;
    player.max_health = ARENA.max_health;
    player.health = ARENA.max_health;
    player.clear_vehicle();
    player.input = MoveInput {
        weapon_index: player.weapon_index,
        ..MoveInput::default()
    };
    player.last_processed_seq = -1;
    let difficulty = player.ai.difficulty;
    player.ai = create_ai_state(difficulty);
}

#[cfg(test)]
mod tests;
