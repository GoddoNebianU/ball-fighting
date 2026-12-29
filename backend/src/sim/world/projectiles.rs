use super::*;

impl World {
    pub(super) fn stasis(&mut self, index: usize, dt: f64) -> bool {
        let b = &self.bullets[index];
        let frozen = self.strikes.iter().any(|s| {
            s.kind == 6
                && s.due > self.server_time
                && s.owner != b.owner_id
                && distance(s.target.x, s.target.y, b.x, b.y)
                    .hypot(b.z - elevation(s.target.x, s.target.y))
                    <= FIELD_RADIUS
                && self
                    .get_player(&s.owner)
                    .is_some_and(|p| !self.friendly(&b.owner_id, p))
                && self.path_clear(s.target.x, s.target.y, b.x, b.y, 0.)
        });
        let b = &mut self.bullets[index];
        b.frozen = frozen;
        if frozen {
            b.dies_at += dt * 1000.;
        }
        frozen
    }

    fn spawn_fragment(&mut self, mut b: SimBullet) {
        b.id = format!("b{}", self.bullet_serial);
        self.bullet_serial += 1;
        self.bullets.push(b);
    }

    pub(super) fn split_projectile(&mut self, index: usize) {
        let b = &self.bullets[index];
        if b.transformed {
            return;
        }
        let (count, arc) = match b.weapon_index {
            FAN_BOW if b.travel >= 180. => (5, 0.18),
            THORN
                if self.guardian(&b.owner_id).is_some_and(|m| {
                    distance(m.x, m.y, b.x, b.y).hypot(b.z - elevation(m.x, m.y))
                        <= m.kind.radius() + b.radius
                        && self.path_clear(b.x, b.y, m.x, m.y, 0.)
                }) =>
            {
                (8, std::f64::consts::FRAC_PI_4)
            }
            _ => return,
        };
        let mut seed = b.clone();
        seed.transformed = true;
        if seed.weapon_index == THORN {
            seed.damage *= 0.65;
            seed.burst_hits = Some(Default::default());
        }
        self.events.push(SimEvent::Impact {
            weapon_index: seed.weapon_index,
            x: seed.x,
            y: seed.y,
        });
        let angle = seed.vy.atan2(seed.vx);
        let speed = seed.vx.hypot(seed.vy);
        self.bullets[index] = seed.clone();
        for i in 1..count {
            let a = angle + arc * f64::from(if i % 2 == 1 { (i + 1) / 2 } else { -i / 2 });
            seed.vx = speed * a.cos();
            seed.vy = speed * a.sin();
            self.spawn_fragment(seed.clone());
        }
    }

    pub(super) fn bank_spark(&mut self, index: usize, wall: usize, t: f64) -> bool {
        let b = &mut self.bullets[index];
        if b.transformed || t <= 0. {
            return false;
        }
        let o = &self.obstacles[wall];
        b.transformed = true;
        b.x += b.vx * t;
        b.y += b.vy * t;
        b.z += b.vz * t;
        b.travel += b.vx.hypot(b.vy) * t;
        let dx = (b.x - o.x).abs() - o.width / 2. - b.radius;
        let dy = (b.y - o.y).abs() - o.height / 2. - b.radius;
        if dx.abs() < dy.abs() {
            b.vx = -b.vx;
            b.x += b.vx.signum() * 0.01;
        } else {
            b.vy = -b.vy;
            b.y += b.vy.signum() * 0.01;
        }
        self.events.push(SimEvent::Impact {
            weapon_index: SPARK,
            x: b.x,
            y: b.y,
        });
        let (owner, q) = (b.owner_id.clone(), Point { x: b.x, y: b.y });
        if (b.z - elevation(q.x, q.y)).abs() < 48. {
            self.patch(&owner, NODE, q);
        }
        true
    }

    pub(super) fn contact_skill(&mut self, index: usize, t: f64, body: bool) {
        let b = &self.bullets[index];
        let (x, y, z) = (b.x + b.vx * t, b.y + b.vy * t, b.z + b.vz * t);
        if b.weapon_index == THORN && !b.transformed && (z - elevation(x, y)).abs() < 48. {
            self.patch(&b.owner_id.clone(), SEED, Point { x, y });
        } else if body && b.weapon_index == FIRE_BOLT {
            self.spawn_fragment(SimBullet {
                x,
                y,
                z,
                vx: 0.,
                vy: 0.,
                vz: 0.,
                damage: 0.,
                transformed: true,
                dies_at: self.server_time + 3000.,
                ..b.clone()
            });
        } else if b.weapon_index == HURL_AXE {
            let Some(i) = self.get_player_index(&b.owner_id) else {
                return;
            };
            let p = &mut self.players[i];
            if body && p.input.block {
                return;
            }
            let gap = distance(x, y, p.x, p.y);
            if gap <= 60. || p.is_dead || p.skin != BERSERKER || p.vehicle_id.is_some() || p.z > 0.
            {
                return;
            }
            let force = (gap * 9.).min(1700.);
            p.push_vx += (x - p.x) * force / gap;
            p.push_vy += (y - p.y) * force / gap;
            self.events.push(SimEvent::CastPath {
                weapon_index: HURL_AXE,
                from: [p.x, p.y, p.z + 25.],
                to: [x, y, z - elevation(x, y) + 25.],
                hop: 0,
            });
        }
    }

    pub(super) fn collect_ember(&mut self, index: usize) -> bool {
        let b = &self.bullets[index];
        let Some(i) = self.players.iter().position(|p| {
            p.connected
                && !p.is_dead
                && p.uses_mana()
                && p.mana < MAX_MANA
                && distance(p.x, p.y, b.x, b.y).hypot(p.z + elevation(p.x, p.y) - b.z) < 40.
                && self.path_clear(p.x, p.y, b.x, b.y, 0.)
        }) else {
            return false;
        };
        let p = &mut self.players[i];
        p.mana = (p.mana + 18.).min(MAX_MANA);
        self.events.push(SimEvent::Impact {
            weapon_index: FIRE_BOLT,
            x: b.x,
            y: b.y,
        });
        true
    }
}
