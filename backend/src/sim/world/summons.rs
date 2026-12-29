use super::*;

impl World {
    pub(super) fn guardian(&self, owner: &str) -> Option<&Monster> {
        self.monsters.iter().find(|m| {
            m.kind == MonsterKind::Grove && m.owner_id.as_deref() == Some(owner) && m.health > 0.
        })
    }
    pub(crate) fn allied_summon(&self, id: &str, m: &Monster) -> bool {
        m.owner_id.as_deref().is_some_and(|owner| {
            owner == id || self.get_player(owner).is_some_and(|p| self.friendly(id, p))
        })
    }

    pub(super) fn summon_grove(&mut self, index: usize) {
        let p = &self.players[index];
        let kind = MonsterKind::Grove;
        let (x, y) = self.nearest_free_position(
            p.x + 60. * p.aim.cos(),
            p.y + 60. * p.aim.sin(),
            kind.radius(),
        );
        self.strikes.retain(|s| s.kind != ORDER || s.owner != p.id);
        self.monsters.retain(|m| m.owner_id.as_ref() != Some(&p.id));
        self.monsters.push(Monster {
            id: format!("grove-{}", p.id),
            owner_id: Some(p.id.clone()),
            x,
            y,
            aim: p.aim,
            kind,
            health: kind.max_health(),
            max_health: kind.max_health(),
            expires_at: self.server_time + 12000.,
            next_attack: self.server_time + 350.,
            ..Default::default()
        });
    }

    pub(super) fn step_grove(&mut self, i: usize, dt: f64) {
        let m = &self.monsters[i];
        let Some(owner) = m.owner_id.as_deref().and_then(|id| self.get_player(id)) else {
            return;
        };
        let (x, y, kind) = (m.x, m.y, m.kind);
        let now = self.server_time;
        // Stay tethered to the summoner instead of chasing enemies across the map.
        let focus = self.leech_target(&owner.id);
        let target = self
            .players
            .iter()
            .enumerate()
            .filter(|(_, p)| {
                p.connected
                    && !p.is_dead
                    && p.id != owner.id
                    && !self.friendly(&owner.id, p)
                    && p.protected_until <= now
                    && !self.concealed(owner, p)
                    && p.z <= 0.
            })
            .map(|(j, p)| (j, false, p.x, p.y))
            .chain(
                self.monsters
                    .iter()
                    .enumerate()
                    .filter(|(_, other)| other.health > 0. && !self.allied_summon(&owner.id, other))
                    .map(|(j, q)| (j, true, q.x, q.y)),
            )
            .filter(|&(_, _, tx, ty)| distance(owner.x, owner.y, tx, ty) <= 510.)
            .min_by_key(|&(j, monster, tx, ty)| {
                let id = if monster {
                    &self.monsters[j].id
                } else {
                    &self.players[j].id
                };
                (focus != Some(id.as_str()), distance(x, y, tx, ty) as u32)
            });
        let order = self.strikes.iter().find(|s| {
            s.kind == ORDER
                && s.owner == owner.id
                && s.due > now
                && distance(owner.x, owner.y, s.target.x, s.target.y) < 510.
        });
        if let Some(mark) = order.filter(|s| {
            distance(x, y, s.target.x, s.target.y) <= kind.radius()
                && self.path_clear(x, y, s.target.x, s.target.y, 0.)
        }) {
            let mut w = get_weapon(COMMAND);
            w.damage = mark.damage;
            let actor = self.get_player_index(&owner.id).unwrap();
            self.resolve_technique(actor, w, 0.);
            return;
        }
        let (_, _, tx, ty) = order
            .map(|s| (0, false, s.target.x, s.target.y))
            .or(target)
            .unwrap_or((0, false, owner.x, owner.y));
        let d = distance(x, y, tx, ty);
        let angle = (ty - y).atan2(tx - x);
        if order.is_none() && d <= kind.attack_range() && self.path_clear(x, y, tx, ty, 0.) {
            let Some((j, monster, _, _)) = target else {
                return;
            };
            if now < m.next_attack {
                return;
            }
            let (id, name) = (owner.id.clone(), owner.name.clone());
            let m = &mut self.monsters[i];
            m.aim = angle;
            m.next_attack = now + kind.attack_cooldown();
            self.events.push(SimEvent::Melee {
                player_id: m.id.clone(),
                weapon_index: VINE,
                x,
                y,
                aim: angle,
            });
            if monster {
                self.hurt_monster(j, &id, VINE, kind.damage());
            } else {
                let mut strike = get_weapon(VINE);
                strike.knockback = 100.;
                self.apply_damage(
                    &id,
                    &name,
                    j,
                    strike,
                    kind.damage(),
                    angle.cos(),
                    angle.sin(),
                );
            }
            return;
        }
        let direct = self.path_clear(x, y, tx, ty, kind.radius());
        let waypoint = if direct {
            Point { x: tx, y: ty }
        } else if now >= m.next_path_at || distance(x, y, m.waypoint.x, m.waypoint.y) < 12. {
            self.monsters[i].next_path_at = now + 250.;
            self.nav
                .path((x, y), (tx, ty), &self.obstacles)
                .into_iter()
                .next()
                .map_or(Point { x, y }, |(x, y)| Point { x, y })
        } else {
            m.waypoint
        };
        let m = &mut self.monsters[i];
        m.waypoint = waypoint;
        m.aim = (waypoint.y - y).atan2(waypoint.x - x);
        let speed = if order.is_some() {
            kind.speed() * 2.
        } else {
            kind.speed()
        };
        let step = (speed * dt).min(distance(x, y, waypoint.x, waypoint.y));
        (m.x, m.y) = resolve_obstacles(
            x,
            y,
            step * m.aim.cos(),
            step * m.aim.sin(),
            kind.radius(),
            &self.obstacles,
        );
    }
}

impl World {
    pub(super) fn germinate(&mut self, i: usize, center: Point) {
        let id = self.players[i].id.clone();
        let mut seeds = vec![];
        for s in &self.strikes {
            let q = s.target;
            if s.kind == SEED
                && s.owner == id
                && s.due > self.server_time
                && distance(center.x, center.y, q.x, q.y) < 360.
                && self.path_clear(center.x, center.y, q.x, q.y, 0.)
            {
                seeds.push(q);
            }
        }
        self.strikes.retain(|s| {
            s.kind != SEED
                || s.owner != id
                || !seeds.iter().any(|q| q.x == s.target.x && q.y == s.target.y)
        });
        let covered = |world: &World, x, y| {
            seeds.iter().any(|q| {
                distance(q.x, q.y, x, y) < FIELD_RADIUS && world.path_clear(q.x, q.y, x, y, 0.)
            })
        };
        // Shelter allies in the stomp itself or in any germinated seed.
        // Overlap does not grant additional shields.
        for j in 0..self.players.len() {
            let ally = &self.players[j];
            if i != j
                && ally.connected
                && !ally.is_dead
                && ally.z == 0.
                && self.friendly(&id, ally)
                && (covered(self, ally.x, ally.y)
                    || (distance(ally.x, ally.y, center.x, center.y) < FIELD_RADIUS
                        && self.path_clear(ally.x, ally.y, center.x, center.y, 0.)))
            {
                self.players[j].shield = (ally.shield + 18).min(50);
            }
        }
        if seeds.is_empty() {
            return;
        }
        for t in self.targets(i, 0.) {
            if covered(self, t.pos.x, t.pos.y) {
                self.pulse_hit(i, t, COMMAND, 18.);
                if self.is_finished() {
                    return;
                }
            }
        }
        for q in seeds {
            self.strikes.push(Strike {
                owner: id.clone(),
                kind: VINES,
                origin: q,
                target: q,
                start: self.server_time,
                due: self.server_time + 4000.,
                damage: 0.,
            });
        }
    }

    pub(super) fn vine_anchor(&mut self, i: usize, w: WeaponDef) -> bool {
        let p = &self.players[i];
        if p.z != 0. || p.vehicle_id.is_some() {
            return false;
        }
        let (x, y, id, aim) = (p.x, p.y, p.id.clone(), p.aim);
        let aimed = |q: Point| {
            distance(q.x, q.y, x, y) <= w.range
                && angle_difference(aim, (q.y - y).atan2(q.x - x)) < 0.16
                && self.path_clear(x, y, q.x, q.y, 0.)
        };
        let seed = self.strikes.iter().find(|s| {
            s.owner == id && s.kind == SEED && s.due > self.server_time && aimed(s.target)
        });
        let guardian = self
            .guardian(&id)
            .map(|m| Point { x: m.x, y: m.y })
            .filter(|q| aimed(*q));
        let Some(q) = seed.map(|s| s.target).or(guardian) else {
            return false;
        };
        let (vx, vy) = ((q.x - x) * 8., (q.y - y) * 8.);
        if seed.is_some() {
            self.players[i].push_vx += vx;
            self.players[i].push_vy += vy;
        } else if let Some(m) = self
            .monsters
            .iter_mut()
            .find(|m| m.owner_id.as_ref() == Some(&id))
        {
            m.push_vx -= vx;
            m.push_vy -= vy;
        }
        self.events.push(SimEvent::CastPath {
            weapon_index: VINE,
            from: [x, y, 25.],
            to: [q.x, q.y, 20.],
            hop: 0,
        });
        true
    }
}
