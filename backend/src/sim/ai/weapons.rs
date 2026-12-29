use super::*;

/// Flight time to the first intercept point, solving
/// `|target + velocity * t| = projectile_speed * t`.
pub(super) fn intercept_time(rel_x: f64, rel_y: f64, vx: f64, vy: f64, speed: f64) -> f64 {
    let a = vx * vx + vy * vy - speed * speed;
    let b = 2.0 * (rel_x * vx + rel_y * vy);
    let c = rel_x * rel_x + rel_y * rel_y;
    if a.abs() < 1e-6 {
        if b.abs() < 1e-6 {
            return 0.0;
        }
        let t = -c / b;
        return if t.is_finite() && t > 0.0 { t } else { 0.0 };
    }
    let discriminant = b * b - 4.0 * a * c;
    if discriminant < 0.0 {
        return 0.0;
    }
    let root = discriminant.sqrt();
    let near = (-b - root) / (2.0 * a);
    let far = (-b + root) / (2.0 * a);
    let mut best = f64::INFINITY;
    for t in [near, far] {
        if t.is_finite() && t > 0.0 && t < best {
            best = t;
        }
    }
    if best.is_finite() {
        best
    } else {
        0.0
    }
}

struct Encounter {
    speed: f64,
    cover: bool,
    clustered: bool,
    sigma: f64,
}

impl Encounter {
    fn accuracy(&self, weapon: WeaponDef, distance: f64) -> f64 {
        if weapon.kind == WeaponKind::Melee {
            return 1.;
        }
        // The shotgun fan is accounted for by the expected pellet count.
        let spread = if weapon.index == 1 {
            0.
        } else {
            weapon.spread_deg.to_radians() / 3_f64.sqrt()
        };
        let flight = if weapon.index == 6 {
            super::super::weapons::grenade_flight_ms(distance) * 0.001
        } else {
            distance / weapon.projectile_speed
        };
        let error = (distance * self.sigma.hypot(spread)).hypot(self.speed * flight * 0.45);
        let radius = if weapon.index == 6 {
            78.
        } else {
            ARENA.player_radius + ARENA.bullet_radius
        };
        (1. / (1. + (error / radius).powi(2))).clamp(0.05, 1.)
    }
}

fn weapon_score(
    weapon: WeaponDef,
    ammo: f64,
    distance: f64,
    target_hp: f64,
    context: &Encounter,
    current_and_reloading: bool,
) -> f64 {
    if distance > weapon.range + ARENA.player_radius {
        return 0.0;
    }
    let finite = weapon.max_ammo.is_finite() && weapon.max_ammo > 0.0;
    if finite && ammo <= 0.0 {
        return 0.0;
    }
    if weapon.damage <= 0.0 {
        return 0.0;
    }

    let expected_damage = if weapon.index == 1 {
        weapon.damage
            * (ARENA.player_radius / (0.055 * distance.max(1.)))
                .floor()
                .mul_add(2., 1.)
                .min(7.)
    } else {
        super::super::weapons::player_hit_damage(
            weapon.index,
            weapon.damage,
            distance - 2. * ARENA.player_radius - 8. - ARENA.bullet_radius,
        )
    };
    let shots = (target_hp / expected_damage).ceil().max(1.0);
    // Account for missed shots, including the time to reload a partial magazine.
    let hit = context.accuracy(weapon, distance);
    let attempts = shots / hit;
    let extra = if finite {
        (attempts - ammo).max(0.)
    } else {
        0.
    };
    let reloads = if extra > 0. {
        1. + ((extra - 1.).max(0.) / weapon.max_ammo).floor()
    } else {
        0.
    };
    let delay = if weapon.index == 6 {
        super::super::weapons::grenade_flight_ms(distance)
    } else {
        0.
    };
    let mut score =
        1000. / (220. + delay + (attempts - 1.) * weapon.cooldown_ms + reloads * weapon.reload_ms);
    if context.cover {
        // Favor quick follow-ups when a target can break line of sight.
        score *= match weapon.index {
            4 => 0.62,
            1 | 3 | 5 => 1.2,
            _ => 1.,
        };
    }
    if weapon.index == 6 {
        score *= if context.clustered { 1.25 } else { 0.56 };
        if distance < 155. {
            score *= 0.25;
        }
    }
    if weapon.index == 4 && distance < 380. {
        score *= 0.6;
    }
    if weapon.kind == WeaponKind::Melee {
        score *= 1.45;
    }
    if finite {
        score *= (ammo / weapon.max_ammo).sqrt().clamp(0.35, 1.0);
    }
    if current_and_reloading {
        score *= 0.35;
    }
    score
}

pub(super) fn fire_tolerance(weapon: WeaponDef, distance: f64, profile: &AiProfile) -> f64 {
    if weapon.kind == WeaponKind::Melee {
        return 0.55;
    }
    let hit_radius = (ARENA.player_radius + ARENA.bullet_radius).max(1.0);
    ((hit_radius / distance.max(1.0)).atan() * profile.fire_tolerance).clamp(0.012, 0.6)
}

impl World {
    pub(super) fn best_weapon_index(
        &mut self,
        index: usize,
        target: &TargetInfo,
        profile: &AiProfile,
        now: f64,
    ) -> i32 {
        let player = &self.players[index];

        let style = self.style(index);
        // Use the recovery interval of a slow weapon to close the final gap.
        if style == Style::Brawler
            && target.visible
            && target.distance < 220.
            && player.health > player.max_health * 0.5
            && player.next_attack_at > now + 300.
        {
            return 5;
        }
        let context = Encounter {
            sigma: profile.aim_sigma,
            speed: target.vx.hypot(target.vy),
            cover: self.obstacles.iter().any(|o| {
                super::super::geometry::point_rect_distance(
                    target.x,
                    target.y,
                    o.x,
                    o.y,
                    o.width * 0.5,
                    o.height * 0.5,
                ) < 115.
            }),
            clustered: target.visible
                && self.players.iter().enumerate().any(|(i, p)| {
                    i != index
                        && i != target.index
                        && p.connected
                        && !p.is_dead
                        && (player.team == 0 || player.team != p.team)
                        && distance(target.x, target.y, p.x, p.y) < 145.
                        && distance(player.x, player.y, p.x, p.y) <= profile.sight_range
                        && self.shot_clear(player, p)
                }),
        };
        let mut best_index = player.weapon_index;
        let mut best_score = f64::NEG_INFINITY;
        let policy = player.policy();
        for (slot, &k) in skills(0).iter().enumerate() {
            #[cfg(test)]
            if k == WINGMEN && self.tactic(index).guns_only {
                continue;
            }
            let weapon_index = k as usize;
            let weapon = &WEAPONS[weapon_index];
            let ammo = player.ammo.get(weapon_index).copied().unwrap_or(0.0);
            let mut score = weapon_score(
                *weapon,
                ammo,
                target.distance,
                target.health.max(1.0),
                &context,
                player.weapon_index == weapon_index as i32 && player.reload_end_at > now,
            );
            if player.weapon_index == weapon_index as i32 {
                score *= 1.05;
            }
            score *= style.preference(weapon.index) * f64::from(policy.weights[slot]) / 100.;
            // A brief misjudgment persists until the next weapon decision.
            score *= 1. + (self.rng.random() * 2. - 1.) * profile.target_noise;
            #[cfg(test)]
            if self.tactic(index).action == Action::Switch && player.weapon_index != weapon.index {
                score *= 1.8;
            }
            if score > best_score {
                best_score = score;
                best_index = weapon_index as i32;
            }
        }

        if best_score <= 0.0 {
            // Everything is out of range or empty: close the gap with the
            // default weapon instead of standing still with an empty gun.
            return 1;
        }
        best_index
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn movement_cover_and_clusters_change_weapon_value() {
        let open = Encounter {
            speed: 0.,
            cover: false,
            clustered: false,
            sigma: 0.06,
        };
        let score = |i, c: &Encounter| {
            weapon_score(get_weapon(i), get_weapon(i).max_ammo, 420., 100., c, false)
        };
        let moving = Encounter {
            speed: 210.,
            ..open
        };
        let covered = Encounter {
            cover: true,
            ..open
        };
        let group = Encounter {
            clustered: true,
            ..open
        };
        assert!(score(6, &moving) < score(6, &open));
        assert!(score(4, &covered) < score(4, &open));
        assert!(score(3, &covered) > score(3, &open));
        assert!(score(6, &group) > score(6, &open));
        assert_eq!(
            weapon_score(get_weapon(4), 0., 420., 100., &open, false),
            0.
        );
    }
}
