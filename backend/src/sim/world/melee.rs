use super::*;
use crate::sim::types::{BladePose, Swing};
use std::f64::consts::{PI, TAU};

impl World {
    pub(super) fn begin_swing(&mut self, i: usize, weapon: WeaponDef, aim: f64) {
        let p = &self.players[i];
        let k = weapon.index;
        let width = match k {
            HEW | BLOOD_RITE | BREACH | EXECUTE | MAUL => 12.,
            PIN | AEGIS => 32.,
            _ => 5.,
        };
        self.events.push(SimEvent::Melee {
            player_id: p.id.clone(),
            weapon_index: k,
            x: p.x,
            y: p.y,
            aim,
        });
        self.players[i].swing = Some(Swing {
            origin: Point { x: p.x, y: p.y },
            weapon,
            aim,
            start: self.server_time,
            last: 0.,
            hit: vec![],
            gained: false,
            pose: BladePose {
                weapon: k,
                angle: aim,
                reach: 0.,
                back: 0.,
                width,
            },
        });
        self.advance_swing(i);
    }

    pub(super) fn advance_swing(&mut self, i: usize) {
        let Some(mut swing) = self.players[i].swing.take() else {
            return;
        };
        let end = ((self.server_time - swing.start) / swing.weapon.duration_ms).clamp(0., 1.);
        // Subdivide fast rotations so tips cannot skip over small bodies between ticks.
        let start = swing.last;
        let steps = ((end - start) * 96.).ceil().max(1.) as usize;
        for sample in 1..=steps {
            let t = start + (end - start) * sample as f64 / steps as f64;
            self.sample_swing(i, &mut swing, t);
            if self.is_finished() {
                return;
            }
        }
        swing.last = end;
        if end < 1. {
            self.players[i].swing = Some(swing);
        }
    }

    fn sample_swing(&mut self, i: usize, s: &mut Swing, t: f64) {
        let p = &self.players[i];
        let (x, y, z) = (p.x, p.y, p.z);
        let w = s.weapon;
        let k = w.index;
        let a = ((t - 0.12) / 0.76).clamp(0., 1.);
        let phase = a * a * (3. - 2. * a);
        let angle = s.aim
            + match k {
                WHIRLWIND => TAU * phase,
                BLOOD_RITE => TAU * phase - PI / 2.,
                HEW | PIN | BREACH | MAUL | EXECUTE | SHADOW_THRUST | AEGIS | BLINK => 0.,
                VINE => 0.72 * (2. * phase - 1.),
                _ => 2.16 * phase - 1.08,
            };
        let extension = (PI * phase).sin();
        let radial = matches!(k, MAUL | EXECUTE);
        let length = match k {
            MAUL | EXECUTE | HEW => w.range * phase,
            PIN | BREACH => w.range * 0.65,
            SHADOW_THRUST | VINE | AEGIS | BLINK => 40. + (w.range - 40.) * extension,
            _ => w.range * (0.72 + 0.28 * (PI * t).sin()),
        };
        let (dx, dy) = (angle.cos(), angle.sin());
        let clip = |sign: f64| {
            self.obstacles
                .iter()
                .filter_map(|o| {
                    segment_rect_t(
                        x,
                        y,
                        x + sign * dx * length,
                        y + sign * dy * length,
                        o,
                        s.pose.width,
                    )
                })
                .fold(1., f64::min)
                * length
        };
        s.pose.angle = angle;
        s.pose.reach = if radial { length } else { clip(1.) };
        s.pose.back = if k == WHIRLWIND { clip(-1.) } else { 0. };
        if !(0.12..=0.88).contains(&t) {
            return;
        }
        let pose = s.pose;
        let touches = |tx: f64, ty: f64, tz: f64, r: f64| {
            let dz = (z + elevation(x, y) - tz - elevation(tx, ty)).abs();
            let rr = r + pose.width;
            if dz > rr {
                return false;
            }
            let radius = (rr * rr - dz * dz).sqrt();
            if radial {
                return distance(x, y, tx, ty) <= length + radius;
            }
            [pose.reach, -pose.back].into_iter().any(|len| {
                let sign = len.signum();
                len.abs() > 22.
                    && segment_circle_hit(
                        x + dx * sign * 22.,
                        y + dy * sign * 22.,
                        x + dx * len,
                        y + dy * len,
                        tx,
                        ty,
                        radius,
                    )
            })
        };
        let (owner, name) = (p.id.clone(), p.name.clone());
        for j in 0..self.trees.len() {
            let tree = &self.trees[j];
            if tree.health > 0.
                && touches(tree.x, tree.y, 0., 26.)
                && !s.hit.contains(&tree.id)
                && self.path_clear(x, y, tree.x, tree.y, 0.)
            {
                s.hit.push(tree.id.clone());
                self.hurt_tree(j, &owner, &name, k, w.damage);
            }
        }
        for m in [false, true] {
            let count = if m {
                self.monsters.len()
            } else {
                self.players.len()
            };
            for j in 0..count {
                let (id, tx, ty, tz, r, hp, max) = if m {
                    let q = &self.monsters[j];
                    if q.health <= 0. || self.allied_summon(&owner, q) {
                        continue;
                    }
                    (
                        &q.id,
                        q.x,
                        q.y,
                        q.z,
                        q.kind.radius(),
                        q.health,
                        q.max_health,
                    )
                } else {
                    let q = &self.players[j];
                    if q.vehicle_seat == Some(VehicleSeat::Passenger)
                        || (q.vehicle_id.is_some() && q.vehicle_id == self.players[i].vehicle_id)
                        || j == i
                        || q.is_dead
                        || !q.connected
                        || q.protected_until > self.server_time
                        || self.friendly(&owner, q)
                    {
                        continue;
                    }
                    (
                        &q.id,
                        q.x,
                        q.y,
                        q.z,
                        ARENA.player_radius,
                        q.health,
                        q.max_health,
                    )
                };
                let contact = if !m && self.players[j].vehicle_id.is_some() {
                    self.vehicle_index_for_player(j).is_some_and(|vi| {
                        let v = &self.vehicles[vi];
                        v.kind
                            .hull(tx, ty, v.aim)
                            .iter()
                            .any(|&(px, py)| touches(px, py, tz, v.kind.spec().body_radius))
                    })
                } else {
                    touches(tx, ty, tz, r)
                };
                if !contact || s.hit.contains(id) || !self.path_clear(x, y, tx, ty, 0.) {
                    continue;
                }
                s.hit.push(id.clone());
                let mut damage = w.damage;
                let direction = (ty - y).atan2(tx - x);
                let (vx, vy) = (direction.cos(), direction.sin());
                match k {
                    MAUL => {
                        let p = &mut self.players[i];
                        if !s.gained {
                            p.shield = (p.shield + 8).min(50);
                            s.gained = true;
                        }
                        if p.seal.as_ref().is_some_and(|(marked, end)| {
                            Some(marked) == s.hit.last() && *end > self.server_time
                        }) {
                            p.seal = None;
                            damage += 32.;
                            for ally in 0..self.players.len() {
                                let q = &self.players[ally];
                                if !q.is_dead
                                    && (ally == i || self.friendly(&owner, q))
                                    && distance(x, y, q.x, q.y).hypot(q.z - z) <= 270.
                                    && self.path_clear(x, y, q.x, q.y, 0.)
                                {
                                    self.players[ally].health = (q.health + 24.).min(q.max_health);
                                }
                            }
                            self.events.push(SimEvent::Impact {
                                weapon_index: SEAL,
                                x: tx,
                                y: ty,
                            });
                        }
                    }
                    PIN if !self.path_clear(tx, ty, tx + vx * 95., ty + vy * 95., 3.) => {
                        damage += 32.;
                        let until = self.server_time + 650.;
                        if m {
                            self.monsters[j].next_attack = until.max(self.monsters[j].next_attack);
                        } else {
                            self.players[j].channel = None;
                            self.players[j].next_attack_at =
                                until.max(self.players[j].next_attack_at);
                        }
                    }
                    BREACH => damage += distance(s.origin.x, s.origin.y, x, y).min(200.) * 0.15,
                    EXECUTE => damage += 42. * (1. - hp / max),
                    _ => {}
                }
                let sign = if k == VINE { -1. } else { 1. };
                let killed = if m {
                    self.hurt_monster_with_push(
                        j,
                        &owner,
                        k,
                        damage,
                        sign * vx,
                        sign * vy,
                        w.knockback * self.monsters[j].kind.ram_knockback_multiplier(),
                    );
                    self.monsters[j].health <= 0.
                } else {
                    #[cfg(test)]
                    if let Some(m) = &mut self.metrics {
                        m.fired_at = Some(s.start);
                    }
                    self.apply_damage(&owner, &name, j, w, damage, sign * vx, sign * vy);
                    self.players[j].is_dead
                };
                if killed && k == EXECUTE {
                    self.players[i].next_attack_at = self.server_time;
                }
                if self.is_finished() {
                    return;
                }
            }
        }
    }
}
