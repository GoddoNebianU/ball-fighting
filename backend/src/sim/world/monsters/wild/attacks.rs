use super::*;
use crate::sim::types::WildMove;
use std::f64::consts::FRAC_PI_2;

impl World {
    fn clip_lane(&self, a: Point, angle: f64, length: f64, r: f64) -> Point {
        let b = offset(a, angle, length);
        let t = self
            .obstacles
            .iter()
            .filter_map(|o| segment_rect_t(a.x, a.y, b.x, b.y, o, r))
            .fold(1., f64::min);
        offset(a, angle, length * t)
    }

    pub(super) fn prepare_cast(&mut self, i: usize, mut target: Point, mind: &mut WildMind) {
        use MonsterKind::*;
        let m = &self.monsters[i];
        let mut origin = pos(m);
        let aim = (target.y - m.y).atan2(target.x - m.x);
        let range = m.kind.attack_range();
        let (kind, delay) = match m.kind {
            Pallmoth => (Volley, 520.),
            Splitjaw => {
                target = self.clip_lane(origin, aim, range + 45., m.kind.radius());
                (Charge, 620.)
            }
            Widow => {
                // Cut off the approach first, then flush out a stationary shooter.
                let center = if mind.beat.is_multiple_of(2) {
                    offset(origin, aim, (gap(origin, target) - 48.).max(30.))
                } else {
                    target
                };
                origin = self.clip_lane(center, aim - FRAC_PI_2, 108., 2.);
                target = self.clip_lane(center, aim + FRAC_PI_2, 108., 2.);
                (Weave, 600.)
            }
            Lantern => (Gaze, 780.),
            Lamprey => (Siphon, 850.),
            Dredger => {
                target = self.clip_lane(origin, aim, range, 4.);
                (Hook, 690.)
            }
            Bonecrab => (Cleave, 650.),
            Puffcap => (Sow, 750.),
            Knell => (Toll, 1050.),
            Hydra => (Maul, 840.),
            Grove | Zombie => unreachable!(),
        };
        let m = &mut self.monsters[i];
        m.aim = aim;
        m.cast = Some(WildCast {
            kind,
            start: self.server_time,
            due: self.server_time + delay,
            origin,
            target,
        });
        mind.beat = mind.beat.wrapping_add(1);
        mind.pulse_at = self.server_time + delay;
    }

    fn recover(&mut self, i: usize, duration: f64) {
        let m = &mut self.monsters[i];
        let now = self.server_time;
        m.cast = Some(WildCast {
            kind: Exposed,
            start: now,
            due: now + duration,
            origin: pos(m),
            target: pos(m),
        });
        m.next_attack = m
            .next_attack
            .max(now + m.kind.attack_cooldown().max(duration + 200.));
    }

    pub(super) fn advance_cast(&mut self, i: usize, dt: f64, mind: &mut WildMind, c: WildCast) {
        let now = self.server_time;
        let m = &self.monsters[i];
        let here = pos(m);
        let next = |kind: WildMove, duration| {
            Some(WildCast {
                kind,
                start: now,
                due: now + duration,
                ..c
            })
        };
        // Strong displacement interrupts a committed attack. Ground hazards stay put.
        if !matches!(c.kind, Rush | Weave | Wire | Cloud | Exposed) && gap(c.origin, here) > 48. {
            self.recover(i, 700.);
            return;
        }
        match c.kind {
            Exposed => {
                if now >= c.due {
                    self.monsters[i].cast = None;
                }
                return;
            }
            Rush => return self.rush(i, dt, c),
            Wire => {
                if let Some(j) = self.first_in_lane(c.origin, c.target, 21.) {
                    self.wild_hit(i, j, 480., here);
                } else if now < c.due {
                    return;
                }
            }
            Drain | Siphon => {
                let prey = self.get_player_index(&mind.focus).filter(|&j| {
                    let p = &self.players[j];
                    eligible(p, now)
                        && distance(m.x, m.y, p.x, p.y) <= 270.
                        && self.path_clear(m.x, m.y, p.x, p.y, 2.)
                });
                let Some(j) = prey else {
                    return self.recover(i, 950.);
                };
                let p = &self.players[j];
                let target = Point { x: p.x, y: p.y };
                if c.kind == Siphon && now >= c.due {
                    self.monsters[i].cast = next(Drain, 1450.);
                    mind.pulse_at = now;
                    return;
                }
                if now < c.due {
                    self.monsters[i].cast = Some(WildCast { target, ..c });
                    if c.kind == Drain && now >= mind.pulse_at {
                        let before = self.players[j].health;
                        self.wild_hit(i, j, 0., here);
                        let stolen = (before - self.players[j].health).max(0.);
                        let m = &mut self.monsters[i];
                        m.health = (m.health + stolen).min(m.max_health);
                        mind.pulse_at += 360.;
                    }
                    return;
                }
            }
            Cloud | Maul => {
                if now < mind.pulse_at {
                    return;
                }
                let cloud = c.kind == Cloud;
                let pulse = if cloud {
                    0.
                } else {
                    ((mind.pulse_at - c.due) / 380.).round()
                };
                let center = if cloud {
                    c.target
                } else {
                    offset(c.target, m.aim, (pulse - 1.) * 106.)
                };
                if self.path_clear(c.origin.x, c.origin.y, center.x, center.y, 0.) {
                    self.wild_area(i, center, c.kind);
                }
                mind.pulse_at += if cloud { 400. } else { 380. };
                if (cloud && mind.pulse_at < c.due) || (!cloud && pulse < 2.) {
                    return;
                }
            }
            _ if now < c.due => return,
            Charge => {
                self.monsters[i].cast = next(Rush, 420.);
                return;
            }
            Weave => {
                self.monsters[i].cast = next(Wire, 2100.);
                return;
            }
            Sow => {
                self.monsters[i].cast = next(Cloud, 2000.);
                mind.pulse_at = now;
                return;
            }
            Volley => self.monster_volley(i, c.target, m.kind.damage(), true),
            Hook => {
                if let Some(j) = self.first_in_lane(c.origin, c.target, 26.) {
                    self.wild_hit(i, j, -1120., here);
                }
            }
            Toll | Echo | Gaze | Cleave => {
                let echo = c.kind == Toll && m.health <= m.max_health * 0.5;
                self.wild_area(i, c.origin, c.kind);
                if echo {
                    self.monsters[i].cast = next(Echo, 880.);
                    return;
                }
            }
        }
        self.recover(
            i,
            if self.monsters[i].kind.elite() {
                1050.
            } else {
                640.
            },
        );
    }

    fn first_in_lane(&self, a: Point, b: Point, r: f64) -> Option<usize> {
        self.players
            .iter()
            .enumerate()
            .filter(|(_, p)| {
                eligible(p, self.server_time)
                    && segment_circle_hit(a.x, a.y, b.x, b.y, p.x, p.y, r)
                    && self.path_clear(a.x, a.y, p.x, p.y, 0.)
            })
            .min_by(|(_, p), (_, q)| {
                distance(a.x, a.y, p.x, p.y).total_cmp(&distance(a.x, a.y, q.x, q.y))
            })
            .map(|(j, _)| j)
    }

    fn rush(&mut self, i: usize, dt: f64, c: WildCast) {
        let m = &self.monsters[i];
        let a = pos(m);
        let len = gap(a, c.target);
        let r = m.kind.radius();
        let k = (dt * 760. / len.max(0.01)).min(1.);
        let (x, y) = resolve_obstacles(
            a.x,
            a.y,
            (c.target.x - a.x) * k,
            (c.target.y - a.y) * k,
            r,
            &self.obstacles,
        );
        let b = Point { x, y };
        let m = &mut self.monsters[i];
        (m.x, m.y) = (x, y);
        if let Some(j) = self.first_in_lane(a, b, r + ARENA.player_radius) {
            self.wild_hit(i, j, 640., c.origin);
            self.recover(i, 550.);
        } else if k >= 1. || gap(a, b) < 0.5 || self.server_time >= c.due {
            self.recover(i, 1250.);
        }
    }

    fn wild_area(&mut self, i: usize, center: Point, kind: WildMove) {
        let aim = self.monsters[i].aim;
        let mut vehicles = Vec::new();
        for j in 0..self.players.len() {
            let p = &self.players[j];
            if !eligible(p, self.server_time) {
                continue;
            }
            let angle = (p.y - center.y).atan2(p.x - center.x);
            let d = distance(center.x, center.y, p.x, p.y);
            let hit = match kind {
                Cloud => d <= 96.,
                Maul => d <= 82.,
                Toll => (112. ..=310.).contains(&d),
                Echo => d < 112.,
                Gaze => d <= MonsterKind::Lantern.attack_range() && (p.aim - angle).cos() < 0.,
                Cleave => {
                    d <= MonsterKind::Bonecrab.attack_range()
                        && angle_difference(aim, angle) <= 1.25
                }
                _ => false,
            };
            if !hit || !self.path_clear(center.x, center.y, p.x, p.y, 0.) {
                continue;
            }
            if let Some(id) = &p.vehicle_id {
                if vehicles.contains(id) {
                    continue;
                }
                vehicles.push(id.clone());
            }
            self.wild_hit(
                i,
                j,
                match kind {
                    Cloud | Gaze => 0.,
                    Cleave => 710.,
                    _ => 380.,
                },
                center,
            );
            if self.is_finished() {
                return;
            }
        }
    }

    fn wild_hit(&mut self, i: usize, j: usize, push: f64, center: Point) {
        let m = &self.monsters[i];
        let p = &self.players[j];
        let mut attack = get_weapon(0);
        attack.knockback = push;
        self.apply_damage(
            &m.id.clone(),
            m.kind.name(),
            j,
            attack,
            m.kind.damage(),
            p.x - center.x,
            p.y - center.y,
        );
    }
}
