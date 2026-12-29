use serde::Deserialize;
use std::sync::LazyLock;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WeaponKind {
    Melee,
    Projectile,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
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
    #[serde(default = "unlimited")]
    pub max_ammo: f64,
    pub reload_ms: f64,
    pub preferred_range: f64,
    pub placement_range: Option<f64>,
    pub mana_cost: Option<f64>,
    #[serde(default)]
    pub impulse: f64,
    #[serde(default)]
    pub charge_ms: f64,
    #[serde(default)]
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
pub const ARM_MS: f64 = 300.;
pub const MAX_MANA: f64 = 100.;
pub const MANA_PER_SECOND: f64 = 10.;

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

fn unlimited() -> f64 {
    f64::INFINITY
}

// The browser imports this same catalog. Missing capacity means unlimited
// ammo; spells draw on the caster's common pool instead of a magazine.
pub static WEAPONS: LazyLock<Vec<WeaponDef>> = LazyLock::new(|| {
    let mut weapons: Vec<WeaponDef> =
        serde_json::from_str(include_str!("../../../shared/sim/weaponCatalog.json"))
            .expect("invalid weapon catalog");
    for (i, w) in weapons.iter_mut().enumerate() {
        assert_eq!(i, w.index as usize);
        if w.mana_cost.is_some() {
            w.max_ammo = MAX_MANA;
        }
    }
    weapons
});

pub const PLAYER_WEAPON_COUNT: usize = 6;
pub const VEHICLE_WEAPON_INDEX: i32 = 7;
pub const VEHICLE_RAM_WEAPON_INDEX: i32 = 8;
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

// Offline trials install immutable candidate damages on their own worker
// threads. Production always uses the bundled, shared catalog.
#[cfg(test)]
thread_local! {
    pub(crate) static TRIAL_DAMAGE: std::cell::OnceCell<Vec<f64>> = const { std::cell::OnceCell::new() };
}

pub fn get_weapon(index: i32) -> WeaponDef {
    let normalized = index.clamp(0, WEAPONS.len() as i32 - 1) as usize;
    let weapon = WEAPONS[normalized];
    #[cfg(test)]
    let weapon = TRIAL_DAMAGE.with(|trial| match trial.get() {
        Some(values) => WeaponDef {
            damage: values[normalized],
            ..weapon
        },
        None => weapon,
    });
    weapon
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn every_weapon_has_distinct_positive_knockback() {
        let mut seen = HashSet::new();
        for weapon in WEAPONS.iter() {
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
