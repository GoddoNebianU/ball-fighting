use crate::sim::types::GameMode;
use std::time::Instant;

use crate::protocol::{
    GameEventsPayload, GameOverPayload, GameOverScore, GameStartedPayload, RoomPlayerInfo,
    RoomSettings,
};
use crate::sim::config::ARENA;
use crate::sim::types::{AiDifficulty, GameMap, GameSnapshot, GameStatus, MoveInput};
use crate::sim::world::{AddPlayerOptions, World};

const FIXED_STEP_SECONDS: f64 = 1.0 / ARENA.tick_rate as f64;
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
}

pub struct GameRoom {
    id: String,
    name: String,
    password: Option<String>,
    is_private: bool,
    max_players: usize,
    world: World,
    host_id: Option<String>,
    loop_running: bool,
    ai_difficulty: AiDifficulty,
    ai_difficulties: Vec<AiDifficulty>,
    allow_ai_takeover: bool,
    countdown_generation: u64,
    last_tick_at: Instant,
    accumulator: f64,
    snapshot_tick: u64,
    rate_since: Instant,
    rate_steps: u64,
    pub tick_hz: Option<u64>,
}

// AI IDs end in their zero-based refill slot. Human IDs never enter this lookup.
fn bot_slot(id: &str) -> Option<usize> {
    id.strip_prefix("ai_")?.rsplit_once('_')?.1.parse().ok()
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
            is_private: false,
            max_players: max_players.clamp(2, ARENA.max_players),
            world: World::new(max_players),
            host_id: None,
            loop_running: false,
            ai_difficulty,
            ai_difficulties: vec![],
            allow_ai_takeover,
            countdown_generation: 0,
            last_tick_at: Instant::now(),
            accumulator: 0.0,
            snapshot_tick: 0,
            rate_since: Instant::now(),
            rate_steps: 0,
            tick_hz: None,
        }
    }

    pub fn configure(&mut self, mode: GameMode) {
        self.world.mode = mode;
    }
    pub fn mode(&self) -> GameMode {
        self.world.mode
    }
    pub fn map_id(&self) -> String {
        crate::sim::map::layout(self.mode()).id.into()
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

    pub fn ai_difficulties(&self) -> &[AiDifficulty] {
        &self.ai_difficulties
    }

    fn tier(&self, slot: usize) -> AiDifficulty {
        self.ai_difficulties
            .get(slot)
            .copied()
            .unwrap_or(self.ai_difficulty)
    }

    pub fn set_ai_difficulties(&mut self, tiers: Vec<AiDifficulty>) -> bool {
        if !tiers.is_empty() && tiers.len() != self.max_players - 1 {
            return false;
        }
        self.ai_difficulties = tiers;
        true
    }

    pub fn allow_ai_takeover(&self) -> bool {
        self.allow_ai_takeover
    }

    /// Validate the entire proposed roster first so two players can swap teams
    /// without producing a transient empty side or partially applying settings.
    pub fn update_settings(&mut self, settings: RoomSettings) -> bool {
        if settings.teams.is_empty()
            && settings.allow_ai_takeover.is_none()
            && settings.ai_difficulty.is_none()
            && settings.ai_difficulties.is_none()
        {
            return false;
        }
        if !settings.teams.is_empty() {
            if self.mode() != GameMode::Team
                || settings
                    .teams
                    .iter()
                    .any(|(id, team)| !matches!(team, 1 | 2) || self.world.get_player(id).is_none())
            {
                return false;
            }
            let players = &self.world.players;
            if players.len() == self.max_players
                || matches!(self.status(), GameStatus::Countdown | GameStatus::Playing)
            {
                for team in [1, 2] {
                    if !players
                        .iter()
                        .any(|p| settings.teams.get(&p.id).copied().unwrap_or(p.team) == team)
                    {
                        return false;
                    }
                }
            }
        }
        let edit_ai = settings.ai_difficulty.is_some() || settings.ai_difficulties.is_some();
        if edit_ai && !self.set_ai_difficulties(settings.ai_difficulties.unwrap_or_default()) {
            return false;
        }
        if let Some(allow) = settings.allow_ai_takeover {
            self.allow_ai_takeover = allow;
        }
        if edit_ai || !settings.teams.is_empty() {
            self.ai_difficulty = settings.ai_difficulty.unwrap_or(self.ai_difficulty);
            let tiers = &self.ai_difficulties;
            self.world.update_roster(
                |id| {
                    bot_slot(id)
                        .and_then(|i| tiers.get(i))
                        .copied()
                        .unwrap_or(self.ai_difficulty)
                },
                &settings.teams,
            );
        }
        true
    }

    pub fn can_take_over_ai(&self) -> bool {
        self.allow_ai_takeover
            && matches!(self.status(), GameStatus::Countdown | GameStatus::Playing)
            && self.world.players.iter().any(|player| player.is_ai)
    }

    pub fn has_password(&self) -> bool {
        self.password.is_some()
    }

    pub fn is_private(&self) -> bool {
        self.is_private
    }

    pub fn set_private(&mut self, private: bool) {
        self.is_private = private;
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

        self.world.players[index].set_skin(config.skin);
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
                .transfer_slot(&ai_id, player_id, config.name, config.color, None)
        else {
            return false;
        };
        self.world.players[index].set_skin(config.skin);
        true
    }

    pub fn remove_player(&mut self, player_id: &str) {
        let was_host = self.host_id.as_deref() == Some(player_id);
        let mut replaced = false;
        if self.allow_ai_takeover && self.world.is_playing() && self.player_count() > 1 {
            if let Some((i, id)) = (0..self.max_players)
                .map(|i| (i, format!("ai_{}_{}", self.id, i)))
                .find(|(_, id)| self.world.get_player(id).is_none())
            {
                let tier = self.tier(i);
                let name = format!("AI {}·{}", i + 1, tier.label());
                replaced = self
                    .world
                    .transfer_slot(
                        player_id,
                        id,
                        name,
                        AI_COLORS[i % AI_COLORS.len()],
                        Some(tier),
                    )
                    .is_some();
            }
        }
        if !replaced {
            self.world.remove_player(player_id);
        }
        if self.status() == GameStatus::Countdown && self.player_count() > 0 {
            self.fill_with_ai();
        }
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
                ai_slot: None,
                team: 0,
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
            ai_slot: bot_slot(player_id),
            team: player.team,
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

    fn reset_for_match(&mut self) -> u64 {
        self.loop_running = false;
        self.countdown_generation = self.countdown_generation.wrapping_add(1);
        self.last_tick_at = Instant::now();
        self.accumulator = 0.0;
        self.snapshot_tick = 0;
        self.rate_since = self.last_tick_at;
        self.rate_steps = 0;
        self.tick_hz = None;

        for i in 0..self.world.players.len() {
            if self.world.players[i].is_ai {
                self.world.roll_bot_class(i);
            }
        }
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
        self.rate_since = self.last_tick_at;
        self.rate_steps = 0;
        self.tick_hz = None;
    }

    fn fill_with_ai(&mut self) {
        // Keep existing AI identities and their host-assigned teams on restart.
        for i in 0..self.max_players {
            if self.world.players.len() >= self.max_players {
                break;
            }
            let id = format!("ai_{}_{}", self.id, i);
            if self.world.get_player(&id).is_some() {
                continue;
            }
            let tier = self.tier(i);
            let name = format!("AI {}·{}", i + 1, tier.label());
            let added = self.world.add_player(AddPlayerOptions {
                id,
                name,
                color: AI_COLORS[i % AI_COLORS.len()],
                is_ai: true,
                is_host: Some(false),
                connected: Some(true),
                spawn_index: None,
            });
            if let Some(index) = added {
                self.world.players[index].ai.difficulty = tier;
                self.world.roll_bot_class(index);
            }
        }
    }

    pub fn handle_input(&mut self, player_id: &str, seq: i64, input: &MoveInput) {
        if !self.world.is_playing() {
            return;
        }
        self.world.set_input(player_id, seq, input);
    }

    pub fn buy_shop_item(&mut self, player_id: &str, item: &str) -> bool {
        self.world.buy_shop_item(player_id, item)
    }

    pub fn begin_match(&mut self) -> Option<GameStartedPayload> {
        if self.world.status != GameStatus::Countdown {
            return None;
        }
        self.world.start_match();
        let snapshot = self.world.get_snapshot();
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

        // Count completed simulation steps against wall time, including stalls.
        self.rate_steps += steps as u64;
        let elapsed = now.duration_since(self.rate_since).as_secs_f64();
        if elapsed >= 1.0 {
            self.tick_hz = Some((self.rate_steps as f64 / elapsed).round() as u64);
            self.rate_steps = 0;
            self.rate_since = now;
        }

        self.snapshot_tick += steps as u64;
        let finished = self.world.is_finished();
        if finished || self.snapshot_tick >= SNAPSHOT_EVERY_TICKS {
            self.snapshot_tick %= SNAPSHOT_EVERY_TICKS;
            let snapshot = self.world.get_snapshot();
            let events = self.world.drain_events();
            if !events.is_empty() {
                output.events = Some(GameEventsPayload { events });
            }
            if finished {
                output.game_over = Some(Self::build_game_over(&snapshot));
                self.loop_running = false;
            }
            output.snapshot = Some(snapshot);
        }
        output
    }

    fn build_game_over(snapshot: &GameSnapshot) -> GameOverPayload {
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
            winner_id: snapshot.winner_id.clone().unwrap_or_default(),
            winner_name: snapshot.winner_name.clone().unwrap_or_default(),
            scores,
        }
    }

    pub fn destroy(&mut self) {
        self.loop_running = false;
        self.countdown_generation = self.countdown_generation.wrapping_add(1);
        self.world.reset_to_waiting();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn room(mode: GameMode, size: usize) -> GameRoom {
        let mut room = GameRoom::new(
            "r".into(),
            "test".into(),
            None,
            size,
            AiDifficulty::Normal,
            true,
        );
        room.configure(mode);
        for id in ["a", "b"] {
            assert!(room.add_player(
                id.into(),
                RoomPlayerConfig {
                    name: id.into(),
                    skin: 0,
                    color: 0
                },
                id == "a"
            ));
        }
        room
    }

    #[test]
    fn final_frame_flushes_once_even_between_snapshot_ticks() {
        for counter in [0, SNAPSHOT_EVERY_TICKS - 1] {
            let mut r = room(GameMode::Ffa, 2);
            r.start_game().unwrap();
            r.begin_match().unwrap();
            r.mark_loop_running();
            r.snapshot_tick = counter;
            r.world.players[0].kills = ARENA.score_limit;
            let now = r.last_tick_at + std::time::Duration::from_millis(18);
            let frame = r.tick(now);
            let snapshot = frame.snapshot.unwrap();
            let result = frame.game_over.unwrap();
            assert_eq!(snapshot.status, GameStatus::Finished);
            assert_eq!(result.winner_id, "a");
            assert_eq!(result.scores[0].kills, snapshot.players[0].kills);
            assert!(frame.events.is_some());
            assert!(!r.loop_running());
            let next = r.tick(now);
            assert!(next.snapshot.is_none() && next.events.is_none() && next.game_over.is_none());
        }
    }

    #[test]
    fn tick_rate_counts_steps_even_when_a_stall_exceeds_the_catch_up_limit() {
        let mut r = room(GameMode::Team, 2);
        r.start_game().unwrap();
        r.begin_match().unwrap();
        r.mark_loop_running();
        let start = r.last_tick_at;
        for i in 1..=50 {
            r.tick(start + std::time::Duration::from_millis(i * 20));
        }
        assert_eq!(r.tick_hz, Some(60));
        r.tick(start + std::time::Duration::from_secs(2));
        assert_eq!(r.tick_hz, Some(MAX_STEPS_PER_FRAME as u64));
        r.mark_loop_running();
        assert_eq!(r.tick_hz, None);
    }

    #[test]
    fn leaving_returns_slot_to_ai_only_when_enabled() {
        for enabled in [true, false] {
            let mut r = room(GameMode::Team, 2);
            r.start_game().unwrap();
            r.begin_match().unwrap();
            r.allow_ai_takeover = enabled;
            r.ai_difficulty = AiDifficulty::Hard;
            r.world.players[1].health = 42.;
            r.mark_connected("b", false);
            assert!(!r.can_take_over_ai());
            r.remove_player("b");
            assert_eq!(r.player_count(), 1);
            assert_eq!(r.world.players.len(), if enabled { 2 } else { 1 });
            assert_eq!(r.can_take_over_ai(), enabled);
            if enabled {
                let bot = &r.world.players[1];
                assert!(bot.connected && bot.is_ai);
                assert_eq!(
                    (bot.team, bot.health, bot.ai.difficulty),
                    (2, 42., AiDifficulty::Hard)
                );
            }
        }
    }

    #[test]
    fn mixed_slots_survive_refills_edits_and_restarts() {
        use crate::sim::weapons::{starting_weapon, CLASSES};
        use AiDifficulty::*;
        let mut r = room(GameMode::Team, 5);
        r.world.rng = crate::rng::Rng::new(91);
        assert!(r.set_ai_difficulties(vec![Easy, Hard, Normal, Hard]));
        let patch = |data| serde_json::from_value(data).unwrap();
        assert!(!r.update_settings(patch(
            json!({"aiDifficulties":["hard"],"allowAiTakeover":false})
        )));
        assert!(r.allow_ai_takeover());
        r.start_game().unwrap();
        r.begin_match().unwrap();
        assert!(r.update_settings(patch(json!({"teams":{"a":2,"b":1}}))));
        r.remove_player("b");
        let mut seen = std::collections::HashSet::new();
        for _ in 0..32 {
            for b in r.world.players.iter().filter(|p| p.is_ai) {
                let slot = bot_slot(&b.id).unwrap();
                assert_eq!(b.ai.difficulty, [Easy, Hard, Normal, Hard][slot]);
                assert_eq!(b.weapon_index, starting_weapon(b.skin));
                seen.insert(b.skin);
            }
            r.world.status = GameStatus::Finished;
            r.start_game().unwrap();
            r.begin_match().unwrap();
        }
        assert!(CLASSES.iter().all(|k| seen.contains(k)));
        assert!(r.update_settings(patch(json!({"aiDifficulty":"normal"}))));
        assert!(r.ai_difficulties().is_empty());
        assert!(r.world.players.iter().all(|p| p.ai.difficulty == Normal));
    }

    #[test]
    fn settings_are_atomic_and_swaps_preserve_life_and_score() {
        let mut room = room(GameMode::Team, 2);
        room.start_game().unwrap();
        room.begin_match().unwrap();
        for teams in [json!({"a":2}), json!({"b":3}), json!({"unknown":1})] {
            let patch = json!({"teams": teams,"aiDifficulty":"hard","allowAiTakeover":false});
            assert!(!room.update_settings(serde_json::from_value(patch).unwrap()));
            assert!(room.allow_ai_takeover());
            assert_eq!(room.ai_difficulty(), AiDifficulty::Normal);
            assert_eq!(room.world.players[0].team, 1);
        }
        room.world.players[0].health = 42.;
        room.world.players[0].kills = 3;
        assert!(
            room.update_settings(serde_json::from_value(json!({"teams":{"a":2,"b":1}})).unwrap())
        );
        let a = &room.world.players[0];
        assert_eq!((a.team, a.health, a.kills), (2, 42., 3));
        assert_eq!(room.world.players[1].team, 1);
    }

    #[test]
    fn assignments_survive_fill_countdown_and_restart() {
        let mut room = room(GameMode::Team, 10);
        assert!(room.update_settings(serde_json::from_value(json!({"teams":{"b":1}})).unwrap()));
        room.start_game().unwrap();
        assert_eq!(room.world.players[2].team, 2);
        let teams: std::collections::HashMap<_, _> = room
            .world
            .players
            .iter()
            .skip(3)
            .map(|p| (p.id.clone(), 1))
            .collect();
        assert!(room.update_settings(serde_json::from_value(json!({"teams":teams})).unwrap()));
        room.begin_match().unwrap();
        assert!(
            room.update_settings(serde_json::from_value(json!({"aiDifficulty":"hard"})).unwrap())
        );
        for bot in room.world.players.iter().filter(|p| p.is_ai) {
            assert_eq!(bot.ai.difficulty, AiDifficulty::Hard);
            assert!(bot.name.ends_with("·困难"));
        }
        let roster = |r: &GameRoom| {
            r.world
                .players
                .iter()
                .map(|p| (p.id.clone(), p.team, p.x, p.y))
                .collect::<Vec<_>>()
        };
        let before = roster(&room);
        for (i, p) in room.world.players.iter().enumerate() {
            assert!(!room.world.players[..i]
                .iter()
                .any(|q| p.x == q.x && p.y == q.y));
        }
        room.world.status = GameStatus::Finished;
        room.start_game().unwrap();
        room.begin_match().unwrap();
        assert_eq!(before, roster(&room));
    }

    #[test]
    fn ffa_rejects_team_edits_but_accepts_partial_legacy_settings() {
        let mut room = room(GameMode::Ffa, 4);
        assert!(!room.update_settings(serde_json::from_value(json!({"teams":{"a":1}})).unwrap()));
        assert!(
            room.update_settings(serde_json::from_value(json!({"allowAiTakeover":false})).unwrap())
        );
        assert!(!room.allow_ai_takeover());
        assert_eq!(room.players_info()[0].team, 0);
    }
}
