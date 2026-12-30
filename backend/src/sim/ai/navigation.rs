use super::*;

const STEER_DISTANCE: f64 = 150.0;
const PATH_REPLAN_MS: f64 = 450.0;
const PATH_GOAL_TOLERANCE: f64 = 80.0;
const WAYPOINT_RADIUS: f64 = 28.0;
impl World {
    pub(super) fn steer_around_obstacles(&self, x: f64, y: f64, dx: f64, dy: f64) -> (f64, f64) {
        let length = (dx * dx + dy * dy).sqrt();
        if length < 1.0 {
            return (0.0, 0.0);
        }
        let nx = dx / length;
        let ny = dy / length;
        for angle in [
            0.0_f64, 0.42, -0.42, 0.84, -0.84, 1.26, -1.26, 1.68, -1.68, 2.1, -2.1,
        ] {
            let cos = angle.cos();
            let sin = angle.sin();
            let rx = nx * cos - ny * sin;
            let ry = nx * sin + ny * cos;
            if self.path_clear(
                x,
                y,
                x + rx * STEER_DISTANCE,
                y + ry * STEER_DISTANCE,
                ARENA.player_radius + 5.0,
            ) {
                return (rx, ry);
            }
        }
        (nx, ny)
    }

    pub(super) fn patrol_goal(
        &self,
        index: usize,
        profile: &AiProfile,
        state: &mut AiState,
    ) -> (f64, f64) {
        let player = &self.players[index];
        // Follow an engaged teammate, otherwise form up behind the
        // nearest leader. A stable order prevents two idle bots chasing
        // each other. Support stays within casting distance.
        if player.team != 0 {
            let rank = |p: &super::super::types::SimPlayer| {
                (matches!(p.skin, DRUID | WARDEN), p.spawn_index)
            };
            let spacing = match player.skin {
                DRUID => get_weapon(BLOOM).range * 0.75,
                WARDEN => get_weapon(OATH).range * 0.75,
                _ => profile.sight_range * 0.6,
            };
            if let Some(ally) = self
                .players
                .iter()
                .filter(|p| {
                    p.team == player.team
                        && p.id != player.id
                        && p.connected
                        && !p.is_dead
                        && (p.ai.target_visible
                            || (self.role(index) == super::objectives::Role::Guard
                                && rank(p) < rank(player)))
                })
                .min_by_key(|p| {
                    (
                        !p.ai.target_visible,
                        distance(player.x, player.y, p.x, p.y) as u32,
                    )
                })
            {
                let gap = distance(player.x, player.y, ally.x, ally.y);
                if gap > spacing
                    && (gap < 700.
                        || matches!(player.skin, DRUID | WARDEN)
                        || self.role(index) == super::objectives::Role::Guard)
                {
                    return (ally.x, ally.y);
                }
            }
        }
        self.mission(index, state).unwrap_or((0., 0.))
    }

    pub(super) fn find_best_pack(
        &self,
        index: usize,
        profile: &AiProfile,
        target: Option<&TargetInfo>,
    ) -> Option<PackInfo> {
        let ai = &self.players[index];
        if ai.health >= ai.max_health - 1.0 {
            return None;
        }
        let deficit = 1.0 - ai.health / ai.max_health.max(1.0);
        let mut best: Option<(PackInfo, f64)> = None;

        for pack in &self.packs {
            let d = distance(ai.x, ai.y, pack.x, pack.y);
            if d > profile.pack_range {
                continue;
            }
            let mut score = deficit * 0.6 + (1.0 - d / profile.pack_range).clamp(0.0, 1.0) * 0.4;
            // Grabbing a pack that expires in a second is usually a mistake.
            if pack.expires_at - self.server_time > 1_200.0 {
                score += 0.05;
            }
            if let Some(target) = target {
                let enemy_to_pack = distance(target.x, target.y, pack.x, pack.y);
                if enemy_to_pack < 160.0 {
                    score -= 0.25;
                }
            }
            if best
                .as_ref()
                .is_none_or(|(_, best_score)| score > *best_score)
            {
                best = Some((
                    PackInfo {
                        x: pack.x,
                        y: pack.y,
                    },
                    score,
                ));
            }
        }

        best.filter(|(_, score)| *score > 0.05)
            .map(|(pack, _)| pack)
    }

    pub(super) fn find_cover(
        &self,
        index: usize,
        threat: (f64, f64),
        now: f64,
        ai_state: &mut AiState,
    ) -> Option<(f64, f64)> {
        if now < ai_state.cover_until {
            return Some((ai_state.cover_x, ai_state.cover_y));
        }
        let ai = &self.players[index];
        let padding = ARENA.player_radius + 20.0;
        let mut best: Option<(f64, f64, f64)> = None;

        for obstacle in &self.obstacles {
            let hw = obstacle.width / 2.0;
            let hh = obstacle.height / 2.0;
            for (sx, sy) in [(-1.0, -1.0), (-1.0, 1.0), (1.0, -1.0), (1.0, 1.0)] {
                let x = obstacle.x + sx * (hw + padding);
                let y = obstacle.y + sy * (hh + padding);
                let d = distance(ai.x, ai.y, x, y);
                if d > COVER_SEARCH_RANGE || !self.nav.is_walkable(x, y) {
                    continue;
                }
                // The point must actually break line of sight from the threat.
                if self.clear_ground_fire(threat, (x, y)) {
                    continue;
                }
                let enemy_distance = distance(threat.0, threat.1, x, y);
                let score = d - enemy_distance * 0.25;
                if best
                    .as_ref()
                    .is_none_or(|(_, _, best_score)| score < *best_score)
                {
                    best = Some((x, y, score));
                }
            }
        }

        let chosen = best.map(|(x, y, _)| (x, y)).or_else(|| {
            let dx = ai.x - threat.0;
            let dy = ai.y - threat.1;
            let length = (dx * dx + dy * dy).sqrt().max(1.0);
            let x = ai.x + dx / length * 160.0;
            let y = ai.y + dy / length * 160.0;
            self.nav.is_walkable(x, y).then_some((x, y))
        });

        if let Some((x, y)) = chosen {
            ai_state.cover_x = x;
            ai_state.cover_y = y;
            ai_state.cover_until = now + COVER_HOLD_MS;
        }
        chosen
    }

    pub(super) fn move_towards(
        &self,
        index: usize,
        goal: (f64, f64),
        ai_state: &mut AiState,
        now: f64,
        input: &mut MoveInput,
    ) {
        let ai = &self.players[index];
        if ai.vehicle_kind.is_some_and(|k| k.spec().flying) {
            ai_state.path.clear();
            ai_state.path_goal = None;
            set_move(input, goal.0 - ai.x, goal.1 - ai.y);
            return;
        }
        let padding = (ARENA.player_radius - 1.0).max(1.0);
        if self.path_clear(ai.x, ai.y, goal.0, goal.1, padding) {
            ai_state.path.clear();
            ai_state.path_goal = None;
            let (sx, sy) = self.steer_around_obstacles(ai.x, ai.y, goal.0 - ai.x, goal.1 - ai.y);
            set_move(input, sx, sy);
            return;
        }

        let needs_plan = ai_state.path.is_empty()
            || ai_state
                .path_goal
                .is_none_or(|old| distance(old.0, old.1, goal.0, goal.1) > PATH_GOAL_TOLERANCE)
            || now >= ai_state.path_at + PATH_REPLAN_MS;
        if needs_plan {
            ai_state.path = self.nav.path((ai.x, ai.y), goal, &self.obstacles);
            ai_state.path_index = 0;
            ai_state.path_at = now;
            ai_state.path_goal = Some(goal);
        }

        while ai_state.path_index < ai_state.path.len() {
            let waypoint = ai_state.path[ai_state.path_index];
            if distance(ai.x, ai.y, waypoint.0, waypoint.1) <= WAYPOINT_RADIUS {
                ai_state.path_index += 1;
            } else {
                break;
            }
        }

        let waypoint = ai_state
            .path
            .get(ai_state.path_index)
            .copied()
            .unwrap_or(goal);
        let (sx, sy) =
            self.steer_around_obstacles(ai.x, ai.y, waypoint.0 - ai.x, waypoint.1 - ai.y);
        set_move(input, sx, sy);
    }

    pub(super) fn set_strafe_move(
        &self,
        index: usize,
        target: &TargetInfo,
        ai_state: &AiState,
        input: &mut MoveInput,
    ) {
        let ai = &self.players[index];
        let dx = target.x - ai.x;
        let dy = target.y - ai.y;
        let length = (dx * dx + dy * dy).sqrt().max(f64::EPSILON);
        let dir = ai_state.strafe_dir as f64;
        let (sx, sy) = self.steer_around_obstacles(
            ai.x,
            ai.y,
            -dy / length * dir * STEER_DISTANCE,
            dx / length * dir * STEER_DISTANCE,
        );
        set_move(input, sx, sy);
    }
}
