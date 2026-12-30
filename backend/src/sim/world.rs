mod explosions;
mod interactions;
mod monsters;
mod roster;
use super::terrain::elevation;
#[cfg(test)]
mod arena;
mod bot_skills;
mod channels;
#[cfg(test)]
mod class_league;
mod classes;
mod collision;
mod combat;
mod conduction;
mod damage;
mod defense;
mod fleet;
mod flight;
mod garage;
mod melee;
mod objectives;
mod player_tick;
mod projectiles;
mod supplies;
mod techniques;
use super::types::{Buff, Equipment, Rig};
mod effects;
use effects::*;
mod economy;
mod fields;
mod island_rules;
mod magic;
#[cfg(test)]
mod map_lab;
#[cfg(test)]
mod metrics;
mod shop;
use super::types::{Module, Socket};
mod snapshot;
mod strikes;
pub(crate) use fields::FIELD_RADIUS;
use fields::*;
mod ram;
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
use super::movement::{
    clear_hull, move_hull, resolve_obstacles, step_movement, step_vehicle_motion, MovementOptions,
};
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
    pub(crate) role_offset: usize,
    pub(crate) style_offset: usize,
    camp_seed: u64,
    pub mode: GameMode,
    pub(crate) defense: Defense,
    next_spawn_at: f64,
    pub(crate) monsters: Vec<Monster>,
    pub(crate) trees: Vec<Tree>,
    pub(crate) houses: Vec<House>,
    pub(crate) searched_houses: Vec<String>,
    coins: Vec<Point>,
    pub(crate) strikes: Vec<Strike>,
    links: Vec<Link>,
    pub(crate) vehicles: Vec<Vehicle>,
    team_scores: [u32; 2],
    pub players: Vec<SimPlayer>,
    pub bullets: Vec<SimBullet>,
    pub packs: Vec<SimPack>,
    pub obstacles: Vec<Obstacle>,
    pub(crate) field: super::types::BattlefieldState,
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
    depot_ready: [f64; 4],
    next_pack_at: f64,
    next_drop_at: f64,
    drop_index: usize,
    pub(crate) rng: Rng,
    pub(crate) nav: NavGrid,
}

impl World {
    pub(crate) fn near_shop(&self, x: f64, y: f64) -> bool {
        shop::in_range(&self.shops(), x, y)
    }

    pub fn new(max_players: usize) -> Self {
        Self::with_seed(max_players, rand::random())
    }

    /// Deterministic world used by tests and the AI benchmark.
    pub fn with_seed(max_players: usize, seed: u64) -> Self {
        Self {
            #[cfg(test)]
            metrics: None,
            #[cfg(test)]
            tactics: Default::default(),
            role_offset: (seed % 8) as usize,
            style_offset: (seed % 5) as usize,
            camp_seed: seed,
            mode: GameMode::Ffa,
            defense: Defense::default(),
            next_spawn_at: 0.,
            monsters: Vec::new(),
            trees: Vec::new(),
            houses: Vec::new(),
            searched_houses: Vec::new(),
            coins: vec![],
            strikes: vec![],
            links: vec![],
            vehicles: Vec::new(),
            team_scores: [0, 0],
            players: Vec::new(),
            bullets: Vec::new(),
            packs: Vec::new(),
            obstacles: Vec::new(),
            field: Default::default(),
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
            depot_ready: [0.; 4],
            next_pack_at: 0.0,
            next_drop_at: 8000.,
            drop_index: 0,
            rng: Rng::new(seed),
            nav: NavGrid::empty(),
        }
    }

    /// 加载固定岛屿（倒计时阶段即广播给客户端）。
    pub fn regenerate_map(&mut self) {
        let map = island(self.mode);
        self.field = map.state;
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
            season: super::map::layout(self.mode).id.into(),
            roads: super::map::layout(self.mode).roads(),
            decks: super::map::layout(self.mode).decks(),
            state: self.field.clone(),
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
        if !self.houses.is_empty()
            && matches!(self.status, GameStatus::Playing | GameStatus::Finished)
        {
            self.regenerate_map();
        }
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
        self.next_drop_at = 8000.;
        self.drop_index = self.style_offset;

        self.coins.clear();
        self.strikes.clear();
        self.links.clear();
        self.monsters.clear();
        self.trees.clear();
        self.searched_houses.clear();
        self.vehicles.clear();
        self.team_scores = [0, 0];
        self.vehicle_serial = 0;
        self.depot_ready = [0.; 4];

        for player in &mut self.players {
            roster::reset_player(player);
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
                if p.connected {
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
                self.players[index].draw_start = None;
                self.players[index].caught = 0;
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
        self.tick_effects(previous);
        if self.is_finished() {
            return;
        }
        self.resolve_strikes();
        if self.is_finished() {
            return;
        }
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
        self.update_objectives();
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

#[cfg(test)]
mod tests;
