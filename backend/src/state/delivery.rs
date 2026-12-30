use super::*;
use serde::Serialize;

impl ServerState {
    pub(super) fn gameplay<T: Serialize>(
        &mut self,
        room_id: &str,
        event: &str,
        data: &T,
        finished: bool,
    ) {
        let text = wire(event, data);
        self.for_each_recipient(room_id, finished, |socket| socket.event(&text));
    }

    pub(super) fn gameplay_snapshot(
        &mut self,
        room_id: &str,
        snapshot: &crate::sim::types::GameSnapshot,
        finished: bool,
    ) {
        let bytes = crate::snapshot_codec::encode_snapshot(snapshot);
        self.for_each_recipient(room_id, finished, |socket| socket.snapshot(&bytes));
    }

    fn for_each_recipient(
        &mut self,
        room_id: &str,
        finished: bool,
        mut send: impl FnMut(&mut SocketHandle),
    ) {
        if let Some(members) = self.room_members.get(room_id) {
            for id in members {
                if let Some(socket) = self.sockets.get_mut(id) {
                    if finished {
                        socket.fallback();
                    }
                    send(socket);
                }
            }
        }
    }

    pub(super) fn send_snapshot(
        &self,
        socket_id: &str,
        snapshot: &crate::sim::types::GameSnapshot,
    ) {
        let bytes = crate::snapshot_codec::encode_snapshot(snapshot);
        if let Some(socket) = self.sockets.get(socket_id) {
            let _ = socket.tx.send(SocketMessage::Binary(bytes));
        }
    }

    pub(super) fn send_text(&self, socket_id: &str, payload: String) {
        if let Some(socket) = self.sockets.get(socket_id) {
            let _ = socket.tx.send(SocketMessage::Text(payload));
        }
    }

    pub(super) fn send_event<T: Serialize>(&self, socket_id: &str, event: &str, data: &T) {
        self.send_text(socket_id, wire(event, data));
    }

    pub(super) fn broadcast_room<T: Serialize>(&self, room_id: &str, event: &str, data: &T) {
        let payload = wire(event, data);
        if let Some(members) = self.room_members.get(room_id) {
            for socket_id in members {
                if let Some(socket) = self.sockets.get(socket_id) {
                    let _ = socket.tx.send(SocketMessage::Text(payload.clone()));
                }
            }
        }
    }

    pub(super) fn broadcast_all<T: Serialize>(&self, event: &str, data: &T) {
        let payload = wire(event, data);
        for socket in self.sockets.values() {
            let _ = socket.tx.send(SocketMessage::Text(payload.clone()));
        }
    }

    pub(super) fn emit_error(&self, socket_id: &str, code: &str) {
        self.send_event(
            socket_id,
            SERVER_ROOM_ERROR,
            &RoomErrorPayload {
                error: code.to_string(),
            },
        );
    }

    pub(super) fn broadcast_room_list(&self) {
        let payload = RoomListPayload {
            rooms: self.build_room_list(),
        };
        self.broadcast_all(SERVER_ROOM_LIST, &payload);
    }

    pub(super) fn build_room_list(&self) -> Vec<RoomListEntry> {
        self.rooms
            .iter()
            .filter(|(_, room)| !room.is_private())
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

    pub(super) fn broadcast_room_state(&self, room_id: &str) {
        let Some(room) = self.rooms.get(room_id) else {
            return;
        };
        let payload = RoomStatePayload {
            mode: room.mode(),
            map_id: room.map_id(),
            room_id: room_id.to_string(),
            room_name: room.name().to_string(),
            has_password: room.has_password(),
            max_players: room.max_players(),
            ai_difficulty: room.ai_difficulty(),
            ai_difficulties: room.ai_difficulties().to_vec(),
            allow_ai_takeover: room.allow_ai_takeover(),
            host_id: room.host_id().map(str::to_string),
            status: room.status(),
            players: room.players_info(),
        };
        self.broadcast_room(room_id, SERVER_ROOM_STATE, &payload);
    }
}
