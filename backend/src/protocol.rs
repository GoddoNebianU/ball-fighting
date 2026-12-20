use serde::Serialize;

use super::sim::types::{AiDifficulty, GameMap, GameSnapshot, GameStatus, SimEvent};

pub const CLIENT_ROOM_CREATE: &str = "room:create";
pub const CLIENT_ROOM_JOIN: &str = "room:join";
pub const CLIENT_ROOM_LEAVE: &str = "room:leave";
pub const CLIENT_ROOM_LIST: &str = "room:list";
pub const CLIENT_ROOM_CHAT: &str = "room:chat";
pub const CLIENT_ROOM_SETTINGS: &str = "room:settings";
pub const CLIENT_SHOP_BUY: &str = "shop:buy";
pub const CLIENT_GAME_START: &str = "game:start";
pub const CLIENT_GAME_RESTART: &str = "game:restart";
pub const CLIENT_PLAYER_INPUT: &str = "player:input";
pub const CLIENT_SESSION_RESUME: &str = "session:resume";
pub const CLIENT_FALLBACK: &str = "game:fallback";
pub const CLIENT_PONG: &str = "pong";

pub const SERVER_SESSION: &str = "session";
pub const SERVER_ROOM_CREATED: &str = "room:created";
pub const SERVER_ROOM_JOINED: &str = "room:joined";
pub const SERVER_ROOM_RESUMED: &str = "room:resumed";
pub const SERVER_ROOM_LIST: &str = "room:list";
pub const SERVER_ROOM_ERROR: &str = "room:error";
pub const SERVER_ROOM_CLOSED: &str = "room:closed";
pub const SERVER_ROOM_STATE: &str = "room:state";
pub const SERVER_ROOM_PLAYER_JOINED: &str = "room:player_joined";
pub const SERVER_ROOM_PLAYER_LEFT: &str = "room:player_left";
pub const SERVER_CHAT_MESSAGE: &str = "chat:message";
pub const SERVER_GAME_STARTING: &str = "game:starting";
pub const SERVER_GAME_STARTED: &str = "game:started";
pub const SERVER_GAME_EVENTS: &str = "game:events";
pub const SERVER_GAME_OVER: &str = "game:over";
pub const SERVER_PING: &str = "ping";

pub fn is_client_event(event: &str) -> bool {
    matches!(
        event,
        CLIENT_ROOM_CREATE
            | CLIENT_ROOM_JOIN
            | CLIENT_ROOM_LEAVE
            | CLIENT_ROOM_LIST
            | CLIENT_ROOM_CHAT
            | CLIENT_ROOM_SETTINGS
            | CLIENT_SHOP_BUY
            | CLIENT_GAME_START
            | CLIENT_GAME_RESTART
            | CLIENT_PLAYER_INPUT
            | CLIENT_SESSION_RESUME
            | CLIENT_FALLBACK
            | CLIENT_PONG
    )
}

pub fn wire<T: Serialize>(event: &str, data: &T) -> String {
    serde_json::to_string(&serde_json::json!({ "event": event, "data": data })).unwrap_or_else(
        |_| "{\"event\":\"room:error\",\"data\":{\"error\":\"invalid_request\"}}".to_string(),
    )
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomPlayerInfo {
    pub team: u8,
    pub id: String,
    pub name: String,
    pub color: u32,
    pub skin: u8,
    #[serde(rename = "isAI")]
    pub is_ai: bool,
    pub is_host: bool,
    pub connected: bool,
    pub kills: u32,
    pub deaths: u32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomStatePayload {
    pub mode: crate::sim::types::GameMode,
    pub map_id: String,
    pub room_id: String,
    pub room_name: String,
    pub max_players: usize,
    pub ai_difficulty: AiDifficulty,
    pub allow_ai_takeover: bool,
    pub host_id: Option<String>,
    pub status: GameStatus,
    pub players: Vec<RoomPlayerInfo>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomListEntry {
    pub mode: crate::sim::types::GameMode,
    pub map_id: String,
    pub id: String,
    pub name: String,
    pub has_password: bool,
    pub player_count: usize,
    pub can_take_over_ai: bool,
    pub max_players: usize,
    pub status: GameStatus,
}

#[derive(Clone, Debug, Serialize)]
pub struct RoomListPayload {
    pub rooms: Vec<RoomListEntry>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomCreatedPayload {
    pub mode: crate::sim::types::GameMode,
    pub map_id: String,
    pub room_id: String,
    pub room_name: String,
    pub has_password: bool,
    pub max_players: usize,
    pub players: Vec<RoomPlayerInfo>,
    pub your_player_id: String,
    pub is_host: bool,
    pub session_token: String,
    pub status: GameStatus,
    pub allow_ai_takeover: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomJoinedPayload {
    pub mode: crate::sim::types::GameMode,
    pub map_id: String,
    pub room_id: String,
    pub room_name: String,
    pub has_password: bool,
    pub max_players: usize,
    pub players: Vec<RoomPlayerInfo>,
    pub your_player_id: String,
    pub is_host: bool,
    pub session_token: String,
    pub status: GameStatus,
    pub allow_ai_takeover: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snapshot: Option<GameSnapshot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub map: Option<GameMap>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomResumedPayload {
    pub mode: crate::sim::types::GameMode,
    pub map_id: String,
    pub room_id: String,
    pub room_name: String,
    pub max_players: usize,
    pub players: Vec<RoomPlayerInfo>,
    pub your_player_id: String,
    pub is_host: bool,
    pub status: GameStatus,
    pub allow_ai_takeover: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snapshot: Option<GameSnapshot>,
    pub map: GameMap,
}

#[derive(Clone, Debug, Serialize)]
pub struct RoomErrorPayload {
    pub error: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomClosedPayload {
    pub room_id: String,
    pub reason: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomPlayerJoinedPayload {
    pub player_id: String,
    pub player: RoomPlayerInfo,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomPlayerLeftPayload {
    pub player_id: String,
    pub player_name: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessagePayload {
    pub room_id: String,
    pub player_id: String,
    pub player_name: String,
    pub message: String,
    pub timestamp: u128,
}

#[derive(Clone, Debug, Serialize)]
pub struct GameStartingPayload {
    pub countdown: u32,
    pub map: GameMap,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStartedPayload {
    pub room_id: String,
    pub status: GameStatus,
    pub snapshot: GameSnapshot,
    pub map: GameMap,
}

#[derive(Clone, Debug, Serialize)]
pub struct GameEventsPayload {
    pub events: Vec<SimEvent>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameOverScore {
    pub id: String,
    pub name: String,
    pub kills: u32,
    pub deaths: u32,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameOverPayload {
    pub winner_id: String,
    pub winner_name: String,
    pub scores: Vec<GameOverScore>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RoomSettings {
    pub allow_ai_takeover: Option<bool>,
    pub ai_difficulty: Option<AiDifficulty>,
    #[serde(default)]
    pub teams: std::collections::HashMap<String, u8>,
}
