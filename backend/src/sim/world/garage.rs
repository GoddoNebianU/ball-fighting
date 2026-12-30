use super::*;

impl World {
    // Each public parking spot owns at most one chassis, even after it moves.
    pub(super) fn release_depot(&mut self, vi: usize) {
        if let Some(slot) = self.vehicles[vi].depot.take() {
            self.depot_ready[slot] = self.server_time + 25000.;
        }
    }

    pub(super) fn restock_depots(&mut self) {
        let now = self.server_time;
        self.vehicles.retain(|v| {
            v.driver_id.is_some()
                || v.passenger_id.is_some()
                || now - v.idle_since < 30000.
                || self
                    .players
                    .iter()
                    .any(|p| p.connected && !p.is_dead && distance(v.x, v.y, p.x, p.y) < 150.)
        });
        if self.obstacles.is_empty() {
            return;
        }
        let zombie = self.mode == GameMode::Zombie;
        if zombie && self.defense.wave < 4 {
            return;
        }
        let slots = if zombie {
            1
        } else if self.players.len() < 4 {
            2
        } else {
            4
        };
        for slot in 0..slots {
            if self.depot_ready[slot] > now || self.vehicles.iter().any(|v| v.depot == Some(slot)) {
                continue;
            }
            let side = if slot % 2 == 0 { 1. } else { -1. };
            let (kind, x, y) = if zombie {
                (VehicleKind::Buggy, 795., 175.)
            } else if slot < 2 {
                (VehicleKind::Buggy, side * 1100., side * 150.)
            } else {
                (VehicleKind::Horse, side * 645., side * 410.)
            };
            let aim = if x > 0. { std::f64::consts::PI } else { 0. };
            let occupied = |px, py| distance(x, y, px, py) < 110.;
            if !clear_hull(kind, x, y, aim, &self.obstacles)
                || self.vehicles.iter().any(|v| occupied(v.x, v.y))
                || self
                    .monsters
                    .iter()
                    .any(|m| m.health > 0. && occupied(m.x, m.y))
                || self
                    .players
                    .iter()
                    .any(|p| !p.is_dead && p.connected && occupied(p.x, p.y))
            {
                continue;
            }
            let vi = self.spawn_vehicle(kind, x, y, aim, 1.);
            self.vehicles[vi].depot = Some(slot);
            // Fresh public vehicles wait on their pads until first use.
            self.vehicles[vi].idle_since = f64::INFINITY;
        }
    }

    pub(super) fn service_vehicles(&mut self, dt: f64) {
        let stalls = self.shops();
        for v in &mut self.vehicles {
            let at_stall = v.driver_id.is_some() && shop::in_range(&stalls, v.x, v.y);
            if at_stall {
                v.last_stall_at = self.server_time;
            }
            if !at_stall
                || v.kind.spec().flying
                || v.speed.abs() > 5.
                || v.equipment.active > self.server_time
                || self.players.iter().any(|p| {
                    p.vehicle_id.as_ref() == Some(&v.id)
                        && (p.input.attack || p.attack_until > self.server_time)
                })
            {
                v.service_since = self.server_time;
            } else if self.server_time - v.service_since >= 3000. && v.health < v.max_health * 0.6 {
                v.health = (v.health + dt * 30.).min(v.max_health * 0.6);
            }
        }
    }

    pub(super) fn order_vehicle(&mut self, index: usize, item: &str) -> bool {
        let p = &self.players[index];
        let refit = item.strip_prefix("fit:");
        let (kind, rig, price) = if let Some((rig, cost)) = Rig::offer(refit.unwrap_or(item)) {
            (VehicleKind::Buggy, rig, cost)
        } else {
            let kind = match item {
                "buggy" => VehicleKind::Buggy,
                "horse" => VehicleKind::Horse,
                "tank" => VehicleKind::Tank,
                "heli" => VehicleKind::Heli,
                _ => return false,
            };
            (kind, Rig::Stock, kind.spec().price)
        };
        let cost = if refit.is_some() { price - 15 } else { price };
        if p.gold < cost || p.flight.is_some() || p.climb != 0 {
            return false;
        }
        let vi = if refit.is_some() {
            let Some(vi) = self.vehicle_index_for_player(index) else {
                return false;
            };
            let v = &self.vehicles[vi];
            if v.kind != VehicleKind::Buggy
                || v.equipment.rig != Rig::Stock
                || p.vehicle_seat != Some(VehicleSeat::Driver)
                || (v.passenger_id.is_some() && !rig.dual())
            {
                return false;
            }
            self.release_depot(vi);
            vi
        } else {
            if p.vehicle_id.is_some() || p.vehicle_ready_at > self.server_time {
                return false;
            }
            let (x, y, a) = (p.x, p.y, p.aim);
            // At a wall, roll the chassis a short distance into clear ground, never through cover.
            let Some((x, y)) = (0..=24)
                .map(|i| {
                    if i == 0 {
                        return (x, y);
                    }
                    let angle = i as f64 * std::f64::consts::TAU / 12.;
                    let r = if i <= 12 { 24. } else { 48. };
                    (x + r * angle.cos(), y + r * angle.sin())
                })
                .find(|&(px, py)| {
                    (kind.spec().flying || clear_hull(kind, px, py, a, &self.obstacles))
                        && self.path_clear(x, y, px, py, 1.)
                        && self.vehicles.iter().all(|v| {
                            v.driver_id.is_none()
                                || v.kind.spec().flying != kind.spec().flying
                                || kind.hull(px, py, a).iter().all(|&(ax, ay)| {
                                    v.kind.hull(v.x, v.y, v.aim).iter().all(|&(bx, by)| {
                                        distance(ax, ay, bx, by)
                                            >= kind.spec().body_radius + v.kind.spec().body_radius
                                    })
                                })
                        })
                })
            else {
                return false;
            };
            let vi = self.spawn_vehicle(kind, x, y, a, 1.);
            self.enter_vehicle(index, vi, VehicleSeat::Driver);
            vi
        };
        let v = &mut self.vehicles[vi];
        v.equipment.rig = rig;
        v.speed = v
            .speed
            .min(f64::from(v.equipment.speed_limit(self.server_time)));
        if let Some(spec) = rig.spec() {
            let health = v.health / v.max_health;
            v.max_health += spec.armor;
            v.health = health * v.max_health;
        }
        let p = &mut self.players[index];
        p.gold -= cost;
        p.vehicle_ready_at = self.server_time + 24000.;
        true
    }
}
