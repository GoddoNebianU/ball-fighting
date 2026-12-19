use crate::sim::types::GameMode;
use std::time::Instant;

use crate::protocol::{
    GameEventsPayload, GameOverPayload, GameOverScore, GameStartedPayload, RoomPlayerInfo,
};
use crate::sim::config::ARENA;
use crate::sim::types::{AiDifficulty, GameMap, GameSnapshot, GameStatus, MoveInput};
use crate::sim::world::{AddPlayerOptions, World};

const FIXED_STEP_SECONDS: f64 = 1.0 / 60.0;
const MAX_STEPS_PER_FRAME: usize = 5;
const SNAPSHOT_EVERY_TICKS: u64 = (ARENA.tick_rate / ARENA.snapshot_rate) as u64;
pub const COUNTDOWN_SECONDS: u32 = 3;

const AI_COLORS: [u32; 10] = [
    0xff6b6b, 0x4ecdc4, 0xffe66d, 0x9b5de5, 0xf15bb5, 0x00bbf9, 0x00f5d4, 0xfee440, 0xf3722c,
    0x90be6d,
];

#[derive(Clone, Debug)]
pub struct RoomPlayerConfig {
    pub name: String,
    pub color: u32,
    pub skin: u8,
}

#[derive(Default)]
pub struct TickOutput {
    pub snapshot: Option<GameSnapshot>,
    pub events: Option<GameEventsPayload>,
    pub game_over: Option<GameOverPayload>,
    pub finished: bool,
}

pub struct GameRoom {
    id: String,
    name: String,
    password: Option<String>,
    max_players: usize,
    world: World,
    host_id: Option<String>,
    loop_running: bool,
    ai_difficulty: AiDifficulty,
    allow_ai_takeover: bool,
    countdown_generation: u64,
    last_snapshot: Option<GameSnapshot>,
    game_over_emitted: bool,
    last_tick_at: Instant,
    accumulator: f64,
    snapshot_tick: u64,
}

impl GameRoom {
    pub fn new(
        id: String,
        name: String,
        password: Option<String>,
        max_players: usize,
        ai_difficulty: AiDifficulty,
        allow_ai_takeover: bool,
    ) -> Self {
        Self {
            id,
            name,
            password,
            max_players: max_players.clamp(2, ARENA.max_players),
            world: World::new(max_players),
            host_id: None,
            loop_running: false,
            ai_difficulty,
            allow_ai_takeover,
            countdown_generation: 0,
            last_snapshot: None,
            game_over_emitted: false,
            last_tick_at: Instant::now(),
            accumulator: 0.0,
            snapshot_tick: 0,
        }
    }

    pub fn configure(&mut self, mode: GameMode, season: &str) {
        self.world.mode = mode;
        self.world.season = season.to_owned();
    }
    pub fn mode(&self) -> GameMode {
        self.world.mode
    }
    pub fn map_id(&self) -> String {
        self.world.season.clone()
    }
    pub fn id(&self) -> &str {
        &self.id
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    pub fn max_players(&self) -> usize {
        self.max_players
    }

    pub fn ai_difficulty(&self) -> AiDifficulty {
        self.ai_difficulty
    }

    pub fn allow_ai_takeover(&self) -> bool {
        self.allow_ai_takeover
    }

    pub fn set_allow_ai_takeover(&mut self, allow: bool) {
        self.allow_ai_takeover = allow;
    }

    pub fn has_ai(&self) -> bool {
        self.world.players.iter().any(|player| player.is_ai)
    }

    pub fn has_password(&self) -> bool {
        self.password.is_some()
    }

    pub fn check_password(&self, password: Option<&str>) -> bool {
        match &self.password {
            None => true,
            Some(expected) => password == Some(expected.as_str()),
        }
    }

    pub fn host_id(&self) -> Option<&str> {
        self.host_id.as_deref()
    }

    pub fn is_host(&self, player_id: &str) -> bool {
        self.host_id.as_deref() == Some(player_id)
    }

    pub fn status(&self) -> GameStatus {
        self.world.status
    }

    pub fn is_full(&self) -> bool {
        self.world.get_human_count() >= self.max_players
    }

    pub fn player_count(&self) -> usize {
        self.world.get_human_count()
    }

    pub fn get_snapshot(&self) -> GameSnapshot {
        self.world.get_snapshot()
    }

    pub fn map(&self) -> GameMap {
        self.world.map()
    }

    pub fn add_player(
        &mut self,
        player_id: String,
        config: RoomPlayerConfig,
        is_host: bool,
    ) -> bool {
        let Some(index) = self.world.add_player(AddPlayerOptions {
            id: player_id.clone(),
            name: config.name,
            color: config.color,
            is_ai: false,
            is_host: Some(is_host),
            connected: Some(true),
            spawn_index: None,
        }) else {
            return false;
        };

        self.world.players[index].skin = config.skin;
        if is_host || self.host_id.is_none() {
            self.set_host(&player_id);
        }
        true
    }

    /// 进行中的对局里让新玩家顶替一名 AI（优先顶替存活且击杀最少的）。
    pub fn takeover_ai(&mut self, player_id: String, config: RoomPlayerConfig) -> bool {
        let Some(ai_id) = self
            .world
            .players
            .iter()
            .filter(|player| player.is_ai)
            .min_by_key(|player| (player.is_dead, player.kills))
            .map(|player| player.id.clone())
        else {
            return false;
        };
        let Some(index) =
            self.world
                .replace_ai_with_player(&ai_id, player_id, config.name, config.color)
        else {
            return false;
        };
        self.world.players[index].skin = config.skin;
        true
    }

    pub fn remove_player(&mut self, player_id: &str) {
        let was_host = self.host_id.as_deref() == Some(player_id);
        self.world.remove_player(player_id);
        if was_host {
            self.host_id = None;
            self.transfer_host();
        }
    }

    pub fn mark_connected(&mut self, player_id: &str, connected: bool) {
        self.world.set_connected(player_id, connected);
    }

    pub fn transfer_host(&mut self) {
        let current = self.host_id.clone();
        let next = self
            .world
            .players
            .iter()
            .filter(|p| !p.is_ai && Some(&p.id) != current.as_ref())
            .find(|p| p.connected)
            .or_else(|| {
                self.world
                    .players
                    .iter()
                    .find(|p| !p.is_ai && Some(&p.id) != current.as_ref())
            })
            .map(|p| p.id.clone());

        if let Some(next) = next {
            self.set_host(&next);
        } else {
            if let Some(current) = current {
                self.world.set_host(&current, false);
            }
            self.host_id = None;
        }
    }

    fn set_host(&mut self, player_id: &str) {
        if let Some(previous) = self.host_id.clone() {
            if previous != player_id {
                self.world.set_host(&previous, false);
            }
        }
        self.host_id = Some(player_id.to_string());
        self.world.set_host(player_id, true);
    }

    pub fn players_info(&self) -> Vec<RoomPlayerInfo> {
        self.world
            .players
            .iter()
            .map(|player| self.player_info_from(&player.id))
            .collect()
    }

    pub fn player_info(&self, player_id: &str) -> Option<RoomPlayerInfo> {
        self.world.get_player(player_id)?;
        Some(self.player_info_from(player_id))
    }

    fn player_info_from(&self, player_id: &str) -> RoomPlayerInfo {
        let Some(player) = self.world.get_player(player_id) else {
            return RoomPlayerInfo {
                id: player_id.to_string(),
                name: "Unknown".to_string(),
                color: 0xffffff,
                skin: 0,
                is_ai: false,
                is_host: self.is_host(player_id),
                connected: false,
                kills: 0,
                deaths: 0,
            };
        };
        RoomPlayerInfo {
            id: player.id.clone(),
            name: player.name.clone(),
            color: player.color,
            skin: player.skin,
            is_ai: player.is_ai,
            is_host: self.is_host(&player.id),
            connected: player.connected,
            kills: player.kills,
            deaths: player.deaths,
        }
    }

    pub fn start_game(&mut self) -> Option<u64> {
        if matches!(
            self.world.status,
            GameStatus::Playing | GameStatus::Countdown
        ) {
            return None;
        }
        Some(self.reset_for_match())
    }

    pub fn restart_game(&mut self) -> Option<u64> {
        if matches!(
            self.world.status,
            GameStatus::Playing | GameStatus::Countdown
        ) {
            return None;
        }
        Some(self.reset_for_match())
    }

    fn reset_for_match(&mut self) -> u64 {
        self.loop_running = false;
        self.countdown_generation = self.countdown_generation.wrapping_add(1);
        self.game_over_emitted = false;
        self.last_snapshot = None;
        self.last_tick_at = Instant::now();
        self.accumulator = 0.0;
        self.snapshot_tick = 0;

        self.fill_with_ai();
        self.world.reset_to_waiting();
        self.world.regenerate_map();
        self.world.status = GameStatus::Countdown;
        self.countdown_generation
    }

    pub fn countdown_generation(&self) -> u64 {
        self.countdown_generation
    }

    pub fn loop_running(&self) -> bool {
        self.loop_running
    }

    pub fn mark_loop_running(&mut self) {
        self.loop_running = true;
        self.last_tick_at = Instant::now();
        self.accumulator = 0.0;
        self.snapshot_tick = 0;
    }

    fn fill_with_ai(&mut self) {
        self.world.players.retain(|player| !player.is_ai);
        let human_count = self.world.get_human_count();
        let ai_needed = self.max_players.saturating_sub(human_count);
        for i in 0..ai_needed {
            let name = format!("AI {}·{}", i + 1, self.ai_difficulty.label());
            let added = self.world.add_player(AddPlayerOptions {
                id: format!("ai_{}_{}", self.id, i),
                name,
                color: AI_COLORS[i % AI_COLORS.len()],
                is_ai: true,
                is_host: Some(false),
                connected: Some(true),
                spawn_index: None,
            });
            if let Some(index) = added {
                self.world.players[index].skin = (i % 4) as u8;
                self.world.players[index].ai.difficulty = self.ai_difficulty;
            }
        }
    }

    pub fn handle_input(&mut self, player_id: &str, seq: i64, input: &MoveInput) {
        if !self.world.is_playing() {
            return;
        }
        self.world.set_input(player_id, seq, input);
    }

    pub fn begin_match(&mut self) -> Option<GameStartedPayload> {
        if self.world.status != GameStatus::Countdown {
            return None;
        }
        self.world.start_match();
        self.game_over_emitted = false;
        let snapshot = self.world.get_snapshot();
        self.last_snapshot = Some(snapshot.clone());
        Some(GameStartedPayload {
            room_id: self.id.clone(),
            status: self.world.status,
            snapshot,
            map: self.world.map(),
        })
    }

    pub fn tick(&mut self, now: Instant) -> TickOutput {
        let mut output = TickOutput::default();
        if !self.loop_running {
            return output;
        }

        let mut frame_seconds = now.duration_since(self.last_tick_at).as_secs_f64();
        self.last_tick_at = now;
        if !frame_seconds.is_finite() || frame_seconds < 0.0 {
            frame_seconds = 0.0;
        }
        frame_seconds = frame_seconds.min(0.25);
        self.accumulator += frame_seconds;

        let mut steps = 0;
        while self.accumulator >= FIXED_STEP_SECONDS && steps < MAX_STEPS_PER_FRAME {
            if !self.world.is_playing() {
                break;
            }
            self.world.step(FIXED_STEP_SECONDS);
            self.accumulator -= FIXED_STEP_SECONDS;
            steps += 1;
        }
        if steps >= MAX_STEPS_PER_FRAME {
            self.accumulator = 0.0;
        }

        if steps > 0 {
            self.snapshot_tick += steps as u64;
            if self.snapshot_tick >= SNAPSHOT_EVERY_TICKS {
                self.snapshot_tick %= SNAPSHOT_EVERY_TICKS;
                let snapshot = self.world.get_snapshot();
                self.last_snapshot = Some(snapshot.clone());
                output.snapshot = Some(snapshot);
                let events = self.world.drain_events();
                if !events.is_empty() {
                    output.events = Some(GameEventsPayload { events });
                }
            }
        }

        if self.world.is_finished() && !self.game_over_emitted {
            self.game_over_emitted = true;
            let snapshot = self.world.get_snapshot();
            self.last_snapshot = Some(snapshot.clone());
            output.snapshot = Some(snapshot);
            let events = self.world.drain_events();
            if !events.is_empty() {
                output.events = Some(GameEventsPayload { events });
            }
            output.game_over = Some(self.build_game_over());
            output.finished = true;
            self.loop_running = false;
        }

        output
    }

    fn build_game_over(&self) -> GameOverPayload {
        let snapshot = self
            .last_snapshot
            .clone()
            .unwrap_or_else(|| self.world.get_snapshot());
        let scores = snapshot
            .players
            .iter()
            .map(|player| GameOverScore {
                id: player.id.clone(),
                name: player.name.clone(),
                kills: player.kills,
                deaths: player.deaths,
            })
            .collect();
        GameOverPayload {
            winner_id: self.world.winner_id.clone().unwrap_or_default(),
            winner_name: self.world.winner_name.clone().unwrap_or_default(),
            scores,
        }
    }

    pub fn destroy(&mut self) {
        self.loop_running = false;
        self.countdown_generation = self.countdown_generation.wrapping_add(1);
        self.game_over_emitted = true;
        self.last_snapshot = None;
        self.world.reset_to_waiting();
    }
}
