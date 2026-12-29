use super::*;
use crate::sim::types::Flight;
const GRAVITY: f64 = 1080.;
const SAFE_DROP: f64 = 100.;

pub(super) fn launch_height(k: i32, fraction: f64) -> f64 {
    let peak = match k {
        6 => 165.,
        VEHICLE_WEAPON_INDEX => 215.,
        FIREBALL => 178.,
        METEOR => 290.,
        _ => 0.,
    };
    peak * fraction.clamp(0., 1.)
}
impl Flight {
    pub(super) fn launch(previous: Option<Self>, height: f64, rise: f64, owner: &str) -> Self {
        let mut f = previous.unwrap_or(Self {
            peak: height,
            vz: 0.,
            owner: String::new(),
        });
        let speed = (2. * GRAVITY * rise).sqrt();
        if speed >= f.vz {
            f.vz = speed;
            f.owner = owner.into();
        }
        f
    }
    fn advance(&mut self, start: f64, dt: f64) -> f64 {
        let t = (self.vz / GRAVITY).clamp(0., dt);
        self.peak = self.peak.max(start + self.vz * t - GRAVITY * t * t * 0.5);
        let next = start + self.vz * dt - GRAVITY * dt * dt * 0.5;
        self.vz -= GRAVITY * dt;
        next
    }
    fn injury(&self, landing: f64) -> f64 {
        ((self.peak - landing - SAFE_DROP) * 0.26)
            .ceil()
            .clamp(0., 80.)
    }
}
impl SimPlayer {
    pub(super) fn lift(&mut self, rise: f64, owner: &str) {
        self.flight = Some(Flight::launch(
            self.flight.take(),
            self.z + elevation(self.x, self.y),
            rise,
            owner,
        ));
        self.climb = 0;
        self.swing = None;
        self.draw_start = None;
        self.caught = 0;
        self.channel = None;
        self.leap = None;
    }
}
impl World {
    pub(super) fn step_flight(&mut self, index: usize, dt: f64) -> bool {
        let p = &mut self.players[index];
        let Some(mut f) = p.flight.take() else {
            return false;
        };
        let start = p.z + elevation(p.x, p.y);
        let altitude = f.advance(start, dt);
        let r = ARENA.player_radius;
        let (x, y) =
            resolve_obstacles(p.x, p.y, p.push_vx * dt, p.push_vy * dt, r, &self.obstacles);
        p.x = x.clamp(-ARENA.width / 2. + r, ARENA.width / 2. - r);
        p.y = y.clamp(-ARENA.height / 2. + r, ARENA.height / 2. - r);
        p.push_vx *= (-7. * dt).exp();
        p.push_vy *= (-7. * dt).exp();
        let ground = elevation(p.x, p.y);
        let floor = self
            .houses
            .iter()
            .find(|h| {
                h.contains(p.x, p.y)
                    && h.supports(p.x, p.y)
                    && start >= ground + h.roof_height - 0.1
            })
            .map_or_else(
                || {
                    if !self.obstacles.is_empty() && crate::sim::map::trench(p.x, p.y) {
                        -32.
                    } else {
                        0.
                    }
                },
                |h| h.roof_height,
            );
        p.z = altitude - ground;
        p.state = PlayerAnimState::Hit;
        if p.z > floor || f.vz > 0. {
            p.flight = Some(f);
            return true;
        }
        p.z = floor;
        if let Some(w) = p.leap.take() {
            let aim = p.aim;
            self.begin_swing(index, w, aim);
            return true;
        }
        let damage = f.injury(ground + floor);
        if damage > 0. {
            let mut fall = get_weapon(0);
            fall.name = "摔落";
            fall.knockback = 0.;
            let name = self
                .get_player(&f.owner)
                .map(|p| p.name.clone())
                .unwrap_or_default();
            self.apply_damage(&f.owner, &name, index, fall, damage, 0., 0.);
        }
        true
    }
    pub(super) fn monster_flight(&mut self, index: usize, dt: f64) -> bool {
        let m = &mut self.monsters[index];
        let Some(mut f) = m.flight.take() else {
            return false;
        };
        let ground = elevation(m.x, m.y);
        m.z = f.advance(m.z + ground, dt) - ground;
        if m.z > 0. || f.vz > 0. {
            m.flight = Some(f);
        } else {
            m.z = 0.;
            let damage = f.injury(ground);
            if damage > 0. {
                self.hurt_monster(index, &f.owner, 0, damage);
            }
        }
        true
    }
}
