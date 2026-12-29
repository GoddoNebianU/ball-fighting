use super::Flight;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MonsterKind {
    #[default]
    StarSpawn,
    DeepOne,
    Zombie,
    Shoggoth,
    Nightgaunt,
    ElderThing,
    Grove,
}

impl MonsterKind {
    pub fn ranged(self) -> bool {
        matches!(self, Self::StarSpawn | Self::ElderThing)
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::StarSpawn => "星之精",
            Self::DeepOne => "深潜者",
            Self::Zombie => "丧尸",
            Self::Shoggoth => "修格斯",
            Self::Nightgaunt => "夜魇",
            Self::ElderThing => "古老者",
            Self::Grove => "树灵",
        }
    }

    pub fn radius(self) -> f64 {
        match self {
            Self::Shoggoth => 86.0,
            Self::ElderThing => 31.0,
            _ => 25.0,
        }
    }

    pub fn max_health(self) -> f64 {
        match self {
            Self::StarSpawn => 60.0,
            Self::DeepOne | Self::Zombie => 48.0,
            Self::Shoggoth => 540.0,
            Self::Nightgaunt => 36.0,
            Self::ElderThing => 95.0,
            Self::Grove => 120.,
        }
    }

    pub fn speed(self) -> f64 {
        match self {
            Self::StarSpawn => 105.0,
            Self::DeepOne | Self::Zombie => 175.0,
            Self::Shoggoth => 76.0,
            Self::Nightgaunt => 215.0,
            Self::ElderThing => 78.0,
            Self::Grove => 255.,
        }
    }

    pub fn damage(self) -> f64 {
        match self {
            Self::StarSpawn => 12.0,
            Self::DeepOne | Self::Zombie => 14.0,
            Self::Shoggoth => 64.0,
            Self::Nightgaunt => 11.0,
            Self::ElderThing => 16.0,
            Self::Grove => 15.,
        }
    }

    pub fn attack_range(self) -> f64 {
        match self {
            Self::StarSpawn => 380.0,
            Self::DeepOne | Self::Zombie => 62.0,
            Self::Shoggoth => 310.0,
            Self::Nightgaunt => 58.0,
            Self::ElderThing => 360.0,
            Self::Grove => 76.,
        }
    }

    pub fn attack_cooldown(self) -> f64 {
        match self {
            Self::StarSpawn => 1700.0,
            Self::DeepOne | Self::Zombie => 850.0,
            Self::Shoggoth => 2400.0,
            Self::Nightgaunt => 700.0,
            Self::ElderThing => 2300.0,
            Self::Grove => 790.,
        }
    }

    pub fn respawn_ms(self) -> f64 {
        match self {
            Self::StarSpawn => 18000.0,
            Self::DeepOne | Self::Zombie => 16000.0,
            Self::Shoggoth => 45000.0,
            Self::Nightgaunt => 15000.0,
            Self::ElderThing => 20000.0,
            Self::Grove => 0.,
        }
    }

    pub fn projectile_speed(self) -> f64 {
        match self {
            Self::ElderThing => 360.0,
            _ => 410.0,
        }
    }

    pub fn coin_drops(self) -> usize {
        match self {
            Self::StarSpawn => 2,
            Self::DeepOne | Self::Zombie => 1,
            Self::Shoggoth => 6,
            Self::Nightgaunt => 1,
            Self::ElderThing => 3,
            Self::Grove => 0,
        }
    }

    /// Heavier creatures take less launch velocity from a vehicle ram.
    pub fn ram_knockback_multiplier(self) -> f64 {
        match self {
            Self::StarSpawn => 1.0,
            Self::DeepOne | Self::Zombie => 1.05,
            Self::Shoggoth => 0.15,
            Self::Nightgaunt => 1.2,
            Self::ElderThing => 0.7,
            Self::Grove => 0.85,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TreeKind {
    #[default]
    EyeTree,
    TentacleTree,
}

impl TreeKind {
    pub fn max_health(self) -> f64 {
        match self {
            Self::EyeTree => 70.0,
            Self::TentacleTree => 95.0,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Obstacle {
    pub kind: &'static str,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct House {
    pub style: &'static str,
    /// NW, NE, SW, SE load-bearing sections. Zero means collapsed.
    pub integrity: [u8; 4],
    pub roof_height: f64,
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameMap {
    pub decks: Vec<[i32; 4]>,
    pub state: BattlefieldState,
    pub roads: Vec<[f64; 4]>,
    pub season: String,
    pub width: f64,
    pub height: f64,
    pub obstacles: Vec<Obstacle>,
    pub houses: Vec<House>,
}

/// AI difficulty tier. Chosen when the room is created and applied to every
/// bot that fills a seat.

#[derive(Clone, Debug)]
pub struct Tree {
    pub id: String,
    pub kind: TreeKind,
    pub x: f64,
    pub y: f64,
    pub health: f64,
    pub max_health: f64,
    pub respawn_at: f64,
}

#[derive(Clone, Copy, Debug, Default, Serialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Monster {
    pub z: f64,
    #[serde(skip)]
    pub flight: Option<Flight>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owner_id: Option<String>,
    #[serde(skip)]
    pub expires_at: f64,
    #[serde(skip)]
    pub next_path_at: f64,
    #[serde(skip)]
    pub waypoint: Point,
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub aim: f64,
    pub kind: MonsterKind,
    pub ranged: bool,
    pub health: f64,
    pub max_health: f64,
    #[serde(skip)]
    pub home: Point,
    #[serde(skip)]
    pub next_attack: f64,
    #[serde(skip)]
    pub disabled_until: f64,
    #[serde(skip)]
    pub respawn_at: f64,
    #[serde(skip)]
    pub push_vx: f64,
    #[serde(skip)]
    pub push_vy: f64,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Defense {
    pub base: Point,
    pub health: u8,
    pub wave: u8,
    pub waves: u8,
    pub pending: u8,
    pub next_wave_at: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Gate {
    pub barrier: Obstacle,
    pub open_until: f64,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DropSite {
    pub kind: DropKind,
    pub x: f64,
    pub y: f64,
    pub lands_at: f64,
    pub expires_at: f64,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DropKind {
    Supplies,
    Guarded,
    Arsenal,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct BattlefieldState {
    pub coils: Vec<Coil>,
    pub gates: Vec<Gate>,
    pub drop: Option<DropSite>,
}
#[derive(Clone, Debug, Serialize)]
pub struct Coil {
    pub x: f64,
    pub y: f64,
    pub ready: bool,
}

impl Obstacle {
    pub fn breakable(&self) -> bool {
        matches!(self.kind, "pine" | "rock" | "cargo")
    }
}
