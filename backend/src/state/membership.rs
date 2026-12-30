use super::*;
use crate::rng;
use crate::room::RoomPlayerConfig;
use crate::sim::config::ARENA;
use crate::sim::types::AiDifficulty;

const MAX_ROOM_NAME: usize = 24;
const MAX_PASSWORD: usize = 32;
const MAX_PLAYER_NAME: usize = 20;

impl AppState {
    pub(super) fn create_room(&self, socket_id: &str, data: &Value) {
        let mut st = self.inner.lock().unwrap();
        if st.bindings.contains_key(socket_id) {
            st.emit_error(socket_id, "already_in_room");
            return;
        }
        let Some(room_name) = sanitize_text(data.get("roomName"), MAX_ROOM_NAME) else {
            st.emit_error(socket_id, "invalid_request");
            return;
        };
        let Some(player_name) = sanitize_text(data.get("playerName"), MAX_PLAYER_NAME) else {
            st.emit_error(socket_id, "invalid_request");
            return;
        };

        let password = sanitize_password(data.get("password"));
        let max_players = sanitize_max_players(data.get("maxPlayers"));
        let ai_difficulty = sanitize_ai_difficulty(data.get("aiDifficulty"));
        let allow_ai_takeover = sanitize_allow_ai_takeover(data.get("allowAiTakeover"));

        let room_id = format!("room_{}", short_id());
        let player_id = format!("player_{}", short_id());
        let mut room = GameRoom::new(
            room_id.clone(),
            room_name,
            password,
            max_players,
            ai_difficulty,
            allow_ai_takeover,
        );
        use crate::sim::types::GameMode;
        let mode = match data.get("mode").and_then(Value::as_str) {
            Some("team") => GameMode::Team,
            Some("zombie") => GameMode::Zombie,
            _ => GameMode::Ffa,
        };
        if let Some(value) = data.get("aiDifficulties") {
            if !serde_json::from_value(value.clone())
                .is_ok_and(|tiers| room.set_ai_difficulties(tiers))
            {
                st.emit_error(socket_id, "invalid_request");
                return;
            }
        }
        room.set_private(
            data.get("isPrivate")
                .and_then(Value::as_bool)
                .unwrap_or(false),
        );
        room.configure(mode);
        if !room.add_player(player_id.clone(), player_config(data, player_name), true) {
            st.emit_error(socket_id, "room_full");
            return;
        }
        let token = st.bind_member(socket_id, &room_id, &player_id);
        let payload = membership(&room, player_id, token);
        st.rooms.insert(room_id.clone(), room);
        st.send_event(socket_id, SERVER_ROOM_CREATED, &payload);
        st.broadcast_room_state(&room_id);
        st.broadcast_room_list();
    }

    pub(super) fn join_room(&self, socket_id: &str, data: &Value) {
        let mut st = self.inner.lock().unwrap();
        if st.bindings.contains_key(socket_id) {
            st.emit_error(socket_id, "already_in_room");
            return;
        }
        let Some(room_id) = data.get("roomId").and_then(Value::as_str) else {
            st.emit_error(socket_id, "invalid_request");
            return;
        };
        let Some(player_name) = sanitize_text(data.get("playerName"), MAX_PLAYER_NAME) else {
            st.emit_error(socket_id, "invalid_request");
            return;
        };

        let (status, mid_game) = {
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
            (status, mid_game)
        };

        let player_id = format!("player_{}", short_id());
        let config = player_config(data, player_name);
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
        let token = st.bind_member(socket_id, room_id, &player_id);
        let room = &st.rooms[room_id];
        let player = room.player_info(&player_id);
        let payload = membership(room, player_id.clone(), token);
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

    pub(super) fn leave_room(&self, socket_id: &str) {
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

    pub(super) fn resume_session(&self, socket_id: &str, data: &Value) {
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

        st.attach_socket(socket_id, &session.room_id, &session.player_id, token);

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
            has_password: room.has_password(),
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

fn sanitize_text(value: Option<&Value>, max_length: usize) -> Option<String> {
    sanitize_name(value, max_length).map(|text| crate::moderation::filter_text(&text))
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
    rand::random_range(0..0xffffff)
}

fn membership(room: &GameRoom, player_id: String, session_token: String) -> RoomJoinedPayload {
    let status = room.status();
    RoomJoinedPayload {
        mode: room.mode(),
        map_id: room.map_id(),
        room_id: room.id().to_owned(),
        room_name: room.name().to_owned(),
        has_password: room.has_password(),
        max_players: room.max_players(),
        players: room.players_info(),
        is_host: room.is_host(&player_id),
        your_player_id: player_id,
        session_token,
        status,
        allow_ai_takeover: room.allow_ai_takeover(),
        snapshot: (status == GameStatus::Playing).then(|| room.get_snapshot()),
        map: matches!(status, GameStatus::Playing | GameStatus::Countdown).then(|| room.map()),
    }
}

fn player_config(data: &Value, name: String) -> RoomPlayerConfig {
    RoomPlayerConfig {
        name,
        color: sanitize_color(data.get("color")),
        skin: data
            .get("skin")
            .and_then(Value::as_u64)
            .and_then(|s| u8::try_from(s).ok())
            .unwrap_or_default(),
    }
}
impl ServerState {
    fn bind_member(&mut self, socket_id: &str, room_id: &str, player_id: &str) -> String {
        let token = rng::uuid();
        self.sessions.insert(
            token.clone(),
            SessionRecord {
                player_id: player_id.into(),
                room_id: room_id.into(),
            },
        );
        self.attach_socket(socket_id, room_id, player_id, &token);
        token
    }

    fn attach_socket(&mut self, socket_id: &str, room_id: &str, player_id: &str, token: &str) {
        self.bindings.insert(
            socket_id.into(),
            SocketBinding {
                player_id: player_id.into(),
                room_id: room_id.into(),
                token: token.into(),
            },
        );
        self.room_members
            .entry(room_id.into())
            .or_default()
            .insert(socket_id.into());
    }

    pub(super) fn clear_grace(&mut self, player_id: &str) {
        self.grace.remove(player_id);
    }

    pub(super) fn detach_player(
        &mut self,
        player_id: &str,
        room_id: &str,
        token: &str,
        emit_leave: bool,
    ) {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn player_config_keeps_skin_and_limits_color_to_rgb() {
        let data = json!({"skin":7,"color":0x12345678});
        let cfg = player_config(&data, "Player".into());
        assert_eq!(cfg.skin, 7);
        assert_eq!(cfg.color, 0x345678);
        assert_eq!(player_config(&json!({"skin":256}), "P".into()).skin, 0);
    }

    #[test]
    fn accepts_twenty_char_usernames_and_filters_profanity() {
        let name = "TwentyCharUsernameXY";
        assert_eq!(name.len(), 20);
        assert_eq!(
            sanitize_name(Some(&json!(name)), MAX_PLAYER_NAME).as_deref(),
            Some(name)
        );
        let filtered = sanitize_text(Some(&json!("fucking player")), MAX_PLAYER_NAME).unwrap();
        assert!(!filtered.to_ascii_lowercase().contains("fuck"));
    }
}
