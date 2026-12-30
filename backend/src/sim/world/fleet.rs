mod attack;
use super::*;
use Rig::*;

fn offset(p: Point, angle: f64, length: f64) -> Point {
    Point {
        x: p.x + angle.cos() * length,
        y: p.y + angle.sin() * length,
    }
}
fn gap(a: Point, b: Point) -> f64 {
    distance(a.x, a.y, b.x, b.y)
}
fn bearing(a: Point, b: Point) -> f64 {
    (b.y - a.y).atan2(b.x - a.x)
}

impl World {
    // Keep the warning and the damaging segment on the same side of cover.
    fn rig_line(&self, from: Point, angle: f64, reach: f64) -> Point {
        let end = offset(from, angle, reach);
        let t = self
            .obstacles
            .iter()
            .filter_map(|o| segment_rect_t(from.x, from.y, end.x, end.y, o, 1.))
            .fold(1., f64::min);
        offset(from, angle, reach * t)
    }

    pub(super) fn operate_rig(&mut self, driver: usize) -> bool {
        let Some(vi) = self.vehicle_index_for_player(driver) else {
            return false;
        };
        let v = &self.vehicles[vi];
        let Some(spec) = v.equipment.rig.spec() else {
            return false;
        };
        let mut e = v.equipment.clone();
        let id = v.id.clone();
        let p = Point { x: v.x, y: v.y };
        let user = &self.players[driver];
        let now = self.server_time;
        if e.rig == Shield {
            e.direction = v.aim;
        }
        if user.input.attack && !user.input.block && now >= e.ready && now >= e.active {
            let (duration, cooldown, reach) = (spec.active_ms, spec.cooldown_ms, spec.reach);
            if e.rig != Shield {
                e.direction = user.aim;
            }
            e.active = now + duration;
            e.ready = now + cooldown;
            e.next = now;
            e.origin = p;
            e.target = offset(p, e.direction, reach);
            match e.rig {
                Shield => e.cargo = 220,
                Hammer | Rail => {
                    e.next = e.active - 80.;
                    e.target = self.rig_line(p, e.direction, reach);
                }
                Mortar => self.strikes.push(Strike {
                    owner: user.id.clone(),
                    origin: p,
                    target: e.target,
                    start: now,
                    due: e.active,
                    damage: 120.,
                    kind: 1,
                }),
                _ => {}
            }
            self.players[driver].protected_until = 0.;
        }
        if now < e.active && now >= e.next && matches!(e.rig, Hammer | Rail | Flame | Saw) {
            e.next = if matches!(e.rig, Flame | Saw) {
                now + 150.
            } else {
                e.active
            };
            self.rig_attack(driver, p, &mut e);
        }
        if let Some(v) = self.vehicles.iter_mut().find(|v| v.id == id) {
            v.equipment = e;
        }
        true
    }

    pub(super) fn intercept(&mut self, index: usize, x: f64, y: f64) -> bool {
        let b = &self.bullets[index];
        let team = self.get_player(&b.owner_id).map_or(0, |p| p.team);
        for v in &mut self.vehicles {
            let e = &mut v.equipment;
            if e.rig != Shield
                || e.active <= self.server_time
                || v.driver_id.is_none()
                || v.driver_id.as_ref() == Some(&b.owner_id)
                || v.passenger_id.as_ref() == Some(&b.owner_id)
                || (team != 0
                    && self
                        .players
                        .iter()
                        .any(|p| Some(&p.id) == v.driver_id.as_ref() && p.team == team))
            {
                continue;
            }
            let center = offset(
                Point { x: v.x, y: v.y },
                e.direction,
                Shield.spec().unwrap().reach,
            );
            let (s, c) = e.direction.sin_cos();
            let depth = |px: f64, py: f64| (px - center.x) * c + (py - center.y) * s;
            let old = depth(b.x, b.y);
            let new = depth(x, y);
            if old < 0. || new > 0. || old == new {
                continue;
            }
            let t = old / (old - new);
            if distance(b.x + (x - b.x) * t, b.y + (y - b.y) * t, center.x, center.y) > 78.
                || (b.height_at(distance(b.x, b.y, x, y) * t) - elevation(v.x, v.y)).abs() > 54.
            {
                continue;
            }
            e.cargo = e.cargo.saturating_sub(b.damage.ceil() as u16);
            if e.cargo == 0 {
                e.active = 0.;
            }
            return true;
        }
        false
    }
}
