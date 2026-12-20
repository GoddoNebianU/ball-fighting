use super::*;

pub(super) fn team_spawn(p: &mut SimPlayer, index: usize) {
    if p.team == 0 {
        return;
    }
    p.x = if p.team == 1 { -1580. } else { 1580. };
    // Slot is relative to the team, even when the host picks uneven sides.
    p.y = [0., -240., 240., -480., 480., -120., 120., -360., 360.][index];
}

impl World {
    pub(super) fn start_island(&mut self) {
        self.team_scores = [0, 0];
        self.bomb = Bomb {
            site: Point { x: -400., y: -840. },
            ..Bomb::default()
        };
        if self.mode != GameMode::Ffa {
            let mut slots = [0; 2];
            for p in &mut self.players {
                if p.team == 0 {
                    p.team = if slots[0] <= slots[1] { 1 } else { 2 };
                }
                let slot = &mut slots[p.team as usize - 1];
                team_spawn(p, *slot);
                *slot += 1;
            }
        }
        self.coins.clear();
        self.monsters.clear();
        self.vehicles.clear();
        self.vehicle_serial = 0;
        // Empty obstacle lists are used by isolated physics fixtures.
        if self.obstacles.is_empty() {
            return;
        }
        for (kind, x, y) in [
            (VehicleKind::Buggy, -1300., 0.),
            (VehicleKind::Buggy, 1300., 0.),
            (VehicleKind::Tank, -1300., -400.),
            (VehicleKind::Horse, 1300., -400.),
            (VehicleKind::Heli, -1300., 400.),
            (VehicleKind::Heli, 1300., 400.),
        ] {
            self.spawn_vehicle(kind, x, y, 0.0, 1.0);
        }
        for (i, (x, y)) in [
            (-900., 600.),
            (-900., -600.),
            (900., -600.),
            (900., 600.),
            (-260., 0.),
            (260., 0.),
            (0., -980.),
            (0., 980.),
        ]
        .into_iter()
        .enumerate()
        {
            self.monsters.push(Monster {
                id: format!("wild-{i}"),
                home: Point { x, y },
                x,
                y,
                ranged: i % 2 == 1,
                health: 60.,
                max_health: 60.,
                ..Monster::default()
            });
        }
    }

    pub(super) fn friendly(&self, attacker: &str, target: &SimPlayer) -> bool {
        target.team != 0
            && self
                .get_player(attacker)
                .is_some_and(|p| p.team == target.team)
    }

    pub(super) fn interactions(&mut self, index: usize) {
        let (was_upgrading, was_interacting, x, y, team, gold, level) = {
            let p = &self.players[index];
            (
                p.upgrading,
                p.interacting,
                p.x,
                p.y,
                p.team,
                p.gold,
                p.level,
            )
        };
        let upgrade = self.players[index].input.upgrade;
        let interact = self.players[index].input.interact;
        if upgrade && !was_upgrading && gold >= 10 && level < 3 && x.hypot(y) <= 100. {
            let p = &mut self.players[index];
            p.gold -= 10;
            p.level += 1;
        }
        self.players[index].upgrading = upgrade;
        let bomb_priority = self.mode == GameMode::Bomb
            && team == if self.bomb.planted { 2 } else { 1 }
            && distance(x, y, self.bomb.site.x, self.bomb.site.y) <= 100.;
        if interact && !was_interacting && !bomb_priority {
            self.handle_vehicle_interact(index);
        }
        self.players[index].interacting = interact;
    }

    fn team_win(&mut self, team: u8) {
        self.status = GameStatus::Finished;
        let name = ["平局", "红队", "蓝队"][team as usize].to_owned();
        let id = if team == 0 {
            String::new()
        } else {
            format!("team{team}")
        };
        self.winner_id = (team != 0).then(|| id.clone());
        self.winner_name = Some(name.clone());
        self.events.push(SimEvent::MatchOver {
            winner_id: id,
            winner_name: name,
        });
    }

    pub(super) fn check_teams(&mut self, dt: f64) {
        let timed_out = self.server_time >= ARENA.match_duration_ms;
        if self.mode == GameMode::Team {
            let [a, b] = self.team_scores;
            if timed_out || a.max(b) >= ARENA.score_limit {
                self.team_win(if a == b {
                    0
                } else if a > b {
                    1
                } else {
                    2
                });
            }
            return;
        }
        let alive = |team| self.players.iter().any(|p| p.team == team && !p.is_dead);
        let b = &mut self.bomb;
        if !alive(2) || (b.planted && self.server_time >= b.explodes_at) {
            self.team_win(1);
            return;
        }
        if !b.planted && (!alive(1) || timed_out) {
            self.team_win(2);
            return;
        }
        let team = if b.planted { 2 } else { 1 };
        let actor = self
            .players
            .iter()
            .filter(|p| {
                p.team == team
                    && !p.is_dead
                    && p.connected
                    && p.input.interact
                    && !p.input.attack
                    && distance(p.x, p.y, b.site.x, b.site.y) <= 100.
            })
            .max_by_key(|p| p.id == b.actor_id);
        let actor_id = actor.map(|p| p.id.clone());
        let actor_name = actor.map(|p| p.name.clone()).unwrap_or_default();
        let id = actor_id.as_deref().unwrap_or("");
        if id != b.actor_id {
            b.actor_id = id.to_string();
            b.progress = 0.;
        }
        if id.is_empty() {
            return;
        }
        b.progress += dt / if b.planted { 5. } else { 3. };
        if b.progress >= 1. - 1e-9 {
            let actor_id = actor_id.unwrap_or_default();
            b.progress = 0.;
            b.actor_id.clear();
            if b.planted {
                b.planted = false;
                self.events.push(SimEvent::BombDefused {
                    player_id: actor_id,
                    player_name: actor_name,
                });
                self.team_win(2);
            } else {
                b.planted = true;
                b.explodes_at = self.server_time + 35000.;
                self.events.push(SimEvent::BombPlanted {
                    player_id: actor_id,
                    player_name: actor_name,
                });
            }
        }
    }

    pub(super) fn update_monsters(&mut self, dt: f64) {
        let now = self.server_time;
        for i in 0..self.monsters.len() {
            let m = &mut self.monsters[i];
            if m.health <= 0. {
                if now < m.respawn_at {
                    continue;
                }
                m.x = m.home.x;
                m.y = m.home.y;
                m.health = m.max_health;
                m.next_attack = now + 1000.;
            }
            let (x, y, home, ranged) = (m.x, m.y, m.home, m.ranged);
            let prey = self
                .players
                .iter()
                .enumerate()
                .filter(|(_, p)| {
                    !p.is_dead
                        && p.connected
                        && distance(home.x, home.y, p.x, p.y) < 550.
                        && distance(x, y, p.x, p.y) < 460.
                        && self.path_clear(x, y, p.x, p.y, 5.)
                })
                .min_by_key(|(_, p)| distance(x, y, p.x, p.y) as u32)
                .map(|(i, p)| (i, p.x, p.y));
            let phase = now / 2600. + i as f64;
            let (_, gx, gy) =
                prey.unwrap_or((0, home.x + 100. * phase.cos(), home.y + 80. * phase.sin()));
            let aim = (gy - y).atan2(gx - x);
            let m = &mut self.monsters[i];
            m.aim = aim;
            let d = distance(x, y, gx, gy);
            if let Some((target, _, _)) = prey {
                if d <= if ranged { 390. } else { 60. } {
                    if now < m.next_attack {
                        continue;
                    }
                    m.next_attack = now + if ranged { 1800. } else { 1050. };
                    if ranged {
                        self.bullets.push(SimBullet {
                            id: format!("b{}", self.bullet_serial),
                            owner_id: m.id.clone(),
                            weapon_index: 2,
                            x,
                            y,
                            vx: aim.cos() * 410.,
                            vy: aim.sin() * 410.,
                            damage: 12.,
                            radius: 5.,
                            dies_at: now + 1200.,
                        });
                        self.bullet_serial += 1;
                    } else {
                        let id = m.id.clone();
                        self.events.push(SimEvent::Melee {
                            player_id: id.clone(),
                            weapon_index: 0,
                            x,
                            y,
                            aim,
                        });
                        self.apply_damage(
                            &id,
                            "山兽",
                            target,
                            get_weapon(0),
                            16.,
                            aim.cos(),
                            aim.sin(),
                        );
                    }
                    continue;
                }
            }
            let step = d.min(dt * if prey.is_some() { 145. } else { 55. });
            (m.x, m.y) = resolve_obstacles(
                x,
                y,
                step * aim.cos(),
                step * aim.sin(),
                ARENA.player_radius,
                &self.obstacles,
            );
        }
    }

    pub(super) fn hurt_monster(&mut self, i: usize, owner: &str, weapon_index: i32, damage: f64) {
        let m = &mut self.monsters[i];
        m.health -= damage;
        self.events.push(SimEvent::Damage {
            target_id: m.id.clone(),
            attacker_id: owner.to_string(),
            amount: damage,
            weapon_index,
            x: m.x,
            y: m.y,
        });
        if m.health <= 0. {
            m.respawn_at = self.server_time + 18000.;
            self.coins.push(Point { x: m.x, y: m.y });
        }
    }

    pub(super) fn collect_coins(&mut self) {
        self.coins.retain(|c| {
            if let Some(p) = self
                .players
                .iter_mut()
                .filter(|p| !p.is_dead && p.connected && distance(p.x, p.y, c.x, c.y) <= 48.)
                .min_by_key(|p| distance(p.x, p.y, c.x, c.y) as u32)
            {
                p.gold += 10;
                false
            } else {
                true
            }
        });
    }
    pub(super) fn monster_hit(&self, index: usize, x: f64, y: f64) -> Option<(usize, f64)> {
        let b = &self.bullets[index];
        if b.owner_id.starts_with("wild-") {
            return None;
        }
        let (dx, dy) = (x - b.x, y - b.y);
        self.monsters
            .iter()
            .enumerate()
            .filter(|(_, m)| {
                m.health > 0.
                    && segment_circle_hit(b.x, b.y, x, y, m.x, m.y, ARENA.player_radius + b.radius)
            })
            .map(|(i, m)| {
                let t =
                    ((m.x - b.x) * dx + (m.y - b.y) * dy) / (dx * dx + dy * dy).max(f64::EPSILON);
                (i, t.clamp(0., 1.))
            })
            .min_by(|a, b| a.1.total_cmp(&b.1))
    }

    pub(super) fn explode(&mut self, b: &SimBullet, x: f64, y: f64) {
        let weapon_index = b.weapon_index;
        self.events.push(SimEvent::Impact { weapon_index, x, y });
        let Some(owner) = self.get_player(&b.owner_id) else {
            return;
        };
        let name = owner.name.clone();
        let radius = if weapon_index == VEHICLE_WEAPON_INDEX {
            175.0
        } else {
            155.0
        };
        let weapon = get_weapon(weapon_index);
        let blast = |px, py| {
            (b.damage * (1. - distance(x, y, px, py) / radius))
                .round()
                .max(0.)
        };
        for i in 0..self.monsters.len() {
            let m = &self.monsters[i];
            let damage = blast(m.x, m.y);
            if m.health > 0. && damage > 0. && self.path_clear(x, y, m.x, m.y, 0.) {
                self.hurt_monster(i, &b.owner_id, weapon_index, damage);
            }
        }
        for i in 0..self.players.len() {
            let p = &self.players[i];
            let damage = blast(p.x, p.y);
            if damage > 0. && self.path_clear(x, y, p.x, p.y, 0.) {
                self.apply_damage(&b.owner_id, &name, i, weapon, damage, p.x - x, p.y - y);
                if self.is_finished() {
                    return;
                }
            }
        }
    }
}
