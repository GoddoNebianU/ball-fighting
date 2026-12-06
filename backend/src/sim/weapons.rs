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
    pub max_ammo: f64,
    pub reload_ms: f64,
    pub preferred_range: f64,
}

pub const WEAPONS: [WeaponDef; 5] = [
    WeaponDef {
        index: 0,
        name: "轻拳",
        kind: WeaponKind::Melee,
        damage: 15.0,
        range: 78.0,
        cooldown_ms: 700.0,
        duration_ms: 300.0,
        knockback: 190.0,
        projectile_speed: 0.0,
        max_ammo: f64::INFINITY,
        reload_ms: 0.0,
        preferred_range: 55.0,
    },
    WeaponDef {
        index: 1,
        name: "重拳",
        kind: WeaponKind::Melee,
        damage: 28.0,
        range: 90.0,
        cooldown_ms: 1600.0,
        duration_ms: 500.0,
        knockback: 340.0,
        projectile_speed: 0.0,
        max_ammo: f64::INFINITY,
        reload_ms: 0.0,
        preferred_range: 65.0,
    },
    WeaponDef {
        index: 2,
        name: "手枪",
        kind: WeaponKind::Projectile,
        damage: 15.0,
        range: 620.0,
        cooldown_ms: 520.0,
        duration_ms: 150.0,
        knockback: 70.0,
        projectile_speed: 900.0,
        max_ammo: f64::INFINITY,
        reload_ms: 0.0,
        preferred_range: 280.0,
    },
    WeaponDef {
        index: 3,
        name: "机枪",
        kind: WeaponKind::Projectile,
        damage: 3.0,
        range: 640.0,
        cooldown_ms: 95.0,
        duration_ms: 60.0,
        knockback: 24.0,
        projectile_speed: 1100.0,
        max_ammo: 30.0,
        reload_ms: 2000.0,
        preferred_range: 330.0,
    },
    WeaponDef {
        index: 4,
        name: "狙击枪",
        kind: WeaponKind::Projectile,
        damage: 50.0,
        range: 1100.0,
        cooldown_ms: 4200.0,
        duration_ms: 800.0,
        knockback: 320.0,
        projectile_speed: 2000.0,
        max_ammo: 3.0,
        reload_ms: 0.0,
        preferred_range: 620.0,
    },
];

pub const WEAPON_COUNT: usize = WEAPONS.len();
pub const DEFAULT_WEAPON_INDEX: i32 = 2;

pub fn get_weapon(index: i32) -> WeaponDef {
    let normalized = index.clamp(0, WEAPON_COUNT as i32 - 1) as usize;
    WEAPONS[normalized]
}
