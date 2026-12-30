use super::{Point, VehicleKind, VehicleSeat};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PlayerAnimState {
    Idle,
    Walk,
    Attack,
    Block,
    Hit,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MoveInput {
    pub respawn_skin: Option<u8>,
    pub slope: f64,
    pub move_x: f64,
    pub move_y: f64,
    pub aim: f64,
    pub attack: bool,
    pub block: bool,
    pub weapon_index: i32,
    pub reload: bool,
    pub interact: bool,
    pub throw_range: f64,
    pub touch_draw: Option<bool>,
}

impl Default for MoveInput {
    fn default() -> Self {
        Self {
            move_x: 0.0,
            move_y: 0.0,
            aim: 0.0,
            attack: false,
            block: false,
            respawn_skin: None,
            weapon_index: crate::sim::weapons::DEFAULT_WEAPON_INDEX,
            reload: false,
            interact: false,
            throw_range: 0.,
            touch_draw: None,
            slope: 0.,
        }
    }
}

/// 轴对齐矩形障碍物；x/y 为矩形中心。

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AiDifficulty {
    Easy,
    #[default]
    Normal,
    Hard,
}

impl AiDifficulty {
    pub fn label(self) -> &'static str {
        match self {
            Self::Easy => "简单",
            Self::Normal => "普通",
            Self::Hard => "困难",
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct AiState {
    pub shop_after: f64,
    pub hit_ranges: [u16; 3],
    pub blocks: u16,
    pub hits_taken: u16,
    pub refit_after: f64,
    pub interaction_after: f64,
    pub leave_at: f64,
    pub route_x: f64,
    pub route_y: f64,
    pub route_until: f64,
    #[cfg(test)]
    pub policy: Option<crate::sim::ai::policy::Policy>,
    pub difficulty: AiDifficulty,
    pub target_id: Option<String>,
    pub target_score: f64,
    pub target_locked_until: f64,
    pub decision_at: f64,
    pub strafe_dir: i32,
    pub strafe_until: f64,
    pub weapon_switch_at: f64,
    pub reaction_until: f64,
    pub range_error: f64,
    pub lead_error: f64,
    pub aim_jitter: f64,
    pub aim_noise_at: f64,
    pub last_seen_x: f64,
    pub last_seen_y: f64,
    pub last_seen_at: f64,
    pub target_visible: bool,
    pub dodge_threat_id: Option<String>,
    pub dodge_react_at: f64,
    pub dodge_will: bool,
    pub block_will: bool,
    pub block_until: f64,
    pub path: Vec<(f64, f64)>,
    pub path_index: usize,
    pub path_goal: Option<(f64, f64)>,
    pub path_at: f64,
    pub cover_x: f64,
    pub cover_y: f64,
    pub cover_until: f64,
    pub stuck_x: f64,
    pub stuck_y: f64,
    pub stuck_since: f64,
    pub unstuck_until: f64,
    pub unstuck_dir: i32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
#[repr(u8)]
pub enum Buff {
    #[default]
    None,
    Bless,
    Stoneskin,
    Haste,
}

#[derive(Clone, Debug)]
pub struct Flight {
    pub peak: f64,
    pub vz: f64,
    pub owner: String,
}
#[derive(Clone, Debug)]
pub struct Swing {
    pub origin: Point,
    pub weapon: crate::sim::weapons::WeaponDef,
    pub start: f64,
    pub last: f64,
    pub aim: f64,
    pub pose: BladePose,
    pub hit: Vec<String>,
    pub gained: bool,
}
#[derive(Clone, Copy, Debug, Serialize)]
pub struct BladePose {
    pub weapon: i32,
    pub angle: f64,
    pub reach: f64,
    pub back: f64,
    pub width: f64,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
#[repr(u8)]
pub enum Module {
    #[default]
    Empty,
    Siphon,
    Siege,
    Pursuit,
    Guard,
    Rescue,
    Relay,
}

#[derive(Clone, Copy, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Socket {
    pub module: Module,
    pub rank: u8,
    pub ready_at: f64,
}

#[derive(Clone, Debug)]
pub struct SimPlayer {
    pub offense: Socket,
    pub defense: Socket,
    pub streak: u8,
    pub contributors: Vec<(String, f64)>,
    pub flight: Option<Flight>,
    pub swing: Option<Swing>,
    pub seal: Option<(String, f64)>,
    pub burst_count: u8,
    pub last_burst_at: f64,
    pub z: f64,
    pub climb: i8,
    pub id: String,
    pub name: String,
    pub color: u32,
    pub is_ai: bool,
    pub connected: bool,
    pub is_host: bool,

    pub x: f64,
    pub y: f64,
    pub vx: f64,
    pub vy: f64,
    pub push_vx: f64,
    pub push_vy: f64,
    pub aim: f64,
    pub spawn_index: usize,

    pub health: f64,
    pub max_health: f64,
    pub weapon_index: i32,
    pub ammo: Vec<f64>,
    pub mana: f64,
    pub missiles_left: u8,
    pub next_missile_at: f64,
    pub next_attack_at: f64,
    pub attack_until: f64,
    pub reload_end_at: f64,
    pub hit_until: f64,
    pub protected_until: f64,
    pub last_input_at: f64,

    pub state: PlayerAnimState,
    pub is_dead: bool,
    pub respawn_at: f64,
    pub kills: u32,
    pub deaths: u32,
    pub team: u8,
    pub level: u8,
    pub gold: u32,
    pub driving: bool,
    pub skin: u8,
    pub shield: u8,
    pub frenzy: u8,
    pub barrage: u8,
    pub storm: u8,
    pub buff: Buff,
    pub buff_until: f64,
    pub shield_ready_at: f64,
    pub vehicle_ready_at: f64,
    pub vitality_level: u8,
    pub vehicle_id: Option<String>,
    pub vehicle_kind: Option<VehicleKind>,
    pub vehicle_seat: Option<VehicleSeat>,
    pub vehicle_fuel: f64,

    pub input: MoveInput,
    pub interacting: bool,
    pub was_blocking: bool,
    pub parry_until: f64,
    pub parry_ready: f64,
    pub spin_until: f64,
    pub caught: u8,
    pub channel: Option<(i32, f64)>,
    pub leap: Option<crate::sim::weapons::WeaponDef>,
    pub draw_start: Option<f64>,
    pub last_processed_seq: i64,
    pub ai: AiState,
}

#[derive(Clone, Debug)]
pub struct SimBullet {
    /// Petals from one seed share a hit list even after time in stasis.
    pub burst_hits: Option<std::sync::Arc<std::sync::Mutex<Vec<String>>>>,
    pub transformed: bool,
    pub frozen: bool,
    pub route: Vec<glam::DVec3>,
    pub acceleration: glam::DVec3,
    pub next_route_at: f64,
    #[cfg(test)]
    pub fired_at: f64,
    pub travel: f64,
    pub launch_roof: Option<usize>,
    pub z: f64,
    pub vz: f64,
    pub id: String,
    pub owner_id: String,
    pub weapon_index: i32,
    pub x: f64,
    pub y: f64,
    pub vx: f64,
    pub vy: f64,
    pub damage: f64,
    pub radius: f64,
    pub dies_at: f64,
}

#[derive(Clone, Debug)]
pub struct SimPack {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub heal_amount: f64,
    pub expires_at: f64,
}
