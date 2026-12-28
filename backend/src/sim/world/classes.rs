use super::*;

impl World {
    /// Called once per accepted personal attack, before the projectile or melee hit.
    pub(super) fn class_attack(&mut self, index: usize, weapon: &mut WeaponDef) -> bool {
        let p = &mut self.players[index];
        if p.skin == BERSERKER {
            weapon.damage *= 1. + 0.6 * (1. - p.health / p.max_health);
        }
        if matches!(weapon.index, EXECUTE | PIN) {
            return false;
        }
        if weapon.index == WINGMEN {
            self.fire_wingmen(index, *weapon);
            return true;
        }
        if weapon.index >= WELL || weapon.index == SEAL {
            self.technique(index, *weapon);
            return true;
        }
        if weapon.index == OATH {
            self.aid_nearby(index, weapon);
            self.technique(index, *weapon);
            return true;
        }
        match weapon.index {
            VAULT_BOW if p.vehicle_id.is_none() => {
                p.push_vx -= p.aim.cos() * 1280.;
                p.push_vy -= p.aim.sin() * 1280.;
            }
            BLOOD_RITE => p.health = (p.health - 10.).max(1.),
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
                    let ring = weapon.index == STORM_RING;
                    for i in 0..if ring { 6 } else { 3 } {
                        let angle = if ring {
                            aim + f64::from(i) * std::f64::consts::TAU / 6.
                        } else {
                            aim
                        };
                        let reach = if ring {
                            weapon.range
                        } else {
                            weapon.range * f64::from(i + 1) / 3.
                        };
                        let target = Point {
                            x: origin.x + reach * angle.cos(),
                            y: origin.y + reach * angle.sin(),
                        };
                        if target.x.abs() > ARENA.width / 2. || target.y.abs() > ARENA.height / 2. {
                            continue;
                        }
                        let delay = if ring {
                            610.
                        } else {
                            340. + f64::from(i) * 140.
                        };
                        self.strikes.push(Strike {
                            origin,
                            target,
                            owner: owner.clone(),
                            start: self.server_time,
                            due: self.server_time + delay,
                            damage: weapon.damage,
                            kind: if ring { 6 } else { 5 },
                        });
                    }
                }
                return true;
            }
            _ => {}
        }
        false
    }

    fn aid_nearby(&mut self, index: usize, weapon: &WeaponDef) {
        for i in 0..self.players.len() {
            let p = &self.players[index];
            let q = &self.players[i];
            if q.is_dead
                || !q.connected
                || (i != index && !self.friendly(&p.id, q))
                || (p.z - q.z).abs() > 40.
                || distance(p.x, p.y, q.x, q.y) > weapon.range
                || (i != index && !self.path_clear(p.x, p.y, q.x, q.y, 0.))
            {
                continue;
            }
            let ally = &mut self.players[i];
            if weapon.index == OATH {
                ally.shield = (ally.shield + 25).min(50);
            } else {
                ally.health = (ally.health + 32.).min(ally.max_health);
            }
        }
    }
}
