mod attack;
mod support;
// Equipment belongs to the vehicle, so promotion and re-entry never reset cooldowns.
use super::*;
use std::f64::consts::{FRAC_PI_2, PI};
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
    pub(super) fn operate_rig(&mut self, driver: usize, dt: f64) -> bool {
        let Some(vi) = self.vehicle_index_for_player(driver) else {
            return false;
        };
        let v = &self.vehicles[vi];
        if v.equipment.rig == Stock {
            return false;
        }
        let mut e = v.equipment.clone();
        let id = v.id.clone();
        let p = Point { x: v.x, y: v.y };
        let (heading, speed) = (v.aim, v.speed);
        let user = &self.players[driver];
        let (aim, now) = (user.aim, self.server_time);
        if e.rig == Roller {
            e.distance = if speed > 80. && v.turn_rate.abs() < 0.65 {
                (e.distance + speed * dt).min(200.)
            } else {
                0.
            };
            e.cargo = e.distance as u16;
        }
        if e.rig == Water && (280.0..=385.).contains(&p.x.abs()) && p.y.abs() > 200. {
            e.cargo = 3;
        }
        if e.rig == Magnet && e.grenade.as_ref().is_some_and(|b| b.dies_at <= now) {
            let b = e.grenade.take().unwrap();
            self.vehicles[vi].equipment.grenade = None;
            self.vehicles[vi].equipment.cargo = 0;
            self.explode(&b, p.x, p.y);
            return true;
        }
        if user.input.attack && !user.input.block && now >= e.ready && now >= e.active {
            let side = if (aim - heading).sin() >= 0. { 1. } else { -1. };
            let angle = match e.rig {
                Brush | Broadside => heading + FRAC_PI_2 * side,
                Plow | Roller | Shield => heading,
                Net | Drifter => heading + PI,
                _ => aim,
            };
            let (duration, cooldown, reach) = match e.rig {
                Plow => (3000., 6000., 59.),
                Roller if e.distance >= 200. => (450., 5000., 52.),
                Fork => (180., 500., 180.),
                Tow => (800., 2500., 280.),
                Brush => (2000., 6000., 62.),
                Hammer => (1100., 5500., 0.),
                Hopper => (350., 2400., 180.),
                Drifter if speed.abs() > 150. => (400., 1800., 58.),
                Jet => (180., if e.cargo == 1 { 5000. } else { 400. }, 78.),
                Rescue => (500., 1000., 130.),
                Cable => (350., 750., 420.),
                Hover => (900., 4500., 0.),
                Mortar => (1300., 3500., 300.),
                Broadside => (580., 2600., 320.),
                Rail => (750., 3200., 580.),
                Flame => (5000., 6500., 112.),
                Arc => (320., 2200., 220.),
                Saw => (1200., 1900., 280.),
                Shield => (3500., 7000., 56.),
                Net => (6000., 8000., 75.),
                Water if e.cargo > 0 => (1300., 1800., 108.),
                Magnet => (160., 320., 140.),
                Barrier => (6000., 9000., 90.),
                Hive => (6000., 6000., 145.),
                Medic => (3000., 6500., 115.),
                Weld => (320., 1000., 90.),
                Supply => (300., 650., 170.),
                Lure => (3000., 15000., 160.),
                Radar => (4000., 8000., 0.),
                Salvage => (350., 500., 155.),
                _ => return true,
            };
            self.players[driver].protected_until = 0.;
            e.direction = angle;
            e.active = now + duration;
            e.ready = now + cooldown;
            e.next = now;
            if matches!(e.rig, Lure | Barrier)
                && !self.path_clear(
                    p.x,
                    p.y,
                    offset(p, angle, reach).x,
                    offset(p, angle, reach).y,
                    4.,
                )
            {
                return true;
            }
            if e.rig != Cable {
                e.origin = p;
                e.target = offset(p, angle, reach);
            }
            match e.rig {
                Roller => e.distance = 0.,
                Shield => e.cargo = 220,
                Hive => e.cargo = 3,
                Water => e.cargo -= 1,
                Jet => e.cargo = 1 - e.cargo,
                Hammer | Rail => e.next = e.active - 80.,
                Mortar => {
                    self.strikes.push(Strike {
                        owner: self.players[driver].id.clone(),
                        origin: p,
                        target: e.target,
                        start: now,
                        due: e.active,
                        damage: 120.,
                        kind: 1,
                    });
                }
                _ => {}
            }
        }
        if now < e.active && now >= e.next {
            let period = match e.rig {
                Plow | Brush | Flame | Water | Saw => 150.,
                Broadside => 200.,
                Medic => 500.,
                Net => 80.,
                _ => 10000.,
            };
            e.next = now + period;
            match e.rig {
                Plow | Roller | Brush | Hammer | Drifter | Jet | Rail | Broadside | Flame
                | Water | Saw | Arc | Net => self.rig_attack(driver, vi, p, &mut e),
                Hopper | Cable | Hover | Tow => self.rig_travel(vi, p, &mut e),
                Mortar | Hive | Shield | Barrier | Lure => {}
                _ => self.rig_support(driver, vi, p, &mut e),
            }
        }
        if let Some(v) = self.vehicles.iter_mut().find(|v| v.id == id) {
            v.equipment = e;
        }
        true
    }

    fn relocate_rig(&mut self, vi: usize, to: Point) {
        let v = &mut self.vehicles[vi];
        v.x = to.x;
        v.y = to.y;
        v.speed = 0.;
        v.turn_rate = 0.;
        for player in &mut self.players {
            if player.vehicle_id.as_ref() == Some(&v.id) {
                player.x = to.x;
                player.y = to.y;
                player.vx = 0.;
                player.vy = 0.;
            }
        }
    }

    fn rig_travel(&mut self, vi: usize, p: Point, e: &mut Equipment) {
        let radius = self.vehicles[vi].kind.body_radius();
        let mut to = e.target;
        match e.rig {
            Tow => {
                let candidate = self
                    .vehicles
                    .iter()
                    .enumerate()
                    .filter(|(_, v)| v.driver_id.is_none() && v.passenger_id.is_none())
                    .map(|(i, v)| (i, Point { x: v.x, y: v.y }))
                    .filter(|(_, q)| {
                        gap(p, *q) <= 280.
                            && gap(p, *q) > 72.
                            && (bearing(p, *q) - e.direction).cos() > 0.5
                            && self.path_clear(p.x, p.y, q.x, q.y, 40.)
                    })
                    .min_by_key(|(_, q)| gap(p, *q) as u32);
                if let Some((i, q)) = candidate {
                    e.target = q;
                    self.relocate_rig(i, offset(p, bearing(p, q), 72.));
                }
                return;
            }
            Hover => {
                if !(310.0..=460.).contains(&p.x.abs()) || p.y.abs() < 225. {
                    e.active = 0.;
                    e.ready = 0.;
                    return;
                }
                to = Point { x: -p.x, y: p.y };
                e.target = to;
            }
            Cable => match e.cargo {
                0 => {
                    e.origin = p;
                    e.target = p;
                    e.cargo = 1;
                    return;
                }
                1 => {
                    if gap(p, e.origin) > 420.
                        || gap(p, e.origin) < 65.
                        || !self.path_clear(p.x, p.y, e.origin.x, e.origin.y, radius)
                    {
                        return;
                    }
                    e.target = p;
                    e.cargo = 2;
                    return;
                }
                _ => {
                    if gap(p, e.origin) < 65. {
                        to = e.target;
                    } else if gap(p, e.target) < 65. {
                        to = e.origin;
                    } else {
                        e.cargo = 0;
                        return;
                    }
                }
            },
            _ => {}
        }
        let blocked = self.obstacles.iter().any(|o| {
            if e.rig == Hover && o.kind == "sea" {
                return false;
            }
            if e.rig == Hopper && matches!(o.kind, "rock" | "sandbag") {
                return false;
            }
            segment_rect_t(p.x, p.y, to.x, to.y, o, radius).is_some()
        });
        if !blocked && self.nearest_free_position(to.x, to.y, radius) == (to.x, to.y) {
            e.transit = Some((p, to, self.server_time));
            self.vehicles[vi].speed = 0.;
            self.vehicles[vi].turn_rate = 0.;
        } else {
            e.active = 0.;
            e.ready = 0.;
        }
    }
}

impl World {
    pub(super) fn advance_transit(&mut self, vi: usize) {
        let e = &self.vehicles[vi].equipment;
        let Some((start, end, at)) = e.transit else {
            return;
        };
        let fraction = ((self.server_time - at) / (e.active - at).max(1.)).clamp(0., 1.);
        let height = if e.rig == Hopper {
            320. * fraction * (1. - fraction)
        } else {
            0.
        };
        let point = Point {
            x: start.x + (end.x - start.x) * fraction,
            y: start.y + (end.y - start.y) * fraction,
        };
        self.relocate_rig(vi, point);
        if fraction >= 1. {
            self.vehicles[vi].equipment.transit = None;
        }
        let id = &self.vehicles[vi].id;
        for p in &mut self.players {
            if p.vehicle_id.as_ref() == Some(id) {
                p.z = height;
            }
        }
    }

    pub(super) fn tick_equipment(&mut self) {
        for vi in 0..self.vehicles.len() {
            if self.vehicles[vi].equipment.transit.is_some() {
                self.advance_transit(vi);
            }
        }
        for v in &mut self.vehicles {
            let e = &mut v.equipment;
            if e.rig == Fork && !e.link.is_empty() {
                if let Some(m) = self.monsters.iter_mut().find(|m| {
                    m.id == e.link && m.health > 0. && m.disabled_until > self.server_time
                }) {
                    (m.x, m.y) = resolve_obstacles(
                        v.x,
                        v.y,
                        45. * v.aim.cos(),
                        45. * v.aim.sin(),
                        m.kind.radius(),
                        &self.obstacles,
                    );
                } else {
                    e.link.clear();
                    e.cargo = 0;
                }
            }
            if e.rig == Magnet && v.driver_id.is_none() {
                if let Some(mut b) = e.grenade.take() {
                    b.x = v.x;
                    b.y = v.y;
                    self.bullets.push(b);
                    e.cargo = 0;
                }
            }
        }
    }

    pub(super) fn intercept(&mut self, index: usize, x: f64, y: f64) -> bool {
        let b = &self.bullets[index];
        for v in &mut self.vehicles {
            let e = &mut v.equipment;
            if e.active <= self.server_time
                || v.driver_id.as_ref() == Some(&b.owner_id)
                || v.passenger_id.as_ref() == Some(&b.owner_id)
            {
                continue;
            }
            match e.rig {
                Hive if e.cargo > 0
                    && (b.owner_id.starts_with("zombie-") || b.owner_id.starts_with("wild-"))
                    && distance(x, y, v.x, v.y) < 145. =>
                {
                    e.cargo -= 1;
                    return true;
                }
                Shield | Barrier => {
                    let center = if e.rig == Shield {
                        offset(Point { x: v.x, y: v.y }, e.direction, 56.)
                    } else {
                        e.target
                    };
                    let (c, s) = (e.direction.cos(), e.direction.sin());
                    let depth = |px: f64, py: f64| (px - center.x) * c + (py - center.y) * s;
                    let old = depth(b.x, b.y);
                    let new = depth(x, y);
                    if old * new > 0. || old == new || (e.rig == Shield && old < 0.) {
                        continue;
                    }
                    let t = old / (old - new);
                    if distance(b.x + (x - b.x) * t, b.y + (y - b.y) * t, center.x, center.y) > 78.
                    {
                        continue;
                    }
                    if e.rig == Shield {
                        e.cargo = e.cargo.saturating_sub(b.damage.ceil() as u16);
                        if e.cargo == 0 {
                            e.active = 0.;
                        }
                    }
                    return true;
                }
                _ => {}
            }
        }
        false
    }
}
