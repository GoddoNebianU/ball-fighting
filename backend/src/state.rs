use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{json, Value};
use tokio::sync::{broadcast, mpsc::UnboundedSender};

use crate::admin::{AdminAuth, GeoCache};
use crate::protocol::*;
use crate::rng;
use crate::room::{GameRoom, RoomPlayerConfig, COUNTDOWN_SECONDS};
use crate::sim::config::ARENA;
use crate::sim::types::{AiDifficulty, GameStatus, MoveInput};

const DISCONNECT_GRACE_MS: u64 = 30_000;
const MAX_ROOM_NAME: usize = 24;
const MAX_PASSWORD: usize = 32;
const MAX_PLAYER_NAME: usize = 16;
const MAX_CHAT_MESSAGE: usize = 120;
const CHAT_INTERVAL_MS: u64 = 600;
const INBOUND_RATE_LIMIT: u32 = 200;
const INBOUND_RATE_WINDOW_MS: u64 = 1000;
const HEARTBEAT_INTERVAL_MS: u64 = 10_000;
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
    pub last_ping_at: Option<Instant>,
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
    pub allowed_origins: HashSet<String>,
    pub admin: AdminAuth,
    pub admin_tx: broadcast::Sender<String>,
    pub geo: Mutex<GeoCache>,
    pub geo_enabled: bool,
}

impl AppState {
    pub fn new(allowed_origins: HashSet<String>, admin: AdminAuth, geo_enabled: bool) -> Arc<Self> {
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

        let status = room.status();
        if matches!(status, GameStatus::Playing | GameStatus::Finished) {
            room.mark_connected(&binding.player_id, false);
            if room.is_host(&binding.player_id) {
                room.transfer_host();
            }
            let room_id = binding.room_id.clone();
            let player_id = binding.player_id.clone();
            let token = binding.token.clone();
            st.broadcast_room_state(&room_id);
            st.broadcast_room_list();

            st.clear_grace(&player_id);
            st.grace_generation = st.grace_generation.wrapping_add(1);
            let generation = st.grace_generation;
            st.grace
                .insert(player_id.clone(), GraceEntry { generation });
            drop(st);
            spawn_grace_expiry(Arc::clone(self), player_id, room_id, token, generation);
            return;
        }

        // Waiting/countdown rooms also keep the player for the grace window:
        // a one-second blip must not erase a session or a held host slot.
        room.mark_connected(&binding.player_id, false);
        let room_id = binding.room_id.clone();
        let player_id = binding.player_id.clone();
        let token = binding.token.clone();
        st.broadcast_room_state(&room_id);
        st.broadcast_room_list();
        st.clear_grace(&player_id);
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
            CLIENT_PONG => self.handle_pong(socket_id),
            CLIENT_ROOM_CREATE => self.create_room(socket_id, &parsed.data),
            CLIENT_ROOM_JOIN => self.join_room(socket_id, &parsed.data),
            CLIENT_ROOM_LEAVE => self.leave_room(socket_id),
            CLIENT_ROOM_LIST => self.list_rooms(socket_id),
            CLIENT_ROOM_CHAT => self.handle_chat(socket_id, &parsed.data),
            CLIENT_ROOM_SETTINGS => self.update_room_settings(socket_id, &parsed.data),
            CLIENT_SHOP_BUY => self.handle_shop_buy(socket_id, &parsed.data),
            CLIENT_GAME_START => self.start_game(socket_id),
            CLIENT_GAME_RESTART => self.restart_game(socket_id),
            CLIENT_PLAYER_INPUT => self.handle_input(socket_id, &parsed.data),
            CLIENT_SESSION_RESUME => self.resume_session(socket_id, &parsed.data),
            _ => {}
        }
    }

    fn handle_pong(&self, socket_id: &str) {
        let mut st = self.inner.lock().unwrap();
        if let Some(socket) = st.sockets.get_mut(socket_id) {
            if let Some(sent_at) = socket.last_ping_at.take() {
                socket.rtt_ms = sent_at.elapsed().as_secs_f64() * 1000.0;
            }
        }
    }

    pub fn heartbeat(&self) {
        let mut st = self.inner.lock().unwrap();
        let now = Instant::now();
        let now_ms = unix_ms();
        let mut stale = Vec::new();
        for (socket_id, socket) in st.sockets.iter_mut() {
            if now.duration_since(socket.last_seen).as_millis() as u64 > HEARTBEAT_TIMEOUT_MS {
                stale.push(socket_id.clone());
                continue;
            }
            socket.last_ping_at = Some(now);
            let _ = socket.tx.send(SocketMessage::Text(wire(
                SERVER_PING,
                &json!({ "t": now_ms, "rttMs": socket.rtt_ms.round() }),
            )));
        }
        for socket_id in stale {
            if let Some(socket) = st.sockets.get(&socket_id) {
                let _ = socket.tx.send(SocketMessage::Close);
            }
            st.sockets.remove(&socket_id);
        }
    }

    fn create_room(&self, socket_id: &str, data: &Value) {
        let mut st = self.inner.lock().unwrap();
        if st.bindings.contains_key(socket_id) {
            st.emit_error(socket_id, "already_in_room");
            return;
        }
        let Some(room_name) = sanitize_name(data.get("roomName"), MAX_ROOM_NAME) else {
            st.emit_error(socket_id, "invalid_request");
            return;
        };
        let Some(player_name) = sanitize_name(data.get("playerName"), MAX_PLAYER_NAME) else {
            st.emit_error(socket_id, "invalid_request");
            return;
        };

        let password = sanitize_password(data.get("password"));
        let max_players = sanitize_max_players(data.get("maxPlayers"));
        let ai_difficulty = sanitize_ai_difficulty(data.get("aiDifficulty"));
        let allow_ai_takeover = sanitize_allow_ai_takeover(data.get("allowAiTakeover"));
        let color = sanitize_color(data.get("color"));

        let room_id = format!("room_{}", short_id());
        let player_id = format!("player_{}", short_id());
        let mut room = GameRoom::new(
            room_id.clone(),
            room_name.clone(),
            password.clone(),
            max_players,
            ai_difficulty,
            allow_ai_takeover,
        );
        use crate::sim::types::GameMode;
        let mode = match data.get("mode").and_then(Value::as_str) {
            Some("team") => GameMode::Team,
            Some("bomb") => GameMode::Bomb,
            _ => GameMode::Ffa,
        };
        let season = if data.get("mapId").and_then(Value::as_str) == Some("winter") {
            "winter"
        } else {
            "summer"
        };
        room.configure(mode, season);
        if !room.add_player(
            player_id.clone(),
            RoomPlayerConfig {
                skin: data
                    .get("skin")
                    .and_then(Value::as_u64)
                    .filter(|s| *s < 4)
                    .unwrap_or_default() as u8,
                name: player_name,
                color,
            },
            true,
        ) {
            st.emit_error(socket_id, "room_full");
            return;
        }
        let token = rng::uuid();
        st.sessions.insert(
            token.clone(),
            SessionRecord {
                player_id: player_id.clone(),
                room_id: room_id.clone(),
            },
        );
        st.bindings.insert(
            socket_id.to_string(),
            SocketBinding {
                player_id: player_id.clone(),
                room_id: room_id.clone(),
                token: token.clone(),
            },
        );
        st.room_members
            .entry(room_id.clone())
            .or_default()
            .insert(socket_id.to_string());

        let payload = RoomCreatedPayload {
            mode: room.mode(),
            map_id: room.map_id(),
            room_id: room_id.clone(),
            room_name: room_name.clone(),
            has_password: room.has_password(),
            max_players,
            players: room.players_info(),
            your_player_id: player_id,
            is_host: true,
            session_token: token,
            status: room.status(),
            allow_ai_takeover,
        };
        st.rooms.insert(room_id.clone(), room);
        st.send_event(socket_id, SERVER_ROOM_CREATED, &payload);
        st.broadcast_room_state(&room_id);
        st.broadcast_room_list();
    }

    fn join_room(&self, socket_id: &str, data: &Value) {
        let mut st = self.inner.lock().unwrap();
        if st.bindings.contains_key(socket_id) {
            st.emit_error(socket_id, "already_in_room");
            return;
        }
        let Some(room_id) = data.get("roomId").and_then(Value::as_str) else {
            st.emit_error(socket_id, "invalid_request");
            return;
        };
        let Some(player_name) = sanitize_name(data.get("playerName"), MAX_PLAYER_NAME) else {
            st.emit_error(socket_id, "invalid_request");
            return;
        };

        let (status, allow_ai_takeover, mid_game) = {
            let Some(room) = st.rooms.get(room_id) else {
                st.emit_error(socket_id, "room_not_found");
                return;
            };
            if !room.check_password(sanitize_password(data.get("password")).as_deref()) {
                st.emit_error(socket_id, "wrong_password");
                return;
            }
            let status = room.status();
            let mid_game = matches!(status, GameStatus::Playing | GameStatus::Countdown);
            if mid_game {
                // Mid-game joins are only possible by taking over an AI slot.
                if !room.allow_ai_takeover() {
                    st.emit_error(socket_id, "game_already_started");
                    return;
                }
                if !room.can_take_over_ai() {
                    st.emit_error(socket_id, "room_full");
                    return;
                }
            } else if room.is_full() {
                st.emit_error(socket_id, "room_full");
                return;
            }
            (status, room.allow_ai_takeover(), mid_game)
        };

        let color = sanitize_color(data.get("color"));
        let player_id = format!("player_{}", short_id());
        let config = RoomPlayerConfig {
            skin: data
                .get("skin")
                .and_then(Value::as_u64)
                .filter(|s| *s < 4)
                .unwrap_or_default() as u8,
            name: player_name,
            color,
        };
        let added = {
            let Some(room) = st.rooms.get_mut(room_id) else {
                return;
            };
            if mid_game {
                room.takeover_ai(player_id.clone(), config)
            } else {
                room.add_player(player_id.clone(), config, false)
            }
        };
        if !added {
            st.emit_error(socket_id, "room_full");
            return;
        }
        let token = rng::uuid();
        st.sessions.insert(
            token.clone(),
            SessionRecord {
                player_id: player_id.clone(),
                room_id: room_id.to_string(),
            },
        );
        st.bindings.insert(
            socket_id.to_string(),
            SocketBinding {
                player_id: player_id.clone(),
                room_id: room_id.to_string(),
                token: token.clone(),
            },
        );
        st.room_members
            .entry(room_id.to_string())
            .or_default()
            .insert(socket_id.to_string());

        let (player, payload) = {
            let Some(room) = st.rooms.get(room_id) else {
                return;
            };
            let snapshot = matches!(status, GameStatus::Playing).then(|| room.get_snapshot());
            let map = mid_game.then(|| room.map());
            (
                room.player_info(&player_id),
                RoomJoinedPayload {
                    mode: room.mode(),
                    map_id: room.map_id(),
                    room_id: room_id.to_string(),
                    room_name: room.name().to_string(),
                    has_password: room.has_password(),
                    max_players: room.max_players(),
                    players: room.players_info(),
                    your_player_id: player_id.clone(),
                    is_host: false,
                    session_token: token,
                    status,
                    allow_ai_takeover,
                    snapshot,
                    map,
                },
            )
        };
        st.send_event(socket_id, SERVER_ROOM_JOINED, &payload);
        if status == GameStatus::Playing {
            st.offer(socket_id);
        }
        if let Some(player) = player {
            st.broadcast_room(
                room_id,
                SERVER_ROOM_PLAYER_JOINED,
                &RoomPlayerJoinedPayload { player_id, player },
            );
        }
        st.broadcast_room_state(room_id);
        st.broadcast_room_list();
    }

    fn leave_room(&self, socket_id: &str) {
        let mut st = self.inner.lock().unwrap();
        let Some(binding) = st.bindings.remove(socket_id) else {
            return;
        };
        st.stop_transport(socket_id);
        st.clear_grace(&binding.player_id);
        if let Some(members) = st.room_members.get_mut(&binding.room_id) {
            members.remove(socket_id);
        }
        if !st.rooms.contains_key(&binding.room_id) {
            st.sessions.remove(&binding.token);
            return;
        }
        st.detach_player(&binding.player_id, &binding.room_id, &binding.token, true);
    }

    fn resume_session(&self, socket_id: &str, data: &Value) {
        let mut st = self.inner.lock().unwrap();
        let Some(token) = data.get("token").and_then(Value::as_str) else {
            st.emit_error(socket_id, "room_not_found");
            return;
        };
        if st.bindings.contains_key(socket_id) {
            st.emit_error(socket_id, "already_in_room");
            return;
        }
        let Some(session) = st.sessions.get(token).cloned() else {
            st.emit_error(socket_id, "room_not_found");
            return;
        };
        let Some(room) = st.rooms.get(&session.room_id) else {
            st.sessions.remove(token);
            st.emit_error(socket_id, "room_not_found");
            return;
        };
        if room.player_info(&session.player_id).is_none() {
            st.sessions.remove(token);
            st.emit_error(socket_id, "room_not_found");
            return;
        }

        st.clear_grace(&session.player_id);

        let stale_sockets: Vec<String> = st
            .bindings
            .iter()
            .filter(|(_, binding)| binding.player_id == session.player_id)
            .map(|(id, _)| id.clone())
            .collect();
        for stale_socket in stale_sockets {
            st.stop_transport(&stale_socket);
            st.bindings.remove(&stale_socket);
            if let Some(members) = st.room_members.get_mut(&session.room_id) {
                members.remove(&stale_socket);
            }
        }

        st.room_members
            .entry(session.room_id.clone())
            .or_default()
            .insert(socket_id.to_string());
        st.sessions.insert(
            token.to_string(),
            SessionRecord {
                player_id: session.player_id.clone(),
                room_id: session.room_id.clone(),
            },
        );
        st.bindings.insert(
            socket_id.to_string(),
            SocketBinding {
                player_id: session.player_id.clone(),
                room_id: session.room_id.clone(),
                token: token.to_string(),
            },
        );

        let Some(room) = st.rooms.get_mut(&session.room_id) else {
            return;
        };
        room.mark_connected(&session.player_id, true);
        if room.host_id().is_none() {
            room.transfer_host();
        }

        let status = room.status();
        let snapshot = room.get_snapshot();
        let payload = RoomResumedPayload {
            mode: room.mode(),
            map_id: room.map_id(),
            room_id: room.id().to_string(),
            room_name: room.name().to_string(),
            max_players: room.max_players(),
            players: room.players_info(),
            your_player_id: session.player_id.clone(),
            is_host: room.is_host(&session.player_id),
            status,
            allow_ai_takeover: room.allow_ai_takeover(),
            snapshot: if matches!(status, GameStatus::Playing | GameStatus::Finished) {
                Some(snapshot.clone())
            } else {
                None
            },
            map: room.map(),
        };
        let room_id = session.room_id.clone();
        st.send_event(socket_id, SERVER_ROOM_RESUMED, &payload);
        if status == GameStatus::Playing {
            st.offer(socket_id);
        }
        st.broadcast_room_state(&room_id);
        st.broadcast_room_list();
        st.send_snapshot(socket_id, &snapshot);
    }

    fn start_game(self: &Arc<Self>, socket_id: &str) {
        let mut st = self.inner.lock().unwrap();
        let Some(binding) = st.bindings.get(socket_id).cloned() else {
            st.emit_error(socket_id, "not_in_room");
            return;
        };
        let Some(room) = st.rooms.get_mut(&binding.room_id) else {
            st.emit_error(socket_id, "not_in_room");
            return;
        };
        if !room.is_host(&binding.player_id) {
            st.emit_error(socket_id, "not_host");
            return;
        }
        let Some(generation) = room.start_game() else {
            return;
        };
        let room_id = binding.room_id.clone();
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

    fn restart_game(self: &Arc<Self>, socket_id: &str) {
        let mut st = self.inner.lock().unwrap();
        let Some(binding) = st.bindings.get(socket_id).cloned() else {
            st.emit_error(socket_id, "not_in_room");
            return;
        };
        let Some(room) = st.rooms.get_mut(&binding.room_id) else {
            st.emit_error(socket_id, "not_in_room");
            return;
        };
        if !room.is_host(&binding.player_id) {
            st.emit_error(socket_id, "not_host");
            return;
        }
        let Some(generation) = room.restart_game() else {
            st.emit_error(socket_id, "invalid_request");
            return;
        };
        let room_id = binding.room_id.clone();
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
        let message: String = message.trim().chars().take(MAX_CHAT_MESSAGE).collect();
        if message.is_empty() {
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
        let Some(binding) = st.bindings.get(socket_id).cloned() else {
            st.emit_error(socket_id, "not_in_room");
            return;
        };
        let Some(room) = st.rooms.get_mut(&binding.room_id) else {
            st.emit_error(socket_id, "not_in_room");
            return;
        };
        if !room.is_host(&binding.player_id) {
            st.emit_error(socket_id, "not_host");
            return;
        }
        if !serde_json::from_value::<RoomSettings>(data.clone())
            .is_ok_and(|settings| room.update_settings(settings))
        {
            st.emit_error(socket_id, "invalid_request");
            return;
        }
        let room_id = binding.room_id.clone();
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

fn short_id() -> String {
    rng::uuid().chars().take(8).collect()
}

fn sanitize_name(value: Option<&Value>, max_length: usize) -> Option<String> {
    let value = value?.as_str()?;
    let trimmed = value.trim();
    let length = trimmed.chars().count();
    if length < 1 || length > max_length {
        return None;
    }
    Some(trimmed.to_string())
}

fn sanitize_password(value: Option<&Value>) -> Option<String> {
    let value = value?.as_str()?.trim();
    if value.is_empty() {
        return None;
    }
    Some(value.chars().take(MAX_PASSWORD).collect())
}

fn sanitize_max_players(value: Option<&Value>) -> usize {
    let Some(value) = value.and_then(Value::as_f64) else {
        return ARENA.default_players;
    };
    if !value.is_finite() {
        return ARENA.default_players;
    }
    (value.floor() as i64).clamp(2, ARENA.max_players as i64) as usize
}

fn sanitize_allow_ai_takeover(value: Option<&Value>) -> bool {
    value.and_then(Value::as_bool).unwrap_or(true)
}

fn sanitize_ai_difficulty(value: Option<&Value>) -> AiDifficulty {
    match value.and_then(Value::as_str) {
        Some("easy") => AiDifficulty::Easy,
        Some("hard") => AiDifficulty::Hard,
        _ => AiDifficulty::Normal,
    }
}

fn sanitize_color(value: Option<&Value>) -> u32 {
    if let Some(value) = value.and_then(Value::as_f64) {
        if value.is_finite() {
            return (value.floor() as i64 as u32) & 0xffffff;
        }
    }
    rng::random_u32(0xffffff)
}

#[derive(serde::Deserialize)]
struct WireMessage {
    event: String,
    #[serde(default)]
    data: Value,
}

impl ServerState {
    pub fn input(&mut self, socket_id: &str, seq: i64, input: &MoveInput) {
        let Some(binding) = self.bindings.get(socket_id).cloned() else {
            return;
        };
        let Some(room) = self.rooms.get_mut(&binding.room_id) else {
            return;
        };
        room.handle_input(&binding.player_id, seq, input);
    }

    fn gameplay<T: Serialize>(&mut self, room_id: &str, event: &str, data: &T, finished: bool) {
        let text = wire(event, data);
        if let Some(members) = self.room_members.get(room_id) {
            for id in members {
                if let Some(socket) = self.sockets.get_mut(id) {
                    if finished {
                        socket.fallback();
                    }
                    socket.event(&text);
                }
            }
        }
    }

    fn gameplay_snapshot(
        &mut self,
        room_id: &str,
        snapshot: &crate::sim::types::GameSnapshot,
        finished: bool,
    ) {
        let bytes = crate::snapshot_codec::encode_snapshot(snapshot);
        if let Some(members) = self.room_members.get(room_id) {
            for id in members {
                if let Some(socket) = self.sockets.get_mut(id) {
                    if finished {
                        socket.fallback();
                    }
                    socket.snapshot(&bytes);
                }
            }
        }
    }

    fn send_snapshot(&self, socket_id: &str, snapshot: &crate::sim::types::GameSnapshot) {
        let bytes = crate::snapshot_codec::encode_snapshot(snapshot);
        if let Some(socket) = self.sockets.get(socket_id) {
            let _ = socket.tx.send(SocketMessage::Binary(bytes));
        }
    }

    fn send_text(&self, socket_id: &str, payload: String) {
        if let Some(socket) = self.sockets.get(socket_id) {
            let _ = socket.tx.send(SocketMessage::Text(payload));
        }
    }

    fn send_event<T: Serialize>(&self, socket_id: &str, event: &str, data: &T) {
        self.send_text(socket_id, wire(event, data));
    }

    fn broadcast_room<T: Serialize>(&self, room_id: &str, event: &str, data: &T) {
        let payload = wire(event, data);
        if let Some(members) = self.room_members.get(room_id) {
            for socket_id in members {
                if let Some(socket) = self.sockets.get(socket_id) {
                    let _ = socket.tx.send(SocketMessage::Text(payload.clone()));
                }
            }
        }
    }

    fn broadcast_all<T: Serialize>(&self, event: &str, data: &T) {
        let payload = wire(event, data);
        for socket in self.sockets.values() {
            let _ = socket.tx.send(SocketMessage::Text(payload.clone()));
        }
    }

    fn emit_error(&self, socket_id: &str, code: &str) {
        self.send_event(
            socket_id,
            SERVER_ROOM_ERROR,
            &RoomErrorPayload {
                error: code.to_string(),
            },
        );
    }

    fn broadcast_room_list(&self) {
        let payload = RoomListPayload {
            rooms: self.build_room_list(),
        };
        self.broadcast_all(SERVER_ROOM_LIST, &payload);
    }

    fn build_room_list(&self) -> Vec<RoomListEntry> {
        self.rooms
            .iter()
            .map(|(room_id, room)| RoomListEntry {
                mode: room.mode(),
                map_id: room.map_id(),
                id: room_id.clone(),
                name: room.name().to_string(),
                has_password: room.has_password(),
                player_count: room.player_count(),
                can_take_over_ai: room.can_take_over_ai(),
                max_players: room.max_players(),
                status: room.status(),
            })
            .collect()
    }

    fn broadcast_room_state(&self, room_id: &str) {
        let Some(room) = self.rooms.get(room_id) else {
            return;
        };
        let payload = RoomStatePayload {
            mode: room.mode(),
            map_id: room.map_id(),
            room_id: room_id.to_string(),
            room_name: room.name().to_string(),
            max_players: room.max_players(),
            ai_difficulty: room.ai_difficulty(),
            allow_ai_takeover: room.allow_ai_takeover(),
            host_id: room.host_id().map(str::to_string),
            status: room.status(),
            players: room.players_info(),
        };
        self.broadcast_room(room_id, SERVER_ROOM_STATE, &payload);
    }

    fn clear_grace(&mut self, player_id: &str) {
        self.grace.remove(player_id);
    }

    fn detach_player(&mut self, player_id: &str, room_id: &str, token: &str, emit_leave: bool) {
        self.clear_grace(player_id);
        self.sessions.remove(token);
        let player_name = self
            .rooms
            .get(room_id)
            .and_then(|room| room.player_info(player_id))
            .map(|info| info.name)
            .unwrap_or_default();

        let stale_sockets: Vec<String> = self
            .bindings
            .iter()
            .filter(|(_, binding)| binding.player_id == player_id)
            .map(|(id, _)| id.clone())
            .collect();
        for stale_socket in stale_sockets {
            self.stop_transport(&stale_socket);
            self.bindings.remove(&stale_socket);
            if let Some(members) = self.room_members.get_mut(room_id) {
                members.remove(&stale_socket);
            }
        }

        let empty = {
            let Some(room) = self.rooms.get_mut(room_id) else {
                return;
            };
            if room.is_host(player_id) {
                room.transfer_host();
            }
            room.remove_player(player_id);
            let empty = room.player_count() == 0;
            if empty {
                room.destroy();
            }
            empty
        };

        if emit_leave {
            self.broadcast_room(
                room_id,
                SERVER_ROOM_PLAYER_LEFT,
                &RoomPlayerLeftPayload {
                    player_id: player_id.to_string(),
                    player_name,
                },
            );
        }

        if empty {
            self.broadcast_room(
                room_id,
                SERVER_ROOM_CLOSED,
                &RoomClosedPayload {
                    room_id: room_id.to_string(),
                    reason: "empty".to_string(),
                },
            );
            self.rooms.remove(room_id);
            self.room_members.remove(room_id);
        } else {
            self.broadcast_room_state(room_id);
        }
        self.broadcast_room_list();
    }
}

pub fn spawn_heartbeat(state: std::sync::Arc<AppState>) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_millis(HEARTBEAT_INTERVAL_MS));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            interval.tick().await;
            state.heartbeat();
        }
    });
}

pub fn spawn_grace_expiry(
    state: Arc<AppState>,
    player_id: String,
    room_id: String,
    token: String,
    generation: u64,
) {
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(DISCONNECT_GRACE_MS)).await;
        let mut st = state.inner.lock().unwrap();
        let matches = st
            .grace
            .get(&player_id)
            .is_some_and(|entry| entry.generation == generation);
        if !matches {
            return;
        }
        st.grace.remove(&player_id);
        st.detach_player(&player_id, &room_id, &token, true);
    });
}

pub fn spawn_room_loop(state: Arc<AppState>, room_id: String) {
    tokio::spawn(async move {
        let mut interval =
            tokio::time::interval(Duration::from_micros(1_000_000 / ARENA.tick_rate as u64));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            interval.tick().await;
            let mut st = state.inner.lock().unwrap();
            let Some(room) = st.rooms.get_mut(&room_id) else {
                break;
            };
            if !room.loop_running() {
                break;
            }
            let output = room.tick(Instant::now());
            let finished = output.finished;
            if let Some(snapshot) = output.snapshot {
                st.gameplay_snapshot(&room_id, &snapshot, finished);
            }
            if let Some(events) = output.events {
                st.gameplay(&room_id, SERVER_GAME_EVENTS, &events, finished);
            }
            if let Some(game_over) = output.game_over {
                st.broadcast_room(&room_id, SERVER_GAME_OVER, &game_over);
            }
            if finished {
                st.broadcast_room_state(&room_id);
                st.broadcast_room_list();
                break;
            }
        }
    });
}

pub fn spawn_countdown(state: Arc<AppState>, room_id: String, generation: u64) {
    tokio::spawn(async move {
        for remaining in (1..COUNTDOWN_SECONDS).rev() {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let st = state.inner.lock().unwrap();
            let Some(room) = st.rooms.get(&room_id) else {
                return;
            };
            if room.countdown_generation() != generation || room.status() != GameStatus::Countdown {
                return;
            }
            st.broadcast_room(
                &room_id,
                SERVER_GAME_STARTING,
                &GameStartingPayload {
                    countdown: remaining,
                    map: room.map(),
                },
            );
        }

        tokio::time::sleep(Duration::from_secs(1)).await;
        let started = {
            let mut st = state.inner.lock().unwrap();
            let Some(room) = st.rooms.get_mut(&room_id) else {
                return;
            };
            if room.countdown_generation() != generation || room.status() != GameStatus::Countdown {
                return;
            }
            let Some(payload) = room.begin_match() else {
                return;
            };
            room.mark_loop_running();
            st.broadcast_room(&room_id, SERVER_GAME_STARTED, &payload);
            for id in st.room_members.get(&room_id).cloned().unwrap_or_default() {
                st.offer(&id);
            }
            st.broadcast_room_state(&room_id);
            st.broadcast_room_list();
            true
        };
        if started {
            spawn_room_loop(state, room_id);
        }
    });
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
            AiDifficulty::Normal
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
}
