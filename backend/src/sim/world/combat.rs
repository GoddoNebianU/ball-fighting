use super::*;

impl SimPlayer {
    pub(super) fn blade_guard(&self) -> bool {
        self.skin == NINJA
            && self.vehicle_id.is_none()
            && self.climb == 0
            && self.input.block
            && matches!(self.weapon_index, SHADOW_THRUST | WHIRLWIND)
    }
}

impl SimBullet {
    pub(super) fn height_at(&self, travel: f64) -> f64 {
        self.z + self.vz * travel / self.vx.hypot(self.vy).max(1.)
    }
}

impl World {
    pub(super) fn obstacle_top(&self, obstacle: &Obstacle) -> f64 {
        let limit = match obstacle.kind {
            "sea" | "lake" => return f64::NEG_INFINITY,
            "rock" | "sandbag" => 18.,
            "pine" => 100.,
            "wall" => {
                let h = self.houses.iter().find(|h| {
                    (h.x - obstacle.x).abs() <= h.width / 2.
                        && (h.y - obstacle.y).abs() <= h.height / 2.
                });
                h.map_or(300., |h| crate::sim::map::roof_height(h) - 35.)
            }
            _ => 450.,
        };
        limit + elevation(obstacle.x, obstacle.y)
    }
    fn blocks_shot(&self, obstacle: &Obstacle, z: f64) -> bool {
        z < self.obstacle_top(obstacle)
    }
    // Only the ground floor is open. Upper floors form one solid slab.
    pub(super) fn crosses_floor(&self, launch_roof: Option<usize>, x: f64, y: f64, z: f64) -> bool {
        let z = z - elevation(x, y);
        z > 23.
            && self.houses.iter().enumerate().any(|(i, h)| {
                Some(i) != launch_roof
                    && h.supports(x, y)
                    && z < h.roof_height - 32.
                    && (h.x - x).abs() < h.width / 2.
                    && (h.y - y).abs() < h.height / 2.
            })
    }
    // A downward shot can clear its own parapet. Keep the launch building
    // fixed for the flight even if the shooter descends or disconnects.
    fn launch_roof(&self, p: &SimPlayer, slope: f64) -> Option<usize> {
        if slope >= 0. || p.z <= 0. {
            return None;
        }
        self.houses
            .iter()
            .position(|h| h.contains(p.x, p.y) && h.supports(p.x, p.y) && p.z == h.roof_height)
    }
    pub(crate) fn shot_clear(&self, source: &SimPlayer, target: &SimPlayer) -> bool {
        let base = source.z + elevation(source.x, source.y);
        let rise = target.z + elevation(target.x, target.y) - base;
        let roof = self.launch_roof(source, rise).map(|i| &self.houses[i]);
        if roof.is_some_and(|h| h.contains(target.x, target.y)) {
            return false;
        }
        let steps = (distance(source.x, source.y, target.x, target.y) / 25.).ceil() as usize;
        for i in 1..steps {
            let t = i as f64 / steps as f64;
            let x = source.x + (target.x - source.x) * t;
            let y = source.y + (target.y - source.y) * t;
            if base + rise * t + 30. < elevation(x, y) && !crate::sim::map::trench(x, y) {
                return false;
            }
        }
        !self.obstacles.iter().any(|o| {
            if o.kind == "wall" && roof.is_some_and(|h| h.contains(o.x, o.y)) {
                return false;
            }
            segment_rect_t(
                source.x,
                source.y,
                target.x,
                target.y,
                o,
                ARENA.bullet_radius,
            )
            .is_some_and(|t| self.blocks_shot(o, base + rise * t))
        })
    }
    pub(super) fn try_attack(&mut self, index: usize, mut weapon: WeaponDef) {
        let now = self.server_time;
        let vehicle_only = weapon.vehicle_only;
        if self.players[index].swing.is_some() {
            return;
        }
        // Triggering a field is part of the original cast, not a second attack.
        if weapon.index == DISCHARGE
            && self.players[index].skin == TEMPEST
            && self.players[index].input.attack
            && !self.players[index].input.block
        {
            let mut triggered = false;
            for s in &mut self.strikes {
                if s.owner == self.players[index].id
                    && matches!(s.kind, 5 | 6)
                    && now >= s.start + 120.
                {
                    self.events.push(SimEvent::CastPath {
                        weapon_index: DISCHARGE,
                        from: [
                            self.players[index].x,
                            self.players[index].y,
                            self.players[index].z + 32.,
                        ],
                        to: [s.target.x, s.target.y, 12.],
                        hop: 0,
                    });
                    s.due = now;
                    triggered = true;
                }
            }
            if triggered {
                return;
            }
        }
        let p = &mut self.players[index];
        let charged =
            weapon.index == DRAW && p.can_equip(DRAW) && !p.input.block && now >= p.next_attack_at;
        if charged {
            if p.input.attack && now - *p.draw_start.get_or_insert(now) < 1000. {
                return;
            }
            let Some(start) = p.draw_start.take() else {
                return;
            };
            weapon.damage *= 1. + 2.35 * ((now - start) / 1000.).clamp(0., 1.);
        } else {
            p.draw_start = None;
        }
        {
            let player = &self.players[index];
            if (!player.input.attack && !charged)
                || player.input.block
                || now < player.next_attack_at
            {
                return;
            }
            if !vehicle_only && !player.can_equip(weapon.index) {
                return;
            }
            if let Some(cost) = mana_cost(weapon.index) {
                if player.mana < cost {
                    return;
                }
            } else if !vehicle_only {
                if player.reload_end_at > 0.0 {
                    return;
                }
                let ammo = *player
                    .ammo
                    .get(player.weapon_index as usize)
                    .unwrap_or(&0.0);
                if ammo <= 0.0 {
                    return;
                }
            }
        }

        #[cfg(test)]
        if let Some(m) = &mut self.metrics {
            m.fire(index, &self.players[index], weapon.index, now);
        }
        let ammo_before = {
            let player = &mut self.players[index];
            player.protected_until = 0.0;
            let boost = !vehicle_only && player.frenzy > 0;
            if boost {
                player.frenzy -= 1;
            }
            if !vehicle_only && player.buff == Buff::Bless {
                weapon.damage *= 1.2;
            }
            let haste = if !vehicle_only && player.buff == Buff::Haste {
                0.75
            } else {
                1.
            };
            player.next_attack_at = now + weapon.cooldown_ms * haste * if boost { 0.6 } else { 1. };
            player.attack_until = now + weapon.duration_ms;
            player.state = PlayerAnimState::Attack;
            *player
                .ammo
                .get(player.weapon_index as usize)
                .unwrap_or(&0.0)
        };

        if let Some(cost) = mana_cost(weapon.index) {
            self.players[index].mana -= cost;
        }
        if !vehicle_only && self.class_attack(index, &mut weapon) {
            return;
        }
        if (FIREBALL..=FIRE_BOLT).contains(&weapon.index) {
            let p = &mut self.players[index];
            if weapon.index == MAGIC_MISSILE {
                p.missiles_left = 2;
                p.next_missile_at = now + 120.;
            }
            if weapon.index == FIREBALL {
                self.throw_lob(index, weapon);
            } else {
                self.spawn_bullet(index, weapon);
            }
            return;
        }

        if weapon.kind == WeaponKind::Melee {
            if weapon.index == WHIRLWIND && self.players[index].vehicle_id.is_none() {
                self.players[index].spin_until = now + weapon.duration_ms;
            }
            if weapon.index == SHADOW_THRUST {
                let p = &mut self.players[index];
                if p.vehicle_id.is_none() {
                    p.push_vx += p.aim.cos() * 1150.;
                    p.push_vy += p.aim.sin() * 1150.;
                }
            }
            self.begin_swing(index, weapon, self.players[index].aim);
            return;
        }

        if weapon.index == 6 {
            self.throw_lob(index, weapon);
        } else {
            self.spawn_bullet(index, weapon);
        }

        if vehicle_only {
            return;
        }

        let player = &mut self.players[index];
        let ammo_index = player.weapon_index as usize;
        if ammo_before.is_finite() {
            player.ammo[ammo_index] = ammo_before - 1.0;
        }
        if weapon.reload_ms > 0.0 && *player.ammo.get(ammo_index).unwrap_or(&0.0) <= 0.0 {
            player.reload_end_at = now + weapon.reload_ms;
        }
    }

    pub(super) fn spawn_bullet(&mut self, shooter_index: usize, weapon: WeaponDef) {
        let source = &self.players[shooter_index];
        let launch_roof = self.launch_roof(source, source.input.slope);
        let shooter = &mut self.players[shooter_index];
        let speed = weapon.projectile_speed;
        let muzzle_x = shooter.x + shooter.aim.cos() * (ARENA.player_radius + 8.0);
        let muzzle_y = shooter.y + shooter.aim.sin() * (ARENA.player_radius + 8.0);
        let travel = weapon.range;
        let fan = weapon.index == 1;
        // Keep one pellet in each sector so the fan cannot collapse to a single ray.
        let count = if fan {
            7
        } else if matches!(weapon.index, FAN_BOW | BREACH) {
            5
        } else if weapon.index == SHURIKEN {
            3
        } else {
            1
        };
        let spread_deg = if weapon.index == 3 {
            shooter.burst_count = if self.server_time - shooter.last_burst_at > 240. {
                0
            } else {
                shooter.burst_count
            };
            let angle = 3.2 + (weapon.spread_deg - 3.2) * f64::from(shooter.burst_count) / 6.;
            shooter.burst_count = (shooter.burst_count + 1).min(6);
            shooter.last_burst_at = self.server_time;
            angle
        } else {
            shooter.burst_count = 0;
            weapon.spread_deg
        };
        let spread = spread_deg.to_radians();
        for pellet in 0..count {
            let unit = if matches!(weapon.index, SHURIKEN | FAN_BOW) {
                f64::from(pellet) / f64::from(count - 1)
            } else {
                (f64::from(pellet) + self.rng.random()) / f64::from(count)
            };
            let aim = shooter.aim + (unit * 2. - 1.) * spread;
            let bullet = SimBullet {
                route: Vec::new(),
                acceleration: Default::default(),
                next_route_at: 0.,
                #[cfg(test)]
                fired_at: self.server_time,
                travel: 0.,
                launch_roof,
                z: elevation(shooter.x, shooter.y)
                    + shooter.z
                    + (ARENA.player_radius + 8.) * shooter.input.slope,
                vz: speed * shooter.input.slope,
                id: format!("b{}", self.bullet_serial),
                owner_id: shooter.id.clone(),
                weapon_index: weapon.index,
                x: muzzle_x,
                y: muzzle_y,
                vx: aim.cos() * speed,
                vy: aim.sin() * speed,
                damage: weapon.damage,
                radius: ARENA.bullet_radius,
                dies_at: self.server_time + (travel / speed) * 1000.0,
            };
            self.bullet_serial += 1;
            self.bullets.push(bullet);
        }
        self.events.push(SimEvent::Shot {
            player_id: shooter.id.clone(),
            weapon_index: weapon.index,
            x: muzzle_x,
            y: muzzle_y,
            aim: shooter.aim,
        });
    }

    // Resolve only after the nearest collision is known. A returned round keeps
    // its original expiry, so two guards cannot keep a shot alive indefinitely.
    fn deflect(&mut self, index: usize, target: usize, t: f64, dt: f64) -> Option<bool> {
        let p = &self.players[target];
        let b = &mut self.bullets[index];
        if p.skin != NINJA
            || p.vehicle_id.is_some()
            || p.climb != 0
            || !matches!(
                b.weapon_index,
                1..=4 | SHURIKEN | LONG_BOW | FAN_BOW | VAULT_BOW | HURL_AXE
            )
        {
            return None;
        }
        let front = -(p.aim.cos() * b.vx + p.aim.sin() * b.vy) >= 0.5 * b.vx.hypot(b.vy);
        let guarded = front && p.blade_guard();
        if !guarded && p.spin_until <= self.server_time {
            return None;
        }
        let reflected =
            guarded && self.server_time < p.parry_until && self.server_time >= p.protected_until;
        let x = b.x + b.vx * t * dt;
        let y = b.y + b.vy * t * dt;
        self.events.push(SimEvent::Deflect {
            player_id: p.id.clone(),
            reflected,
            x,
            y,
        });
        if reflected {
            b.id = format!("b{}", self.bullet_serial);
            self.bullet_serial += 1;
            b.owner_id = p.id.clone();
            b.x = x;
            b.y = y;
            b.z += b.vz * t * dt;
            b.vx = -b.vx;
            b.vy = -b.vy;
            b.vz = -b.vz;
            b.launch_roof = None;
            b.travel = 0.;
        }
        Some(reflected)
    }

    pub(super) fn update_bullets(&mut self, dt: f64) {
        let half_width = ARENA.width / 2.0;
        let half_height = ARENA.height / 2.0;
        let mut index = 0;

        while index < self.bullets.len() && self.is_playing() {
            if self.server_time >= self.bullets[index].dies_at
                && self.bullets[index].weapon_index == SHURIKEN
                && self.bullets[index].vx.hypot(self.bullets[index].vy) > 0.
            {
                let b = &mut self.bullets[index];
                b.vx = 0.;
                b.vy = 0.;
                b.vz = 0.;
                b.damage = 0.;
                b.dies_at = self.server_time + 2100.;
            }
            if self.server_time >= self.bullets[index].dies_at {
                let b = self.bullets.remove(index);
                if matches!(b.weapon_index, 6 | 7) {
                    self.explode(&b, b.x, b.y);
                }
                continue;
            }

            if self.bullets[index].weapon_index == SHURIKEN && self.bullets[index].damage == 0. {
                index += 1;
                continue;
            }
            if self.bullets[index].weapon_index == MAGIC_MISSILE {
                self.steer_missile(index, dt);
            }
            let (old_x, old_y, vx, vy, owner_id) = {
                let bullet = &self.bullets[index];
                (
                    bullet.x,
                    bullet.y,
                    bullet.vx,
                    bullet.vy,
                    bullet.owner_id.clone(),
                )
            };
            let new_x = old_x + vx * dt;
            let new_y = old_y + vy * dt;
            let bullet_radius = self.bullets[index].radius;
            let b = &self.bullets[index];
            if self.crosses_floor(b.launch_roof, old_x, old_y, b.z)
                || self.crosses_floor(b.launch_roof, new_x, new_y, b.z + b.vz * dt)
            {
                let b = self.bullets.remove(index);
                if matches!(b.weapon_index, VEHICLE_WEAPON_INDEX) {
                    self.explode(&b, old_x, old_y);
                    self.structural_hit(new_x, new_y, b.damage, true);
                }
                continue;
            }
            if self.intercept(index, new_x, new_y) {
                self.bullets.remove(index);
                continue;
            }
            let b = &self.bullets[index];
            let hit = self.find_bullet_hit(index, old_x, old_y, new_x, new_y);
            let player_t = hit.map_or(f64::INFINITY, |(_, t)| t);
            let obstacle_hit = self
                .obstacles
                .iter()
                .enumerate()
                .filter_map(|(i, obstacle)| {
                    let t = segment_rect_t(old_x, old_y, new_x, new_y, obstacle, bullet_radius)?;
                    let b = &self.bullets[index];
                    if obstacle.kind == "wall"
                        && b.launch_roof
                            .is_some_and(|i| self.houses[i].contains(obstacle.x, obstacle.y))
                    {
                        return None;
                    }
                    let z = b.z + b.vz * dt * t;
                    self.blocks_shot(obstacle, z).then_some((i, t))
                })
                .min_by(|a, b| a.1.total_cmp(&b.1));
            let obstacle_t = obstacle_hit.map_or(f64::INFINITY, |(_, t)| t);

            let monster_hit = self.monster_hit(index, new_x, new_y);
            let monster_t = monster_hit.map_or(f64::INFINITY, |(_, t)| t);
            let tree_hit = self.tree_hit(index, new_x, new_y);
            let tree_t = tree_hit.map_or(f64::INFINITY, |(_, t)| t);
            let nearest = obstacle_t.min(player_t).min(monster_t).min(tree_t);
            if nearest.is_finite() && matches!(self.bullets[index].weapon_index, 6 | 7) {
                let mut b = self.bullets.remove(index);
                b.z += b.vz * dt * nearest;
                self.explode(
                    &b,
                    old_x + (new_x - old_x) * nearest,
                    old_y + (new_y - old_y) * nearest,
                );
                // Resolve splash against intact cover, then open the route.
                if let Some((i, t)) = obstacle_hit {
                    if t == nearest && matches!(self.obstacles[i].kind, "pine" | "rock" | "sandbag")
                    {
                        self.destroy_cover(i);
                    }
                }
                self.structural_hit(
                    old_x + (new_x - old_x) * nearest,
                    old_y + (new_y - old_y) * nearest,
                    b.damage,
                    true,
                );
                continue;
            }
            if let Some((m, t)) = monster_hit {
                if t < obstacle_t && t < player_t && t < tree_t {
                    let b = self.bullets.remove(index);
                    let speed = b.vx.hypot(b.vy).max(f64::EPSILON);
                    let impulse = get_weapon(b.weapon_index).knockback
                        * self.monsters[m].kind.ram_knockback_multiplier();
                    self.hurt_monster_with_push(
                        m,
                        &owner_id,
                        b.weapon_index,
                        ranged_damage(b.weapon_index, b.damage, b.travel + t * dt * speed),
                        b.vx / speed,
                        b.vy / speed,
                        impulse,
                    );
                    continue;
                }
            }
            if let Some((tree_index, t)) = tree_hit {
                if t < obstacle_t && t < player_t && t < monster_t {
                    let b = self.bullets.remove(index);
                    let attacker_name = self
                        .get_player(&owner_id)
                        .map(|player| player.name.clone())
                        .unwrap_or_default();
                    self.hurt_tree(
                        tree_index,
                        &owner_id,
                        &attacker_name,
                        b.weapon_index,
                        b.damage,
                    );
                    continue;
                }
            }
            if obstacle_t.is_finite() && obstacle_t <= player_t {
                let weapon_index = self.bullets[index].weapon_index;
                if obstacle_hit.is_some_and(|(i, _)| self.obstacles[i].kind == "wall") {
                    self.structural_hit(
                        old_x + (new_x - old_x) * obstacle_t,
                        old_y + (new_y - old_y) * obstacle_t,
                        self.bullets[index].damage,
                        false,
                    );
                }
                self.events.push(SimEvent::Impact {
                    weapon_index,
                    x: old_x + (new_x - old_x) * obstacle_t,
                    y: old_y + (new_y - old_y) * obstacle_t,
                });
                self.bullets.remove(index);
                continue;
            }

            if let Some((target_index, t)) = hit {
                if let Some(reflected) = self.deflect(index, target_index, t, dt) {
                    if reflected {
                        index += 1;
                    } else {
                        self.bullets.remove(index);
                    }
                    continue;
                }
                #[cfg(test)]
                if let Some(m) = &mut self.metrics {
                    m.fired_at = Some(self.bullets[index].fired_at);
                }
                let (weapon_index, damage) = {
                    let bullet = &self.bullets[index];
                    (
                        bullet.weapon_index,
                        crate::sim::weapons::player_hit_damage(
                            bullet.weapon_index,
                            bullet.damage,
                            bullet.travel + t * (new_x - old_x).hypot(new_y - old_y),
                        ),
                    )
                };
                let weapon = get_weapon(weapon_index);
                let speed = (vx * vx + vy * vy).sqrt().max(f64::EPSILON);
                let attacker_name = self
                    .get_player(&owner_id)
                    .map(|p| p.name.clone())
                    .unwrap_or_else(|| {
                        if owner_id.starts_with("zombie-") {
                            MonsterKind::Zombie.name().into()
                        } else {
                            "游猎者".into()
                        }
                    });
                self.apply_damage(
                    &owner_id,
                    &attacker_name,
                    target_index,
                    weapon,
                    damage,
                    vx / speed,
                    vy / speed,
                );
                self.bullets.remove(index);
                if self.status != GameStatus::Playing {
                    return;
                }
                continue;
            }

            if b.z + b.vz * dt + 31. < elevation(new_x, new_y)
                && !crate::sim::map::trench(new_x, new_y)
            {
                let b = self.bullets.remove(index);
                if matches!(b.weapon_index, VEHICLE_WEAPON_INDEX) {
                    let mut b = b;
                    b.z += b.vz * dt;
                    self.explode(&b, new_x, new_y);
                } else {
                    self.events.push(SimEvent::Impact {
                        weapon_index: b.weapon_index,
                        x: new_x,
                        y: new_y,
                    });
                }
                continue;
            }
            if new_x < -half_width
                || new_x > half_width
                || new_y < -half_height
                || new_y > half_height
            {
                self.bullets.remove(index);
                continue;
            }

            let bullet = &mut self.bullets[index];
            bullet.travel += (new_x - old_x).hypot(new_y - old_y);
            bullet.z += bullet.vz * dt;
            bullet.x = new_x;
            bullet.y = new_y;
            index += 1;
        }
    }

    fn find_bullet_hit(
        &self,
        bullet_index: usize,
        x1: f64,
        y1: f64,
        x2: f64,
        y2: f64,
    ) -> Option<(usize, f64)> {
        let bullet = &self.bullets[bullet_index];
        let dx = x2 - x1;
        let dy = y2 - y1;
        let length_sq = dx * dx + dy * dy;
        let mut best: Option<(usize, f64)> = None;
        let mut best_t = f64::INFINITY;

        for (player_index, player) in self.players.iter().enumerate() {
            if bullet.launch_roof.is_some_and(|i| {
                self.houses[i].contains(player.x, player.y) && player.z < self.houses[i].roof_height
            }) || player.id == bullet.owner_id
                || player.is_dead
                || !player.connected
                || self.friendly(&bullet.owner_id, player)
            {
                continue;
            }
            if !segment_circle_hit(
                x1,
                y1,
                x2,
                y2,
                player.x,
                player.y,
                ARENA.player_radius + bullet.radius,
            ) {
                continue;
            }
            let mut t = 0.0;
            if length_sq > 0.0 {
                t = ((player.x - x1) * dx + (player.y - y1) * dy) / length_sq;
            }
            t = t.clamp(0.0, 1.0);
            if (bullet.height_at(t * length_sq.sqrt()) - player.z - elevation(player.x, player.y))
                .abs()
                <= 26.
                && t < best_t
            {
                best_t = t;
                best = Some((player_index, t));
            }
        }
        best
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn apply_damage(
        &mut self,
        attacker_id: &str,
        attacker_name: &str,
        target_index: usize,
        weapon: WeaponDef,
        damage: f64,
        dir_x: f64,
        dir_y: f64,
    ) {
        let target_id;
        let target_name;
        let target_x;
        let target_y;
        {
            let target = &self.players[target_index];
            if target.is_dead || !target.connected {
                return;
            }
            if target.protected_until > self.server_time || self.friendly(attacker_id, target) {
                return;
            }
            if !attacker_id.is_empty() && attacker_id == target.id {
                return;
            }
            target_id = target.id.clone();
            target_name = target.name.clone();
            target_x = target.x;
            target_y = target.y;
        }

        let blocked = self.players[target_index].input.block && weapon.name != "摔落";
        let target_vehicle = self.players[target_index].vehicle_kind;
        let target_vehicle_id = self.players[target_index].vehicle_id.clone();
        let vehicle_damage = target_vehicle.map_or(1.0, VehicleKind::damage_taken_multiplier);
        let armor =
            if target_vehicle_id.is_none() && self.players[target_index].buff == Buff::Stoneskin {
                0.7
            } else {
                1.
            };
        let amount = (damage * armor * if blocked { 0.5 } else { 1.0 } * vehicle_damage)
            .round()
            .max(1.0);
        let push = weapon.knockback
            * if blocked { 0.5 } else { 1.0 }
            * target_vehicle.map_or(1.0, VehicleKind::knockback_multiplier);
        let length = (dir_x * dir_x + dir_y * dir_y).sqrt().max(f64::EPSILON);

        {
            let target = &mut self.players[target_index];
            if target_vehicle_id.is_none() {
                let absorb = target.shield.min(amount as u8);
                target.shield -= absorb;
                let lost = amount - f64::from(absorb);
                target.health = (target.health - lost).max(0.0);
                if lost >= 30. || target.health <= 0. {
                    target.buff = Buff::None;
                    target.buff_until = 0.;
                }
            }
            target.hit_until = self.server_time + HIT_FLASH_MS;
            target.push_vx += (dir_x / length) * push;
            target.push_vy += (dir_y / length) * push;
        }

        #[cfg(test)]
        if (1..=6).contains(&weapon.index) && attacker_id != target_id {
            if let Some(i) = self.get_player_index(attacker_id) {
                if let Some(m) = &mut self.metrics {
                    m.contact(i, weapon.index, &self.players[target_index], amount);
                }
            }
        }
        self.events.push(SimEvent::Damage {
            target_id: target_id.clone(),
            attacker_id: attacker_id.to_string(),
            amount,
            weapon_index: weapon.index,
            x: target_x,
            y: target_y,
        });

        // Being hit is a perception cue: the bot remembers where the shot came
        // from even if the attacker is currently behind cover.
        if self.players[target_index].is_ai && !attacker_id.is_empty() {
            if let Some(attacker_index) = self.get_player_index(attacker_id) {
                let attacker_x = self.players[attacker_index].x;
                let attacker_y = self.players[attacker_index].y;
                let now = self.server_time;
                let ai = &mut self.players[target_index].ai;
                ai.last_seen_x = attacker_x;
                ai.last_seen_y = attacker_y;
                ai.last_seen_at = now;
                if ai.target_id.is_none()
                    || (ai.target_id.as_deref() != Some(attacker_id) && !ai.target_visible)
                {
                    ai.target_id = Some(attacker_id.to_string());
                    ai.target_visible = false;
                    ai.reaction_until = now + 180.0;
                }
            }
        }

        if let Some(vehicle_id) = target_vehicle_id {
            self.damage_vehicle(&vehicle_id, amount);
            return;
        }
        if self.players[target_index].health > 0.0 {
            return;
        }

        self.leave_vehicle(target_index);
        {
            let target = &mut self.players[target_index];
            target.is_dead = true;
            target.deaths += 1;
            target.flight = None;
            target.swing = None;
            target.seal = None;
            target.respawn_at = self.server_time + ARENA.respawn_ms;
            target.input = MoveInput {
                weapon_index: target.weapon_index,
                ..MoveInput::default()
            };
            target.attack_until = 0.0;
            target.reload_end_at = 0.0;
            target.next_attack_at = 0.0;
            target.vx = 0.0;
            target.vy = 0.0;
            target.push_vx = 0.0;
            target.push_vy = 0.0;
            target.state = PlayerAnimState::Idle;
        }

        let mut attacker_kills = None;
        if !attacker_id.is_empty() && attacker_id != target_id {
            if let Some(attacker_index) = self.get_player_index(attacker_id) {
                let loot = (self.players[target_index].gold / 2).min(15);
                self.players[target_index].gold -= loot;
                let attacker = &mut self.players[attacker_index];
                attacker.gold += loot + 10;
                if attacker.team > 0 {
                    self.team_scores[attacker.team as usize - 1] += 1;
                }
                attacker.kills += 1;
                attacker_kills = Some(self.players[attacker_index].kills);
            }
        }

        self.events.push(SimEvent::Death {
            player_id: target_id.clone(),
            killer_id: attacker_id.to_string(),
            killer_name: attacker_name.to_string(),
            victim_name: target_name.clone(),
            weapon_name: weapon.name.to_string(),
            x: target_x,
            y: target_y,
        });

        self.kill_feed.push(KillFeedEntry {
            killer_name: if attacker_name.is_empty() {
                "环境".to_string()
            } else {
                attacker_name.to_string()
            },
            victim_name: target_name,
            weapon_name: weapon.name.to_string(),
            at: self.server_time,
        });
        if self.kill_feed.len() > KILL_FEED_LIMIT {
            let excess = self.kill_feed.len() - KILL_FEED_LIMIT;
            self.kill_feed.drain(0..excess);
        }

        if self.mode == GameMode::Ffa
            && attacker_kills.is_some_and(|kills| kills >= ARENA.score_limit)
        {
            self.finish_match();
        }
    }
}
