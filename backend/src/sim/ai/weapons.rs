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

fn weapon_spread(weapon: WeaponDef) -> f64 {
    match weapon.index {
        3 => 1.35,
        4 => 0.45,
        _ => 1.0,
    }
}

fn weapon_hit_probability(weapon: WeaponDef, distance: f64, sigma: f64) -> f64 {
    if weapon.kind == WeaponKind::Melee {
        return 1.0;
    }
    let hit_radius = (ARENA.player_radius + ARENA.bullet_radius).max(1.0);
    let lateral = distance * (sigma * weapon_spread(weapon)).max(0.004);
    (-0.5 * (lateral / hit_radius).powi(2))
        .exp()
        .clamp(0.02, 1.0)
}

/// Rough expected value of a weapon at a given distance: probability of
/// landing the shots needed to kill, divided by the time that takes.
fn weapon_score(
    weapon: WeaponDef,
    ammo: f64,
    distance: f64,
    target_hp: f64,
    sigma: f64,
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
        weapon.damage
    };
    let shots = (target_hp / expected_damage).ceil().max(1.0);
    let reloads = if finite {
        ((shots - 1.0) / weapon.max_ammo).floor().max(0.0)
    } else {
        0.0
    };
    let time_to_kill = ((shots - 1.0) * weapon.cooldown_ms / 1000.0
        + reloads * weapon.reload_ms / 1000.0)
        .max(0.2);
    let hit = weapon_hit_probability(weapon, distance, sigma);
    // Cap exposure to three shots so a 67-round machine-gun burst does not
    // dominate the score through exponent underflow.
    let kill_chance = hit.powf(shots.min(3.0));
    let mut score = kill_chance / time_to_kill;
    if weapon.kind == WeaponKind::Melee {
        score *= 1.8;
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
        &self,
        index: usize,
        target: &TargetInfo,
        profile: &AiProfile,
        now: f64,
    ) -> i32 {
        let player = &self.players[index];

        let mut best_index = player.weapon_index;
        let mut best_score = f64::NEG_INFINITY;
        for (weapon_index, weapon) in WEAPONS.iter().enumerate() {
            if weapon_index == 0 || weapon.vehicle_only {
                continue;
            }
            let ammo = player.ammo.get(weapon_index).copied().unwrap_or(0.0);
            let mut score = weapon_score(
                *weapon,
                ammo,
                target.distance,
                target.health.max(1.0),
                profile.aim_sigma,
                player.weapon_index == weapon_index as i32 && player.reload_end_at > now,
            );
            if player.weapon_index == weapon_index as i32 {
                score *= 1.12;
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
