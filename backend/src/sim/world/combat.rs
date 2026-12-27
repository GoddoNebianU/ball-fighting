use super::*;

impl SimBullet {
    pub(super) fn height_at(&self, travel: f64) -> f64 {
        self.z + self.vz * travel / self.vx.hypot(self.vy).max(1.)
    }
}

impl World {
    fn blocks_shot(&self, obstacle: &Obstacle, z: f64) -> bool {
        let limit = match obstacle.kind {
            "sea" | "lake" => return false,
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
        z < limit + elevation(obstacle.x, obstacle.y)
    }
    // Only the ground floor is open. Upper floors form one solid slab.
    fn crosses_floor(&self, launch_roof: Option<usize>, x: f64, y: f64, z: f64) -> bool {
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
    pub(super) fn try_attack(&mut self, index: usize, weapon: WeaponDef) {
        let now = self.server_time;
        let vehicle_only = weapon.vehicle_only;
        {
            let player = &self.players[index];
            if !player.input.attack || player.input.block || now < player.next_attack_at {
                return;
            }
            if let Some(cost) = mana_cost(weapon.index) {
                if player.skin != FIRE_MAGE || player.mana < cost {
                    return;
                }
            } else if !vehicle_only {
                if player.skin == FIRE_MAGE {
                    return;
                }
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
            player.next_attack_at = now + weapon.cooldown_ms * if boost { 0.6 } else { 1. };
            player.attack_until = now + weapon.duration_ms;
            player.state = PlayerAnimState::Attack;
            *player
                .ammo
                .get(player.weapon_index as usize)
                .unwrap_or(&0.0)
        };

        if let Some(cost) = mana_cost(weapon.index) {
            let p = &mut self.players[index];
            p.mana -= cost;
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
            self.perform_melee(index, weapon);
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

    pub(super) fn perform_melee(&mut self, shooter_index: usize, weapon: WeaponDef) {
        let (shooter_id, shooter_name, shooter_x, shooter_y, shooter_aim) = {
            let shooter = &self.players[shooter_index];
            (
                shooter.id.clone(),
                shooter.name.clone(),
                shooter.x,
                shooter.y,
                shooter.aim,
            )
        };

        self.events.push(SimEvent::Melee {
            player_id: shooter_id.clone(),
            weapon_index: weapon.index,
            x: shooter_x,
            y: shooter_y,
            aim: shooter_aim,
        });

        for i in 0..self.monsters.len() {
            let m = &self.monsters[i];
            if self.players[shooter_index].z <= 0.
                && m.health > 0.
                && distance(shooter_x, shooter_y, m.x, m.y) <= weapon.range + m.kind.radius()
                && angle_difference(shooter_aim, (m.y - shooter_y).atan2(m.x - shooter_x)) <= 0.9
                && self.path_clear(shooter_x, shooter_y, m.x, m.y, 0.)
            {
                self.hurt_monster_with_push(
                    i,
                    &shooter_id,
                    weapon.index,
                    weapon.damage,
                    shooter_aim.cos(),
                    shooter_aim.sin(),
                    weapon.knockback * m.kind.ram_knockback_multiplier(),
                );
            }
        }
        for i in 0..self.trees.len() {
            let tree = &self.trees[i];
            if self.players[shooter_index].z <= 0.
                && tree.health > 0.
                && distance(shooter_x, shooter_y, tree.x, tree.y) <= weapon.range + 26.0
                && angle_difference(shooter_aim, (tree.y - shooter_y).atan2(tree.x - shooter_x))
                    <= 0.9
                && self.path_clear(shooter_x, shooter_y, tree.x, tree.y, 0.)
            {
                self.hurt_tree(i, &shooter_id, &shooter_name, weapon.index, weapon.damage);
            }
        }
        for target_index in 0..self.players.len() {
            if target_index == shooter_index {
                continue;
            }
            let target = &self.players[target_index];
            if target.is_dead || !target.connected {
                continue;
            }
            let dist = distance(shooter_x, shooter_y, target.x, target.y);
            if (target.z - self.players[shooter_index].z).abs() > 40.
                || dist > weapon.range + ARENA.player_radius
            {
                continue;
            }
            let angle_to_target = (target.y - shooter_y).atan2(target.x - shooter_x);
            if angle_difference(shooter_aim, angle_to_target) > 0.9 {
                continue;
            }
            if !self.path_clear(shooter_x, shooter_y, target.x, target.y, 0.0) {
                continue;
            }
            self.apply_damage(
                &shooter_id,
                &shooter_name,
                target_index,
                weapon,
                weapon.damage,
                angle_to_target.cos(),
                angle_to_target.sin(),
            );
            if self.status != GameStatus::Playing {
                return;
            }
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
        let count = if fan { 7 } else { 1 };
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
            let unit = (f64::from(pellet) + self.rng.random()) / f64::from(count);
            let aim = shooter.aim + (unit * 2. - 1.) * spread;
            let bullet = SimBullet {
                #[cfg(test)]
                fired_at: self.server_time,
                travel: 0.,
                launch_roof,
                z: elevation(shooter.x, shooter.y) + shooter.z + 33. * shooter.input.slope,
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

    pub(super) fn update_bullets(&mut self, dt: f64) {
        let half_width = ARENA.width / 2.0;
        let half_height = ARENA.height / 2.0;
        let mut index = 0;

        while index < self.bullets.len() && self.is_playing() {
            if self.server_time >= self.bullets[index].dies_at {
                let b = self.bullets.remove(index);
                if matches!(b.weapon_index, 6 | 7) {
                    self.explode(&b, b.x, b.y);
                }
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
                let b = self.bullets.remove(index);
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
                        b.damage,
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

        let blocked = self.players[target_index].input.block;
        let target_vehicle = self.players[target_index].vehicle_kind;
        let target_vehicle_id = self.players[target_index].vehicle_id.clone();
        let vehicle_damage = target_vehicle.map_or(1.0, VehicleKind::damage_taken_multiplier);
        let amount = (damage * if blocked { 0.5 } else { 1.0 } * vehicle_damage)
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
                target.health = (target.health - (amount - f64::from(absorb))).max(0.0);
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
