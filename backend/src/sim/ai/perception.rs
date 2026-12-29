use super::*;

impl World {
    fn can_spot(
        &self,
        observer: &super::super::types::SimPlayer,
        target: &super::super::types::SimPlayer,
    ) -> bool {
        self.shot_clear(observer, target) && !self.concealed(observer, target)
    }
    pub(super) fn count_visible_enemies(&self, index: usize, profile: &AiProfile) -> usize {
        let ai = &self.players[index];
        let sight_sq = profile.sight_range * profile.sight_range;
        self.players
            .iter()
            .enumerate()
            .filter(|(other_index, other)| {
                *other_index != index
                    && (ai.team == 0 || ai.team != other.team)
                    && !other.is_dead
                    && other.connected
                    && distance_sq(ai.x, ai.y, other.x, other.y) <= sight_sq
                    && self.can_spot(ai, other)
            })
            .count()
    }

    pub(super) fn refresh_target(
        &self,
        index: usize,
        ai_state: &mut AiState,
        profile: &AiProfile,
        now: f64,
    ) -> Option<TargetInfo> {
        let id = ai_state.target_id.as_deref()?;
        let Some(target_index) = self.players.iter().position(|p| p.id == id) else {
            ai_state.target_id = None;
            ai_state.target_visible = false;
            return None;
        };
        let target = &self.players[target_index];
        if target.is_dead || !target.connected {
            ai_state.target_id = None;
            ai_state.target_visible = false;
            return None;
        }

        let live_distance = distance(
            self.players[index].x,
            self.players[index].y,
            target.x,
            target.y,
        );
        let visible =
            live_distance <= profile.sight_range && self.can_spot(&self.players[index], target);
        if visible {
            if !ai_state.target_visible {
                ai_state.reaction_until = ai_state
                    .reaction_until
                    .max(now + profile.reaction_min_ms * 0.7);
            }
            ai_state.target_visible = true;
            ai_state.last_seen_x = target.x;
            ai_state.last_seen_y = target.y;
            ai_state.last_seen_at = now;
        } else {
            ai_state.target_visible = false;
        }

        if !visible && now - ai_state.last_seen_at > TARGET_MEMORY_MS {
            ai_state.target_id = None;
            return None;
        }

        let (x, y, vx, vy) = if visible {
            (target.x, target.y, target.vx, target.vy)
        } else {
            (ai_state.last_seen_x, ai_state.last_seen_y, 0.0, 0.0)
        };

        Some(TargetInfo {
            index: target_index,

            x,
            y,
            vx,
            vy,
            health: target.health,
            protected: target.protected_until > now,
            visible,
            distance: distance(self.players[index].x, self.players[index].y, x, y),
            score: ai_state.target_score,
            weapon_index: target.weapon_index,
        })
    }

    pub(super) fn find_best_target(
        &self,
        index: usize,
        profile: &AiProfile,
        ai_state: &AiState,
        now: f64,
        leader_id: Option<&str>,
    ) -> Option<TargetInfo> {
        let ai = &self.players[index];
        let mut best: Option<TargetInfo> = None;

        for (other_index, other) in self.players.iter().enumerate() {
            if other_index == index
                || (ai.team != 0 && ai.team == other.team)
                || other.is_dead
                || !other.connected
            {
                continue;
            }
            let live_distance = distance(ai.x, ai.y, other.x, other.y);
            let visible = live_distance <= profile.sight_range && self.can_spot(ai, other);
            let remembered = ai_state.target_id.as_deref() == Some(other.id.as_str())
                && now - ai_state.last_seen_at <= TARGET_MEMORY_MS;
            if !visible && !remembered {
                continue;
            }

            let (x, y, vx, vy) = if visible {
                (other.x, other.y, other.vx, other.vy)
            } else {
                (ai_state.last_seen_x, ai_state.last_seen_y, 0.0, 0.0)
            };
            let d = distance(ai.x, ai.y, x, y);
            let health_ratio = other.health / other.max_health.max(1.0);
            let protected = other.protected_until > now;
            let focus = self
                .players
                .iter()
                .filter(|ally| {
                    ai.team != 0
                        && ally.team == ai.team
                        && ally.id != ai.id
                        && ally.connected
                        && !ally.is_dead
                        && ally.is_ai
                        && ally.ai.target_id.as_deref() == Some(other.id.as_str())
                })
                .count() as f64;
            let aimed_at_me = {
                let to_me = (ai.y - other.y).atan2(ai.x - other.x);
                angle_difference(other.aim, to_me) < 0.45
            };

            let proximity = (1.0 - d / profile.sight_range.max(1.0)).clamp(0.0, 1.0);
            let mut score = 0.5 * proximity + 0.3 * (1.0 - health_ratio);
            if visible {
                score += 0.2;
            } else {
                score += 0.04;
            }
            if protected {
                score -= 0.5;
            }
            if aimed_at_me && visible {
                score += 0.12;
            }
            if other.reload_end_at > now {
                score += 0.08;
            }
            if leader_id == Some(other.id.as_str()) {
                score += 0.15;
            }
            // Coordinate on wounded opponents; other combatants in FFA
            // are not teammates and their private targets are not observable.
            score += focus.min(1.) * (0.5 - health_ratio) * 0.24;
            if ai_state.target_id.as_deref() == Some(other.id.as_str()) {
                score += 0.18;
            }
            score += hash_unit(&other.id, index as u64 * 7_919 + 31) * profile.target_noise;
            let score = score.min(2.0);

            if best.as_ref().is_none_or(|current| score > current.score) {
                best = Some(TargetInfo {
                    index: other_index,

                    x,
                    y,
                    vx,
                    vy,
                    health: other.health,
                    protected,
                    visible,
                    distance: d,
                    score,
                    weapon_index: other.weapon_index,
                });
            }
        }

        best
    }

    pub(super) fn match_context(&self, index: usize) -> (u32, u32, f64, Option<&str>) {
        let me = &self.players[index];
        let my_kills = me.kills;
        let mut leader_kills = 0u32;
        let mut leader_id = None;
        for player in &self.players {
            if player.id != me.id && player.kills > leader_kills {
                leader_kills = player.kills;
                leader_id = Some(player.id.as_str());
            }
        }
        let time_left = (self.match_duration_ms() - self.server_time).max(0.0);
        (my_kills, leader_kills, time_left, leader_id)
    }
}
