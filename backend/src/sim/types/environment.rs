use super::Flight;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[repr(u8)]
pub enum MonsterKind {
    #[default]
    Pallmoth = 1,
    Splitjaw,
    Knell,
    Widow,
    Dredger,
    Bonecrab,
    Lantern,
    Lamprey,
    Puffcap,
    Hydra,
    Zombie,
    Grove,
}

// Each side cycles independently. The offset is stable across rematches.
pub const CAMPS: [&[MonsterKind]; 3] = {
    use MonsterKind::*;
    [
        &[Pallmoth, Widow, Lantern, Puffcap],
        &[Splitjaw, Dredger, Bonecrab, Lamprey],
        &[Knell, Hydra],
    ]
};

impl MonsterKind {
    pub fn ranged(self) -> bool {
        matches!(
            self,
            Self::Pallmoth
                | Self::Widow
                | Self::Lantern
                | Self::Puffcap
                | Self::Dredger
                | Self::Hydra
        )
    }

    pub fn elite(self) -> bool {
        matches!(self, Self::Hydra | Self::Knell)
    }

    pub fn successor(self) -> Self {
        for camp in CAMPS {
            if let Some(i) = camp.iter().position(|&kind| kind == self) {
                return camp[(i + 1) % camp.len()];
            }
        }
        self
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Pallmoth => "丧眼蛾",
            Self::Splitjaw => "裂颚兽",
            Self::Knell => "丧钟",
            Self::Widow => "缝尸蛛",
            Self::Dredger => "捞尸棺",
            Self::Bonecrab => "骨盾蟹",
            Self::Lantern => "窥灯鬼",
            Self::Lamprey => "吸髓鳗",
            Self::Puffcap => "肺孢菌",
            Self::Hydra => "三首溺龙",
            Self::Zombie => "丧尸",
            Self::Grove => "树灵",
        }
    }

    pub fn radius(self) -> f64 {
        match self {
            Self::Knell | Self::Hydra => 76.,
            Self::Bonecrab | Self::Splitjaw => 38.,
            Self::Zombie | Self::Grove => 25.,
            _ => 31.,
        }
    }

    pub fn max_health(self) -> f64 {
        match self {
            Self::Knell | Self::Hydra => 540.,
            Self::Splitjaw => 108.,
            Self::Bonecrab => 118.,
            Self::Zombie => 48.,
            Self::Grove => 120.,
            Self::Pallmoth => 84.,
            Self::Lamprey | Self::Lantern => 125.,
            _ => 96.,
        }
    }

    pub fn speed(self) -> f64 {
        match self {
            Self::Splitjaw | Self::Zombie => 175.,
            Self::Lamprey => 192.,
            Self::Knell | Self::Hydra => 68.,
            Self::Puffcap | Self::Dredger => 54.,
            Self::Grove => 255.,
            _ => 110.,
        }
    }

    pub fn damage(self) -> f64 {
        match self {
            Self::Pallmoth => 18.,
            Self::Splitjaw => 28.,
            Self::Knell => 42.,
            Self::Widow => 23.,
            Self::Dredger => 16.,
            Self::Bonecrab => 32.,
            Self::Lantern => 25.,
            Self::Lamprey => 6.,
            Self::Puffcap => 7.,
            Self::Hydra => 30.,
            Self::Zombie => 14.,
            Self::Grove => 15.,
        }
    }

    pub fn attack_range(self) -> f64 {
        match self {
            Self::Pallmoth | Self::Hydra => 360.,
            Self::Splitjaw => 235.,
            Self::Knell | Self::Dredger | Self::Puffcap => 310.,
            Self::Bonecrab => 155.,
            Self::Widow => 280.,
            Self::Lantern => 350.,
            Self::Lamprey => 245.,
            Self::Zombie => 62.,
            Self::Grove => 76.,
        }
    }

    pub fn attack_cooldown(self) -> f64 {
        match self {
            Self::Zombie => 850.,
            Self::Grove => 790.,
            Self::Knell | Self::Hydra => 1650.,
            _ => 1200.,
        }
    }

    pub fn respawn_ms(self) -> f64 {
        if self.elite() {
            38000.
        } else {
            14000.
        }
    }

    pub fn coin_drops(self) -> usize {
        match self {
            Self::Knell | Self::Hydra => 6,
            Self::Zombie | Self::Grove => 0,
            Self::Dredger => 3,
            _ => 2,
        }
    }

    pub fn ram_knockback_multiplier(self) -> f64 {
        match self {
            Self::Knell | Self::Hydra => 0.15,
            Self::Bonecrab => 0.45,
            Self::Zombie => 1.05,
            Self::Grove => 0.85,
            _ => 1.,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
#[repr(u8)]
pub enum WildMove {
    Volley = 1,
    Charge,
    Rush,
    Weave,
    Wire,
    Gaze,
    Siphon,
    Drain,
    Hook,
    Cleave,
    Sow,
    Cloud,
    Toll,
    Echo,
    Maul,
    Exposed,
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct WildCast {
    pub kind: WildMove,
    pub origin: Point,
    pub target: Point,
    pub start: f64,
    pub due: f64,
}

#[derive(Clone, Debug, Default)]
pub struct WildMind {
    pub focus: String,
    pub seen: Point,
    pub memory_until: f64,
    pub attacker: String,
    pub angry_until: f64,
    pub next_scan: f64,
    pub pulse_at: f64,
    pub beat: u8,
    pub returning: bool,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cast: Option<WildCast>,
    #[serde(skip)]
    pub mind: Option<Box<WildMind>>,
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
