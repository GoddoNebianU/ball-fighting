use super::*;

impl World {
    pub(super) fn rig_attack(&mut self, driver: usize, p: Point, e: &mut Equipment) {
        let now = self.server_time;
        let spec = e.rig.spec().unwrap();
        let mut angle = e.direction;
        let mut start = p;
        let end;

        // Use the same swept segment for monsters and players. Zero-length segments are discs.
        let (radius, power, push) = match e.rig {
            Hammer => {
                start = e.origin;
                end = start;
                (125., 75., 1100.)
            }
            Rail => {
                start = e.origin;
                end = e.target;

                self.players[driver].push_vx -= angle.cos() * 500.;
                self.players[driver].push_vy -= angle.sin() * 500.;
                (20., 125., 370.)
            }
            Flame if e.active - now <= 2000. => {
                start = e.target;
                end = start;
                (52., 4., 0.)
            }
            Flame => {
                angle = self.players[driver].aim;
                end = self.rig_line(p, angle, spec.reach);
                (36., 11., 25.)
            }
            Saw => {
                let t = 1. - (e.active - now) / spec.active_ms;
                let apex = offset(e.origin, angle, spec.reach);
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
            _ => return,
        };
        e.target = end;
        let owner = self.players[driver].id.clone();
        let name = self.players[driver].name.clone();
        let mut hits = Vec::new();
        for (i, m) in self.monsters.iter().enumerate() {
            if m.health > 0. && m.z <= 0. && !self.allied_summon(&owner, m) {
                hits.push((true, i, Point { x: m.x, y: m.y }, m.kind.radius()));
            }
        }
        for (i, u) in self.players.iter().enumerate() {
            if i != driver
                && !u.is_dead
                && u.connected
                && u.z <= 0.
                && u.vehicle_seat != Some(VehicleSeat::Passenger)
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
            let touches =
                |x, y, r| segment_circle_hit(start.x, start.y, end.x, end.y, x, y, radius + r);
            let hit = if !monster && self.players[i].vehicle_id.is_some() {
                self.vehicle_index_for_player(i).is_some_and(|vi| {
                    let v = &self.vehicles[vi];
                    v.kind
                        .hull(q.x, q.y, v.aim)
                        .iter()
                        .any(|&(px, py)| touches(px, py, v.kind.spec().body_radius))
                })
            } else {
                touches(q.x, q.y, r)
            };
            if !hit || !self.path_clear(start.x, start.y, q.x, q.y, 1.) {
                continue;
            }
            let dir = if e.rig == Hammer {
                bearing(start, q)
            } else {
                angle
            };
            let (dx, dy) = (dir.cos(), dir.sin());
            let stun = if e.rig == Hammer { 450. } else { 0. };
            if monster {
                self.hurt_monster_with_push(
                    i,
                    &owner,
                    VEHICLE_RAM_WEAPON_INDEX,
                    damage,
                    dx,
                    dy,
                    push,
                );
                if stun > 0. {
                    let m = &mut self.monsters[i];
                    m.disabled_until = now + stun;
                    self.strikes.retain(|s| s.owner != m.id);
                }
            } else {
                let mut weapon = get_weapon(VEHICLE_RAM_WEAPON_INDEX);
                weapon.knockback = push;
                self.apply_damage(&owner, &name, i, weapon, damage, dx, dy);
                if stun > 0. {
                    self.players[i].next_attack_at = self.players[i].next_attack_at.max(now + stun);
                }
            }
            if e.rig == Rail {
                damage = (damage * 0.75).max(1.);
            }
            if self.is_finished() {
                break;
            }
        }
    }
}
