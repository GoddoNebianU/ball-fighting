use super::*;

impl World {
    fn find_incoming_threat(&self, index: usize) -> Option<IncomingThreat> {
        let ai = &self.players[index];
        let mut best: Option<IncomingThreat> = None;
        let mut best_time = f64::INFINITY;

        for bullet in &self.bullets {
            if bullet.owner_id == ai.id {
                continue;
            }
            let speed = (bullet.vx * bullet.vx + bullet.vy * bullet.vy).sqrt();
            if speed < 1.0 {
                continue;
            }
            let dir_x = bullet.vx / speed;
            let dir_y = bullet.vy / speed;
            let rel_x = ai.x - bullet.x;
            let rel_y = ai.y - bullet.y;
            let along = rel_x * dir_x + rel_y * dir_y;
            if !(0.0..=DODGE_LOOKAHEAD).contains(&along) {
                continue;
            }
            let cross = rel_x * dir_y - rel_y * dir_x;
            let hit_radius = ARENA.player_radius + bullet.radius;
            if cross.abs() > hit_radius + 10.0 {
                continue;
            }
            let time = along / speed;
            if time < best_time {
                best_time = time;
                best = Some(IncomingThreat {
                    id: bullet.id.clone(),
                    dir_x,
                    dir_y,
                    cross,
                    time,
                });
            }
        }

        best
    }

    pub(super) fn respond_to_threat(
        &mut self,
        index: usize,
        profile: &AiProfile,
        ai_state: &mut AiState,
        input: &mut MoveInput,
    ) -> bool {
        let now = self.server_time;
        let (ai_x, ai_y) = (self.players[index].x, self.players[index].y);
        // ---- Dodge or block the soonest bullet ----
        let mut dodging = false;
        if let Some(threat) = self.find_incoming_threat(index) {
            if ai_state.dodge_threat_id.as_deref() != Some(threat.id.as_str()) {
                ai_state.dodge_threat_id = Some(threat.id);
                ai_state.dodge_react_at = now + profile.reaction_min_ms * 0.35;
                ai_state.dodge_will = self.rng.random() < profile.dodge_chance;
                ai_state.block_will = self.rng.random() < profile.block_chance;
            }
            if now >= ai_state.dodge_react_at {
                let time = threat.time.max(0.02);
                let need = ARENA.player_radius + ARENA.bullet_radius + 8.0;
                let available = ARENA.player_speed * time;
                let first_side = if threat.cross >= 0.0 { 1.0 } else { -1.0 };
                let mut chosen = None;
                for side in [first_side, -first_side] {
                    let dx = -threat.dir_y * side;
                    let dy = threat.dir_x * side;
                    let probe = (available.min(need + 24.0)).max(12.0);
                    if self.path_clear(
                        ai_x,
                        ai_y,
                        ai_x + dx * probe,
                        ai_y + dy * probe,
                        ARENA.player_radius - 1.0,
                    ) {
                        chosen = Some((dx, dy));
                        break;
                    }
                }
                if let Some((dx, dy)) = chosen {
                    if ai_state.dodge_will && available >= need * 0.75 {
                        set_move(input, dx, dy);
                        input.block = false;
                        dodging = true;
                    }
                }
                if !dodging && ai_state.block_will && time < 0.28 {
                    if now >= ai_state.block_until {
                        ai_state.block_until = now + (time * 1000.0).max(120.0);
                    }
                    input.block = true;
                }
            }
        } else {
            ai_state.dodge_threat_id = None;
        }

        dodging
    }
}
