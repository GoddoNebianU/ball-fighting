mod delivery;
mod membership;
mod tasks;
use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
pub use tasks::spawn_heartbeat;
use tasks::{spawn_countdown, spawn_grace_expiry};

use serde_json::{json, Value};
use tokio::sync::{broadcast, mpsc::UnboundedSender};

use crate::admin::{AdminAuth, GeoCache};
use crate::protocol::*;

use crate::room::{GameRoom, COUNTDOWN_SECONDS};

use crate::sim::types::{GameStatus, MoveInput};

const DISCONNECT_GRACE_MS: u64 = 30_000;
const MAX_CHAT_MESSAGE: usize = 120;
const CHAT_INTERVAL_MS: u64 = 600;
const INBOUND_RATE_LIMIT: u32 = 200;
const INBOUND_RATE_WINDOW_MS: u64 = 1000;
const HEARTBEAT_INTERVAL_MS: u64 = 2_000;
const HEARTBEAT_TIMEOUT_MS: u64 = 30_000;

#[derive(Debug)]
pub enum SocketMessage {
    Text(String),
    Binary(Vec<u8>),
    Close,
}

pub struct SocketHandle {
    pub ticket: Option<String>,
    pub lane: Option<crate::realtime::Lane>,
    pub tx: UnboundedSender<SocketMessage>,
    pub ip: IpAddr,
    pub connected_at: Instant,
    pub last_seen: Instant,
    last_ping_at: Option<(Instant, u64)>,
    pub rtt_ms: f64,
    rate_start: Instant,
    rate_count: u32,
}

impl SocketHandle {
    pub fn allow_inbound(&mut self, now: Instant) -> bool {
        if now.duration_since(self.rate_start).as_millis() as u64 >= INBOUND_RATE_WINDOW_MS {
            self.rate_start = now;
            self.rate_count = 0;
        }
        self.rate_count += 1;
        self.rate_count <= INBOUND_RATE_LIMIT
    }
}

#[derive(Clone, Debug)]
pub struct SessionRecord {
    pub player_id: String,
    pub room_id: String,
}

#[derive(Clone, Debug)]
pub struct SocketBinding {
    pub player_id: String,
    pub room_id: String,
    pub token: String,
}

#[derive(Clone, Debug)]
struct GraceEntry {
    generation: u64,
}

#[derive(Default)]
pub struct ServerState {
    pub advertisement: Option<crate::realtime::Advertisement>,
    pub rooms: HashMap<String, GameRoom>,
    pub room_members: HashMap<String, HashSet<String>>,
    pub sockets: HashMap<String, SocketHandle>,
    pub bindings: HashMap<String, SocketBinding>,
    chat_last: HashMap<String, Instant>,
    pub sessions: HashMap<String, SessionRecord>,
    grace: HashMap<String, GraceEntry>,
    grace_generation: u64,
}

pub struct AppState {
    pub inner: Mutex<ServerState>,
    pub started: Instant,
    pub allowed_origins: crate::AllowedOrigins,
    pub admin: AdminAuth,
    pub admin_tx: broadcast::Sender<String>,
    pub geo: Mutex<GeoCache>,
    pub geo_enabled: bool,
}

impl AppState {
    pub fn new(
        allowed_origins: crate::AllowedOrigins,
        admin: AdminAuth,
        geo_enabled: bool,
    ) -> Arc<Self> {
        Arc::new(Self {
            inner: Mutex::new(ServerState::default()),
            started: Instant::now(),
            allowed_origins,
            admin,
            admin_tx: broadcast::channel(crate::admin::SNAPSHOT_BUFFER).0,
            geo: Mutex::new(GeoCache::default()),
            geo_enabled,
        })
    }

    pub fn register_socket(&self, socket_id: &str, tx: UnboundedSender<SocketMessage>, ip: IpAddr) {
        let now = Instant::now();
        let mut st = self.inner.lock().unwrap();
        st.sockets.insert(
            socket_id.to_string(),
            SocketHandle {
                ticket: None,
                lane: None,
                tx,
                ip,
                connected_at: now,
                last_seen: now,
                last_ping_at: None,
                rtt_ms: 0.0,
                rate_start: now,
                rate_count: 0,
            },
        );
        st.send_text(socket_id, wire(SERVER_SESSION, &json!({ "id": socket_id })));
    }

    pub fn disconnect_socket(self: &Arc<Self>, socket_id: &str) {
        let mut st = self.inner.lock().unwrap();
        st.sockets.remove(socket_id);
        let Some(binding) = st.bindings.remove(socket_id) else {
            return;
        };
        if let Some(members) = st.room_members.get_mut(&binding.room_id) {
            members.remove(socket_id);
        }

        let Some(room) = st.rooms.get_mut(&binding.room_id) else {
            st.sessions.remove(&binding.token);
            st.clear_grace(&binding.player_id);
            return;
        };

        // Reserve the host slot through brief disconnects until play begins.
        room.mark_connected(&binding.player_id, false);
        if matches!(room.status(), GameStatus::Playing | GameStatus::Finished)
            && room.is_host(&binding.player_id)
        {
            room.transfer_host();
        }
        let SocketBinding {
            room_id,
            player_id,
            token,
        } = binding;
        st.broadcast_room_state(&room_id);
        st.broadcast_room_list();
        st.grace_generation = st.grace_generation.wrapping_add(1);
        let generation = st.grace_generation;
        st.grace
            .insert(player_id.clone(), GraceEntry { generation });
        drop(st);
        spawn_grace_expiry(Arc::clone(self), player_id, room_id, token, generation);
    }

    pub fn handle_message(self: &Arc<Self>, socket_id: &str, raw: &str) {
        let Ok(parsed) = serde_json::from_str::<WireMessage>(raw) else {
            return;
        };
        if !is_client_event(&parsed.event) {
            return;
        }

        let now = Instant::now();
        {
            let mut st = self.inner.lock().unwrap();
            let Some(socket) = st.sockets.get_mut(socket_id) else {
                return;
            };
            socket.last_seen = now;
            if !socket.allow_inbound(now) {
                return;
            }
        }

        match parsed.event.as_str() {
            CLIENT_FALLBACK => self.inner.lock().unwrap().stop_transport(socket_id),
            CLIENT_PONG => self.handle_pong(socket_id, parsed.data["t"].as_u64()),
            CLIENT_ROOM_CREATE => self.create_room(socket_id, &parsed.data),
            CLIENT_ROOM_JOIN => self.join_room(socket_id, &parsed.data),
            CLIENT_ROOM_LEAVE => self.leave_room(socket_id),
            CLIENT_ROOM_LIST => self.list_rooms(socket_id),
            CLIENT_ROOM_CHAT => self.handle_chat(socket_id, &parsed.data),
            CLIENT_ROOM_SETTINGS => self.update_room_settings(socket_id, &parsed.data),
            CLIENT_SHOP_BUY => self.handle_shop_buy(socket_id, &parsed.data),
            CLIENT_GAME_START | CLIENT_GAME_RESTART => {
                self.start_game(socket_id, parsed.event == CLIENT_GAME_RESTART)
            }
            CLIENT_PLAYER_INPUT => self.handle_input(socket_id, &parsed.data),
            CLIENT_SESSION_RESUME => self.resume_session(socket_id, &parsed.data),
            _ => {}
        }
    }

    fn handle_pong(&self, socket_id: &str, stamp: Option<u64>) {
        let mut st = self.inner.lock().unwrap();
        if let Some(socket) = st.sockets.get_mut(socket_id) {
            if let Some((sent_at, sent_stamp)) = socket.last_ping_at {
                if stamp != Some(sent_stamp) {
                    return;
                }
                socket.last_ping_at = None;
                socket.rtt_ms = sent_at.elapsed().as_secs_f64() * 1000.0;
            }
        }
    }

    pub fn heartbeat(&self) {
        let mut st = self.inner.lock().unwrap();
        let now = Instant::now();
        let now_ms = unix_ms();
        let mut stale = Vec::new();
        let ServerState {
            sockets,
            bindings,
            rooms,
            ..
        } = &mut *st;
        for (socket_id, socket) in sockets.iter_mut() {
            if now.duration_since(socket.last_seen).as_millis() as u64 > HEARTBEAT_TIMEOUT_MS {
                stale.push(socket_id.clone());
                continue;
            }
            socket.last_ping_at = Some((now, now_ms as u64));
            let tick_hz = bindings
                .get(socket_id)
                .and_then(|binding| rooms.get(&binding.room_id))
                .filter(|room| room.loop_running())
                .and_then(|room| room.tick_hz);
            let _ = socket.tx.send(SocketMessage::Text(wire(
                SERVER_PING,
                &json!({ "t": now_ms, "rttMs": socket.rtt_ms.round(), "tickHz": tick_hz }),
            )));
        }
        for socket_id in stale {
            if let Some(socket) = st.sockets.get(&socket_id) {
                let _ = socket.tx.send(SocketMessage::Close);
            }
            st.sockets.remove(&socket_id);
        }
    }

    fn start_game(self: &Arc<Self>, socket_id: &str, restart: bool) {
        let mut st = self.inner.lock().unwrap();
        let (room_id, room) = match st.host_room(socket_id) {
            Ok(pair) => pair,
            Err(code) => return st.emit_error(socket_id, code),
        };
        let Some(generation) = room.start_game() else {
            // Duplicate starts are ignored, rejected restarts require a reply.
            if restart {
                st.emit_error(socket_id, "invalid_request");
            }
            return;
        };
        let map = room.map();
        st.broadcast_room_list();
        st.broadcast_room(
            &room_id,
            SERVER_GAME_STARTING,
            &GameStartingPayload {
                countdown: COUNTDOWN_SECONDS,
                map,
            },
        );
        st.broadcast_room_state(&room_id);
        drop(st);
        spawn_countdown(Arc::clone(self), room_id, generation);
    }

    fn handle_input(&self, socket_id: &str, data: &Value) {
        let Some(seq) = data.get("seq").and_then(Value::as_i64) else {
            return;
        };
        let Some(input_value) = data.get("input") else {
            return;
        };
        if let Ok(input) = serde_json::from_value::<MoveInput>(input_value.clone()) {
            self.inner.lock().unwrap().input(socket_id, seq, &input);
        }
    }

    fn handle_chat(&self, socket_id: &str, data: &Value) {
        let mut st = self.inner.lock().unwrap();
        let Some(binding) = st.bindings.get(socket_id).cloned() else {
            return;
        };
        let Some(message) = data.get("message").and_then(Value::as_str) else {
            return;
        };
        let message: String = crate::moderation::filter_text(
            &message
                .trim()
                .chars()
                .take(MAX_CHAT_MESSAGE)
                .collect::<String>(),
        );
        if message.trim().is_empty() {
            return;
        }
        let now = Instant::now();
        if let Some(last) = st.chat_last.get(socket_id) {
            if (now.duration_since(*last).as_millis() as u64) < CHAT_INTERVAL_MS {
                return;
            }
        }
        st.chat_last.insert(socket_id.to_string(), now);
        let Some(room) = st.rooms.get(&binding.room_id) else {
            return;
        };
        let player_name = room
            .player_info(&binding.player_id)
            .map(|p| p.name)
            .unwrap_or_else(|| "Unknown".to_string());
        let payload = ChatMessagePayload {
            room_id: binding.room_id.clone(),
            player_id: binding.player_id,
            player_name,
            message,
            timestamp: unix_ms(),
        };
        st.broadcast_room(&binding.room_id, SERVER_CHAT_MESSAGE, &payload);
    }

    fn handle_shop_buy(&self, socket_id: &str, data: &Value) {
        let mut st = self.inner.lock().unwrap();
        let Some(binding) = st.bindings.get(socket_id).cloned() else {
            return;
        };
        let Some(item) = data.get("item").and_then(Value::as_str) else {
            return;
        };
        let Some(room) = st.rooms.get_mut(&binding.room_id) else {
            return;
        };
        room.buy_shop_item(&binding.player_id, item);
    }

    fn update_room_settings(&self, socket_id: &str, data: &Value) {
        let mut st = self.inner.lock().unwrap();
        let (room_id, room) = match st.host_room(socket_id) {
            Ok(pair) => pair,
            Err(code) => return st.emit_error(socket_id, code),
        };
        if !serde_json::from_value::<RoomSettings>(data.clone())
            .is_ok_and(|settings| room.update_settings(settings))
        {
            st.emit_error(socket_id, "invalid_request");
            return;
        }
        st.broadcast_room_state(&room_id);
        st.broadcast_room_list();
    }

    fn list_rooms(&self, socket_id: &str) {
        let st = self.inner.lock().unwrap();
        let payload = RoomListPayload {
            rooms: st.build_room_list(),
        };
        st.send_event(socket_id, SERVER_ROOM_LIST, &payload);
    }

    pub fn destroy_all(&self) {
        let mut st = self.inner.lock().unwrap();
        let room_ids: Vec<String> = st.rooms.keys().cloned().collect();
        for room_id in &room_ids {
            st.broadcast_room(
                room_id,
                SERVER_ROOM_CLOSED,
                &RoomClosedPayload {
                    room_id: room_id.clone(),
                    reason: "server_shutdown".to_string(),
                },
            );
            if let Some(room) = st.rooms.get_mut(room_id) {
                room.destroy();
            }
        }
        st.rooms.clear();
        st.room_members.clear();
        st.sessions.clear();
        st.bindings.clear();
        st.chat_last.clear();
        st.grace.clear();
        for socket in st.sockets.values() {
            let _ = socket.tx.send(SocketMessage::Close);
        }
    }
}

fn unix_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

impl ServerState {
    fn host_room(&mut self, socket_id: &str) -> Result<(String, &mut GameRoom), &'static str> {
        let binding = self.bindings.get(socket_id).ok_or("not_in_room")?;
        let room = self.rooms.get_mut(&binding.room_id).ok_or("not_in_room")?;
        if !room.is_host(&binding.player_id) {
            return Err("not_host");
        }
        Ok((binding.room_id.clone(), room))
    }

    pub fn input(&mut self, socket_id: &str, seq: i64, input: &MoveInput) {
        let Some(binding) = self.bindings.get(socket_id).cloned() else {
            return;
        };
        let Some(room) = self.rooms.get_mut(&binding.room_id) else {
            return;
        };
        room.handle_input(&binding.player_id, seq, input);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_host_can_edit_the_roster_and_broadcasts_the_result() {
        let state = AppState::new(crate::allowed_origins(), AdminAuth::from_env(), false);
        let (tx, mut messages) = tokio::sync::mpsc::unbounded_channel();
        state.register_socket("guest", tx, "127.0.0.1".parse().unwrap());
        state.create_room(
            "host",
            &json!({"roomName":"arena","mode":"team","playerName":"host","maxPlayers":4}),
        );
        let host = state.inner.lock().unwrap().bindings["host"].clone();
        state.join_room(
            "guest",
            &json!({"roomId":host.room_id,"playerName":"guest"}),
        );
        while messages.try_recv().is_ok() {}
        let patch = json!({"aiDifficulty":"hard","teams":{(host.player_id):2}});
        state.update_room_settings("guest", &patch);
        assert!(
            matches!(messages.try_recv(), Ok(SocketMessage::Text(s)) if s.contains("not_host"))
        );
        assert_eq!(
            state.inner.lock().unwrap().rooms[&host.room_id].ai_difficulty(),
            crate::sim::types::AiDifficulty::Normal
        );
        state.update_room_settings("host", &patch);
        let SocketMessage::Text(message) = messages.try_recv().unwrap() else {
            panic!()
        };
        let event: Value = serde_json::from_str(&message).unwrap();
        assert_eq!(event["event"], SERVER_ROOM_STATE);
        assert_eq!(event["data"]["aiDifficulty"], "hard");
        assert_eq!(event["data"]["players"][0]["team"], 2);
    }

    #[test]
    fn room_state_reports_password_and_private_rooms_stay_unlisted() {
        let state = AppState::new(crate::allowed_origins(), AdminAuth::from_env(), false);
        let (tx, mut messages) = tokio::sync::mpsc::unbounded_channel();
        state.register_socket("host", tx, "127.0.0.1".parse().unwrap());
        state.create_room(
            "host",
            &json!({"roomName":"arena","playerName":"host","maxPlayers":4,"password":"secret","isPrivate":true}),
        );
        assert!(state.inner.lock().unwrap().build_room_list().is_empty());
        let mut saw_state = false;
        while let Ok(SocketMessage::Text(message)) = messages.try_recv() {
            let event: Value = serde_json::from_str(&message).unwrap();
            if event["event"] == SERVER_ROOM_STATE {
                assert_eq!(event["data"]["hasPassword"], true);
                saw_state = true;
            }
            if event["event"] == SERVER_ROOM_LIST {
                assert_eq!(event["data"]["rooms"].as_array().unwrap().len(), 0);
            }
        }
        assert!(saw_state);
    }
}
#[derive(serde::Deserialize)]
struct WireMessage {
    event: String,
    #[serde(default)]
    data: Value,
}
