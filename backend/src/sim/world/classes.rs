use super::*;

impl World {
    /// Called once per accepted personal attack, before the projectile or melee hit.
    pub(super) fn class_attack(&mut self, index: usize, weapon: &mut WeaponDef) -> bool {
        if weapon.index == VINE && self.vine_anchor(index, *weapon) {
            return true;
        }
        let p = &mut self.players[index];
        if p.skin == BERSERKER {
            weapon.damage *= 1. + 0.6 * (1. - p.health / p.max_health);
        }
        if weapon.index == EXECUTE && p.vehicle_id.is_none() && p.z == 0. {
            p.lift(48., "");
            p.push_vx = weapon.impulse * p.aim.cos();
            p.push_vy = weapon.impulse * p.aim.sin();
            p.leap = Some(*weapon);
            return true;
        }
        if matches!(weapon.index, BREACH | PIN) && p.vehicle_id.is_none() && p.z == 0. {
            let speed = weapon.impulse;
            p.push_vx += speed * p.aim.cos();
            p.push_vy += speed * p.aim.sin();
        }
        if matches!(weapon.index, EXECUTE | PIN) {
            return false;
        }
        if weapon.index == WINGMEN {
            self.fire_wingmen(index, *weapon);
            return true;
        }
        if weapon.index >= FIRE_WALL || weapon.index == SEAL {
            self.technique(index, *weapon);
            return true;
        }
        if weapon.index == OATH {
            self.link_ally(index);
            self.aid_nearby(index, weapon);
            self.technique(index, *weapon);
            return true;
        }
        match weapon.index {
            VAULT_BOW if p.vehicle_id.is_none() => {
                p.push_vx += p.aim.cos() * weapon.impulse;
                p.push_vy += p.aim.sin() * weapon.impulse;
            }
            BLOOD_RITE => {
                p.health = (p.health - 10.).max(1.);
                p.channel = Some((BLOOD_RITE, self.server_time + 420.));
            }
            BLOOM | STORM_LINE | STORM_RING => {
                let origin = Point { x: p.x, y: p.y };
                let aim = p.aim;
                let owner = p.id.clone();
                self.events.push(SimEvent::Melee {
                    player_id: owner.clone(),
                    weapon_index: weapon.index,
                    x: p.x,
                    y: p.y,
                    aim,
                });
                if weapon.index == BLOOM {
                    self.aid_nearby(index, weapon);
                    self.summon_grove(index);
                } else {
                    let stasis = weapon.index == STORM_RING;
                    let targets = if stasis {
                        vec![Point {
                            x: origin.x + weapon.range * aim.cos(),
                            y: origin.y + weapon.range * aim.sin(),
                        }]
                    } else {
                        self.storm_points(index, weapon.range).to_vec()
                    };
                    for (i, target) in targets.into_iter().enumerate() {
                        if target.x.abs() > ARENA.width / 2. || target.y.abs() > ARENA.height / 2. {
                            continue;
                        }

                        let delay = if stasis {
                            2200.
                        } else {
                            340. + i as f64 * 140.
                        };
                        self.strikes.push(Strike {
                            origin,
                            target,
                            owner: owner.clone(),
                            start: self.server_time,
                            due: self.server_time + delay,
                            damage: weapon.damage,
                            kind: if stasis { 6 } else { 5 },
                        });
                    }
                }
                return true;
            }
            _ => {}
        }
        false
    }

    pub(super) fn can_aid(&self, index: usize, i: usize, range: f64) -> bool {
        let p = &self.players[index];
        let q = &self.players[i];
        !q.is_dead
            && q.connected
            && (i == index || self.friendly(&p.id, q))
            && (p.z - q.z).abs() <= 40.
            && distance(p.x, p.y, q.x, q.y) <= range
            && (i == index || self.path_clear(p.x, p.y, q.x, q.y, 0.))
    }

    fn aid_nearby(&mut self, index: usize, weapon: &WeaponDef) {
        for i in 0..self.players.len() {
            if !self.can_aid(index, i, weapon.range) {
                continue;
            }
            let ally = &mut self.players[i];
            if weapon.index == OATH {
                ally.shield = (ally.shield + 25).min(50);
            } else {
                ally.health =
                    (ally.health + if i == index { 16. } else { 48. }).min(ally.max_health);
            }
        }
    }
}
