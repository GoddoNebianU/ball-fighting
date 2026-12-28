use super::*;
use crate::sim::config::ARENA;
use std::time::Duration;

pub fn spawn_heartbeat(state: Arc<AppState>) {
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

fn spawn_room_loop(state: Arc<AppState>, room_id: String) {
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
            let finished = output.game_over.is_some();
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
