use super::*;
impl World {
    pub(super) fn catch_rounds(&mut self, i: usize) {
        let p = &self.players[i];
        let mut n = p.caught;
        self.bullets.retain(|b| {
            if n == 4
                || b.owner_id == p.id
                || matches!(b.weapon_index, 6 | 7 | FIREBALL)
                || b.damage <= 0.
                || (b.z - p.z - elevation(p.x, p.y)).abs() > 45.
                || distance(p.x, p.y, b.x, b.y) > get_weapon(AEGIS).range
                || angle_difference(p.aim, (b.y - p.y).atan2(b.x - p.x)) > 1.1
                || (p.team != 0
                    && self
                        .players
                        .iter()
                        .any(|a| a.id == b.owner_id && a.team == p.team))
                || self
                    .obstacles
                    .iter()
                    .any(|o| segment_rect_t(p.x, p.y, b.x, b.y, o, 0.).is_some())
            {
                return true;
            }
            n += 1;
            false
        });
        self.players[i].caught = n;
    }

    // A sustained input continues a paid cast. Releasing, blocking or
    // switching ends the channel without bypassing normal recovery.
    pub(super) fn sustain(&mut self, i: usize, k: i32) -> bool {
        let p = &mut self.players[i];
        let now = self.server_time;
        let Some((skill, next)) = p.channel else {
            return false;
        };
        if skill != k || !p.input.attack || p.input.block || p.input.weapon_index != k {
            p.channel = None;
            return false;
        }
        if now < next {
            return true;
        }
        if k == MAGIC_MISSILE && p.mana >= 5. {
            p.mana -= 5.;
            p.channel = Some((k, now + 200.));
            p.next_attack_at = p.next_attack_at.max(now + 300.);
            self.breath(i);
        } else if k == BLOOD_RITE && p.health > 10. {
            p.health -= 10.;
            p.channel = Some((k, now + 420.));
            p.next_attack_at = now + 1100.;
            let mut w = get_weapon(k);
            w.damage =
                29. * (1. + 0.6 * (1. - p.health / p.max_health)) * (1. + 0.2 * p.level as f64);
            let aim = p.aim;
            self.begin_swing(i, w, aim);
        } else {
            p.channel = None;
        }
        true
    }
}
