//! Rank legal actions. Only submit intentions, so normal costs, charge,
//! recovery, target checks and collision still apply.
use super::*;

impl World {
    pub(crate) fn bot_skill(&mut self, i: usize, enemy: usize, d: f64, noise: f64) -> i32 {
        let p = &self.players[i];
        let target = &self.players[enemy];
        let now = self.server_time;
        let close = d < 155.;
        let hurt = p.health < p.max_health * 0.72;
        let policy = p.policy();
        let mut best = (0., starting_weapon(p.skin));
        for (slot, &k) in skills(p.skin).iter().enumerate() {
            if mana_cost(k).is_some_and(|cost| cost > p.mana) {
                continue;
            }
            let reach = match k {
                HEW => 320.,
                EXECUTE => 240.,
                BLOOM | COMMAND => 460.,
                _ => get_weapon(k).range,
            };
            if d > reach {
                continue;
            }
            let rating = match k {
                FIREBALL if d > 165. => 1.3,
                MAGIC_MISSILE => {
                    if close {
                        1.5
                    } else {
                        1.1
                    }
                }
                FIRE_BOLT => 1.,
                FIRE_WALL if d < 320. => 1.2,
                BURNOUT if self.burning(&p.id, &target.id) => 2.5,
                METEOR if target.vx.hypot(target.vy) < 90. => 1.5,
                SHURIKEN => 1.,
                SHADOW_THRUST => 1.7,
                WHIRLWIND => 1.6,
                BLINK if p.z == 0. => 1.4,
                RECALL
                    if self.bullets.iter().any(|b| {
                        b.owner_id == p.id
                            && b.weapon_index == SHURIKEN
                            && segment_circle_hit(b.x, b.y, p.x, p.y, target.x, target.y, 32.)
                    }) =>
                {
                    2.
                }
                LONG_BOW => 1.,
                FAN_BOW if close => 1.6,
                VAULT_BOW if d < 260. => 1.25,
                DRAW if d > 210. => 1.1,
                SNARE if p.z == 0. => 1.4,
                HEW => 1.2,
                HURL_AXE => 1.,
                BLOOD_RITE if p.health > 30. => 1.5,
                EXECUTE if target.health < 48. && p.z == 0. => 2.2,
                BREACH => 1.3,
                MAUL if p
                    .seal
                    .as_ref()
                    .is_some_and(|(id, end)| id == &target.id && *end > now) =>
                {
                    3.
                }
                MAUL => 1.5,
                SEAL => 1.,
                OATH if p.shield < 25 => 1.7,
                PIN => 1.3,
                AEGIS
                    if self.bullets.iter().any(|b| {
                        b.owner_id == target.id && distance(p.x, p.y, b.x, b.y) < 300.
                    }) =>
                {
                    2.
                }
                THORN => 1.,
                VINE => 1.15,
                BLOOM if hurt || self.guardian(&p.id).is_none() => 1.6,
                COMMAND
                    if self
                        .guardian(&p.id)
                        .is_some_and(|m| distance(m.x, m.y, target.x, target.y) < 170.) =>
                {
                    2.
                }
                DRAIN => {
                    if hurt {
                        1.65
                    } else {
                        1.1
                    }
                }
                SPARK => 1.,
                STORM_LINE => 1.3,
                STORM_RING => 1.6,
                CHAIN => 1.4,
                DISCHARGE => 1.05,
                _ => continue,
            };
            let score = rating
                * f64::from(policy.weights[slot])
                * (1. + (2. * self.rng.random() - 1.) * noise);
            if score > best.0 {
                best = (score, k);
            }
        }
        best.1
    }

    pub(crate) fn bot_trigger(&self, i: usize, enemy: usize) -> bool {
        let p = &self.players[i];
        let t = &self.players[enemy];
        p.skin == TEMPEST
            && self.strikes.iter().any(|s| {
                matches!(s.kind, 5 | 6 | NODE)
                    && s.owner == p.id
                    && s.due > self.server_time
                    && self.server_time >= s.start + 120.
                    && distance(t.x, t.y, s.target.x, s.target.y) < 98.
            })
    }
}
