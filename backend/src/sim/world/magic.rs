use super::*;
use glam::DVec3;
use pathfinding::prelude::astar;

impl SimPlayer {
    pub(super) fn can_equip(&self, index: i32) -> bool {
        if self.skin == 0 {
            return index == WINGMEN || (1..=PLAYER_WEAPON_COUNT as i32).contains(&index);
        }
        if index >= FIRE_WALL {
            return match self.skin {
                FIRE_MAGE => matches!(index, FIRE_WALL | BURNOUT | METEOR),
                NINJA => matches!(index, BLINK | RECALL),
                RANGER => matches!(index, DRAW | SNARE),
                BERSERKER => matches!(index, EXECUTE | BREACH),
                WARDEN => matches!(index, PIN | AEGIS),
                DRUID => matches!(index, COMMAND | DRAIN),
                TEMPEST => matches!(index, CHAIN | DISCHARGE),
                _ => false,
            };
        }
        let first = starting_weapon(self.skin);
        (first..first + 3).contains(&index)
    }

    pub(super) fn uses_mana(&self) -> bool {
        matches!(self.skin, FIRE_MAGE | WARDEN | DRUID | TEMPEST)
    }

    pub fn set_skin(&mut self, skin: u8) {
        let skin = match skin {
            FIRE_MAGE..=TEMPEST => skin,
            _ => 0,
        };
        let changed_class = skin != self.skin;
        self.skin = skin;
        if changed_class {
            self.draw_start = None;
            self.caught = 0;
            self.leap = None;
            self.channel = None;
            self.weapon_index = starting_weapon(skin);
            self.input.weapon_index = self.weapon_index;
            self.reload_end_at = 0.;
            self.mana = MAX_MANA;
            self.missiles_left = 0;
            self.parry_until = 0.;
            self.parry_ready = 0.;
            self.spin_until = 0.;
        }
    }
}

impl World {
    pub(super) fn update_magic(&mut self, index: usize, dt: f64) {
        let p = &mut self.players[index];
        p.mana = (p.mana + dt * MANA_PER_SECOND).min(MAX_MANA);
        if p.missiles_left > 0 && self.server_time >= p.next_missile_at {
            p.missiles_left -= 1;
            p.next_missile_at += 120.;
            let mut spell = get_weapon(MAGIC_MISSILE);
            spell.damage *=
                (1. + 0.2 * p.level as f64) * if p.buff == Buff::Bless { 1.2 } else { 1. };
            self.spawn_bullet(index, spell);
        }
    }

    // Steer before the ordinary swept collision pass. No target ID or hit
    // decision is accepted from the client, and walls still stop missiles.
    pub(super) fn steer_missile(&mut self, index: usize, dt: f64) {
        let b = &self.bullets[index];
        let aim = b.vy.atan2(b.vx);
        let spell = get_weapon(MAGIC_MISSILE);
        let speed = spell.projectile_speed;
        let mut best = None;
        let mut score = f64::INFINITY;
        let mut consider = |x: f64, y: f64, z: f64| {
            let d = distance(b.x, b.y, x, y).hypot(z + elevation(x, y) - b.z);
            if d > spell.range || d < 1. {
                return;
            }
            let turn = normalize_angle((y - b.y).atan2(x - b.x) - aim);
            let weight = d + turn.abs() * 250.;
            if (turn.abs() < 1.4 || !b.route.is_empty() || distance(b.x, b.y, x, y) < 40.)
                && weight < score
            {
                score = weight;
                best = Some((turn, x, y, z + elevation(x, y)));
            }
        };
        for p in &self.players {
            if p.id != b.owner_id
                && p.connected
                && !p.is_dead
                && p.protected_until <= self.server_time
                && !self.friendly(&b.owner_id, p)
            {
                consider(p.x, p.y, p.z);
            }
        }
        for m in &self.monsters {
            if m.health > 0. && !self.allied_summon(&b.owner_id, m) {
                consider(m.x, m.y, m.z);
            }
        }
        let pos = DVec3::new(b.x, b.y, b.z);
        let target = best.map(|(_, x, y, z)| DVec3::new(x, y, z));
        if let Some(goal) = target {
            if b.route.is_empty()
                && self.server_time >= b.next_route_at
                && !self.flight_clear(pos, goal, b.radius, b.launch_roof)
            {
                let path = self.air_path(pos, goal, b);
                self.bullets[index].route = path;
                self.bullets[index].next_route_at = self.server_time + 180.;
            }
        }
        let b = &mut self.bullets[index];
        while b
            .route
            .last()
            .is_some_and(|q| q.distance(pos) < speed * dt + 10.)
        {
            b.route.pop();
        }
        let next = b.route.last().copied().or(target);
        b.guide(next, speed, dt);
    }

    // Test both ends of the portion inside each obstacle. Checking only the
    // entry would incorrectly allow a descending shot through the far face.
    fn flight_clear(&self, a: DVec3, b: DVec3, r: f64, roof: Option<usize>) -> bool {
        for o in &self.obstacles {
            let Some(t) = segment_rect_t(a.x, a.y, b.x, b.y, o, r) else {
                continue;
            };
            let end = 1. - segment_rect_t(b.x, b.y, a.x, a.y, o, r).unwrap_or(0.);
            if a.lerp(b, t).z.min(a.lerp(b, end).z) < self.obstacle_top(o) + r {
                return false;
            }
        }
        let steps = (a.distance(b) / 15.).ceil().max(1.) as usize;
        !(1..=steps).any(|i| {
            let q = a.lerp(b, i as f64 / steps as f64);
            self.crosses_floor(roof, q.x, q.y, q.z)
                || (q.z + 30. < elevation(q.x, q.y) && !crate::sim::map::trench(q.x, q.y))
        })
    }

    // A* on a local visibility graph. Corner nodes allow side routes, while
    // upper edge nodes let a projectile climb, clear the roof, then dive.
    fn air_path(&self, start: DVec3, goal: DVec3, b: &SimBullet) -> Vec<DVec3> {
        let budget =
            (b.dies_at - self.server_time) * get_weapon(MAGIC_MISSILE).projectile_speed / 1000.;
        let mut nodes = vec![start, goal];
        let mut add = |q: DVec3| {
            if q.x.abs() < ARENA.width / 2.
                && q.y.abs() < ARENA.height / 2.
                && start.distance(q) + q.distance(goal) <= budget
                && nodes.len() < 74
            {
                nodes.push(q);
            }
        };
        let pad = b.radius + 32.;
        for o in &self.obstacles {
            if !self.obstacle_top(o).is_finite() {
                continue;
            }
            let Some(enter) = segment_rect_t(start.x, start.y, goal.x, goal.y, o, pad) else {
                continue;
            };
            let exit = 1. - segment_rect_t(goal.x, goal.y, start.x, start.y, o, pad).unwrap_or(0.);
            for t in [enter, exit] {
                let mut q = start.lerp(goal, t);
                q.z = self.obstacle_top(o) + pad;
                add(q);
            }
            for sx in [-1., 1.] {
                for sy in [-1., 1.] {
                    let x = o.x + sx * (o.width / 2. + pad);
                    let y = o.y + sy * (o.height / 2. + pad);
                    add(DVec3::new(x, y, start.z.max(elevation(x, y))));
                }
            }
        }
        for h in &self.houses {
            if !h.contains(start.x, start.y)
                && !h.contains(goal.x, goal.y)
                && distance(h.x, h.y, start.x, start.y) > budget
            {
                continue;
            }
            for sx in [-1., 1.] {
                for sy in [-1., 1.] {
                    let x = h.x + sx * (h.width / 2. + pad);
                    let y = h.y + sy * (h.height / 2. + pad);
                    add(DVec3::new(x, y, h.roof_height + elevation(x, y) + pad));
                }
            }
        }
        let cost = |i: usize, j: usize| (nodes[i].distance(nodes[j]) * 100.).ceil() as u32;
        let result = astar(
            &0usize,
            |&i| {
                (1..nodes.len())
                    .filter(|&j| {
                        j != i && self.flight_clear(nodes[i], nodes[j], b.radius, b.launch_roof)
                    })
                    .map(|j| (j, cost(i, j)))
                    .collect::<Vec<_>>()
            },
            |&i| cost(i, 1),
            |&i| i == 1,
        );
        match result {
            Some((path, length)) if length as f64 <= budget * 100. => path[1..path.len() - 1]
                .iter()
                .rev()
                .map(|&i| nodes[i])
                .collect(),
            _ => vec![],
        }
    }
}

pub(super) const MAX_JERK: f64 = 1_250_000.;
impl SimBullet {
    // Critically damped velocity servo. The autopilot's sole output is jerk.
    // The ordinary projectile sweep advances position with the integrated velocity.
    pub(super) fn guide(&mut self, goal: Option<DVec3>, speed: f64, dt: f64) {
        let mut velocity = DVec3::new(self.vx, self.vy, self.vz);
        let pos = DVec3::new(self.x, self.y, self.z);
        let demand = goal.map_or_else(
            || velocity.normalize_or_zero(),
            |q| (q - pos).normalize_or_zero(),
        ) * speed;
        let steps = (dt * 240.).ceil().max(1.) as usize;
        let h = dt / steps as f64;
        const OMEGA: f64 = 53.;
        for _ in 0..steps {
            let jerk = ((demand - velocity) * OMEGA * OMEGA - self.acceleration * 2. * OMEGA)
                .clamp_length_max(MAX_JERK);
            velocity += self.acceleration * h + jerk * (0.5 * h * h);
            self.acceleration += jerk * h;
        }
        (self.vx, self.vy, self.vz) = velocity.into();
    }
}
