#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WeaponKind {
    Melee,
    Projectile,
}

#[derive(Clone, Copy, Debug)]
pub struct WeaponDef {
    pub index: i32,
    pub name: &'static str,
    pub kind: WeaponKind,
    pub damage: f64,
    pub range: f64,
    pub cooldown_ms: f64,
    pub duration_ms: f64,
    pub knockback: f64,
    pub projectile_speed: f64,
    /// Maximum horizontal deviation from aim, in degrees.
    pub spread_deg: f64,
    pub max_ammo: f64,
    pub reload_ms: f64,
    pub preferred_range: f64,
    pub vehicle_only: bool,
}

pub const FIRE_MAGE: u8 = 4;
pub const FIREBALL: i32 = 9;
pub const MAGIC_MISSILE: i32 = 10;
pub const FIRE_BOLT: i32 = 11;
pub const MAX_MANA: f64 = 100.;
pub const MANA_PER_SECOND: f64 = 10.;

pub fn mana_cost(index: i32) -> Option<f64> {
    match index {
        FIREBALL => Some(35.),
        MAGIC_MISSILE => Some(24.),
        FIRE_BOLT => Some(6.),
        _ => None,
    }
}

pub const WEAPONS: [WeaponDef; 12] = [
    WeaponDef {
        index: 0,
        name: "野怪",
        kind: WeaponKind::Melee,
        damage: 12.0,
        range: 82.0,
        cooldown_ms: 420.0,
        duration_ms: 260.0,
        knockback: 450.0,
        projectile_speed: 0.0,
        spread_deg: 0.0,
        max_ammo: f64::INFINITY,
        reload_ms: 0.0,
        preferred_range: 55.0,
        vehicle_only: false,
    },
    WeaponDef {
        index: 1,
        name: "霰弹枪",
        kind: WeaponKind::Projectile,
        damage: 9.0,
        range: 390.0,
        cooldown_ms: 900.0,
        duration_ms: 180.0,
        knockback: 144.0,
        projectile_speed: 575.0,
        spread_deg: 13.0,
        max_ammo: 5.0,
        reload_ms: 2150.0,
        preferred_range: 115.0,
        vehicle_only: false,
    },
    WeaponDef {
        index: 2,
        name: "手枪",
        kind: WeaponKind::Projectile,
        damage: 18.0,
        range: 640.0,
        cooldown_ms: 360.0,
        duration_ms: 150.0,
        knockback: 495.0,
        projectile_speed: 525.0,
        spread_deg: 3.25,
        max_ammo: 12.0,
        reload_ms: 1250.0,
        preferred_range: 280.0,
        vehicle_only: false,
    },
    WeaponDef {
        index: 3,
        name: "机枪",
        kind: WeaponKind::Projectile,
        damage: 5.0,
        range: 620.0,
        cooldown_ms: 105.0,
        duration_ms: 60.0,
        knockback: 165.0,
        projectile_speed: 700.0,
        spread_deg: 6.0,
        max_ammo: 30.0,
        reload_ms: 1900.0,
        preferred_range: 300.0,
        vehicle_only: false,
    },
    WeaponDef {
        index: 4,
        name: "狙击枪",
        kind: WeaponKind::Projectile,
        damage: 72.0,
        range: 1100.0,
        cooldown_ms: 2350.0,
        duration_ms: 700.0,
        knockback: 1680.0,
        projectile_speed: 1300.0,
        spread_deg: 0.55,
        max_ammo: 3.0,
        reload_ms: 3600.0,
        preferred_range: 360.0,
        vehicle_only: false,
    },
    WeaponDef {
        index: 5,
        name: "武士刀",
        kind: WeaponKind::Melee,
        damage: 34.0,
        range: 130.0,
        cooldown_ms: 490.0,
        duration_ms: 300.0,
        knockback: 270.0,
        projectile_speed: 0.0,
        spread_deg: 0.0,
        max_ammo: f64::INFINITY,
        reload_ms: 0.0,
        preferred_range: 95.0,
        vehicle_only: false,
    },
    WeaponDef {
        index: 6,
        name: "榴弹炮",
        kind: WeaponKind::Projectile,
        damage: 82.0,
        range: 800.0,
        cooldown_ms: 1800.0,
        duration_ms: 300.0,
        knockback: 1080.0,
        projectile_speed: 1000.0,
        spread_deg: 0.0,
        max_ammo: 2.0,
        reload_ms: 3000.0,
        preferred_range: 380.0,
        vehicle_only: false,
    },
    WeaponDef {
        index: 7,
        name: "坦克炮",
        kind: WeaponKind::Projectile,
        damage: 80.0,
        range: 960.0,
        cooldown_ms: 2300.0,
        duration_ms: 420.0,
        knockback: 1620.0,
        projectile_speed: 900.0,
        spread_deg: 1.1,
        max_ammo: f64::INFINITY,
        reload_ms: 0.0,
        preferred_range: 400.0,
        vehicle_only: true,
    },
    WeaponDef {
        index: 8,
        name: "载具撞击",
        kind: WeaponKind::Projectile,
        damage: 26.0,
        range: 0.0,
        cooldown_ms: 750.0,
        duration_ms: 180.0,
        knockback: 1260.0,
        projectile_speed: 0.0,
        spread_deg: 0.0,
        max_ammo: f64::INFINITY,
        reload_ms: 0.0,
        preferred_range: 0.0,
        vehicle_only: true,
    },
    WeaponDef {
        index: 9,
        name: "火球术",
        kind: WeaponKind::Projectile,
        damage: 85.,
        range: 760.,
        cooldown_ms: 1500.,
        duration_ms: 180.,
        knockback: 960.,
        projectile_speed: 500.,
        spread_deg: 0.,
        max_ammo: MAX_MANA,
        reload_ms: 0.,
        preferred_range: 400.,
        vehicle_only: false,
    },
    WeaponDef {
        index: 10,
        name: "魔法飞弹",
        kind: WeaponKind::Projectile,
        damage: 15.,
        range: 700.,
        cooldown_ms: 1100.,
        duration_ms: 180.,
        knockback: 114.,
        projectile_speed: 650.,
        spread_deg: 0.,
        max_ammo: MAX_MANA,
        reload_ms: 0.,
        preferred_range: 400.,
        vehicle_only: false,
    },
    WeaponDef {
        index: 11,
        name: "火焰箭",
        kind: WeaponKind::Projectile,
        damage: 21.,
        range: 780.,
        cooldown_ms: 360.,
        duration_ms: 180.,
        knockback: 225.,
        projectile_speed: 790.,
        spread_deg: 0.,
        max_ammo: MAX_MANA,
        reload_ms: 0.,
        preferred_range: 400.,
        vehicle_only: false,
    },
];

pub const PLAYER_WEAPON_COUNT: usize = 6;
pub const VEHICLE_WEAPON_INDEX: i32 = 7;
pub const VEHICLE_RAM_WEAPON_INDEX: i32 = 8;
pub const WEAPON_COUNT: usize = WEAPONS.len();
pub const DEFAULT_WEAPON_INDEX: i32 = 2;

/// Horizontal travel from the muzzle to the impact point.
pub fn player_hit_damage(index: i32, damage: f64, travel: f64) -> f64 {
    if index == 4 && travel < 200. {
        46.
    } else {
        damage
    }
}

pub fn grenade_flight_ms(range: f64) -> f64 {
    let weapon = get_weapon(6);
    860. + range.clamp(50., weapon.range) * 1000. / weapon.projectile_speed
}

pub fn get_weapon(index: i32) -> WeaponDef {
    let normalized = index.clamp(0, WEAPON_COUNT as i32 - 1) as usize;
    WEAPONS[normalized]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn every_weapon_has_distinct_positive_knockback() {
        let mut seen = HashSet::new();
        for weapon in WEAPONS {
            assert!(
                weapon.knockback > 0.0,
                "weapon {} has no knockback",
                weapon.name
            );
            assert!(
                seen.insert(weapon.knockback.to_bits()),
                "weapon {} repeats a knockback value",
                weapon.name
            );
        }
        assert_eq!(PLAYER_WEAPON_COUNT, 6);
        assert!(WEAPONS[VEHICLE_WEAPON_INDEX as usize].vehicle_only);
    }
}
