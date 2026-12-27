use super::*;

impl World {
    pub(crate) fn match_duration_ms(&self) -> f64 {
        if self.mode == GameMode::Zombie {
            480_000.
        } else {
            ARENA.match_duration_ms
        }
    }

    pub(super) fn start_defense(&mut self) {
        self.defense = Defense {
            base: Point { x: 550., y: 0. },
            health: 100,
            wave: 0,
            waves: 15,
            pending: 0,
            next_wave_at: 4000.,
        };
        self.next_spawn_at = 0.;
    }

    pub(super) fn tick_defense(&mut self, timed_out: bool) {
        self.monsters.retain(|m| m.health > 0.);
        let d = &mut self.defense;
        let cleared = d.pending == 0 && self.monsters.is_empty();
        let victory = cleared && d.wave == d.waves && d.health > 0;
        if victory || timed_out || d.health == 0 {
            self.status = GameStatus::Finished;
            let (id, name) = if victory {
                ("survivors", "幸存者")
            } else {
                ("zombies", "丧尸")
            };
            self.winner_id = Some(id.into());
            self.winner_name = Some(name.into());
            self.events.push(SimEvent::MatchOver {
                winner_id: id.into(),
                winner_name: name.into(),
            });
            return;
        }
        if cleared {
            if d.next_wave_at == 0. {
                d.next_wave_at = self.server_time + 5000.;
            }
            if self.server_time < d.next_wave_at {
                return;
            }
            d.wave += 1;
            d.pending = 3 * (2 + d.wave / 3 + self.players.len() as u8);
            d.next_wave_at = 0.;
            self.next_spawn_at = self.server_time;
        }
        if d.pending == 0 || self.server_time < self.next_spawn_at {
            return;
        }
        self.next_spawn_at = self.server_time + 1250. - f64::from(d.wave) * 35.;
        for y in [-95., 0., 95.] {
            let x = -950.;
            let kind = MonsterKind::Zombie;
            // The role tag travels in the existing monster ID, including on reconnect.
            let slot = (d.pending + d.wave) % 9;
            let (role, durability) = match slot {
                0 if d.wave.is_multiple_of(5) => ("brute", 4.0),
                1 if d.wave >= 6 => ("bloater", 1.4),
                2 if d.wave >= 4 => ("chef", 1.1),
                3 | 6 if d.wave >= 2 || slot == 3 => ("cop", 1.8),
                4 | 7 => ("runner", 0.7),
                _ => ("red_hoodie", 1.0),
            };
            let health = (kind.max_health() + f64::from(d.wave - 1) * 4.) * durability;
            self.monsters.push(Monster {
                id: format!("zombie-{}-{}-{role}", d.wave, d.pending),
                kind,
                ranged: role == "bloater",
                home: Point { x, y },
                x,
                y,
                health,
                max_health: health,
                ..Monster::default()
            });
            d.pending -= 1;
        }
    }
}
