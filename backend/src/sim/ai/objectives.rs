// Long-range intentions only. Combat, dodging and vehicle physics still use player inputs.
use super::*;
use crate::sim::{
    map::layout,
    types::{GameMode, VehicleKind},
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Role {
    Push,
    Flank,
    Scout,
    Loot,
    Drive,
    Guard,
    Hunt,
    Raid,
}
impl World {
    pub(crate) fn role(&self, index: usize) -> Role {
        use Role::*;
        let rank = self.team_slot(index);
        [Push, Flank, Scout, Loot, Drive, Guard, Hunt, Raid][(self.role_offset + rank) % 8]
    }

    pub(super) fn defense_post(&self, index: usize) -> (f64, f64) {
        let p = &self.players[index];
        let slot = p.spawn_index;
        let side = (slot % 3) as f64 - 1.;
        let flank = layout(self.mode).crossings.last().unwrap().0 as f64;
        if let Some(site) = self.field.drop {
            if self.defense.health < 100
                && distance(p.x, p.y, site.x, site.y) < 440.
                && !self.monsters.iter().any(|m| {
                    m.x > 230.
                        && m.health > 0.
                        && m.kind == super::super::types::MonsterKind::Zombie
                })
            {
                return (site.x, site.y);
            }
        }
        if self.defense.next_wave_at > self.server_time {
            if let Some(c) = self
                .field
                .coils
                .iter()
                .filter(|c| !c.ready)
                .min_by_key(|c| {
                    (distance(p.x, p.y, c.x, c.y) + if c.y == side * flank { 0. } else { 250. })
                        as i32
                })
            {
                return (c.x, c.y);
            }
        }
        let base = &self.defense.base;
        let focus = self
            .monsters
            .iter()
            .filter(|m| m.health > 0. && m.kind == super::super::types::MonsterKind::Zombie)
            .min_by_key(|m| {
                let urgent = distance(m.x, m.y, base.x, base.y);
                let spread = if urgent < 260. {
                    0.
                } else {
                    (m.home.y - side * flank).abs() * 0.7
                };
                (urgent + spread) as i32
            });
        if let Some(m) = focus {
            if m.x > 310. || distance(m.x, m.y, base.x, base.y) < 300. {
                return ((m.x + base.x) * 0.5, m.y * 0.5);
            }
            return (210. + 55. * (slot / 3) as f64, m.home.y);
        }
        (base.x - 180., side * 100.)
    }

    pub(super) fn mission(&self, index: usize, state: &mut AiState) -> Option<(f64, f64)> {
        if self.houses.is_empty() {
            return None;
        }
        let p = &self.players[index];
        let d = |x, y| distance(p.x, p.y, x, y);
        let role = self.role(index);
        let now = self.server_time;
        if let Some(site) = self.field.drop {
            let reach = d(site.x, site.y);
            if reach
                < if matches!(role, Role::Raid | Role::Loot) {
                    1400.
                } else {
                    570.
                }
                && now + reach * 1000. / ARENA.player_speed < site.expires_at
            {
                return Some((site.x, site.y));
            }
        }
        // Preserve opening routes. Detour to a bank stall only when carrying
        // enough gold to buy a full upgrade; buy opportunistically mid-span.
        if now >= 15000.
            && p.gold >= 20
            && p.x.abs() > 280.
            && now >= state.shop_after
            && p.vehicle_id.is_none()
            && p.z <= 0.
            && self.shopping_list(index).is_some()
        {
            let nearest = self
                .shops()
                .into_iter()
                .filter(|s| s.x * p.x > 0.)
                .min_by_key(|s| d(s.x, s.y) as u32)?;
            if d(nearest.x, nearest.y) < 550. {
                return Some((nearest.x, nearest.y));
            }
        }
        if now >= state.interaction_after && p.vehicle_id.is_none() && p.z <= 0. {
            if role == Role::Drive {
                if let Some(v) = self
                    .vehicles
                    .iter()
                    .filter(|v| {
                        v.driver_id.is_none()
                            && matches!(
                                v.kind,
                                VehicleKind::Tank | VehicleKind::Buggy | VehicleKind::Horse
                            )
                            && d(v.x, v.y) < 760.
                    })
                    .min_by_key(|v| d(v.x, v.y) as i32)
                {
                    return Some((v.x, v.y));
                }
            }
            if matches!(role, Role::Scout | Role::Loot) {
                let roof = role == Role::Scout;
                if let Some(h) = self
                    .houses
                    .iter()
                    .filter(|h| {
                        if roof {
                            h.integrity[3] > 0
                        } else {
                            !self.searched_houses.contains(&h.id)
                                && h.integrity.iter().any(|v| *v > 0)
                        }
                    })
                    .min_by_key(|h| d(h.x, h.y) as i32)
                {
                    let point = if roof {
                        (h.x + 85., h.y + 135.)
                    } else {
                        (h.x, h.y)
                    };
                    if d(point.0, point.1) < 720. {
                        return Some(point);
                    }
                }
            }
        }
        let plan = layout(self.mode);
        // Commit to a bank before entering the span. Switching goals in the
        // middle makes two bots pace along the same edge without crossing.
        if state.route_until <= now || d(state.route_x, state.route_y) < 72. {
            let side = if p.x < 0. { -1. } else { 1. };
            let outer = plan.crossings.last().unwrap().0 as f64;
            let y = match role {
                Role::Flank | Role::Raid => p.y.signum() * plan.crossings[1].0.abs() as f64,
                Role::Hunt => p.y.signum() * outer,
                Role::Guard if self.mode == GameMode::Team => return None,
                _ => 0.,
            };
            state.route_y = y;
            state.route_x = -side * 335.;
            state.route_until = now + 11000.;
        }
        if let Some(g) = self
            .field
            .gates
            .iter()
            .find(|g| g.open_until == 0. && g.barrier.y == state.route_y)
        {
            return Some((p.x.signum() * 146., g.barrier.y));
        }
        Some((state.route_x, state.route_y))
    }

    pub(super) fn operate(&self, index: usize, state: &mut AiState, input: &mut MoveInput) {
        let p = &self.players[index];
        if self.houses.is_empty() || p.climb != 0 || p.flight.is_some() {
            return;
        }
        let d = |x, y| distance(p.x, p.y, x, y);
        let now = self.server_time;
        if p.vehicle_id.is_some() {
            if now >= state.leave_at || now < state.unstuck_until {
                input.interact = !p.interacting;
                state.interaction_after = now + 11000.;
            }
        } else if p.z > 0. {
            let Some(h) = self
                .houses
                .iter()
                .find(|h| (p.x - h.x).abs() <= h.width / 2. && (p.y - h.y).abs() <= h.height / 2.)
            else {
                return;
            };
            let exit = now >= state.leave_at || p.health < p.max_health * 0.35;
            let (x, y) = if exit {
                h.cable(&self.houses)
                    .map_or((h.x + 85., h.y + 59.), |(a, _, _)| (a.x, a.y))
            } else {
                (h.x - h.x.signum() * 82., h.y - h.y.signum() * 42.)
            };
            set_move(input, x - p.x, y - p.y);
            if exit && d(x, y) < 58. {
                input.interact = !p.interacting;
                state.interaction_after = now + 18000.;
            }
        } else if self
            .field
            .gates
            .iter()
            .any(|g| g.open_until == 0. && distance(p.x.abs(), p.y, 146., g.barrier.y) < 64.)
            || (self.defense.next_wave_at > now
                && self
                    .field
                    .coils
                    .iter()
                    .any(|c| !c.ready && d(c.x, c.y) < 83.))
        {
            input.interact = !p.interacting;
        } else if now >= state.interaction_after
            && !state.target_visible
            && self.mode != GameMode::Zombie
            && !p.interacting
        {
            let climb = self.role(index) == Role::Scout
                && self.houses.iter().any(|h| {
                    h.integrity[3] > 0 && p.y > h.y + 100. && d(h.x + 85., h.y + 135.) < 60.
                });
            let drive = self.role(index) == Role::Drive
                && self
                    .vehicles
                    .iter()
                    .any(|v| v.driver_id.is_none() && d(v.x, v.y) < 78.);
            let loot = self
                .houses
                .iter()
                .any(|h| !self.searched_houses.contains(&h.id) && d(h.x, h.y) < 75.);
            if climb || drive || loot {
                input.interact = true;
                state.leave_at = now + if climb { 8000. } else { 12000. };
                state.interaction_after = now + 1500.;
            }
        }
    }
}
