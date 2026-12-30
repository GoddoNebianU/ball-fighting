use super::*;
use crate::sim::types::{WildCast, WildMind, WildMove::*};

mod attacks;

fn pos(m: &Monster) -> Point {
    Point { x: m.x, y: m.y }
}
fn gap(a: Point, b: Point) -> f64 {
    distance(a.x, a.y, b.x, b.y)
}
fn offset(a: Point, angle: f64, length: f64) -> Point {
    Point {
        x: a.x + length * angle.cos(),
        y: a.y + length * angle.sin(),
    }
}
fn eligible(p: &SimPlayer, now: f64) -> bool {
    p.connected && !p.is_dead && p.protected_until <= now && p.z <= 0.
}

impl World {
    pub(super) fn wild_contact(&mut self, i: usize, attacker: Option<usize>, damage: f64) -> f64 {
        let m = &mut self.monsters[i];
        if matches!(m.kind, MonsterKind::Zombie | MonsterKind::Grove) {
            return damage;
        }
        let vulnerable = m
            .cast
            .is_some_and(|c| c.kind == Exposed && c.due > self.server_time);
        if let Some(k) = attacker {
            let p = &self.players[k];
            let mind = m.mind.get_or_insert_default();
            mind.attacker.clone_from(&p.id);
            mind.angry_until = self.server_time + 1800.;
            mind.next_scan = self.server_time;
            // Armor checks the attacker's side, leaving the rear and recovery open.
            if m.kind == MonsterKind::Bonecrab
                && !vulnerable
                && angle_difference(m.aim, (p.y - m.y).atan2(p.x - m.x)) < 1.25
            {
                return damage * 0.35;
            }
        }
        if vulnerable {
            damage * 1.35
        } else {
            damage
        }
    }

    pub(super) fn step_wild(&mut self, i: usize, dt: f64) {
        let mut mind = self.monsters[i].mind.take().unwrap_or_default();
        if let Some(cast) = self.monsters[i].cast {
            self.advance_cast(i, dt, &mut mind, cast);
        } else {
            self.track_camp(i, dt, &mut mind);
        }
        self.monsters[i].mind = Some(mind);
    }

    // Sample sight at 8 Hz. A hit changes priority but never grants vision.
    fn track_camp(&mut self, i: usize, dt: f64, mind: &mut WildMind) {
        let now = self.server_time;
        let m = &self.monsters[i];
        let (here, home, kind) = (pos(m), m.home, m.kind);
        let away = gap(here, home);
        let leash = if kind.elite() {
            145.
        } else if m.id == "wild-guard" {
            85.
        } else {
            330.
        };
        if away > leash {
            mind.returning = true;
        }
        if mind.returning {
            if away > 22. {
                self.regenerate_camp(i, dt, mind);
                self.walk_camp(i, home, dt * 198.);
                return;
            }
            mind.returning = false;
            mind.focus.clear();
            mind.memory_until = 0.;
            mind.next_scan = now;
        }
        if now >= mind.next_scan {
            mind.next_scan = now + 125.;
            let prey = self
                .players
                .iter()
                .filter_map(|p| {
                    let d = distance(here.x, here.y, p.x, p.y);
                    let previous = mind.focus == p.id && mind.memory_until > now;
                    let angry = mind.attacker == p.id && mind.angry_until > now;
                    let radius = if angry {
                        510.
                    } else if previous {
                        435.
                    } else {
                        kind.attack_range().max(295.)
                    };
                    if !eligible(p, now)
                        || d > radius
                        || distance(home.x, home.y, p.x, p.y)
                            > if previous || angry { 510. } else { 345. }
                        || self.concealed_from(here.x, here.y, p)
                        || !self.path_clear(here.x, here.y, p.x, p.y, 4.)
                    {
                        return None;
                    }
                    let score = d - if previous { 85. } else { 0. } - if angry { 190. } else { 0. };
                    Some((score, p, d))
                })
                .min_by(|a, b| a.0.total_cmp(&b.0));
            if let Some((_, p, d)) = prey {
                mind.focus.clone_from(&p.id);
                mind.seen = Point { x: p.x, y: p.y };
                mind.memory_until = now + 850.;
                if now >= m.next_attack && d <= kind.attack_range() {
                    let mut target = mind.seen;
                    if kind == MonsterKind::Pallmoth {
                        let lead = 0.32_f64.min(62. / p.vx.hypot(p.vy).max(1.));
                        target.x += p.vx * lead;
                        target.y += p.vy * lead;
                    }
                    self.prepare_cast(i, target, mind);
                    return;
                }
            }
        }
        if now < mind.memory_until {
            let mut goal = mind.seen;
            let d = gap(here, goal);
            let aim = (goal.y - here.y).atan2(goal.x - here.x);
            if d < kind.attack_range() && now < m.next_attack {
                if !kind.ranged() || kind.elite() {
                    return;
                }
                let side = if mind.beat.is_multiple_of(2) { 1. } else { -1. };
                goal = offset(here, aim + side * (if d < 150. { 2.45 } else { 1.5 }), 42.);
                if gap(goal, home) > leash {
                    goal = home;
                }
            }
            self.walk_camp(i, goal, dt * kind.speed());
            self.monsters[i].aim = aim;
        } else {
            mind.focus.clear();
            self.regenerate_camp(i, dt, mind);
            if away > 62. {
                mind.returning = true;
                return;
            }
            let phase = now * 0.00065 + i as f64;
            let goal = offset(home, phase, if kind.elite() { 12. } else { 43. });
            if self.path_clear(here.x, here.y, goal.x, goal.y, kind.radius()) {
                self.walk_camp(i, goal, dt * 33.);
            }
        }
    }

    fn regenerate_camp(&mut self, i: usize, dt: f64, mind: &WildMind) {
        if self.server_time > mind.angry_until.max(mind.memory_until) + 800. {
            let m = &mut self.monsters[i];
            m.health = m.max_health.min(m.health + dt * m.max_health * 0.12);
        }
    }

    fn walk_camp(&mut self, i: usize, goal: Point, step: f64) {
        let m = &self.monsters[i];
        let (x, y, r) = (m.x, m.y, m.kind.radius());
        let clear = self.path_clear(x, y, goal.x, goal.y, r);
        if !clear && self.server_time >= m.next_path_at {
            let (x, y) = NavGrid::for_radius(&self.obstacles, r)
                .path((x, y), (goal.x, goal.y), &self.obstacles)
                .first()
                .copied()
                .unwrap_or((goal.x, goal.y));
            let m = &mut self.monsters[i];
            m.waypoint = Point { x, y };
            m.next_path_at = self.server_time + 450.;
        }
        let m = &mut self.monsters[i];
        let wp = if clear {
            m.next_path_at = 0.;
            goal
        } else {
            m.waypoint
        };
        let d = gap(pos(m), wp);
        if d < 1. {
            return;
        }
        m.aim = (wp.y - y).atan2(wp.x - x);
        let k = step.min(d) / d;
        (m.x, m.y) = resolve_obstacles(x, y, (wp.x - x) * k, (wp.y - y) * k, r, &self.obstacles);
    }
}
