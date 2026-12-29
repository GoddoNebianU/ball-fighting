use super::*;

#[derive(Clone, Copy)]
pub(super) struct Target {
    pub(super) pos: Point,
    pub(super) index: usize,
    pub(super) monster: bool,
    pub(super) health: f64,
}

impl World {
    // Two separate muzzle positions. Cover can occlude one without disabling the other.
    fn wing_position(&self, actor: usize, side: f64) -> (f64, f64) {
        let p = &self.players[actor];
        let phase = self.server_time * 0.0024;
        (
            p.x + side * 62. * phase.cos(),
            p.y + side * 62. * phase.sin(),
        )
    }
    pub(super) fn fire_wingmen(&mut self, actor: usize, w: WeaponDef) {
        let p = &self.players[actor];
        let speed = w.projectile_speed;
        for side in [-1., 1.] {
            let (x, y) = self.wing_position(actor, side);
            if !self.path_clear(p.x, p.y, x, y, ARENA.bullet_radius)
                || x.abs() > ARENA.width / 2.
                || y.abs() > ARENA.height / 2.
            {
                continue;
            }
            let aim = (p.y + 410. * p.aim.sin() - y).atan2(p.x + 410. * p.aim.cos() - x);
            self.bullets.push(SimBullet {
                burst_hits: None,
                transformed: false,
                frozen: false,
                route: vec![],
                acceleration: Default::default(),
                next_route_at: 0.,
                #[cfg(test)]
                fired_at: self.server_time,
                travel: 0.,
                launch_roof: None,
                z: p.z + elevation(p.x, p.y) + 18.,
                vz: speed * (p.input.slope - 18. / 410.),
                id: format!("b{}", self.bullet_serial),
                owner_id: p.id.clone(),
                weapon_index: w.index,
                x,
                y,
                vx: aim.cos() * speed,
                vy: aim.sin() * speed,
                damage: w.damage,
                radius: ARENA.bullet_radius,
                dies_at: self.server_time + 1000. * w.range / speed,
            });
            self.bullet_serial += 1;
            self.events.push(SimEvent::Shot {
                player_id: p.id.clone(),
                weapon_index: w.index,
                x,
                y,
                aim,
            });
        }
    }
    pub(super) fn targets(&self, actor: usize, z: f64) -> Vec<Target> {
        let owner = &self.players[actor].id;
        self.players
            .iter()
            .enumerate()
            .filter(|(i, p)| {
                *i != actor
                    && p.connected
                    && !p.is_dead
                    && p.protected_until <= self.server_time
                    && (p.z - z).abs() <= 40.
                    && !self.friendly(owner, p)
            })
            .map(|(index, p)| Target {
                pos: Point { x: p.x, y: p.y },
                index,
                monster: false,
                health: p.health,
            })
            .chain(
                self.monsters
                    .iter()
                    .enumerate()
                    .filter(|(_, m)| {
                        (z - m.z).abs() <= 40. && m.health > 0. && !self.allied_summon(owner, m)
                    })
                    .map(|(index, m)| Target {
                        pos: Point { x: m.x, y: m.y },
                        index,
                        monster: true,
                        health: m.health,
                    }),
            )
            .collect()
    }

    pub(super) fn check_mines(&mut self) {
        let now = self.server_time;
        self.strikes.retain(|s| s.kind != 7 || s.due > now);
        for i in 0..self.strikes.len() {
            let s = &self.strikes[i];
            if s.kind != 7 || now < s.start + 400. {
                continue;
            }
            let Some(owner) = self.get_player_index(&s.owner) else {
                continue;
            };
            let Point { x, y } = s.target;
            if self.targets(owner, 0.).iter().any(|t| {
                distance(x, y, t.pos.x, t.pos.y) < 85.
                    && self.path_clear(x, y, t.pos.x, t.pos.y, 0.)
            }) {
                self.strikes[i].due = now;
            }
        }
    }

    pub(super) fn technique(&mut self, actor: usize, w: WeaponDef) {
        self.resolve_technique(actor, w, self.players[actor].input.throw_range);
    }

    pub(super) fn resolve_technique(&mut self, actor: usize, mut w: WeaponDef, throw_range: f64) {
        let p = &self.players[actor];
        let (id, name, aim, z) = (p.id.clone(), p.name.clone(), p.aim, p.z);
        let mut origin = Point { x: p.x, y: p.y };
        let (dx, dy) = (aim.cos(), aim.sin());
        let now = self.server_time;
        let k = w.index;
        if k == COMMAND {
            let Some(m) = self.guardian(&id) else {
                return;
            };
            origin = Point { x: m.x, y: m.y };
            // Resolve at the guardian, not at the cursor. Save cast-time
            // damage so changing weapons or losing a buff cannot alter it.
            self.strikes.retain(|s| s.kind != ORDER || s.owner != id);
            if throw_range > 0. {
                let range = throw_range.clamp(50., w.placement_range.unwrap());
                let mark = Point {
                    x: p.x + dx * range,
                    y: p.y + dy * range,
                };
                if distance(mark.x, mark.y, origin.x, origin.y) > MonsterKind::Grove.radius() {
                    self.strikes.push(Strike {
                        owner: id,
                        origin,
                        target: mark,
                        start: now,
                        due: now + 3000.,
                        kind: ORDER,
                        damage: w.damage,
                    });
                    return;
                }
            }
            self.lay_ground(id.clone(), origin, VINES);
            self.germinate(actor, origin);
            if self.is_finished() {
                return;
            }
        }
        self.events.push(SimEvent::Melee {
            player_id: id.clone(),
            weapon_index: k,
            x: origin.x,
            y: origin.y,
            aim,
        });
        let Point { x, y } = origin;
        if k == FIRE_WALL {
            self.fire_wall(actor, w.range);
            return;
        }
        if k == METEOR {
            let target = if throw_range > 0. {
                let r = throw_range.clamp(50., w.range);
                Point {
                    x: (x + dx * r).clamp(-ARENA.width / 2., ARENA.width / 2.),
                    y: (y + dy * r).clamp(-ARENA.height / 2., ARENA.height / 2.),
                }
            } else {
                self.targets(actor, z)
                    .into_iter()
                    .filter(|t| {
                        distance(x, y, t.pos.x, t.pos.y) <= w.range
                            && angle_difference(aim, (t.pos.y - y).atan2(t.pos.x - x)) < 0.32
                    })
                    .min_by_key(|t| distance(x, y, t.pos.x, t.pos.y) as u32)
                    .map_or(
                        Point {
                            x: (x + 380. * dx).clamp(-ARENA.width / 2., ARENA.width / 2.),
                            y: (y + 380. * dy).clamp(-ARENA.height / 2., ARENA.height / 2.),
                        },
                        |t| t.pos,
                    )
            };
            self.strikes.push(Strike {
                origin,
                target,
                owner: id,
                damage: w.damage,
                start: now,
                due: now + 1450.,
                kind: 8,
            });
            return;
        }
        match k {
            SNARE => {
                let target = Point {
                    x: x + dx * w.range,
                    y: y + dy * w.range,
                };
                self.strikes.retain(|s| s.kind != 7 || s.owner != id);
                self.strikes.push(Strike {
                    origin,
                    target,
                    owner: id,
                    damage: w.damage,
                    start: now,
                    due: now + 8000.,
                    kind: 7,
                });
                return;
            }
            RECALL => {
                for b in &mut self.bullets {
                    if b.owner_id != id || b.weapon_index != SHURIKEN {
                        continue;
                    }
                    let d = distance(x, y, b.x, b.y).max(1.);
                    b.weapon_index = RECALL;
                    b.vx = (x - b.x) * 1150. / d;
                    b.vy = (y - b.y) * 1150. / d;
                    b.vz = (z + elevation(x, y) - b.z) * 1150. / d;
                    b.damage = w.damage;
                    b.dies_at = now + d / 1.15 + 20.;
                }
                return;
            }
            BREACH => {
                let end = (x + dx * w.range, y + dy * w.range);
                if let Some((i, _)) = self
                    .obstacles
                    .iter()
                    .enumerate()
                    .filter_map(|(i, o)| segment_rect_t(x, y, end.0, end.1, o, 0.).map(|t| (i, t)))
                    .min_by(|a, b| a.1.total_cmp(&b.1))
                {
                    if matches!(self.obstacles[i].kind, "rock" | "pine" | "sandbag") && z == 0. {
                        self.destroy_cover(i);
                        let mut shards = w;
                        shards.projectile_speed = 740.;
                        shards.range = 385.;
                        shards.spread_deg = 21.;
                        shards.damage *= 0.6;
                        self.spawn_bullet(actor, shards);
                    }
                }
            }
            AEGIS => {
                self.catch_rounds(actor);
                let n = std::mem::take(&mut self.players[actor].caught);
                w.damage += 14. * f64::from(n);
                let p = &mut self.players[actor];
                p.shield = (p.shield + 6 * n).min(50);
            }
            _ => {}
        }
        if matches!(k, BREACH | AEGIS) {
            self.begin_swing(actor, w, aim);
            return;
        }
        let mut pool = self.targets(actor, if k == COMMAND { 0. } else { z });
        let mut nodes = if k == CHAIN && z <= 0. {
            self.nodes(actor)
        } else {
            vec![]
        };
        let mut relayed = false;
        let mut hits = 0;
        let mut from = origin;
        let mut from_z = z;
        loop {
            let radius = match k {
                CHAIN if hits > 0 || relayed => 235.,

                _ => w.range,
            };
            let hit = pool
                .iter()
                .enumerate()
                .filter_map(|(i, t)| {
                    let (a, b) = (t.pos.x - from.x, t.pos.y - from.y);
                    let dist = a.hypot(b);
                    let valid = match k {
                        OATH | COMMAND => true,
                        CHAIN if hits > 0 || relayed => true,
                        DRAW => a * dx + b * dy > 0. && (a * dy - b * dx).abs() <= 29.,

                        _ => angle_difference(aim, b.atan2(a)) < 0.32,
                    };
                    (valid
                        && dist <= radius
                        && self.path_clear(from.x, from.y, t.pos.x, t.pos.y, 0.))
                    .then_some((i, dist))
                })
                .min_by(|a, b| a.1.total_cmp(&b.1));
            if let Some((j, _)) = nodes
                .iter()
                .enumerate()
                .filter(|(_, q)| {
                    let d = distance(from.x, from.y, q.x, q.y);
                    d <= radius
                        && hit.is_none_or(|(_, best)| d < best)
                        && (hits > 0
                            || relayed
                            || angle_difference(aim, (q.y - from.y).atan2(q.x - from.x)) < 0.32)
                        && self.path_clear(from.x, from.y, q.x, q.y, 0.)
                })
                .min_by_key(|(_, q)| distance(from.x, from.y, q.x, q.y) as u32)
            {
                let q = nodes.swap_remove(j);
                self.events.push(SimEvent::CastPath {
                    weapon_index: k,
                    from: [from.x, from.y, from_z + 25.],
                    to: [q.x, q.y, 25.],
                    hop: hits,
                });
                from = q;
                from_z = 0.;
                relayed = true;
                continue;
            }
            let Some((i, _)) = hit else {
                if hits == 0
                    && !relayed
                    && matches!(k, CHAIN | DISCHARGE | SEAL | DRAIN | BURNOUT | DRAW | BLINK)
                {
                    let reach = self
                        .obstacles
                        .iter()
                        .filter_map(|o| {
                            segment_rect_t(x, y, x + dx * w.range, y + dy * w.range, o, 0.)
                        })
                        .fold(1., f64::min)
                        * w.range;
                    self.events.push(SimEvent::CastPath {
                        weapon_index: k,
                        from: [x, y, z + 25.],
                        to: [x + dx * reach, y + dy * reach, z + 25.],
                        hop: 0,
                    });
                }
                break;
            };
            let t = pool.swap_remove(i);
            let pos = t.pos;
            let target_z = if t.monster {
                self.monsters[t.index].z
            } else {
                self.players[t.index].z
            };
            if matches!(k, CHAIN | DISCHARGE | SEAL | DRAIN | BURNOUT | BLINK | DRAW) {
                self.events.push(SimEvent::CastPath {
                    weapon_index: k,
                    from: [from.x, from.y, from_z + 25.],
                    to: [pos.x, pos.y, target_z + 25.],
                    hop: if k == CHAIN { hits } else { 0 },
                });
            }
            if k == CHAIN {
                from_z = target_z;
            }
            let angle = (pos.y - from.y).atan2(pos.x - from.x);
            let damage = w.damage;
            match k {
                BLINK => {
                    let r = ARENA.player_radius;
                    let (tx, ty) = (pos.x + angle.cos() * r * 2.2, pos.y + angle.sin() * r * 2.2);
                    if self.players[actor].vehicle_id.is_some()
                        || z != 0.
                        || tx.abs() > ARENA.width / 2. - r
                        || ty.abs() > ARENA.height / 2. - r
                        || !self.path_clear(x, y, tx, ty, r)
                    {
                        return;
                    }
                    self.players[actor].x = tx;
                    self.players[actor].y = ty;
                    w.range = 104.;
                    self.begin_swing(actor, w, angle + std::f64::consts::PI);
                    return;
                }
                SEAL => {
                    let target = if t.monster {
                        self.monsters[t.index].id.clone()
                    } else {
                        self.players[t.index].id.clone()
                    };
                    self.players[actor].seal = Some((target, now + 5000.));
                }
                BURNOUT => {
                    self.burn_chain(actor, t);
                    if self.is_finished() {
                        return;
                    }
                }
                DRAIN => self.attach(&id, self.target_id(t), LEECH),
                _ => {}
            }
            let (vx, vy) = (angle.cos(), angle.sin());
            let remaining = if t.monster {
                self.hurt_monster_with_push(t.index, &id, k, damage, vx, vy, w.knockback);
                self.monsters[t.index].health
            } else {
                self.apply_damage(&id, &name, t.index, w, damage, vx, vy);
                self.players[t.index].health
            };
            self.events.push(SimEvent::Impact {
                weapon_index: k,
                x: pos.x,
                y: pos.y,
            });
            hits += 1;
            if self.is_finished() {
                break;
            }
            match k {
                CHAIN if hits < 4 => {
                    from = pos;
                    w.damage *= 0.8;
                }
                DRAW => w.damage *= 0.82,
                COMMAND | OATH => {}
                DRAIN => {
                    let heal = (t.health - remaining.max(0.)).max(0.) * 0.65;
                    self.heal_grove(actor, heal);
                    break;
                }
                _ => break,
            }
        }
    }
}
