use super::*;

fn spawn_role(wave: u8, pending: u8) -> (&'static str, f64) {
    let slot = (pending + wave) % 9;
    match slot {
        0 if wave.is_multiple_of(5) => ("brute", 4.0),
        1 if wave >= 6 => ("bloater", 1.4),
        2 if wave >= 4 => ("chef", 1.1),
        3 | 6 if wave >= 2 || slot == 3 => ("cop", 1.8),
        4 | 7 => ("runner", 0.7),
        _ => ("red_hoodie", 1.0),
    }
}
impl World {
    pub(super) fn radar_contacts(&self) -> u16 {
        let d = &self.defense;
        if self.mode != GameMode::Zombie || (d.pending == 0 && d.wave >= d.waves) {
            return 0;
        }
        let (wave, pending) = if d.pending > 0 {
            (d.wave, d.pending)
        } else {
            let next = d.wave + 1;
            (next, 3 * (2 + next / 3 + self.players.len() as u8))
        };
        (0..3).fold(0, |code, i| {
            code * 10
                + match spawn_role(wave, pending - i).0 {
                    "runner" => 2,
                    "cop" => 3,
                    "chef" => 4,
                    "bloater" => 5,
                    "brute" => 6,
                    _ => 1,
                }
        })
    }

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
        let cleared =
            d.pending == 0 && !self.monsters.iter().any(|m| m.kind == MonsterKind::Zombie);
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
                let pressure = self
                    .players
                    .iter()
                    .filter(|p| p.is_dead || p.health < p.max_health * 0.4)
                    .count();
                d.next_wave_at = self.server_time
                    + if pressure * 2 >= self.players.len() || d.health <= 40 {
                        7000.
                    } else {
                        4000.
                    };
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
        // Teach the main lane first, introduce one flank at a time, then
        // alternate concentrated pushes and a full three-way assault.
        let flank = crate::sim::map::layout(self.mode).crossings[2].0 as f64;
        let lanes = match d.wave {
            10 | 15 if d.pending.is_multiple_of(2) => [-flank, 0., flank],
            1 => [-78., 0., 78.],
            2 => [-flank, 0., 78.],
            3 => [-78., 0., flank],
            wave if wave % 4 == 0 => [-flank, -flank + 65., 0.],
            wave if wave % 4 == 2 => [0., flank - 65., flank],
            _ => [-flank, 0., flank],
        };
        for y in lanes {
            let x = if y.abs() > 180. { -680. } else { -950. };
            // After the first siege, veterans enter closer to the bridge.
            // They cannot bypass the forward electric line.
            let x = x + f64::from(d.wave.saturating_sub(6)) * 31.;
            let kind = MonsterKind::Zombie;
            // The role tag travels in the existing monster ID, including on reconnect.
            let (role, durability) = spawn_role(d.wave, d.pending);
            let health = (kind.max_health()
                + f64::from(d.wave - 1) * 4.
                + f64::from(d.wave.saturating_sub(7)) * 3.)
                * durability;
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
