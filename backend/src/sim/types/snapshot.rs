use super::{
    BladePose, Buff, Defense, GameMode, GameStatus, Monster, PlayerAnimState, Point, Rig, TreeKind,
    VehicleKind, VehicleSeat,
};
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerSnapshot {
    pub reload_end_at: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub swing: Option<BladePose>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seal: Option<String>,
    pub z: f64,
    pub id: String,
    pub name: String,
    pub color: u32,
    #[serde(rename = "isAI")]
    pub is_ai: bool,
    pub connected: bool,
    pub is_host: bool,
    pub x: f64,
    pub y: f64,
    pub aim: f64,
    pub health: f64,
    pub max_health: f64,
    pub weapon_index: i32,
    pub ammo: f64,
    pub reloading: bool,
    pub protected_until: f64,
    pub is_dead: bool,
    pub respawn_at: f64,
    pub kills: u32,
    pub deaths: u32,
    pub team: u8,
    pub level: u8,
    pub gold: u32,
    pub driving: bool,
    pub skin: u8,
    pub state: PlayerAnimState,
    pub last_processed_seq: i64,
    pub shield: u8,
    pub frenzy: u8,
    pub barrage: u8,
    pub storm: u8,
    pub buff: Buff,
    pub buff_until: f64,
    pub offense: super::Socket,
    pub defense: super::Socket,
    pub bounty: u8,
    pub shield_ready_at: f64,
    pub vehicle_ready_at: f64,
    pub vitality_level: u8,
    pub vehicle_kind: Option<VehicleKind>,
    pub vehicle_seat: Option<VehicleSeat>,
    pub vehicle_fuel: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeSnapshot {
    pub id: String,
    pub kind: TreeKind,
    pub x: f64,
    pub y: f64,
    pub health: f64,
    pub max_health: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentSnapshot {
    pub speed_limit: u16,
    pub origin: Point,
    pub direction: f64,
    pub id: Rig,
    pub ready: f64,
    pub active: f64,
    pub target: Point,
    pub cargo: u16,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VehicleSnapshot {
    pub ram_ready_at: f64,
    pub service: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub equipment: Option<EquipmentSnapshot>,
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
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulletSnapshot {
    pub z: f64,
    pub id: String,
    pub owner_id: String,
    pub weapon_index: i32,
    pub x: f64,
    pub y: f64,
    pub vx: f64,
    pub vy: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackSnapshot {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub heal_amount: f64,
    pub expires_at: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KillFeedEntry {
    pub killer_name: String,
    pub victim_name: String,
    pub weapon_name: String,
    pub at: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Strike {
    pub origin: Point,
    pub target: Point,
    pub start: f64,
    pub due: f64,
    pub kind: u8,
    #[serde(skip)]
    pub owner: String,
    #[serde(skip)]
    pub damage: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameSnapshot {
    pub mode: GameMode,
    pub team_scores: [u32; 2],
    pub monsters: Vec<Monster>,
    pub vehicles: Vec<VehicleSnapshot>,
    pub trees: Vec<TreeSnapshot>,
    pub searched_houses: Vec<String>,
    pub coins: Vec<Point>,
    pub shops: Vec<Point>,
    pub strikes: Vec<Strike>,
    pub defense: Defense,
    pub tick: u64,
    pub server_time: f64,
    pub status: GameStatus,
    pub elapsed_ms: f64,
    pub time_left_ms: f64,
    pub score_limit: u32,
    pub players: Vec<PlayerSnapshot>,
    pub bullets: Vec<BulletSnapshot>,
    pub packs: Vec<PackSnapshot>,
    pub kill_feed: Vec<KillFeedEntry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub winner_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub winner_name: Option<String>,
}
