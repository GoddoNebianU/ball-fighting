use super::Point;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VehicleKind {
    #[default]
    Buggy,
    Tank,
    Horse,
    Heli,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Chassis {
    pub damage_taken: f64,
    pub knockback: f64,
    pub seats: u32,
    pub flying: bool,
    pub flight_seconds: f64,
    pub refuel_seconds: f64,
    pub body_radius: f64,
    pub max_forward_speed: f64,
    pub max_reverse_speed: f64,
    pub forward_accel: f64,
    pub reverse_accel: f64,
    pub brake_decel: f64,
    pub coast_decel: f64,
    pub max_turn_rate: f64,
    pub turn_accel: f64,
    pub min_turn_speed: f64,
    pub min_steer_factor: f64,
    pub ram_min_speed: f64,
    pub ram_knockback: f64,
    pub axle_offset: f64,
    pub max_health: f64,
    pub price: u32,
    pub ram_damage: f64,
    pub ram_cooldown_ms: f64,
}

impl VehicleKind {
    pub fn spec(self) -> &'static Chassis {
        #[derive(Deserialize)]
        struct Catalog {
            buggy: Chassis,
            tank: Chassis,
            horse: Chassis,
            heli: Chassis,
        }
        static CATALOG: std::sync::LazyLock<Catalog> = std::sync::LazyLock::new(|| {
            serde_json::from_str(include_str!("../../../../shared/sim/vehicleCatalog.json"))
                .expect("vehicle catalog")
        });
        match self {
            Self::Buggy => &CATALOG.buggy,
            Self::Tank => &CATALOG.tank,
            Self::Horse => &CATALOG.horse,
            Self::Heli => &CATALOG.heli,
        }
    }

    // Three overlapping discs follow the hull. Barrels, rotors and tails are cosmetic.
    pub fn hull(self, x: f64, y: f64, heading: f64) -> [(f64, f64); 3] {
        let d = self.spec().axle_offset;
        let (s, c) = heading.sin_cos();
        [(x, y), (x + d * c, y + d * s), (x - d * c, y - d * s)]
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VehicleSeat {
    Driver,
    Passenger,
}

/// Binary IDs match shared/sim/fleet.ts. JSON join snapshots use shop IDs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[repr(u8)]
pub enum Rig {
    #[default]
    #[serde(rename = "rigStock")]
    Stock,
    #[serde(rename = "rigHammer")]
    Hammer,
    #[serde(rename = "rigMortar")]
    Mortar,
    #[serde(rename = "rigRail")]
    Rail,
    #[serde(rename = "rigFlame")]
    Flame,
    #[serde(rename = "rigSaw")]
    Saw,
    #[serde(rename = "rigShield")]
    Shield,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RigSpec {
    pub price: u32,
    pub seats: u32,
    pub speed_limit: u16,
    pub armor: f64,
    pub reach: f64,
    pub active_ms: f64,
    pub cooldown_ms: f64,
}

impl Rig {
    pub fn spec(self) -> Option<&'static RigSpec> {
        use std::{collections::HashMap, sync::LazyLock};
        static RIGS: LazyLock<HashMap<Rig, RigSpec>> = LazyLock::new(|| {
            serde_json::from_str(include_str!("../../../../shared/sim/rigCatalog.json"))
                .expect("rig catalog")
        });
        RIGS.get(&self)
    }
    pub fn offer(item: &str) -> Option<(Self, u32)> {
        let rig = Self::deserialize(
            serde::de::value::StrDeserializer::<serde::de::value::Error>::new(item),
        )
        .ok()?;
        Some((rig, rig.spec()?.price))
    }
    pub fn dual(self) -> bool {
        self.spec().is_none_or(|s| s.seats > 1)
    }
}

#[derive(Clone, Debug, Default)]
pub struct Equipment {
    pub rig: Rig,
    pub ready: f64,
    pub active: f64,
    pub next: f64,
    pub target: Point,
    pub origin: Point,
    pub cargo: u16,
    pub direction: f64,
}
impl Equipment {
    pub fn speed_limit(&self, now: f64) -> u16 {
        use Rig::*;
        match self.rig {
            Hammer if self.active > now => 0,
            Shield if self.active > now => 145,
            _ => self.rig.spec().map_or(u16::MAX, |s| s.speed_limit),
        }
    }
}
#[derive(Clone, Debug)]
pub struct Vehicle {
    pub equipment: Equipment,
    pub depot: Option<usize>,
    pub idle_since: f64,
    pub service_since: f64,
    pub last_stall_at: f64,
    pub id: String,
    pub kind: VehicleKind,
    pub x: f64,
    pub y: f64,
    pub aim: f64,
    pub speed: f64,
    pub turn_rate: f64,
    pub fuel: f64,
    pub health: f64,
    pub max_health: f64,
    pub driver_id: Option<String>,
    pub passenger_id: Option<String>,
    pub ram_ready_at: f64,
}
