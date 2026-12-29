//! Rank legal actions. Only submit intentions, so normal costs, charge,
//! recovery, target checks and collision still apply.
use super::*;

impl World {
    // A heal does not require an enemy lock. Don't spend the summon to
    // replace a healthy guardian or top up a nearly healthy teammate.
    pub(crate) fn bot_can_heal_ally(&self, i: usize) -> bool {
        let p = &self.players[i];
        let bloom = get_weapon(BLOOM);
        p.skin == DRUID
            && p.team != 0
            && p.mana >= bloom.mana_cost.unwrap()
            && self.guardian(&p.id).is_none()
            && self.players.iter().enumerate().any(|(j, ally)| {
                j != i && ally.health < 0.8 * ally.max_health && self.can_aid(i, j, bloom.range)
            })
    }

    pub(crate) fn bot_skill(&mut self, i: usize, enemy: usize, d: f64, noise: f64) -> i32 {
        let p = &self.players[i];
        let target = &self.players[enemy];
        let now = self.server_time;
        let close = d < 155.;
        let hurt = p.health < p.max_health * 0.72;
        let policy = p.policy();
        let support = matches!(p.skin, DRUID | WARDEN)
            && self.players.iter().any(|q| {
                q.id != p.id
                    && q.connected
                    && !q.is_dead
                    && self.friendly(&p.id, q)
                    && q.health < 0.8 * q.max_health
                    && distance(q.x, q.y, target.x, target.y) < FIELD_RADIUS
                    && self.path_clear(q.x, q.y, target.x, target.y, 0.)
            });
        let mut best = (0., starting_weapon(p.skin));
        for (slot, &k) in skills(p.skin).iter().enumerate() {
            if get_weapon(k).mana_cost.is_some_and(|cost| cost > p.mana) {
                continue;
            }
            let reach = match k {
                HEW => 320.,
                EXECUTE => 240.,
                BLOOM | COMMAND => get_weapon(COMMAND).placement_range.unwrap(),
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
                BLOOM if self.guardian(&p.id).is_none() => 1.6,
                COMMAND
                    if self.guardian(&p.id).is_some()
                        && !self
                            .strikes
                            .iter()
                            .any(|s| s.owner == p.id && s.kind == ORDER)
                        && !self.strikes.iter().any(|s| {
                            s.owner == p.id
                                && s.kind == VINES
                                && distance(s.target.x, s.target.y, target.x, target.y)
                                    < FIELD_RADIUS
                        }) =>
                {
                    2.
                }
                DRAIN if self.leech_target(&p.id) != Some(&target.id) => {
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
            // Duel training has no examples of ally saves. Use neutral or
            // better priority for protection when a hurt teammate is engaged.
            let weight = f64::from(policy.weights[slot]);
            let weight = if support && matches!(k, COMMAND | OATH) {
                weight.max(150.)
            } else {
                weight
            };
            let score = rating * weight * (1. + (2. * self.rng.random() - 1.) * noise);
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
                    && self.server_time >= s.start + ARM_MS
                    && distance(t.x, t.y, s.target.x, s.target.y) < 98.
            })
    }
}
