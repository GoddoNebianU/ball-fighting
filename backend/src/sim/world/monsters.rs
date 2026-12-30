use super::*;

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
                    || now < self.monsters[i].respawn_at
                {
                    continue;
                }
                let m = &mut self.monsters[i];
                m.x = m.home.x;
                m.y = m.home.y;
                m.health = m.max_health;
                m.flight = None;
                m.z = 0.;
                m.next_attack = now + 1000.;
                m.push_vx = 0.0;
                m.push_vy = 0.0;
            }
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
            if self.monster_flight(i, dt) {
                continue;
            }
            let (x, y, home, id) = {
                let m = &self.monsters[i];
                (m.x, m.y, m.home, m.id.clone())
            };
            if kind == MonsterKind::Zombie
                && distance(x, y, self.defense.base.x, self.defense.base.y) <= 45.
            {
                self.defense.health = self.defense.health.saturating_sub(10);
                self.monsters[i].health = 0.;
                continue;
            }
            if self.monsters[i].disabled_until > now {
                continue;
            }
            if kind == MonsterKind::Grove {
                self.step_grove(i, dt);
                continue;
            }
            let role = if kind == MonsterKind::Zombie {
                id.rsplit('-').next().unwrap_or_default()
            } else {
                ""
            };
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
                        && (if kind == MonsterKind::Zombie {
                            distance(x, y, p.x, p.y) <= range
                        } else {
                            distance(home.x, home.y, p.x, p.y) < 550.
                        })
                        && distance(x, y, p.x, p.y) < 460.
                        && self.path_clear(x, y, p.x, p.y, 5.)
                })
                .min_by_key(|(_, p)| distance(x, y, p.x, p.y) as u32)
                .map(|(i, p)| (i, p.x, p.y));
            let phase = now / 2600. + i as f64;
            let (_, gx, gy) = prey.unwrap_or_else(|| {
                if kind == MonsterKind::Zombie {
                    if role != "brute" {
                        if let Some(v) = self.vehicles.iter().find(|v| {
                            v.equipment.rig == Rig::Lure
                                && v.equipment.active > now
                                && distance(x, y, v.equipment.target.x, v.equipment.target.y) < 200.
                                && self.path_clear(
                                    x,
                                    y,
                                    v.equipment.target.x,
                                    v.equipment.target.y,
                                    kind.radius(),
                                )
                        }) {
                            return (0, v.equipment.target.x, v.equipment.target.y);
                        }
                    }
                    let base = &self.defense.base;
                    let goal = if x < 320. && home.y.abs() > 180. {
                        (332., home.y)
                    } else {
                        (base.x, base.y)
                    };
                    if self.path_clear(x, y, goal.0, goal.1, kind.radius()) {
                        (0, goal.0, goal.1)
                    } else {
                        // Replan after knockback without running A* for every zombie every tick.
                        let m = &self.monsters[i];
                        if now >= m.next_path_at || distance(x, y, m.waypoint.x, m.waypoint.y) < 12.
                        {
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
                        (0, wp.x, wp.y)
                    }
                } else {
                    (0, home.x + 100. * phase.cos(), home.y + 80. * phase.sin())
                }
            });
            let aim = (gy - y).atan2(gx - x);
            self.monsters[i].aim = aim;
            let d = distance(x, y, gx, gy);
            if let Some((target, _, _)) = prey {
                if d <= range {
                    if now < self.monsters[i].next_attack {
                        continue;
                    }
                    self.monsters[i].next_attack = now + cooldown;
                    if kind == MonsterKind::Shoggoth || role == "chef" {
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
                        self.events.push(SimEvent::Shot {
                            player_id: id.clone(),
                            weapon_index: 2,
                            x,
                            y,
                            aim,
                        });
                        self.bullets.push(SimBullet {
                            burst_hits: None,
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
                            vz: (elevation(gx, gy) - elevation(x, y)) * kind.projectile_speed()
                                / d.max(1.),
                            id: format!("b{}", self.bullet_serial),
                            owner_id: id,
                            weapon_index: 2,
                            x,
                            y,
                            vx: aim.cos() * kind.projectile_speed(),
                            vy: aim.sin() * kind.projectile_speed(),
                            damage,
                            radius: 5.,
                            dies_at: now + 1500.,
                        });
                        self.bullet_serial += 1;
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
                        if self.status != GameStatus::Playing {
                            return;
                        }
                    }
                    continue;
                }
            }
            let step = d.min(
                dt * if kind == MonsterKind::Zombie {
                    (102. + 4. * f64::from(self.defense.wave)) * pace
                } else if prey.is_some() {
                    kind.speed()
                } else {
                    kind.speed() * 0.45
                },
            );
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
            m.respawn_at = self.server_time + kind.respawn_ms();
            m.push_vx = 0.0;
            m.push_vy = 0.0;
            if kind == MonsterKind::Shoggoth || id.ends_with("-chef") {
                self.strikes.retain(|s| s.owner != id);
            }
            if kind == MonsterKind::Shoggoth {
                if let Some(k) = self.get_player_index(owner) {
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
