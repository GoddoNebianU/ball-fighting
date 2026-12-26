use super::*;

impl World {
    pub(super) fn start_defense(&mut self) {
        self.defense = Defense {
            base: Point { x: 550., y: 0. },
            health: 100,
            wave: 0,
            waves: 5,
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
            d.pending = 3 * (1 + d.wave + self.players.len() as u8);
            d.next_wave_at = 0.;
            self.next_spawn_at = self.server_time;
        }
        if d.pending == 0 || self.server_time < self.next_spawn_at {
            return;
        }
        self.next_spawn_at = self.server_time + 1200. - f64::from(d.wave) * 90.;
        for y in [-95., 0., 95.] {
            let x = -950.;
            let kind = MonsterKind::Zombie;
            let health = kind.max_health() + f64::from(d.wave - 1) * 12.;
            self.monsters.push(Monster {
                id: format!("zombie-{}-{}", d.wave, d.pending),
                kind,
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
