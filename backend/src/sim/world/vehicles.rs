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
        let max_health = kind.max_health();
        self.vehicles.push(Vehicle {
            equipment: Default::default(),
            kits: Vec::new(),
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
        let destroyed = self.vehicles.remove(vi);
        if destroyed.equipment.rig == Rig::Salvage {
            for _ in 0..destroyed.equipment.cargo {
                self.coins.push(Point { x, y });
            }
        }
        for mut pack in destroyed.kits {
            pack.x = x;
            pack.y = y;
            self.packs.push(pack);
        }
        if let Some(mut grenade) = destroyed.equipment.grenade {
            grenade.x = x;
            grenade.y = y;
            self.bullets.push(grenade);
        }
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
            VehicleSeat::Driver => vehicle.driver_id = Some(player.id.clone()),
            VehicleSeat::Passenger => vehicle.passenger_id = Some(player.id.clone()),
        }
        player.z = if vehicle.kind.flying() { 95. } else { 0. };
        player.driving = true;
        player.vehicle_id = Some(vehicle.id.clone());
        player.vehicle_kind = Some(vehicle.kind);
        player.vehicle_seat = Some(seat);
        player.vehicle_fuel = vehicle.fuel;
        player.x = vehicle.x;
        player.y = vehicle.y;
    }

    fn enter_vehicle(&mut self, player_index: usize, vehicle_index: usize, seat: VehicleSeat) {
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
        // A disconnect mid-crossing must not strand either occupant in the sea.
        if let Some((from, to, _)) = self.vehicles[vi].equipment.transit.take() {
            let v = &mut self.vehicles[vi];
            let safe = if distance(v.x, v.y, from.x, from.y) < distance(v.x, v.y, to.x, to.y) {
                from
            } else {
                to
            };
            v.x = safe.x;
            v.y = safe.y;
            v.equipment.active = 0.;
            for p in &mut self.players {
                if p.vehicle_id.as_ref() == Some(&v.id) {
                    p.x = safe.x;
                    p.y = safe.y;
                    p.z = 0.;
                }
            }
        }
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
                vehicle.equipment.transit.is_none()
                    && distance(px, py, vehicle.x, vehicle.y) <= 80.0
            })
            .filter(|(_, vehicle)| {
                vehicle.driver_id.is_none()
                    || (vehicle.kind.seats() > 1
                        && vehicle.equipment.rig.dual()
                        && vehicle.passenger_id.is_none()
                        && vehicle.driver_id.as_deref() != Some(player_id.as_str()))
            })
            .filter(|(_, vehicle)| vehicle.kind != VehicleKind::Heli || vehicle.fuel >= 0.999)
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
        for vehicle in &mut self.vehicles {
            if vehicle.driver_id.is_none() {
                vehicle.speed = 0.0;
                vehicle.turn_rate = 0.0;
            }
            if vehicle.kind == VehicleKind::Heli
                && vehicle.driver_id.is_none()
                && vehicle.fuel < 1.0
            {
                let refuel = vehicle.kind.refuel_seconds().max(0.1);
                vehicle.fuel = (vehicle.fuel + dt / refuel).min(1.0);
            }
        }
        let occupant_fuels: Vec<(usize, f64)> = (0..self.players.len())
            .filter_map(|index| {
                let vehicle_id = self.players[index].vehicle_id.as_deref()?;
                let vehicle = self.vehicles.iter().find(|v| v.id == vehicle_id)?;
                Some((index, vehicle.fuel))
            })
            .collect();
        for (index, fuel) in occupant_fuels {
            self.players[index].vehicle_fuel = fuel;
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
        if v.kind.flying() || v.speed.abs() < v.kind.ram_min_speed() {
            return;
        }
        let (x, y) = (v.x, v.y);
        let (tx, ty) = (
            x + v.aim.cos() * v.speed * dt,
            y + v.aim.sin() * v.speed * dt,
        );
        let radius = v.kind.body_radius();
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

    pub(super) fn update_vehicle_rams(&mut self) {
        struct RamVehicle {
            id: String,
            kind: VehicleKind,
            x: f64,
            y: f64,
            speed: f64,
            heading: f64,
            driver_id: String,
            ready: bool,
        }
        let now = self.server_time;
        let vehicles: Vec<RamVehicle> = self
            .vehicles
            .iter()
            .filter_map(|vehicle| {
                if matches!(vehicle.equipment.rig, Rig::Plow | Rig::Drifter) {
                    return None;
                }
                let driver_id = vehicle.driver_id.clone()?;
                Some(RamVehicle {
                    id: vehicle.id.clone(),
                    kind: vehicle.kind,
                    x: vehicle.x,
                    y: vehicle.y,
                    speed: vehicle.speed,
                    heading: vehicle.aim,
                    driver_id,
                    ready: vehicle.ram_ready_at <= now,
                })
            })
            .collect();
        for RamVehicle {
            id: vehicle_id,
            kind,
            x: vehicle_x,
            y: vehicle_y,
            speed: vehicle_speed,
            heading: vehicle_heading,
            driver_id,
            ready: ram_ready,
        } in vehicles
        {
            let Some(driver_index) = self.get_player_index(&driver_id) else {
                continue;
            };
            let driver = &self.players[driver_index];
            if driver.vehicle_id.as_deref() != Some(vehicle_id.as_str()) {
                continue;
            }
            if vehicle_speed.abs() < 1.0 {
                continue;
            }
            let motion_sign = if vehicle_speed < 0.0 { -1.0 } else { 1.0 };
            let motion_x = vehicle_heading.cos() * motion_sign;
            let motion_y = vehicle_heading.sin() * motion_sign;
            let speed_max = kind.max_forward_speed().max(1.0);
            let speed_ratio = (vehicle_speed.abs() / speed_max).min(1.0);
            let driver_name = driver.name.clone();
            let reach = kind.ram_radius() + ARENA.player_radius;
            let contact_reach = reach + 1.0;
            let targets: Vec<usize> = self
                .players
                .iter()
                .enumerate()
                .filter_map(|(index, target)| {
                    if target.z > 0. || target.is_dead || !target.connected {
                        return None;
                    }
                    if target.vehicle_id.as_deref() == Some(vehicle_id.as_str()) {
                        return None;
                    }
                    if self.friendly(&driver_id, target) || target.protected_until > now {
                        return None;
                    }
                    let rel_x = target.x - vehicle_x;
                    let rel_y = target.y - vehicle_y;
                    let dist = rel_x.hypot(rel_y);
                    if dist > contact_reach {
                        return None;
                    }
                    // Only push people in front of the vehicle's travel direction;
                    // a reversing vehicle pushes with its rear bumper.
                    if rel_x * motion_x + rel_y * motion_y < -contact_reach * 0.25 {
                        return None;
                    }
                    Some(index)
                })
                .collect();
            let monster_targets: Vec<(usize, f64)> = self
                .monsters
                .iter()
                .enumerate()
                .filter_map(|(index, monster)| {
                    if monster.health <= 0.0 || self.allied_summon(&driver_id, monster) {
                        return None;
                    }
                    let reach = kind.ram_radius() + monster.kind.radius() + 1.0;
                    let rel_x = monster.x - vehicle_x;
                    let rel_y = monster.y - vehicle_y;
                    if rel_x.hypot(rel_y) > reach {
                        return None;
                    }
                    if rel_x * motion_x + rel_y * motion_y < -reach * 0.25 {
                        return None;
                    }
                    Some((index, reach))
                })
                .collect();
            if targets.is_empty() && monster_targets.is_empty() {
                continue;
            }

            // Keep overlapping enemies pinned to the moving bumper so a
            // continuing drive literally pushes them forward instead of
            // passing through them between impact cooldowns.
            let pin_to_bumper = |target_x: f64, target_y: f64, radius: f64, contact_reach: f64| {
                let rel_x = target_x - vehicle_x;
                let rel_y = target_y - vehicle_y;
                let dist = rel_x.hypot(rel_y);
                let (radial_x, radial_y) = if dist > 1e-6 {
                    (rel_x / dist, rel_y / dist)
                } else {
                    (motion_x, motion_y)
                };
                let blend_x = motion_x * 0.75 + radial_x * 0.25;
                let blend_y = motion_y * 0.75 + radial_y * 0.25;
                let blend_len = blend_x.hypot(blend_y).max(1e-6);
                let goal_x = vehicle_x + blend_x / blend_len * contact_reach;
                let goal_y = vehicle_y + blend_y / blend_len * contact_reach;
                resolve_obstacles(
                    target_x,
                    target_y,
                    goal_x - target_x,
                    goal_y - target_y,
                    radius,
                    &self.obstacles,
                )
            };
            for &target_index in &targets {
                let target = &mut self.players[target_index];
                (target.x, target.y) =
                    pin_to_bumper(target.x, target.y, ARENA.player_radius, contact_reach);
            }
            for &(monster_index, reach) in &monster_targets {
                let monster = &mut self.monsters[monster_index];
                (monster.x, monster.y) =
                    pin_to_bumper(monster.x, monster.y, monster.kind.radius(), reach);
            }

            if ram_ready && vehicle_speed.abs() >= kind.ram_min_speed() {
                let mut ram = get_weapon(VEHICLE_RAM_WEAPON_INDEX);
                ram.knockback = kind.ram_knockback() * (0.2 + speed_ratio);
                let mut hit = false;
                for target_index in targets {
                    let target = &self.players[target_index];
                    if target.z > 0. || target.is_dead || !target.connected {
                        continue;
                    }
                    self.apply_damage(
                        &driver_id,
                        &driver_name,
                        target_index,
                        ram,
                        kind.ram_damage(),
                        motion_x,
                        motion_y,
                    );
                    hit = true;
                    if self.status != GameStatus::Playing {
                        break;
                    }
                }
                if self.status == GameStatus::Playing {
                    for &(monster_index, _) in &monster_targets {
                        let monster = &self.monsters[monster_index];
                        if monster.health <= 0.0 {
                            continue;
                        }
                        let damage = (kind.ram_damage() * (1.0 + speed_ratio)).round().max(1.0);
                        let push = kind.ram_knockback()
                            * (0.2 + speed_ratio)
                            * monster.kind.ram_knockback_multiplier();
                        self.hurt_monster_with_push(
                            monster_index,
                            &driver_id,
                            VEHICLE_RAM_WEAPON_INDEX,
                            damage,
                            motion_x,
                            motion_y,
                            push,
                        );
                        hit = true;
                    }
                }
                if hit {
                    if let Some(vehicle) = self
                        .vehicles
                        .iter_mut()
                        .find(|vehicle| vehicle.id == vehicle_id)
                    {
                        vehicle.ram_ready_at = now + kind.ram_cooldown_ms();
                        vehicle.speed *= 0.9;
                    }
                }
            }
            if self.status != GameStatus::Playing {
                return;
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
