use super::*;
fn create_ai_state(difficulty: AiDifficulty) -> AiState {
    AiState {
        difficulty,
        strafe_dir: 1,
        ..AiState::default()
    }
}

impl World {
    pub(crate) fn roll_bot_class(&mut self, i: usize) {
        debug_assert!(self.players[i].is_ai);
        let skin = CLASSES[(self.rng.random() * CLASSES.len() as f64) as usize];
        self.players[i].set_skin(skin);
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
            offense: Socket::default(),
            defense: Socket::default(),
            streak: 0,
            contributors: Vec::new(),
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
            shield_ready_at: 0.,
            vehicle_ready_at: 0.,
            vitality_level: 0,
            vehicle_id: None,
            vehicle_kind: None,
            vehicle_seat: None,
            vehicle_fuel: 0.0,
            interacting: false,
            was_blocking: false,
            parry_until: 0.,
            parry_ready: 0.,
            spin_until: 0.,
            caught: 0,
            channel: None,
            leap: None,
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
        self.links
            .retain(|l| l.owner != old_id && l.target != old_id);
        self.strikes.retain(|s| s.owner != old_id || s.kind < FLAME);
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
        player.swing = None;
        player.set_skin(0);
        player.connected = true;
        player.is_host = false;
        player.input = MoveInput {
            weapon_index: player.weapon_index,
            ..Default::default()
        };
        player.last_processed_seq = -1;
        player.last_input_at = server_time;
        player.ai = create_ai_state(difficulty);
        if bot.is_some() {
            self.roll_bot_class(index);
        }
        Some(index)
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
        self.links
            .retain(|l| l.owner != player_id && l.target != player_id);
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
        tier: impl Fn(&str) -> AiDifficulty,
        teams: &std::collections::HashMap<String, u8>,
    ) {
        for player in &mut self.players {
            if let Some(&team) = teams.get(&player.id).filter(|&&team| team != player.team) {
                player.team = team;
                // Shots fired before a switch must not score for the new side.
                self.bullets.retain(|b| b.owner_id != player.id);
            }
            if player.is_ai {
                let difficulty = tier(&player.id);
                if teams.is_empty() && player.ai.difficulty == difficulty {
                    continue;
                }
                if let Some((name, _)) = player.name.split_once('·') {
                    player.name = format!("{}·{}", name, difficulty.label());
                }
                // A cached target may now be an ally. Re-evaluate immediately.
                player.ai = create_ai_state(difficulty);
            }
        }
    }

    pub fn set_connected(&mut self, player_id: &str, connected: bool) {
        if !connected {
            if let Some(i) = self.get_player_index(player_id) {
                if self.players[i].vehicle_id.is_some() {
                    self.leave_vehicle(i);
                }
            }
        }
        if let Some(player) = self.players.iter_mut().find(|p| p.id == player_id) {
            player.connected = connected;
        }
    }
}
pub(super) fn reset_player(player: &mut SimPlayer) {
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
    player.caught = 0;
    player.channel = None;
    player.leap = None;
    player.swing = None;
    player.seal = None;
    player.level = 0;
    player.offense = Socket::default();
    player.defense = Socket::default();
    player.streak = 0;
    player.contributors.clear();
    player.gold = 0;
    player.interacting = false;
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
    player.shield_ready_at = 0.;
    player.vehicle_ready_at = 0.;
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
