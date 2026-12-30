use super::*;

impl World {
    pub(super) fn vehicle_index_for_player(&self, player_index: usize) -> Option<usize> {
        let id = self.players.get(player_index)?.vehicle_id.as_deref()?;
        self.vehicles.iter().position(|vehicle| vehicle.id == id)
    }

    pub(super) fn nearest_free_position(&self, x: f64, y: f64, radius: f64) -> (f64, f64) {
        let half_w = ARENA.width / 2.0 - radius;
        let half_h = ARENA.height / 2.0 - radius;
        let is_free = |px: f64, py: f64| {
            px >= -half_w
                && px <= half_w
                && py >= -half_h
                && py <= half_h
                && !self.obstacles.iter().any(|obstacle| {
                    circle_rect_overlap(
                        px,
                        py,
                        radius,
                        obstacle.x,
                        obstacle.y,
                        obstacle.width / 2.0,
                        obstacle.height / 2.0,
                    )
                })
        };
        if is_free(x, y) {
            return (x, y);
        }
        for ring in 1..=32 {
            let dist = ring as f64 * 40.0;
            for step in 0..24 {
                let angle = step as f64 * std::f64::consts::TAU / 24.0;
                let px = x + angle.cos() * dist;
                let py = y + angle.sin() * dist;
                if is_free(px, py) {
                    return (px, py);
                }
            }
        }
        (0.0, 0.0)
    }

    pub(super) fn spawn_vehicle(
        &mut self,
        kind: VehicleKind,
        x: f64,
        y: f64,
        aim: f64,
        fuel: f64,
    ) -> usize {
        self.vehicle_serial += 1;
        let id = format!("v{}", self.vehicle_serial);
        let max_health = kind.spec().max_health;
        self.vehicles.push(Vehicle {
            equipment: Default::default(),
            depot: None,
            idle_since: self.server_time,
            service_since: self.server_time,
            last_stall_at: f64::NEG_INFINITY,
            id,
            kind,
            x,
            y,
            aim,
            speed: 0.0,
            turn_rate: 0.0,
            fuel,
            health: max_health,
            max_health,
            driver_id: None,
            passenger_id: None,
            ram_ready_at: 0.0,
        });
        self.vehicles.len() - 1
    }

    /// Durability damage. At zero the vehicle explodes, ejects every occupant
    /// and is removed from the world.
    pub(super) fn damage_vehicle(&mut self, vehicle_id: &str, amount: f64) {
        let Some(vi) = self.vehicles.iter().position(|v| v.id == vehicle_id) else {
            return;
        };
        self.vehicles[vi].service_since = self.server_time;
        self.vehicles[vi].health -= amount;
        if self.vehicles[vi].health > 0.0 {
            return;
        }
        let (kind, vx, vy, driver_id, passenger_id) = {
            let vehicle = &self.vehicles[vi];
            (
                vehicle.kind,
                vehicle.x,
                vehicle.y,
                vehicle.driver_id.clone(),
                vehicle.passenger_id.clone(),
            )
        };
        let (x, y) = self.nearest_free_position(vx, vy, ARENA.player_radius + 12.0);
        let mut occupant_ids = Vec::new();
        let mut player_name = String::new();
        for occupant in [driver_id.as_deref(), passenger_id.as_deref()]
            .into_iter()
            .flatten()
        {
            if let Some(index) = self.get_player_index(occupant) {
                occupant_ids.push(occupant.to_string());
                let player = &mut self.players[index];
                if player_name.is_empty() {
                    player_name = player.name.clone();
                }
                player.x = x;
                player.y = y;
                player.vx = 0.0;
                player.vy = 0.0;
                player.push_vx = 0.0;
                player.push_vy = 0.0;
                // Ignore follow-up pellets and other contacts in the destruction tick.
                player.protected_until = player.protected_until.max(self.server_time + 1.);
                player.clear_vehicle();
            } else if player_name.is_empty() {
                player_name = occupant.to_string();
            }
        }
        self.release_depot(vi);
        self.vehicles.remove(vi);
        self.events.push(SimEvent::VehicleDestroyed {
            vehicle_id: vehicle_id.to_string(),
            kind,
            x,
            y,
            occupant_ids,
            player_name,
        });
    }

    pub(super) fn assign_seat(
        &mut self,
        player_index: usize,
        vehicle_index: usize,
        seat: VehicleSeat,
    ) {
        let player = &mut self.players[player_index];
        let vehicle = &mut self.vehicles[vehicle_index];
        match seat {
            VehicleSeat::Driver => {
                vehicle.last_stall_at = f64::NEG_INFINITY;
                vehicle.driver_id = Some(player.id.clone());
            }
            VehicleSeat::Passenger => vehicle.passenger_id = Some(player.id.clone()),
        }
        player.z = if vehicle.kind.spec().flying { 95. } else { 0. };
        player.protected_until = 0.;
        player.swing = None;
        player.draw_start = None;
        player.channel = None;
        vehicle.service_since = self.server_time;
        player.driving = true;
        player.vehicle_id = Some(vehicle.id.clone());
        player.vehicle_kind = Some(vehicle.kind);
        player.vehicle_seat = Some(seat);
        player.vehicle_fuel = vehicle.fuel;
        player.x = vehicle.x;
        player.y = vehicle.y;
    }

    pub(super) fn enter_vehicle(
        &mut self,
        player_index: usize,
        vehicle_index: usize,
        seat: VehicleSeat,
    ) {
        self.assign_seat(player_index, vehicle_index, seat);
        let player = &mut self.players[player_index];
        player.vx = 0.0;
        player.vy = 0.0;
        player.push_vx = 0.0;
        player.push_vy = 0.0;
    }

    /// Exit the current vehicle. A promoted passenger takes the driver seat;
    /// helicopters always land on the nearest free ground first.
    pub(super) fn leave_vehicle(&mut self, player_index: usize) {
        let Some(vi) = self.vehicle_index_for_player(player_index) else {
            self.players[player_index].clear_vehicle();
            return;
        };
        let kind = self.vehicles[vi].kind;
        let seat = self.players[player_index].vehicle_seat;
        let mut x = self.vehicles[vi].x;
        let mut y = self.vehicles[vi].y;
        if kind == VehicleKind::Heli {
            let (nx, ny) = self.nearest_free_position(x, y, ARENA.player_radius + 12.0);
            x = nx;
            y = ny;
        }
        let driver_id = self.vehicles[vi].driver_id.clone();
        let passenger_id = self.vehicles[vi].passenger_id.clone();
        if kind == VehicleKind::Heli {
            for occupant in [driver_id.as_deref(), passenger_id.as_deref()]
                .into_iter()
                .flatten()
            {
                if let Some(index) = self.get_player_index(occupant) {
                    let player = &mut self.players[index];
                    player.x = x;
                    player.y = y;
                    player.vx = 0.0;
                    player.vy = 0.0;
                    player.push_vx = 0.0;
                    player.push_vy = 0.0;
                }
            }
        }
        {
            let vehicle = &mut self.vehicles[vi];
            vehicle.x = x;
            vehicle.y = y;
        }
        let player_id = self.players[player_index].id.clone();
        {
            let player = &mut self.players[player_index];
            player.clear_vehicle();
            player.x = x;
            player.y = y;
            player.vx = 0.0;
            player.vy = 0.0;
            player.push_vx = 0.0;
            player.push_vy = 0.0;
        }
        match seat {
            Some(VehicleSeat::Passenger) => self.vehicles[vi].passenger_id = None,
            Some(VehicleSeat::Driver) => {
                self.vehicles[vi].driver_id = None;
                self.vehicles[vi].passenger_id = None;
                if let Some(index) = passenger_id
                    .as_deref()
                    .and_then(|id| self.get_player_index(id))
                {
                    self.assign_seat(index, vi, VehicleSeat::Driver);
                }
            }
            None => {}
        }
        // An unoccupied vehicle keeps no momentum; a promoted passenger keeps
        // the coasting state because the driver seat stays occupied.
        if self.vehicles[vi].driver_id.is_none() {
            self.vehicles[vi].idle_since = self.server_time;
            self.vehicles[vi].speed = 0.0;
            self.vehicles[vi].turn_rate = 0.0;
        }
        // If the exiting player was not in this vehicle for some reason,
        // clear any occupant ids that still point to them.
        if seat.is_none() {
            for vehicle in &mut self.vehicles {
                if vehicle.driver_id.as_deref() == Some(player_id.as_str()) {
                    vehicle.driver_id = None;
                    vehicle.speed = 0.0;
                    vehicle.turn_rate = 0.0;
                }
                if vehicle.passenger_id.as_deref() == Some(player_id.as_str()) {
                    vehicle.passenger_id = None;
                }
            }
        }
    }

    pub(super) fn handle_vehicle_interact(&mut self, player_index: usize) -> bool {
        if self.players[player_index].is_dead || !self.players[player_index].connected {
            return false;
        }
        if self.players[player_index].vehicle_id.is_some() {
            self.leave_vehicle(player_index);
            return true;
        }
        if self.players[player_index].z > 0. {
            return false;
        }
        let (px, py) = {
            let player = &self.players[player_index];
            (player.x, player.y)
        };
        let player_id = self.players[player_index].id.clone();
        let candidate = self
            .vehicles
            .iter()
            .enumerate()
            .filter(|(_, vehicle)| {
                distance(px, py, vehicle.x, vehicle.y) <= 80.0
                    && self.path_clear(px, py, vehicle.x, vehicle.y, 1.)
            })
            .filter(|(_, vehicle)| {
                vehicle.driver_id.is_none()
                    || (vehicle.kind.spec().seats > 1
                        && vehicle.equipment.rig.dual()
                        && vehicle.passenger_id.is_none()
                        && (self.players[player_index].team == 0
                            || vehicle.driver_id.as_deref().is_some_and(|driver| {
                                self.friendly(driver, &self.players[player_index])
                            }))
                        && vehicle.driver_id.as_deref() != Some(player_id.as_str()))
            })
            .filter(|(_, v)| {
                // Full fuel is required for takeoff. A hovering pilot can pick up a passenger.
                v.kind != VehicleKind::Heli
                    || if v.driver_id.is_some() {
                        v.speed.abs() <= 20. && v.fuel > 0.
                    } else {
                        v.fuel >= 0.999
                    }
            })
            .min_by(|a, b| {
                distance(px, py, a.1.x, a.1.y).total_cmp(&distance(px, py, b.1.x, b.1.y))
            })
            .map(|(index, _)| index);
        let Some(vehicle_index) = candidate else {
            return false;
        };
        let driver_taken = self.vehicles[vehicle_index].driver_id.is_some();
        let seat = if !driver_taken {
            VehicleSeat::Driver
        } else {
            VehicleSeat::Passenger
        };
        self.enter_vehicle(player_index, vehicle_index, seat);
        true
    }

    pub(super) fn tick_vehicles(&mut self, dt: f64) {
        if self.tick.is_multiple_of(30) {
            self.restock_depots();
        }
        self.service_vehicles(dt);
        for vehicle in &mut self.vehicles {
            if vehicle.driver_id.is_none() {
                vehicle.speed = 0.0;
                vehicle.turn_rate = 0.0;
            }
            if vehicle.kind == VehicleKind::Heli
                && vehicle.driver_id.is_none()
                && vehicle.fuel < 1.0
            {
                let refuel = vehicle.kind.spec().refuel_seconds.max(0.1);
                vehicle.fuel = (vehicle.fuel + dt / refuel).min(1.0);
            }
        }
        for player in &mut self.players {
            let Some(id) = &player.vehicle_id else {
                continue;
            };
            if let Some(vehicle) = self.vehicles.iter().find(|v| &v.id == id) {
                player.vehicle_fuel = vehicle.fuel;
            }
        }
        let empty_heli: Vec<(String, Option<String>)> = self
            .vehicles
            .iter()
            .filter(|vehicle| {
                vehicle.kind == VehicleKind::Heli
                    && vehicle.driver_id.is_some()
                    && vehicle.fuel <= 0.0
            })
            .map(|vehicle| {
                (
                    vehicle.driver_id.clone().unwrap_or_default(),
                    vehicle.passenger_id.clone(),
                )
            })
            .collect();
        for (driver_id, passenger_id) in empty_heli {
            if let Some(pass_id) = passenger_id {
                if let Some(index) = self.get_player_index(&pass_id) {
                    self.leave_vehicle(index);
                }
            }
            if let Some(index) = self.get_player_index(&driver_id) {
                self.leave_vehicle(index);
            }
            self.events.push(SimEvent::VehicleOutOfFuel {
                player_id: driver_id,
            });
        }
    }

    pub(super) fn ram_scenery(&mut self, index: usize, dt: f64) {
        let Some(vi) = self.vehicle_index_for_player(index) else {
            return;
        };
        let v = &self.vehicles[vi];
        if v.kind.spec().flying || v.speed.abs() < v.kind.spec().ram_min_speed {
            return;
        }
        let (x, y) = v.kind.hull(v.x, v.y, v.aim)[if v.speed > 0. { 1 } else { 2 }];
        let (tx, ty) = (
            x + v.aim.cos() * v.speed * dt,
            y + v.aim.sin() * v.speed * dt,
        );
        let radius = v.kind.spec().body_radius;
        let first = self
            .obstacles
            .iter()
            .enumerate()
            .filter_map(|(i, o)| segment_rect_t(x, y, tx, ty, o, radius).map(|t| (i, t)))
            .min_by(|a, b| a.1.total_cmp(&b.1));
        if let Some((i, _)) = first {
            if self.obstacles[i].kind == "pine" {
                self.destroy_cover(i);
            }
        }
        for i in 0..self.trees.len() {
            let tree = &self.trees[i];
            if tree.health > 0.
                && segment_circle_hit(x, y, tx, ty, tree.x, tree.y, radius + 26.)
                && self.path_clear(x, y, tree.x, tree.y, 0.)
            {
                let driver = &self.players[index];
                self.hurt_tree(
                    i,
                    &driver.id.clone(),
                    &driver.name.clone(),
                    VEHICLE_RAM_WEAPON_INDEX,
                    tree.health,
                );
            }
        }
    }
}

impl SimPlayer {
    pub(super) fn clear_vehicle(&mut self) {
        self.z = 0.;
        self.driving = false;
        self.vehicle_id = None;
        self.vehicle_kind = None;
        self.vehicle_seat = None;
        self.vehicle_fuel = 0.0;
    }
}
