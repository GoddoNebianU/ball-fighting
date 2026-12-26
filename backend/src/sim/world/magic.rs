use super::*;

impl SimPlayer {
    pub(super) fn can_equip(&self, index: i32) -> bool {
        if self.skin == FIRE_MAGE {
            mana_cost(index).is_some()
        } else {
            (1..=PLAYER_WEAPON_COUNT as i32).contains(&index)
        }
    }

    pub fn set_skin(&mut self, skin: u8) {
        let changed_class = (skin == FIRE_MAGE) != (self.skin == FIRE_MAGE);
        self.skin = skin;
        if changed_class {
            self.weapon_index = if skin == FIRE_MAGE {
                FIREBALL
            } else {
                DEFAULT_WEAPON_INDEX
            };
            self.input.weapon_index = self.weapon_index;
            self.reload_end_at = 0.;
            self.mana = MAX_MANA;
            self.missiles_left = 0;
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
            spell.damage *= 1. + 0.2 * p.level as f64;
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
            let d = distance(b.x, b.y, x, y);
            if d > spell.range || d < 1. {
                return;
            }
            let turn = normalize_angle((y - b.y).atan2(x - b.x) - aim);
            let weight = d + turn.abs() * 250.;
            if turn.abs() < 1.4 && weight < score {
                score = weight;
                best = Some((turn, (z + elevation(x, y) - b.z) / d));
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
            if m.health > 0. {
                consider(m.x, m.y, 0.);
            }
        }
        if let Some((turn, slope)) = best {
            let angle = aim + turn.clamp(-9. * dt, 9. * dt);
            let b = &mut self.bullets[index];
            b.vx = speed * angle.cos();
            b.vy = speed * angle.sin();
            b.vz = speed * slope.clamp(-6., 6.);
        }
    }
}
