use super::*;
impl World {
    pub(super) fn update_player(&mut self, index: usize, dt: f64) {
        let now = self.server_time;
        let (seat, kind) = {
            let p = &self.players[index];
            (p.vehicle_seat, p.vehicle_kind)
        };
        let is_passenger = seat == Some(VehicleSeat::Passenger);
        let is_driver = seat == Some(VehicleSeat::Driver);

        if is_passenger {
            if let Some(vi) = self.vehicle_index_for_player(index) {
                let (vx, vy) = {
                    let v = &self.vehicles[vi];
                    (v.x, v.y)
                };
                let p = &mut self.players[index];
                p.x = vx;
                p.y = vy;
                p.vx = 0.0;
                p.vy = 0.0;
                p.push_vx = 0.0;
                p.push_vy = 0.0;
            }
        }

        if is_driver
            && self
                .vehicle_index_for_player(index)
                .is_some_and(|vi| self.vehicles[vi].equipment.transit.is_some())
        {
            self.update_player_state(index);
            return;
        }
        if is_driver {
            self.ram_scenery(index, dt);
        }
        let obstacles: &[Obstacle] = &self.obstacles;
        let weapon = {
            let player = &mut self.players[index];
            player.aim = normalize_angle(player.input.aim);

            if player.swing.is_none()
                && player.input.weapon_index != player.weapon_index
                && player.can_equip(player.input.weapon_index)
            {
                player.draw_start = None;
                player.caught = 0;
                player.channel = None;
                player.weapon_index = player.input.weapon_index;
                player.reload_end_at = 0.0;
                player.next_attack_at = player.next_attack_at.max(now + SWITCH_LOCK_MS);
            }

            let weapon = get_weapon(player.weapon_index);
            let ammo_index = player.weapon_index as usize;

            if player.reload_end_at > 0.0 && now >= player.reload_end_at {
                player.ammo[ammo_index] = weapon.max_ammo;
                player.reload_end_at = 0.0;
            }

            let current_ammo = *player.ammo.get(ammo_index).unwrap_or(&0.0);
            if weapon.reload_ms > 0.0
                && player.reload_end_at == 0.0
                && (current_ammo <= 0.0 || (player.input.reload && current_ammo < weapon.max_ammo))
            {
                player.reload_end_at = now + weapon.reload_ms;
            }

            if !is_passenger && !is_driver {
                let old_x = player.x;
                let old_y = player.y;
                let moved = step_movement(
                    player.x,
                    player.y,
                    &player.input,
                    dt,
                    MovementOptions {
                        speed: Some(ARENA.player_speed),
                        surface: surface_at(&self.strikes, player, now),
                        velocity: (player.vx - player.push_vx, player.vy - player.push_vy),
                        blocking: player.input.block,
                        radius: Some(ARENA.player_radius),
                    },
                    obstacles,
                );
                let resolved = resolve_obstacles(
                    old_x,
                    old_y,
                    moved.0 - old_x + player.push_vx * dt,
                    moved.1 - old_y + player.push_vy * dt,
                    ARENA.player_radius,
                    obstacles,
                );
                if player.z > 0. {
                    let h = self.houses.iter().find(|h| {
                        (old_x - h.x).abs() <= h.width / 2. && (old_y - h.y).abs() <= h.height / 2.
                    });
                    if let Some(h) = h {
                        player.x = resolved.0.clamp(h.x - 99., h.x + 99.);
                        player.y = resolved.1.clamp(h.y - 59., h.y + 59.);
                        if !h.supports(player.x, player.y) {
                            player.lift(0., "");
                        }
                    }
                } else {
                    player.z = if !obstacles.is_empty()
                        && crate::sim::map::trench(resolved.0, resolved.1)
                    {
                        -32.
                    } else {
                        0.
                    };
                    player.x = resolved.0;
                    player.y = resolved.1;
                }
                if dt > 0.0 {
                    player.vx = (player.x - old_x) / dt;
                    player.vy = (player.y - old_y) / dt;
                }

                let decay = (-9.0 * dt).exp();
                player.push_vx *= decay;
                player.push_vy *= decay;
                if player.push_vx.abs() < 0.5 {
                    player.push_vx = 0.0;
                }
                if player.push_vy.abs() < 0.5 {
                    player.push_vy = 0.0;
                }
            }

            weapon
        };

        if is_driver {
            if let Some(vi) = self.vehicle_index_for_player(index) {
                let (motion, fuel_after, vehicle_kind, passenger_id, vehicle_id) = {
                    let v = &self.vehicles[vi];
                    let input = &self.players[index].input;
                    let fuel = if v.kind.flying() && v.kind.flight_seconds() > 0.0 {
                        (v.fuel - dt / v.kind.flight_seconds()).max(0.0)
                    } else {
                        v.fuel
                    };
                    let motion = step_vehicle_motion(
                        v.x,
                        v.y,
                        v.aim,
                        v.speed,
                        v.turn_rate,
                        input,
                        dt,
                        v.kind,
                        f64::from(v.equipment.speed_limit(now)),
                        obstacles,
                    );
                    (motion, fuel, v.kind, v.passenger_id.clone(), v.id.clone())
                };
                let (push_vx, push_vy) = {
                    let p = &self.players[index];
                    (p.push_vx, p.push_vy)
                };
                let (px, py) = if dt > 0.0 && (push_vx != 0.0 || push_vy != 0.0) {
                    resolve_obstacles(
                        motion.x,
                        motion.y,
                        push_vx * dt,
                        push_vy * dt,
                        vehicle_kind.body_radius(),
                        if vehicle_kind.flying() {
                            &[]
                        } else {
                            obstacles
                        },
                    )
                } else {
                    (motion.x, motion.y)
                };
                {
                    let v = &mut self.vehicles[vi];
                    v.x = px;
                    v.y = py;
                    v.aim = motion.heading;
                    v.speed = motion.speed;
                    v.turn_rate = motion.turn_rate;
                    v.fuel = fuel_after;
                }
                {
                    let p = &mut self.players[index];
                    p.x = px;
                    p.y = py;
                    p.vx = motion.heading.cos() * motion.speed;
                    p.vy = motion.heading.sin() * motion.speed;
                    let decay = if dt > 0.0 { (-9.0 * dt).exp() } else { 1.0 };
                    p.push_vx *= decay;
                    p.push_vy *= decay;
                    if p.push_vx.abs() < 0.5 {
                        p.push_vx = 0.0;
                    }
                    if p.push_vy.abs() < 0.5 {
                        p.push_vy = 0.0;
                    }
                    p.vehicle_fuel = fuel_after;
                    p.vehicle_kind = Some(vehicle_kind);
                    p.vehicle_id = Some(vehicle_id);
                    p.vehicle_seat = Some(VehicleSeat::Driver);
                    p.driving = true;
                }
                if let Some(pass_id) = passenger_id {
                    if let Some(pi) = self.get_player_index(&pass_id) {
                        let p = &mut self.players[pi];
                        p.x = px;
                        p.y = py;
                        p.vx = 0.0;
                        p.vy = 0.0;
                        p.push_vx = 0.0;
                        p.push_vy = 0.0;
                        p.vehicle_fuel = fuel_after;
                    }
                }
            }
        }

        if is_driver && self.operate_rig(index, dt) {
            self.update_player_state(index);
            return;
        }
        let mut weapon = weapon;
        if is_driver && kind == Some(VehicleKind::Tank) {
            weapon = get_weapon(VEHICLE_WEAPON_INDEX);
        }
        weapon.damage *= 1. + 0.2 * self.players[index].level as f64;
        self.try_attack(index, weapon);
        self.update_player_state(index);
    }

    pub(super) fn respawn_player(&mut self, index: usize) {
        let team = self.players[index].team;
        // Prefer clear pads, then maximize distance from opponents and live monsters.
        let spawn = island_rules::pads(self.mode, team)
            .into_iter()
            .max_by_key(|pad| {
                let mut threat = f64::INFINITY;
                let mut space = f64::INFINITY;
                for p in self.players.iter().filter(|p| !p.is_dead && p.connected) {
                    let d = distance(pad.x, pad.y, p.x, p.y);
                    space = space.min(d);
                    if team == 0 || team != p.team {
                        threat = threat.min(d);
                    }
                }
                for m in self.monsters.iter().filter(|m| m.health > 0.) {
                    threat = threat.min(distance(pad.x, pad.y, m.x, m.y) - m.kind.radius());
                }
                for v in &self.vehicles {
                    space = space.min(distance(pad.x, pad.y, v.x, v.y) - 45.);
                }
                (
                    space >= 90. && threat >= 90.,
                    threat.min(1200.) as i32,
                    space.min(450.) as i32,
                )
            })
            .unwrap();
        let mut pad = (spawn.x, spawn.y);
        for v in &mut self.vehicles {
            if v.equipment.rig == Rig::Rescue && v.equipment.link == self.players[index].id {
                v.equipment.link.clear();
                v.equipment.cargo = 0;
                if v.driver_id.as_ref().is_some_and(|id| {
                    self.players
                        .iter()
                        .any(|p| &p.id == id && team != 0 && p.team == team)
                }) {
                    pad = (v.x, v.y);
                }
            }
        }
        let player = &mut self.players[index];
        player.z = 0.;
        player.climb = 0;
        player.flight = None;
        player.x = pad.0;
        player.y = pad.1;
        player.protected_until = self.server_time + ARENA.spawn_protection_ms;
        player.vx = 0.0;
        player.vy = 0.0;
        player.push_vx = 0.0;
        player.push_vy = 0.0;
        player.health = player.max_health;
        player.was_blocking = false;
        player.parry_until = 0.;
        player.parry_ready = 0.;
        player.spin_until = 0.;
        player.draw_start = None;
        player.caught = 0;
        player.channel = None;
        player.leap = None;
        player.swing = None;
        player.seal = None;
        player.ammo = WEAPONS.iter().map(|w| w.max_ammo).collect();
        player.mana = MAX_MANA;
        player.missiles_left = 0;
        player.next_attack_at = 0.0;
        player.burst_count = 0;
        player.last_burst_at = 0.;
        player.attack_until = 0.0;
        player.reload_end_at = 0.0;
        player.hit_until = 0.0;
        player.state = PlayerAnimState::Idle;
        player.is_dead = false;
        player.respawn_at = 0.0;
        player.ai.path.clear();
        player.ai.path_index = 0;
        player.ai.path_goal = None;
        player.ai.cover_until = 0.0;
        player.ai.target_id = None;
        player.ai.target_visible = false;
        let player_id = player.id.clone();
        let x = player.x;
        let y = player.y;
        self.events.push(SimEvent::Respawn { player_id, x, y });
    }

    pub(super) fn update_player_state(&mut self, index: usize) {
        let now = self.server_time;
        let player = &mut self.players[index];
        if player.is_dead {
            player.state = PlayerAnimState::Idle;
            return;
        }
        if player.hit_until > now {
            player.state = PlayerAnimState::Hit;
            return;
        }
        if player.blade_guard() && player.spin_until <= now {
            player.state = PlayerAnimState::Block;
            return;
        }
        if player.attack_until > now {
            player.state = PlayerAnimState::Attack;
            return;
        }
        if player.input.block {
            player.state = PlayerAnimState::Block;
            return;
        }
        let moving = player.input.move_x.abs() > 0.01 || player.input.move_y.abs() > 0.01;
        player.state = if moving {
            PlayerAnimState::Walk
        } else {
            PlayerAnimState::Idle
        };
    }
}
