// Long-range intentions only. Combat, dodging and vehicle physics still use player inputs.
use super::*;
use crate::sim::{
    map::layout,
    types::{GameMode, Rig, VehicleKind, VehicleSeat},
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
            && p.z <= 0.
            && ((p.vehicle_id.is_none() && self.shopping_list(index).is_some())
                || self.vehicles.iter().any(|v| {
                    v.driver_id.as_ref() == Some(&p.id)
                        && v.kind == VehicleKind::Buggy
                        && v.equipment.rig == Rig::Stock
                        && v.health > v.max_health * 0.4
                }))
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
            if matches!(role, Role::Drive | Role::Flank) {
                if let Some(v) = self
                    .vehicles
                    .iter()
                    .filter(|v| {
                        v.driver_id.is_none()
                            && matches!(
                                v.kind,
                                VehicleKind::Tank | VehicleKind::Buggy | VehicleKind::Horse
                            )
                            && v.health > v.max_health * 0.25
                            && d(v.x, v.y) < if role == Role::Drive { 760. } else { 440. }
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
        if p.vehicle_kind == Some(VehicleKind::Heli) {
            return Some((state.route_x, state.route_y));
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

    // Reuse perceived targets and reaction time, but fire for the mounted
    // weapon's geometry. Personal ammo, block and range don't govern a turret.
    fn drive(&self, index: usize, state: &AiState, input: &mut MoveInput) {
        let p = &self.players[index];
        let Some(v) = self
            .vehicles
            .iter()
            .find(|v| v.driver_id.as_ref() == Some(&p.id))
        else {
            return;
        };
        let rig = v.equipment.rig;
        if rig == Rig::Stock && v.kind != VehicleKind::Tank {
            return;
        }
        input.weapon_index = p.weapon_index;
        input.reload = false;
        input.block = false;
        input.attack = false;
        let enemy = state
            .target_id
            .as_deref()
            .and_then(|id| self.get_player(id))
            .filter(|q| {
                state.target_visible
                    && self.server_time >= state.reaction_until
                    && !q.is_dead
                    && q.protected_until <= self.server_time
            })
            .map(|q| (q.x, q.y, q.vx, q.vy));
        let Some((x, y, vx, vy)) = enemy.or_else(|| {
            self.monsters
                .iter()
                .filter(|m| {
                    m.health > 0.
                        && !self.allied_summon(&p.id, m)
                        && distance(p.x, p.y, m.x, m.y) < 580.
                        && self.path_clear(p.x, p.y, m.x, m.y, 4.)
                })
                .min_by_key(|m| distance(p.x, p.y, m.x, m.y) as i32)
                .map(|m| (m.x, m.y, 0., 0.))
        }) else {
            return;
        };
        let d = distance(p.x, p.y, x, y);
        let lead = match rig {
            Rig::Rail => 0.6,
            Rig::Mortar => 0.85,
            Rig::Stock => d / get_weapon(VEHICLE_WEAPON_INDEX).projectile_speed.max(1.),
            _ => 0.,
        };
        input.aim = (y + vy * lead - p.y).atan2(x + vx * lead - p.x) + state.aim_jitter;
        input.attack = match rig {
            Rig::Hammer => d < 125.,
            Rig::Mortar => (222. ..=378.).contains(&d),
            Rig::Shield => d < 550. && (v.aim - input.aim).cos() > 0.6,
            Rig::Flame => d < 155.,
            Rig::Rail => d < 580.,
            Rig::Saw => d < 305.,
            Rig::Stock => d < get_weapon(VEHICLE_WEAPON_INDEX).range,
        };
        match rig {
            Rig::Hammer | Rig::Flame | Rig::Shield => set_move(input, x - p.x, y - p.y),
            Rig::Mortar if d < 240. => set_move(input, p.x - x, p.y - y),
            Rig::Mortar if d > 350. => set_move(input, x - p.x, y - p.y),
            _ => {}
        }
    }

    pub(super) fn operate(&self, index: usize, state: &mut AiState, input: &mut MoveInput) {
        let p = &self.players[index];
        if self.houses.is_empty() || p.climb != 0 || p.flight.is_some() {
            return;
        }
        let d = |x, y| distance(p.x, p.y, x, y);
        let now = self.server_time;
        if p.vehicle_id.is_some() {
            if p.vehicle_seat == Some(VehicleSeat::Driver) {
                self.drive(index, state, input);
            }
            let stuck = now < state.unstuck_until
                && !input.attack
                && input.move_x.hypot(input.move_y) > 0.5;
            if (now >= state.leave_at && !state.target_visible)
                || (stuck && now >= state.interaction_after && now + 9000. >= state.leave_at)
            {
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
        } else if now >= state.interaction_after && !state.target_visible && !p.interacting {
            let climb = self.role(index) == Role::Scout
                && self.houses.iter().any(|h| {
                    h.integrity[3] > 0 && p.y > h.y + 100. && d(h.x + 85., h.y + 135.) < 60.
                });
            let drive = (matches!(self.role(index), Role::Drive | Role::Flank | Role::Raid)
                || p.health < p.max_health * 0.5)
                && self.vehicles.iter().any(|v| {
                    v.driver_id.is_none()
                        && !v.kind.spec().flying
                        && v.health > v.max_health * 0.25
                        && d(v.x, v.y) < 78.
                });
            let loot = self
                .houses
                .iter()
                .any(|h| !self.searched_houses.contains(&h.id) && d(h.x, h.y) < 75.);
            if climb || drive || loot {
                input.interact = true;
                state.leave_at = now + if climb { 8000. } else { 12000. };
                state.interaction_after = now + if drive { 500. } else { 1500. };
            }
        }
    }
}
