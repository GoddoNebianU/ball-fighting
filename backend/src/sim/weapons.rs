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

pub const RANGER: u8 = 6;
pub const BERSERKER: u8 = 7;
pub const WARDEN: u8 = 8;
pub const DRUID: u8 = 9;
pub const TEMPEST: u8 = 10;
pub const LONG_BOW: i32 = 15;
pub const FAN_BOW: i32 = 16;
pub const VAULT_BOW: i32 = 17;
pub const HEW: i32 = 18;
pub const HURL_AXE: i32 = 19;
pub const BLOOD_RITE: i32 = 20;
pub const MAUL: i32 = 21;
pub const SEAL: i32 = 22;
pub const OATH: i32 = 23;
pub const THORN: i32 = 24;
pub const VINE: i32 = 25;
pub const BLOOM: i32 = 26;
pub const SPARK: i32 = 27;
pub const STORM_LINE: i32 = 28;
pub const FIRE_WALL: i32 = 30;
pub const BURNOUT: i32 = 31;
pub const BLINK: i32 = 32;
pub const RECALL: i32 = 33;
pub const DRAW: i32 = 34;
pub const SNARE: i32 = 35;
pub const EXECUTE: i32 = 36;
pub const BREACH: i32 = 37;
pub const PIN: i32 = 38;
pub const AEGIS: i32 = 39;
pub const COMMAND: i32 = 40;
pub const DRAIN: i32 = 41;
pub const CHAIN: i32 = 42;
pub const WINGMEN: i32 = 44;
pub const METEOR: i32 = 45;
pub const DISCHARGE: i32 = 43;
pub const STORM_RING: i32 = 29;
pub const NINJA: u8 = 5;
pub const FIRE_MAGE: u8 = 4;
pub const FIREBALL: i32 = 9;
pub const MAGIC_MISSILE: i32 = 10;
pub const FIRE_BOLT: i32 = 11;
pub const MAX_MANA: f64 = 100.;
pub const MANA_PER_SECOND: f64 = 10.;

pub fn mana_cost(index: i32) -> Option<f64> {
    match index {
        METEOR => Some(55.),
        FIREBALL => Some(35.),
        MAGIC_MISSILE => Some(24.),
        FIRE_BOLT => Some(6.),
        OATH => Some(65.),
        BLOOM => Some(70.),
        STORM_LINE => Some(32.),
        STORM_RING => Some(60.),
        FIRE_WALL => Some(40.),
        BURNOUT => Some(15.),
        AEGIS => Some(20.),
        CHAIN => Some(30.),
        _ => None,
    }
}

pub const SHURIKEN: i32 = 12;
pub const SHADOW_THRUST: i32 = 13;
pub const WHIRLWIND: i32 = 14;

pub const CLASSES: [u8; 8] = [
    0, FIRE_MAGE, NINJA, RANGER, BERSERKER, WARDEN, DRUID, TEMPEST,
];

pub fn skills(skin: u8) -> &'static [i32] {
    match skin {
        FIRE_MAGE => &[
            FIREBALL,
            MAGIC_MISSILE,
            FIRE_BOLT,
            FIRE_WALL,
            BURNOUT,
            METEOR,
        ],
        NINJA => &[SHURIKEN, SHADOW_THRUST, WHIRLWIND, BLINK, RECALL],
        RANGER => &[LONG_BOW, FAN_BOW, VAULT_BOW, DRAW, SNARE],
        BERSERKER => &[HEW, HURL_AXE, BLOOD_RITE, EXECUTE, BREACH],
        WARDEN => &[MAUL, SEAL, OATH, PIN, AEGIS],
        DRUID => &[THORN, VINE, BLOOM, COMMAND, DRAIN],
        TEMPEST => &[SPARK, STORM_LINE, STORM_RING, CHAIN, DISCHARGE],
        _ => &[1, 2, 3, 4, 5, 6, WINGMEN],
    }
}

pub fn starting_weapon(skin: u8) -> i32 {
    if skin == 0 {
        DEFAULT_WEAPON_INDEX
    } else {
        skills(skin)[0]
    }
}

const fn technique(
    index: i32,
    name: &'static str,
    damage: f64,
    range: f64,
    cooldown_ms: f64,
    knockback: f64,
) -> WeaponDef {
    WeaponDef {
        index,
        name,
        kind: WeaponKind::Melee,
        damage,
        range,
        cooldown_ms,
        duration_ms: 230.,
        knockback,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: range * 0.6,
        vehicle_only: false,
    }
}
pub const WEAPONS: [WeaponDef; 46] = [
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
        name: "余烬箭",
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
    WeaponDef {
        index: SHURIKEN,
        name: "手里剑",
        kind: WeaponKind::Projectile,
        damage: 16.,
        range: 560.,
        cooldown_ms: 470.,
        duration_ms: 165.,
        knockback: 105.,
        projectile_speed: 870.,
        spread_deg: 12.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 310.,
        vehicle_only: false,
    },
    WeaponDef {
        index: SHADOW_THRUST,
        name: "影刺",
        kind: WeaponKind::Melee,
        damage: 58.,
        range: 175.,
        cooldown_ms: 700.,
        duration_ms: 235.,
        knockback: 325.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 88.,
        vehicle_only: false,
    },
    WeaponDef {
        index: WHIRLWIND,
        name: "回旋刃",
        kind: WeaponKind::Melee,
        damage: 44.,
        range: 122.,
        cooldown_ms: 1050.,
        duration_ms: 380.,
        knockback: 1340.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 88.,
        vehicle_only: false,
    },
    WeaponDef {
        index: LONG_BOW,
        name: "长弓",
        kind: WeaponKind::Projectile,
        damage: 35.,
        range: 1080.,
        cooldown_ms: 630.,
        duration_ms: 185.,
        knockback: 351.,
        projectile_speed: 1020.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 540.,
        vehicle_only: false,
    },
    WeaponDef {
        index: FAN_BOW,
        name: "裂羽箭",
        kind: WeaponKind::Projectile,
        damage: 14.,
        range: 465.,
        cooldown_ms: 860.,
        duration_ms: 200.,
        knockback: 109.,
        projectile_speed: 820.,
        spread_deg: 21.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 232.,
        vehicle_only: false,
    },
    WeaponDef {
        index: VAULT_BOW,
        name: "退步箭",
        kind: WeaponKind::Projectile,
        damage: 28.,
        range: 680.,
        cooldown_ms: 1120.,
        duration_ms: 240.,
        knockback: 422.,
        projectile_speed: 900.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 340.,
        vehicle_only: false,
    },
    WeaponDef {
        index: HEW,
        name: "重斧",
        kind: WeaponKind::Melee,
        damage: 41.,
        range: 141.,
        cooldown_ms: 550.,
        duration_ms: 265.,
        knockback: 364.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 70.,
        vehicle_only: false,
    },
    WeaponDef {
        index: HURL_AXE,
        name: "钩索斧",
        kind: WeaponKind::Projectile,
        damage: 31.,
        range: 565.,
        cooldown_ms: 650.,
        duration_ms: 195.,
        knockback: 434.,
        projectile_speed: 740.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 282.,
        vehicle_only: false,
    },
    WeaponDef {
        index: BLOOD_RITE,
        name: "血祭",
        kind: WeaponKind::Melee,
        damage: 57.,
        range: 168.,
        cooldown_ms: 1100.,
        duration_ms: 385.,
        knockback: 756.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 84.,
        vehicle_only: false,
    },
    WeaponDef {
        index: MAUL,
        name: "战锤",
        kind: WeaponKind::Melee,
        damage: 34.,
        range: 135.,
        cooldown_ms: 595.,
        duration_ms: 240.,
        knockback: 618.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 67.,
        vehicle_only: false,
    },
    WeaponDef {
        index: SEAL,
        name: "赎罪圣印",
        kind: WeaponKind::Melee,
        damage: 12.,
        range: 640.,
        cooldown_ms: 390.,
        duration_ms: 220.,
        knockback: 703.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 320.,
        vehicle_only: false,
    },
    WeaponDef {
        index: OATH,
        name: "守护誓言",
        kind: WeaponKind::Melee,
        damage: 24.,
        range: 270.,
        cooldown_ms: 580.,
        duration_ms: 350.,
        knockback: 111.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 135.,
        vehicle_only: false,
    },
    WeaponDef {
        index: THORN,
        name: "簇生刺",
        kind: WeaponKind::Projectile,
        damage: 18.,
        range: 670.,
        cooldown_ms: 310.,
        duration_ms: 150.,
        knockback: 126.,
        projectile_speed: 835.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 335.,
        vehicle_only: false,
    },
    WeaponDef {
        index: VINE,
        name: "藤鞭",
        kind: WeaponKind::Melee,
        damage: 32.,
        range: 248.,
        cooldown_ms: 740.,
        duration_ms: 230.,
        knockback: 940.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 124.,
        vehicle_only: false,
    },
    WeaponDef {
        index: BLOOM,
        name: "花开",
        kind: WeaponKind::Melee,
        damage: 0.,
        range: 300.,
        cooldown_ms: 600.,
        duration_ms: 400.,
        knockback: 112.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 150.,
        vehicle_only: false,
    },
    WeaponDef {
        index: SPARK,
        name: "折电",
        kind: WeaponKind::Projectile,
        damage: 22.,
        range: 665.,
        cooldown_ms: 410.,
        duration_ms: 170.,
        knockback: 252.,
        projectile_speed: 920.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 332.,
        vehicle_only: false,
    },
    WeaponDef {
        index: STORM_LINE,
        name: "雷径",
        kind: WeaponKind::Melee,
        damage: 66.,
        range: 540.,
        cooldown_ms: 900.,
        duration_ms: 250.,
        knockback: 541.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 270.,
        vehicle_only: false,
    },
    WeaponDef {
        index: STORM_RING,
        name: "凝霜雷场",
        kind: WeaponKind::Melee,
        damage: 82.,
        range: 182.,
        cooldown_ms: 920.,
        duration_ms: 390.,
        knockback: 826.,
        projectile_speed: 0.,
        spread_deg: 0.,
        max_ammo: f64::INFINITY,
        reload_ms: 0.,
        preferred_range: 91.,
        vehicle_only: false,
    },
    technique(FIRE_WALL, "火墙", 6.0, 420.0, 1050.0, 85.0),
    technique(BURNOUT, "焚心", 22.0, 580.0, 1350.0, 383.5),
    technique(BLINK, "越影斩", 48.0, 240.0, 1150.0, 386.5),
    technique(RECALL, "回镖", 29.0, 700.0, 520.0, 389.5),
    technique(DRAW, "贯日", 22.0, 950.0, 720.0, 392.5),
    technique(SNARE, "绊索雷", 71.0, 235.0, 1400.0, 395.5),
    technique(EXECUTE, "斩决", 26.0, 128.0, 1250.0, 398.5),
    technique(BREACH, "破阵", 32.0, 160.0, 1070.0, 401.5),
    technique(PIN, "戒律重击", 26.0, 148.0, 920.0, 1425.0),
    technique(AEGIS, "截击", 20.0, 195.0, 1120.0, 793.0),
    technique(COMMAND, "树灵践踏", 50.0, 176.0, 860.0, 842.0),
    technique(DRAIN, "寄生", 23.0, 340.0, 750.0, 413.5),
    technique(CHAIN, "连锁闪电", 38.0, 390.0, 970.0, 416.5),
    technique(DISCHARGE, "引雷", 19.0, 325.0, 320.0, 419.5),
    WeaponDef {
        kind: WeaponKind::Projectile,
        projectile_speed: 860.,
        ..technique(WINGMEN, "双僚机", 14., 725., 515., 205.5)
    },
    technique(METEOR, "天坠陨火", 112., 540., 480., 1201.5),
];

pub const PLAYER_WEAPON_COUNT: usize = 6;
pub const VEHICLE_WEAPON_INDEX: i32 = 7;
pub const VEHICLE_RAM_WEAPON_INDEX: i32 = 8;
pub const WEAPON_COUNT: usize = WEAPONS.len();
pub const DEFAULT_WEAPON_INDEX: i32 = 2;

/// Horizontal travel from the muzzle to the impact point.
pub fn ranged_damage(index: i32, damage: f64, travel: f64) -> f64 {
    if index == LONG_BOW && travel >= 350. {
        damage * 1.6
    } else {
        damage
    }
}

pub fn player_hit_damage(index: i32, damage: f64, travel: f64) -> f64 {
    if index == 4 && travel < 200. {
        46. * (damage / get_weapon(4).damage)
    } else {
        ranged_damage(index, damage, travel)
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
