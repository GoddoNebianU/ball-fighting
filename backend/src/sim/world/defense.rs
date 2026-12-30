use super::*;

const WAVES: u8 = 20;
const REFERENCE_SQUAD: usize = 4;

// Spawn in trios. Scale the reinforcements with the squad, keeping the
// time between the first and last trio similar across room sizes.
fn wave_size(wave: u8, players: usize) -> u8 {
    let squad = players as u8;
    3 * (2 + squad + wave * squad / 12)
}

fn spawn_interval(wave: u8, players: usize) -> f64 {
    let interval = 1250. - f64::from(wave.min(16)) * 35.;
    interval * f64::from(wave_size(wave, REFERENCE_SQUAD)) / f64::from(wave_size(wave, players))
}

fn spawn_role(wave: u8, pending: u8) -> (&'static str, f64) {
    const COP: (&str, f64) = ("cop", 1.8);
    const RUNNER: (&str, f64) = ("runner", 0.7);
    // Runners overtake the armored line on all three bridges.
    if matches!(wave, 17 | 19) {
        match ((pending - 1) / 3) % 4 {
            2 => return COP,
            1 => return RUNNER,
            _ => {}
        }
    }
    let slot = (pending + wave) % 9;
    match slot {
        0 if wave.is_multiple_of(5) => ("brute", 4.0),
        1 if wave >= 6 => ("bloater", 1.4),
        2 if wave >= 4 => ("chef", 1.1),
        3 | 6 if wave >= 2 || slot == 3 => COP,
        4 | 7 => RUNNER,
        _ => ("red_hoodie", 1.0),
    }
}

fn spawn_lanes(wave: u8, pending: u8) -> [f64; 3] {
    // Teach the main lane first, introduce one flank at a time, then
    // alternate concentrated pushes and a full three-way assault.
    let flank = crate::sim::map::layout(GameMode::Zombie).crossings[2].0 as f64;
    let mut lanes = match wave {
        16 | 18 => {
            let side = if (pending / 9 + wave / 2).is_multiple_of(2) {
                flank
            } else {
                -flank
            };
            [0., side, side - side.signum() * 65.]
        }
        WAVES => [-flank, 0., flank],
        10 if pending.is_multiple_of(2) => [-flank, 0., flank],
        1 => [-78., 0., 78.],
        2 => [-flank, 0., 78.],
        3 => [-78., 0., flank],
        wave if wave % 4 == 0 => [-flank, -flank + 65., 0.],
        wave if wave % 4 == 2 => [0., flank - 65., flank],
        _ => [-flank, 0., flank],
    };
    // Rotate each nine-unit formation so brutes do not all hit one lane.
    if wave >= 10 {
        lanes.rotate_left(usize::from((pending - 1) / 9 % 3));
    }
    lanes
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
            (next, wave_size(next, self.players.len()))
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
            600_000.
        } else {
            ARENA.match_duration_ms
        }
    }

    pub(super) fn start_defense(&mut self) {
        self.defense = Defense {
            base: Point { x: 550., y: 0. },
            health: 100,
            wave: 0,
            waves: WAVES,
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
            d.pending = wave_size(d.wave, self.players.len());
            d.next_wave_at = 0.;
            self.next_spawn_at = self.server_time;
        }
        if d.pending == 0 || self.server_time < self.next_spawn_at {
            return;
        }
        self.next_spawn_at = self.server_time + spawn_interval(d.wave, self.players.len());
        // More defenders can cover every crossing and focus the same targets.
        // Scale durability only after the opening waves.
        let kind = MonsterKind::Zombie;
        let veteran_growth = (self.players.len() as f64 - REFERENCE_SQUAD as f64) * 0.6;
        let base_health = kind.max_health()
            + f64::from(d.wave - 1) * 4.
            + f64::from(d.wave.saturating_sub(7)) * veteran_growth;
        for y in spawn_lanes(d.wave, d.pending) {
            let x = if y.abs() > 180. { -680. } else { -950. };
            // After the first siege, veterans enter closer to the bridge.
            // They cannot bypass the forward electric line.
            let x = x + f64::from(d.wave.saturating_sub(6).min(9)) * 31.;
            // The role tag travels in the existing monster ID, including on reconnect.
            let (role, durability) = spawn_role(d.wave, d.pending);
            let health = base_health * durability;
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
