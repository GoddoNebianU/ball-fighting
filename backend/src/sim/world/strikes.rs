use super::*;

// Shared warning types on the wire: grenade, barrage, lightning, elite slam, fireball.
impl World {
    pub(super) fn throw_lob(&mut self, index: usize, weapon: WeaponDef) {
        let p = &mut self.players[index];
        let origin = Point { x: p.x, y: p.y };
        let range = if p.input.throw_range > 0. {
            p.input.throw_range.clamp(50., weapon.range)
        } else {
            weapon.range
        };
        let tx = p.x + p.aim.cos() * range;
        let ty = p.y + p.aim.sin() * range;
        let barrage = weapon.index == 6 && p.barrage > 0;
        let flight = if weapon.index == FIREBALL {
            range * 1000. / weapon.projectile_speed
        } else {
            crate::sim::weapons::grenade_flight_ms(range)
        };
        if barrage {
            p.barrage -= 1;
        }
        self.events.push(SimEvent::Shot {
            player_id: p.id.clone(),
            weapon_index: weapon.index,
            x: p.x,
            y: p.y,
            aim: p.aim,
        });
        let now = self.server_time;
        for (i, (dx, dy)) in [(0., 0.), (-175., 0.), (175., 0.), (0., -175.), (0., 175.)]
            .into_iter()
            .enumerate()
        {
            if i > 0 && !barrage {
                break;
            }
            let target = Point {
                x: (tx + dx).clamp(-ARENA.width / 2., ARENA.width / 2.),
                y: (ty + dy).clamp(-ARENA.height / 2., ARENA.height / 2.),
            };
            self.strikes.push(Strike {
                origin,
                target,
                owner: p.id.clone(),
                damage: weapon.damage,
                start: now,
                due: now + flight + i as f64 * 115.,
                kind: if weapon.index == FIREBALL {
                    4
                } else {
                    u8::from(barrage)
                },
            });
        }
    }

    pub(super) fn cast_storm(&mut self, index: usize) {
        let p = &self.players[index];
        let origin = Point { x: p.x, y: p.y };
        let mut targets: Vec<Point> = self
            .players
            .iter()
            .filter(|v| {
                v.id != p.id
                    && v.connected
                    && !v.is_dead
                    && !self.friendly(&p.id, v)
                    && v.protected_until <= self.server_time
            })
            .map(|v| Point { x: v.x, y: v.y })
            .chain(
                self.monsters
                    .iter()
                    .filter(|m| m.health > 0. && !self.allied_summon(&p.id, m))
                    .map(|m| Point { x: m.x, y: m.y }),
            )
            .filter(|q| distance(q.x, q.y, p.x, p.y) <= 530.)
            .collect();
        if targets.is_empty() {
            return;
        }
        targets.sort_by_key(|q| distance(q.x, q.y, p.x, p.y) as u32);
        targets.dedup_by(|a, b| distance(a.x, a.y, b.x, b.y) < 1.);
        for target in targets.into_iter().take(3) {
            self.strikes.push(Strike {
                origin,
                target,
                owner: p.id.clone(),
                damage: 78.,
                start: self.server_time,
                due: self.server_time + 580.,
                kind: 2,
            });
        }
        self.players[index].storm -= 1;
        self.players[index].protected_until = 0.;
    }

    pub(super) fn resolve_strikes(&mut self) {
        self.check_mines();
        self.strikes
            .retain(|s| s.kind < ICE || s.due > self.server_time);
        while let Some(i) = self.strikes.iter().position(|s| s.due <= self.server_time) {
            let s = self.strikes.remove(i);
            let Point { x, y } = s.target;
            if s.kind != 3 {
                // Blasts clear destructible cover at the impact site. Buildings still shield occupants.
                for j in (0..self.obstacles.len()).rev() {
                    let o = &self.obstacles[j];
                    if matches!(o.kind, "pine" | "rock" | "sandbag")
                        && circle_rect_overlap(x, y, 45., o.x, o.y, o.width / 2., o.height / 2.)
                    {
                        self.destroy_cover(j);
                    }
                }
            }
            self.events
                .push(SimEvent::StrikeLanded { kind: s.kind, x, y });
            let z = self
                .houses
                .iter()
                .find(|h| {
                    h.supports(x, y)
                        && (h.x - x).abs() < h.width / 2.
                        && (h.y - y).abs() < h.height / 2.
                })
                .map_or(0., crate::sim::map::roof_height);
            #[cfg(test)]
            if let Some(m) = &mut self.metrics {
                m.fired_at = (s.kind < 2).then_some(s.start);
            }
            if z == 0. {
                match s.kind {
                    6 => self.lay_ground(s.owner.clone(), s.target, ICE),
                    4 | 8 => {
                        self.ignite_area(&s.owner, s.target, s.kind == 8);
                        self.strikes.retain(|f| {
                            !matches!(f.kind, ICE | VINES | SEED)
                                || distance(f.target.x, f.target.y, x, y) > FIELD_RADIUS
                        });
                    }
                    _ => {}
                }
            }
            let weapon_index = match s.kind {
                3 => 0,
                4 => FIREBALL,
                5 => STORM_LINE,
                6 => STORM_RING,
                7 => SNARE,
                8 => METEOR,
                _ => 6,
            };
            self.blast_at(&s.owner, weapon_index, s.damage, x, y, z);
            if matches!(s.kind, 0 | 1 | 4 | 8) {
                self.structural_hit(x, y, s.damage, true);
            }
            if self.is_finished() {
                return;
            }
        }
    }
}
