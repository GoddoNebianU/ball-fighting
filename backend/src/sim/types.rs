use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GameStatus {
    Waiting,
    Countdown,
    Playing,
    Finished,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PlayerAnimState {
    Idle,
    Walk,
    Attack,
    Block,
    Hit,
}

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
            Self::Grove => 72.,
        }
    }

    pub fn speed(self) -> f64 {
        match self {
            Self::StarSpawn => 105.0,
            Self::DeepOne | Self::Zombie => 175.0,
            Self::Shoggoth => 76.0,
            Self::Nightgaunt => 215.0,
            Self::ElderThing => 78.0,
            Self::Grove => 235.,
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

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VehicleSeat {
    Driver,
    Passenger,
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
    pub upgrade: bool,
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
            weapon_index: super::weapons::DEFAULT_WEAPON_INDEX,
            reload: false,
            interact: false,
            upgrade: false,
            throw_range: 0.,
            touch_draw: None,
            slope: 0.,
        }
    }
}

/// 轴对齐矩形障碍物；x/y 为矩形中心。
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
    pub roads: Vec<[f64; 4]>,
    pub season: String,
    pub width: f64,
    pub height: f64,
    pub obstacles: Vec<Obstacle>,
    pub houses: Vec<House>,
}

/// AI difficulty tier. Chosen when the room is created and applied to every
/// bot that fills a seat.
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
    pub weapon: super::weapons::WeaponDef,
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
#[derive(Clone, Debug)]
pub struct SimPlayer {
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
    pub vitality_level: u8,
    pub vehicle_id: Option<String>,
    pub vehicle_kind: Option<VehicleKind>,
    pub vehicle_seat: Option<VehicleSeat>,
    pub vehicle_fuel: f64,

    pub input: MoveInput,
    pub interacting: bool,
    pub upgrading: bool,
    pub was_blocking: bool,
    pub parry_until: f64,
    pub parry_ready: f64,
    pub spin_until: f64,
    pub draw_start: Option<f64>,
    pub last_processed_seq: i64,
    pub ai: AiState,
}

#[derive(Clone, Debug)]
pub struct SimBullet {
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
    pub vitality_level: u8,
    pub vehicle_kind: Option<VehicleKind>,
    pub vehicle_seat: Option<VehicleSeat>,
    pub vehicle_fuel: f64,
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

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SimEvent {
    #[serde(rename_all = "camelCase")]
    CastPath {
        weapon_index: i32,
        from: [f64; 3],
        to: [f64; 3],
        hop: u8,
    },
    #[serde(rename_all = "camelCase")]
    Damage {
        target_id: String,
        attacker_id: String,
        amount: f64,
        weapon_index: i32,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    Death {
        player_id: String,
        killer_id: String,
        killer_name: String,
        victim_name: String,
        weapon_name: String,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    Respawn {
        player_id: String,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    Shot {
        player_id: String,
        weapon_index: i32,
        x: f64,
        y: f64,
        aim: f64,
    },
    #[serde(rename_all = "camelCase")]
    Melee {
        player_id: String,
        weapon_index: i32,
        x: f64,
        y: f64,
        aim: f64,
    },
    #[serde(rename_all = "camelCase")]
    Deflect {
        player_id: String,
        reflected: bool,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    Impact {
        weapon_index: i32,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    PackSpawn {
        pack_id: String,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    PackPickup {
        pack_id: String,
        player_id: String,
        amount: f64,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    VehicleOutOfFuel {
        player_id: String,
    },
    #[serde(rename_all = "camelCase")]
    VehicleDestroyed {
        vehicle_id: String,
        kind: VehicleKind,
        x: f64,
        y: f64,
        occupant_ids: Vec<String>,
        player_name: String,
    },
    #[serde(rename_all = "camelCase")]
    HouseSearched {
        player_id: String,
        player_name: String,
        house_id: String,
        reward: &'static str,
        gold: u32,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    BuildingDamaged {
        house: House,
        section: usize,
    },
    CoverDestroyed {
        kind: &'static str,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    StrikeLanded {
        kind: u8,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    EliteSlain {
        mage: bool,
        lightning: bool,
        player_name: String,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    TreeChopped {
        player_id: String,
        player_name: String,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    MatchOver {
        winner_id: String,
        winner_name: String,
    },
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GameMode {
    #[default]
    Ffa,
    Team,
    Zombie,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sim_events_use_camel_case_fields() {
        let event = SimEvent::Damage {
            target_id: "p1".to_string(),
            attacker_id: "p2".to_string(),
            amount: 15.0,
            weapon_index: 2,
            x: 1.0,
            y: 2.0,
        };
        let value = serde_json::to_value(event).unwrap();
        assert_eq!(value["type"], "damage");
        assert!(value.get("targetId").is_some());
        assert!(value.get("target_id").is_none());
    }

    #[test]
    fn snapshots_use_the_client_isai_key() {
        let player = PlayerSnapshot {
            reload_end_at: 0.,
            swing: None,
            seal: None,
            z: 0.,
            id: "p1".to_string(),
            name: "A".to_string(),
            color: 0xffffff,
            is_ai: true,
            connected: true,
            is_host: false,
            x: 0.0,
            y: 0.0,
            aim: 0.0,
            health: 200.0,
            max_health: 200.0,
            weapon_index: 2,
            ammo: -1.0,
            reloading: false,
            protected_until: 0.0,
            is_dead: false,
            respawn_at: 0.0,
            kills: 0,
            deaths: 0,
            team: 0,
            level: 0,
            gold: 0,
            driving: false,
            skin: 0,
            state: PlayerAnimState::Idle,
            last_processed_seq: -1,
            shield: 0,
            frenzy: 0,
            barrage: 0,
            storm: 0,
            buff: Buff::None,
            buff_until: 0.,
            vitality_level: 0,
            vehicle_kind: None,
            vehicle_seat: None,
            vehicle_fuel: 0.0,
        };
        let value = serde_json::to_value(player).unwrap();
        assert_eq!(value["isAI"], true);
        assert!(value.get("isAi").is_none());
        assert_eq!(value["lastProcessedSeq"], -1);
    }
}
