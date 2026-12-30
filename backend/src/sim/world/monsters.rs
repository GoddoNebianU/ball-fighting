use super::*;
mod wild;

impl World {
    pub(super) fn update_monsters(&mut self, dt: f64) {
        let now = self.server_time;
        let before = self.monsters.len();
        self.monsters.retain(|m| {
            m.kind != MonsterKind::Grove
                || (m.health > 0.
                    && m.expires_at > now
                    && self.players.iter().any(|p| {
                        Some(&p.id) == m.owner_id.as_ref()
                            && p.connected
                            && !p.is_dead
                            && p.skin == DRUID
                    }))
        });
        if self.monsters.len() != before {
            self.strikes.retain(|s| {
                s.kind != ORDER
                    || self
                        .monsters
                        .iter()
                        .any(|m| m.owner_id.as_ref() == Some(&s.owner))
            });
        }
        for i in 0..self.monsters.len() {
            let kind = self.monsters[i].kind;
            if self.monsters[i].health <= 0. {
                if matches!(kind, MonsterKind::Zombie | MonsterKind::Grove)
                    || self.monsters[i].id == "wild-guard"
                    || now < self.monsters[i].respawn_at
                {
                    continue;
                }
                let m = &mut self.monsters[i];
                m.kind = kind.successor();
                m.ranged = m.kind.ranged();
                m.max_health = m.kind.max_health();
                m.mind = None;
                m.cast = None;
                m.disabled_until = 0.;
                m.next_path_at = 0.;
                m.x = m.home.x;
                m.y = m.home.y;
                m.health = m.max_health;
                m.flight = None;
                m.z = 0.;
                m.next_attack = now + 1000.;
                m.push_vx = 0.0;
                m.push_vy = 0.0;
            }
            let kind = self.monsters[i].kind;
            let (push_vx, push_vy) = {
                let m = &self.monsters[i];
                (m.push_vx, m.push_vy)
            };
            if push_vx != 0.0 || push_vy != 0.0 {
                let m = &mut self.monsters[i];
                let (mx, my) = resolve_obstacles(
                    m.x,
                    m.y,
                    push_vx * dt,
                    push_vy * dt,
                    m.kind.radius(),
                    &self.obstacles,
                );
                m.x = mx;
                m.y = my;
                let decay = (-9.0 * dt).exp();
                m.push_vx *= decay;
                m.push_vy *= decay;
                if m.push_vx.abs() < 0.5 {
                    m.push_vx = 0.0;
                }
                if m.push_vy.abs() < 0.5 {
                    m.push_vy = 0.0;
                }
            }
            if self.monsters[i].flight.is_some() || self.monsters[i].disabled_until > now {
                self.monsters[i].cast = None;
            }
            if self.monster_flight(i, dt) {
                continue;
            }
            if self.monsters[i].disabled_until > now {
                continue;
            }
            match kind {
                MonsterKind::Grove => self.step_grove(i, dt),
                MonsterKind::Zombie => self.step_zombie(i, dt),
                _ => self.step_wild(i, dt),
            }
            if self.is_finished() {
                return;
            }
        }
    }

    fn step_zombie(&mut self, i: usize, dt: f64) {
        let kind = MonsterKind::Zombie;
        let now = self.server_time;
        let (x, y, home, id) = {
            let m = &self.monsters[i];
            (m.x, m.y, m.home, m.id.clone())
        };
        if distance(x, y, self.defense.base.x, self.defense.base.y) <= 45. {
            self.defense.health = self.defense.health.saturating_sub(10);
            self.monsters[i].health = 0.;
            return;
        }
        let role = id.rsplit('-').next().unwrap_or_default();
        // Movement, engagement distance, recovery and damage.
        let (pace, range, cooldown, damage) = match role {
            "runner" => (1.65, 62., 520., 9.),
            "cop" => (0.8, 62., 1000., 18.),
            "chef" => (0.92, 180., 2200., 24.),
            "bloater" => (0.75, 330., 1750., 12.),
            "brute" => (0.72, 78., 1450., 34.),
            _ => (
                1.,
                kind.attack_range(),
                kind.attack_cooldown(),
                kind.damage(),
            ),
        };
        let prey = self
            .players
            .iter()
            .enumerate()
            .filter(|(_, p)| {
                !p.is_dead
                    && p.connected
                    && p.z <= 0.
                    && distance(x, y, p.x, p.y) <= range
                    && self.path_clear(x, y, p.x, p.y, 5.)
            })
            .min_by_key(|(_, p)| distance(x, y, p.x, p.y) as u32)
            .map(|(i, p)| (i, p.x, p.y));

        let Some((target, gx, gy)) = prey else {
            let base = &self.defense.base;
            let goal = if x < 320. && home.y.abs() > 180. {
                (332., home.y)
            } else {
                (base.x, base.y)
            };
            let (gx, gy) = if self.path_clear(x, y, goal.0, goal.1, kind.radius()) {
                goal
            } else {
                // Replan after knockback without running A* for every zombie every tick.
                let m = &self.monsters[i];
                if now >= m.next_path_at || distance(x, y, m.waypoint.x, m.waypoint.y) < 12. {
                    let (wx, wy) = self
                        .nav
                        .path((x, y), goal, &self.obstacles)
                        .first()
                        .copied()
                        .unwrap_or(goal);
                    self.monsters[i].waypoint = Point { x: wx, y: wy };
                    self.monsters[i].next_path_at = now + 500.;
                }
                let wp = self.monsters[i].waypoint;
                (wp.x, wp.y)
            };
            let aim = (gy - y).atan2(gx - x);
            self.monsters[i].aim = aim;
            let d = distance(x, y, gx, gy);
            let step = d.min(dt * (102. + 4. * f64::from(self.defense.wave)) * pace);
            let (mx, my) = resolve_obstacles(
                x,
                y,
                step * aim.cos(),
                step * aim.sin(),
                kind.radius(),
                &self.obstacles,
            );
            self.monsters[i].x = mx;
            self.monsters[i].y = my;
            return;
        };

        let aim = (gy - y).atan2(gx - x);
        self.monsters[i].aim = aim;
        if now < self.monsters[i].next_attack {
            return;
        }
        self.monsters[i].next_attack = now + cooldown;
        if role == "chef" {
            self.strikes.push(Strike {
                origin: Point { x, y },
                target: Point { x: gx, y: gy },
                owner: id,
                damage,
                start: now,
                due: now + 850.,
                kind: 3,
            });
        } else if self.monsters[i].ranged {
            self.monster_volley(i, Point { x: gx, y: gy }, damage, false);
        } else {
            self.events.push(SimEvent::Melee {
                player_id: id.clone(),
                weapon_index: 0,
                x,
                y,
                aim,
            });
            self.apply_damage(
                &id,
                kind.name(),
                target,
                get_weapon(0),
                damage,
                aim.cos(),
                aim.sin(),
            );
        }
    }

    fn monster_volley(&mut self, i: usize, target: Point, damage: f64, fan: bool) {
        let m = &self.monsters[i];
        let (x, y, aim, id) = (m.x, m.y, m.aim, m.id.clone());
        let (gx, gy) = (target.x, target.y);
        let d = distance(x, y, gx, gy);
        let now = self.server_time;
        self.events.push(SimEvent::Shot {
            player_id: id.clone(),
            weapon_index: 2,
            x,
            y,
            aim,
        });
        let hits = fan.then(Default::default);
        for &turn in if fan {
            &[-0.31, 0., 0.31][..]
        } else {
            &[0.][..]
        } {
            let aim = aim + turn;
            self.bullets.push(SimBullet {
                burst_hits: hits.clone(),
                transformed: false,
                frozen: false,
                route: Vec::new(),
                acceleration: Default::default(),
                next_route_at: 0.,
                #[cfg(test)]
                fired_at: self.server_time,
                travel: 0.,
                launch_roof: None,
                z: elevation(x, y),
                vz: (elevation(gx, gy) - elevation(x, y)) * 410. / d.max(1.),
                id: format!("b{}", self.bullet_serial),
                owner_id: id.clone(),
                weapon_index: 2,
                x,
                y,
                vx: aim.cos() * 410.,
                vy: aim.sin() * 410.,
                damage,
                radius: 5.,
                dies_at: now + 1500.,
            });
            self.bullet_serial += 1;
        }
    }
    pub(super) fn hurt_monster(&mut self, i: usize, owner: &str, weapon_index: i32, damage: f64) {
        self.hurt_monster_with_push(i, owner, weapon_index, damage, 0.0, 0.0, 0.0);
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn hurt_monster_with_push(
        &mut self,
        i: usize,
        owner: &str,
        weapon_index: i32,
        damage: f64,
        dir_x: f64,
        dir_y: f64,
        push: f64,
    ) {
        if self.monsters[i].health <= 0. || self.allied_summon(owner, &self.monsters[i]) {
            return;
        }
        let (kind, id, x, y) = {
            let m = &self.monsters[i];
            (m.kind, m.id.clone(), m.x, m.y)
        };
        let attacker = self.get_player_index(owner);
        let damage = self.wild_contact(i, attacker, damage);
        let (damage, extra_push) = if let Some(k) = attacker {
            let m = &self.monsters[i];
            self.players[k].on_contact(
                self.server_time,
                x,
                y,
                m.health <= m.max_health * 0.5,
                damage,
            )
        } else {
            (damage, 0.)
        };
        let push = push + extra_push;
        self.monsters[i].health -= damage;
        if push > 0.0 {
            let m = &mut self.monsters[i];
            let push = if kind == MonsterKind::Zombie
                && (id.ends_with("-cop") || id.ends_with("-brute"))
            {
                push * 0.4
            } else {
                push
            };
            m.push_vx += dir_x * push;
            m.push_vy += dir_y * push;
            // Preserve a heavy single hit without adding a whole squad's
            // impulses into one launch across the map.
            if kind == MonsterKind::Zombie {
                let scale = 1700. / m.push_vx.hypot(m.push_vy).max(1700.);
                m.push_vx *= scale;
                m.push_vy *= scale;
            }
        }
        self.events.push(SimEvent::Damage {
            target_id: id.clone(),
            attacker_id: owner.to_string(),
            amount: damage,
            weapon_index,
            x,
            y,
        });
        if self.monsters[i].health <= 0. {
            let m = &mut self.monsters[i];
            m.cast = None;
            m.mind = None;
            m.respawn_at = self.server_time + kind.respawn_ms();
            m.push_vx = 0.0;
            m.push_vy = 0.0;
            if id.ends_with("-chef") {
                self.strikes.retain(|s| s.owner != id);
            }
            if kind.elite() {
                if let Some(k) = attacker {
                    let p = &mut self.players[k];
                    p.shield = 50;
                    let mage = p.uses_mana();
                    if mage {
                        p.mana = MAX_MANA;
                    } else if p.skin != 0 {
                        p.storm = (p.storm + 1).min(3);
                    } else {
                        p.barrage = (p.barrage + 1).min(3);
                    }
                    self.events.push(SimEvent::EliteSlain {
                        mage,
                        lightning: !mage && p.skin != 0,
                        player_name: p.name.clone(),
                        x,
                        y,
                    });
                }
            }
            if let Some(k) = attacker {
                let p = &mut self.players[k];
                if !p.is_dead && id != "wild-guard" {
                    use crate::sim::types::CAMPS;
                    if CAMPS[0].contains(&kind) {
                        p.shield = p.shield.max(p.shield.saturating_add(16).min(50));
                    } else if CAMPS[1].contains(&kind) {
                        p.health = (p.health + 22.).min(p.max_health);
                    }
                }
                self.relay(k);
            }
            if kind == MonsterKind::Zombie {
                if let Some(k) = attacker {
                    self.players[k].kills += 1;
                    self.players[k].gold += 2;
                }
                return;
            }
            let drops = kind.coin_drops();
            for drop in 0..drops {
                let angle = drop as f64 * std::f64::consts::TAU / drops.max(1) as f64;
                self.coins.push(Point {
                    x: x + angle.cos() * 12.0,
                    y: y + angle.sin() * 12.0,
                });
            }
        }
    }

    pub(super) fn monster_hit(&self, index: usize, x: f64, y: f64) -> Option<(usize, f64)> {
        let b = &self.bullets[index];
        if b.owner_id.starts_with("wild-") || b.owner_id.starts_with("zombie-") {
            return None;
        }
        let (dx, dy) = (x - b.x, y - b.y);
        self.monsters
            .iter()
            .enumerate()
            .filter(|(_, m)| {
                m.health > 0.
                    && !self.allied_summon(&b.owner_id, m)
                    && segment_circle_hit(b.x, b.y, x, y, m.x, m.y, m.kind.radius() + b.radius)
            })
            .filter_map(|(i, m)| {
                let t =
                    ((m.x - b.x) * dx + (m.y - b.y) * dy) / (dx * dx + dy * dy).max(f64::EPSILON);
                let t = t.clamp(0., 1.);
                ((b.height_at(t * dx.hypot(dy)) - elevation(m.x, m.y) - m.z).abs() <= 36.)
                    .then_some((i, t))
            })
            .min_by(|a, b| a.1.total_cmp(&b.1))
    }
}
