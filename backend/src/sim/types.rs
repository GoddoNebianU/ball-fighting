use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GameStatus {
    Waiting,
    Countdown,
    Playing,
    Finished,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GameMode {
    #[default]
    Ffa,
    Team,
    Zombie,
}

mod actors;
pub use actors::{
    AiDifficulty, AiState, BladePose, Buff, Flight, Module, MoveInput, PlayerAnimState, SimBullet,
    SimPack, SimPlayer, Socket, Swing,
};

mod vehicles;
pub use vehicles::{Equipment, Rig, Vehicle, VehicleKind, VehicleSeat};

mod environment;
pub use environment::{
    BattlefieldState, Coil, Defense, DropKind, DropSite, GameMap, Gate, House, Monster,
    MonsterKind, Obstacle, Point, Tree, TreeKind, WildCast, WildMind, WildMove, CAMPS,
};

mod snapshot;
pub use snapshot::{
    BulletSnapshot, EquipmentSnapshot, GameSnapshot, KillFeedEntry, PackSnapshot, PlayerSnapshot,
    Strike, TreeSnapshot, VehicleSnapshot,
};

mod events;
pub use events::SimEvent;
