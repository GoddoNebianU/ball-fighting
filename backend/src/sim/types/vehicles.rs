use super::{Point, SimBullet, SimPack};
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

impl VehicleKind {
    pub fn seats(self) -> usize {
        match self {
            Self::Buggy | Self::Heli => 2,
            Self::Tank | Self::Horse => 1,
        }
    }

    pub fn body_radius(self) -> f64 {
        match self {
            Self::Buggy => 28.0,
            Self::Tank => 38.0,
            Self::Horse => 26.0,
            Self::Heli => 32.0,
        }
    }

    pub fn max_forward_speed(self) -> f64 {
        match self {
            Self::Buggy => 490.0,
            Self::Tank => 285.0,
            Self::Horse => 450.0,
            Self::Heli => 540.0,
        }
    }

    pub fn max_reverse_speed(self) -> f64 {
        match self {
            Self::Buggy => 190.0,
            Self::Tank => 150.0,
            Self::Horse => 220.0,
            Self::Heli => 240.0,
        }
    }

    pub fn forward_accel(self) -> f64 {
        match self {
            Self::Buggy => 680.0,
            Self::Tank => 300.0,
            Self::Horse => 920.0,
            Self::Heli => 820.0,
        }
    }

    pub fn reverse_accel(self) -> f64 {
        match self {
            Self::Buggy => 460.0,
            Self::Tank => 220.0,
            Self::Horse => 620.0,
            Self::Heli => 640.0,
        }
    }

    pub fn brake_decel(self) -> f64 {
        match self {
            Self::Buggy => 980.0,
            Self::Tank => 480.0,
            Self::Horse => 1150.0,
            Self::Heli => 900.0,
        }
    }

    pub fn coast_decel(self) -> f64 {
        match self {
            Self::Buggy => 240.0,
            Self::Tank => 110.0,
            Self::Horse => 320.0,
            Self::Heli => 180.0,
        }
    }

    pub fn max_turn_rate(self) -> f64 {
        match self {
            Self::Buggy => 3.0,
            Self::Tank => 1.15,
            Self::Horse => 3.6,
            Self::Heli => 2.6,
        }
    }

    pub fn turn_accel(self) -> f64 {
        match self {
            Self::Buggy => 16.0,
            Self::Tank => 2.6,
            Self::Horse => 22.0,
            Self::Heli => 11.0,
        }
    }

    pub fn min_turn_speed(self) -> f64 {
        match self {
            Self::Buggy => 100.0,
            Self::Tank => 140.0,
            Self::Horse => 80.0,
            Self::Heli => 0.0,
        }
    }

    pub fn min_steer_factor(self) -> f64 {
        match self {
            Self::Buggy => 0.35,
            Self::Tank => 0.45,
            Self::Horse => 0.55,
            Self::Heli => 1.0,
        }
    }

    pub fn ram_min_speed(self) -> f64 {
        match self {
            Self::Buggy => 110.0,
            Self::Tank => 80.0,
            Self::Horse => 130.0,
            Self::Heli => 100.0,
        }
    }

    pub fn damage_taken_multiplier(self) -> f64 {
        match self {
            Self::Buggy => 1.0,
            Self::Tank => 0.55,
            Self::Horse => 1.15,
            Self::Heli => 1.1,
        }
    }

    pub fn knockback_multiplier(self) -> f64 {
        match self {
            Self::Buggy => 1.0,
            Self::Tank => 0.25,
            Self::Horse => 1.1,
            Self::Heli => 0.9,
        }
    }

    pub fn flying(self) -> bool {
        self == Self::Heli
    }

    pub fn flight_seconds(self) -> f64 {
        match self {
            Self::Heli => 12.0,
            _ => 0.0,
        }
    }

    pub fn refuel_seconds(self) -> f64 {
        match self {
            Self::Heli => 4.0,
            _ => 0.0,
        }
    }

    /// Structural durability; reaching zero explodes and removes the vehicle.
    pub fn max_health(self) -> f64 {
        match self {
            Self::Buggy => 245.0,
            Self::Tank => 520.0,
            Self::Horse => 175.0,
            Self::Heli => 215.0,
        }
    }

    /// Collision radius used when a moving vehicle runs into a player.
    pub fn ram_radius(self) -> f64 {
        match self {
            Self::Buggy => 42.0,
            Self::Tank => 54.0,
            Self::Horse => 34.0,
            Self::Heli => 46.0,
        }
    }

    pub fn ram_damage(self) -> f64 {
        match self {
            Self::Buggy => 40.0,
            Self::Tank => 58.0,
            Self::Horse => 36.0,
            Self::Heli => 32.0,
        }
    }

    pub fn ram_knockback(self) -> f64 {
        match self {
            Self::Buggy => 2400.0,
            Self::Tank => 3000.0,
            Self::Horse => 2200.0,
            Self::Heli => 1800.0,
        }
    }

    pub fn ram_cooldown_ms(self) -> f64 {
        match self {
            Self::Buggy => 700.0,
            Self::Tank => 1000.0,
            Self::Horse => 600.0,
            Self::Heli => 750.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VehicleSeat {
    Driver,
    Passenger,
}

/// Binary IDs match shared/sim/fleet.ts. JSON join snapshots use shop IDs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[repr(u8)]
#[expect(dead_code, reason = "Retired rigs reserve their original snapshot IDs")]
pub enum Rig {
    #[default]
    #[serde(rename = "rigStock")]
    Stock,
    #[serde(rename = "rigPlow")]
    Plow,
    #[serde(rename = "rigRoller")]
    Roller,
    #[serde(rename = "rigFork")]
    Fork,
    #[serde(rename = "rigTow")]
    Tow,
    #[serde(rename = "rigBrush")]
    Brush,
    #[serde(rename = "rigHammer")]
    Hammer,
    #[serde(rename = "rigHopper")]
    Hopper,
    #[serde(rename = "rigDrifter")]
    Drifter,
    #[serde(rename = "rigJet")]
    Jet,
    #[serde(rename = "rigRescue")]
    Rescue,
    #[serde(rename = "rigCable")]
    Cable,
    #[serde(rename = "rigHover")]
    Hover,
    #[serde(rename = "rigMortar")]
    Mortar,
    #[serde(rename = "rigBroadside")]
    Broadside,
    #[serde(rename = "rigRail")]
    Rail,
    #[serde(rename = "rigFlame")]
    Flame,
    #[serde(rename = "rigArc")]
    Arc,
    #[serde(rename = "rigSaw")]
    Saw,
    #[serde(rename = "rigShield")]
    Shield,
    #[serde(rename = "rigNet")]
    Net,
    #[serde(rename = "rigWater")]
    Water,
    #[serde(rename = "rigMagnet")]
    Magnet,
    #[serde(rename = "rigBarrier")]
    Barrier,
    #[serde(rename = "rigHive")]
    Hive,
    #[serde(rename = "rigMedic")]
    Medic,
    #[serde(rename = "rigWeld")]
    Weld,
    #[serde(rename = "rigSupply")]
    Supply,
    #[serde(rename = "rigLure")]
    Lure,
    #[serde(rename = "rigRadar")]
    Radar,
    #[serde(rename = "rigSalvage")]
    Salvage,
}
impl Rig {
    pub fn offer(item: &str) -> Option<(Self, u32)> {
        Some(match item {
            "rigHammer" => (Self::Hammer, 35),
            "rigMortar" => (Self::Mortar, 35),
            "rigRail" => (Self::Rail, 40),
            "rigFlame" => (Self::Flame, 30),
            "rigSaw" => (Self::Saw, 25),
            "rigShield" => (Self::Shield, 35),
            _ => return None,
        })
    }
    pub fn dual(self) -> bool {
        matches!(
            self,
            Self::Stock
                | Self::Tow
                | Self::Rescue
                | Self::Cable
                | Self::Hover
                | Self::Broadside
                | Self::Shield
                | Self::Medic
        )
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
    pub distance: f64,
    pub link: String,
    pub grenade: Option<SimBullet>,
    // Interpolated by the server, including the last tick on the far bank.
    pub transit: Option<(Point, Point, f64)>,
}
impl Equipment {
    pub fn speed_limit(&self, now: f64) -> u16 {
        use Rig::*;
        if self.transit.is_some() {
            return 0;
        }
        match self.rig {
            Hammer | Radar | Medic if self.active > now => 0,
            Plow | Shield if self.active > now => 145,
            Fork if self.cargo > 0 => 165,
            Roller | Hammer | Plow | Mortar | Shield | Rescue => 260,
            Tow | Fork | Barrier | Water | Weld | Flame | Broadside | Hive | Rail => 340,
            Salvage => 440 - self.cargo.min(50) * 6,
            Stock | Hopper | Drifter | Jet => u16::MAX,
            _ => 400,
        }
    }
}
#[derive(Clone, Debug)]
pub struct Vehicle {
    pub equipment: Equipment,
    pub kits: Vec<SimPack>,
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
