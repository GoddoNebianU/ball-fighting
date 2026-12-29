use super::*;

impl World {
    pub(super) fn explode(&mut self, b: &SimBullet, x: f64, y: f64) {
        let weapon_index = b.weapon_index;
        self.events.push(SimEvent::Impact { weapon_index, x, y });
        self.blast_at(
            &b.owner_id,
            weapon_index,
            b.damage,
            x,
            y,
            b.z - elevation(x, y),
        );
    }
    pub(super) fn blast_at(
        &mut self,
        owner_id: &str,
        weapon_index: i32,
        power: f64,
        x: f64,
        y: f64,
        z: f64,
    ) {
        let name = if weapon_index == 0 {
            if owner_id.starts_with("zombie-") {
                MonsterKind::Zombie
            } else {
                MonsterKind::Shoggoth
            }
            .name()
            .to_string()
        } else if let Some(owner) = self.get_player(owner_id) {
            owner.name.clone()
        } else {
            return;
        };
        let radius = if weapon_index == VEHICLE_WEAPON_INDEX {
            175.0
        } else {
            FIELD_RADIUS
        };
        let weapon = get_weapon(weapon_index);
        let center_height = z + elevation(x, y);
        let blast = |px, py, pz: f64| {
            (power
                * (1.
                    - distance(x, y, px, py).hypot(center_height - (pz + elevation(px, py)))
                        / radius))
                .round()
                .max(0.)
        };
        for i in 0..self.monsters.len() {
            let m = &self.monsters[i];
            let damage = blast(m.x, m.y, m.z);
            if weapon_index != 0
                && m.health > 0.
                && damage > 0.
                && !self.allied_summon(owner_id, m)
                && self.path_clear(x, y, m.x, m.y, 0.)
            {
                let range = distance(m.x, m.y, x, y).max(1.);
                let push = weapon.knockback * m.kind.ram_knockback_multiplier();
                self.hurt_monster_with_push(
                    i,
                    owner_id,
                    weapon_index,
                    damage,
                    (m.x - x) / range,
                    (m.y - y) / range,
                    push,
                );
                let rise = super::flight::launch_height(weapon_index, damage / power);
                let m = &mut self.monsters[i];
                if rise > 0. && m.health > 0. {
                    m.flight = Some(crate::sim::types::Flight::launch(
                        m.flight.take(),
                        m.z + elevation(m.x, m.y),
                        rise,
                        owner_id,
                    ));
                }
            }
        }
        for i in 0..self.trees.len() {
            let tree = &self.trees[i];
            let damage = blast(tree.x, tree.y, 0.);
            if tree.health > 0. && damage > 0. && self.path_clear(x, y, tree.x, tree.y, 0.) {
                self.hurt_tree(i, owner_id, &name, weapon_index, damage);
            }
        }
        // Capture seats before damage can eject both occupants.
        let seats: Vec<_> = self.players.iter().map(|p| p.vehicle_id.clone()).collect();
        let mut hit_vehicles = Vec::new();
        for (i, seat) in seats.iter().enumerate() {
            let p = &self.players[i];
            if (p.z + elevation(p.x, p.y) - center_height).abs() >= radius {
                continue;
            }
            if let Some(id) = seat {
                if hit_vehicles.contains(&id)
                    || p.is_dead
                    || !p.connected
                    || p.protected_until > self.server_time
                    || p.id == owner_id
                    || self.friendly(owner_id, p)
                {
                    continue;
                }
                hit_vehicles.push(id);
            }
            let damage = blast(p.x, p.y, p.z);
            if damage > 0. && self.path_clear(x, y, p.x, p.y, 0.) {
                let rise = super::flight::launch_height(weapon_index, damage / power)
                    * if p.input.block { 0.4 } else { 1. };
                let eligible = seat.is_none()
                    && p.connected
                    && !p.is_dead
                    && p.id != owner_id
                    && p.protected_until <= self.server_time
                    && !self.friendly(owner_id, p);
                self.apply_damage(owner_id, &name, i, weapon, damage, p.x - x, p.y - y);
                if eligible && rise > 0. && !self.players[i].is_dead {
                    self.players[i].lift(rise, owner_id);
                }
                if self.is_finished() {
                    return;
                }
            }
        }
    }
}
