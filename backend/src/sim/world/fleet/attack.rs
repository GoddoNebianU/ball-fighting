use super::*;

impl World {
    pub(super) fn rig_attack(&mut self, driver: usize, vi: usize, p: Point, e: &mut Equipment) {
        let now = self.server_time;
        let mut angle = e.direction;
        let mut start = p;
        let end;
        let mut pierce = false;
        // Use the same swept segment for monsters and players. Zero-length segments are discs.
        let (radius, power, push) = match e.rig {
            Plow => {
                end = offset(p, angle, 65.);
                (46., 0., 590.)
            }
            Roller => {
                end = offset(p, angle, 72.);
                (45., 38., 310.)
            }
            Brush => {
                end = offset(p, angle, 92.);
                (47., 4., 480.)
            }
            Hammer => {
                start = e.origin;
                end = start;
                (125., 75., 1100.)
            }
            Drifter => {
                self.vehicles[vi].turn_rate = 2.9;
                end = offset(p, angle, 78.);
                (63., 32., 840.)
            }
            Jet => {
                self.players[driver].push_vx -= angle.cos() * 1260.;
                self.players[driver].push_vy -= angle.sin() * 1260.;
                end = offset(p, angle, 100.);
                (45., 29., 300.)
            }
            Rail => {
                start = e.origin;
                end = e.target;
                pierce = true;
                self.players[driver].push_vx -= angle.cos() * 500.;
                self.players[driver].push_vy -= angle.sin() * 500.;
                (20., 125., 370.)
            }
            Broadside => {
                let lane = if e.active - now > 380. {
                    1.
                } else if e.active - now > 180. {
                    0.
                } else {
                    -1.
                };
                start = offset(p, self.vehicles[vi].aim, lane * 36.);
                end = offset(start, angle, 320.);
                (19., 36., 230.)
            }
            Flame if e.active - now <= 2000. => {
                start = e.target;
                end = start;
                (52., 4., 0.)
            }
            Flame | Water => {
                angle = self.players[driver].aim;
                end = offset(p, angle, if e.rig == Flame { 117. } else { 175. });
                if !self.path_clear(p.x, p.y, end.x, end.y, 1.) {
                    e.active = 0.;
                    return;
                }
                if e.rig == Water {
                    for v in &mut self.vehicles {
                        if v.equipment.rig == Flame && gap(end, v.equipment.target) < 100. {
                            v.equipment.active = 0.;
                        }
                    }
                    (38., 0., 450.)
                } else {
                    (36., 11., 25.)
                }
            }
            Arc => {
                let mut points = self
                    .monsters
                    .iter()
                    .filter(|m| m.health > 0.)
                    .map(|m| Point { x: m.x, y: m.y })
                    .filter(|q| gap(p, *q) < 320. && self.path_clear(p.x, p.y, q.x, q.y, 1.))
                    .collect::<Vec<_>>();
                points.sort_by_key(|q| gap(*q, e.target) as u32);
                let Some(&a) = points.first() else { return };
                let Some(&b) = points
                    .iter()
                    .skip(1)
                    .find(|b| gap(a, **b) < 220. && self.path_clear(a.x, a.y, b.x, b.y, 1.))
                else {
                    return;
                };
                start = a;
                end = b;
                e.origin = a;
                (34., 61., 120.)
            }
            Saw => {
                let t = 1. - (e.active - now) / 1200.;
                let apex = offset(e.origin, angle, 280.);
                let from = if t < 0.5 { e.origin } else { p };
                end = offset(
                    from,
                    bearing(from, apex),
                    gap(from, apex) * (1. - (2. * t - 1.).abs()),
                );
                start = if t < 0.01 { e.origin } else { e.target };
                if !self.path_clear(start.x, start.y, end.x, end.y, 6.) {
                    e.active = 0.;
                    return;
                }
                (26., 29., 90.)
            }
            Net => {
                start = e.origin;
                end = e.target;
                (40., 0., 0.)
            }
            _ => return,
        };
        e.target = end;
        let owner = self.players[driver].id.clone();
        let name = self.players[driver].name.clone();
        let mut hits = Vec::new();
        for (i, m) in self.monsters.iter().enumerate() {
            if m.health > 0. && !self.allied_summon(&owner, m) {
                hits.push((true, i, Point { x: m.x, y: m.y }, m.kind.radius()));
            }
        }
        for (i, u) in self.players.iter().enumerate() {
            if i != driver
                && !u.is_dead
                && u.connected
                && u.z <= 0.
                && u.protected_until <= now
                && !self.friendly(&owner, u)
                && u.vehicle_id != self.players[driver].vehicle_id
            {
                hits.push((false, i, Point { x: u.x, y: u.y }, ARENA.player_radius));
            }
        }
        hits.sort_by_key(|h| gap(start, h.2) as u32);
        let mut damage: f64 = power;
        for (monster, i, q, r) in hits {
            if !(gap(start, q) <= radius + r
                || segment_circle_hit(start.x, start.y, end.x, end.y, q.x, q.y, radius + r))
                || !self.path_clear(start.x, start.y, q.x, q.y, 1.)
            {
                continue;
            }
            let dir = match e.rig {
                Plow => {
                    angle
                        + FRAC_PI_2
                            * if (bearing(p, q) - angle).sin() > 0. {
                                1.
                            } else {
                                -1.
                            }
                }
                Hammer | Drifter => bearing(start, q),
                _ => angle,
            };
            let (dx, dy) = (dir.cos(), dir.sin());
            let stun = match e.rig {
                Net => 1000.,
                Roller => 600.,
                Hammer => 450.,
                _ => 0.,
            };
            if monster {
                if damage > 0. {
                    self.hurt_monster_with_push(
                        i,
                        &owner,
                        VEHICLE_RAM_WEAPON_INDEX,
                        damage,
                        dx,
                        dy,
                        push,
                    );
                } else {
                    let m = &mut self.monsters[i];
                    m.push_vx += dx * push;
                    m.push_vy += dy * push;
                }
                if stun > 0. {
                    let m = &mut self.monsters[i];
                    m.disabled_until = now + stun;
                    self.strikes.retain(|s| s.owner != m.id);
                }
            } else {
                if damage > 0. {
                    let mut weapon = get_weapon(VEHICLE_RAM_WEAPON_INDEX);
                    weapon.knockback = push;
                    self.apply_damage(&owner, &name, i, weapon, damage, dx, dy);
                } else {
                    self.players[i].push_vx += dx * push;
                    self.players[i].push_vy += dy * push;
                }
                if stun > 0. {
                    self.players[i].next_attack_at = self.players[i].next_attack_at.max(now + stun);
                }
            }
            if e.rig == Net {
                e.active = 0.;
            }
            if pierce {
                damage = (damage * 0.75).max(1.);
            }
            if e.rig == Broadside || self.is_finished() {
                break;
            }
        }
    }
}
