use super::*;
impl SimBullet {
    fn first_contact(&self, id: &str) -> bool {
        let Some(burst) = &self.burst_hits else {
            return true;
        };
        let mut hit = burst.lock().unwrap();
        if hit.iter().any(|v| v == id) {
            return false;
        }
        hit.push(id.to_owned());
        true
    }
}
impl World {
    fn projectile_push(&self, k: i32, owner: &str) -> f64 {
        if k == HURL_AXE && self.get_player(owner).is_some_and(|p| p.input.block) {
            -1600.
        } else {
            get_weapon(k).knockback
        }
    }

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
                if b.weapon_index == THORN
                    && !b.transformed
                    && (b.z - elevation(b.x, b.y)).abs() < 48.
                {
                    self.patch(&b.owner_id, SEED, Point { x: b.x, y: b.y });
                }
                if matches!(b.weapon_index, 6 | 7) {
                    self.explode(&b, b.x, b.y);
                }
                continue;
            }

            if self.bullets[index].weapon_index == SHURIKEN && self.bullets[index].damage == 0. {
                index += 1;
                continue;
            }
            if self.bullets[index].weapon_index == FIRE_BOLT && self.bullets[index].transformed {
                if self.collect_ember(index) {
                    self.bullets.remove(index);
                } else {
                    index += 1;
                }
                continue;
            }
            if self.stasis(index, dt) {
                index += 1;
                continue;
            }
            self.split_projectile(index);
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
                    if t == nearest && self.obstacles[i].breakable() {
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
                    if !b.first_contact(&self.monsters[m].id) {
                        self.bullets.remove(index);
                        continue;
                    }
                    self.contact_skill(index, t * dt, true);
                    let b = self.bullets.remove(index);
                    let speed = b.vx.hypot(b.vy).max(f64::EPSILON);
                    let impulse = self.projectile_push(b.weapon_index, &owner_id)
                        * self.monsters[m].kind.ram_knockback_multiplier();
                    if b.weapon_index == FIRE_BOLT {
                        self.attach(&owner_id, self.monsters[m].id.clone(), BURN);
                    }
                    self.hurt_monster_with_push(
                        m,
                        &owner_id,
                        b.weapon_index,
                        ranged_damage(b.weapon_index, b.damage, b.travel + t * dt * speed),
                        b.vx / speed * impulse.signum(),
                        b.vy / speed * impulse.signum(),
                        impulse.abs(),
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
                if weapon_index == SPARK
                    && self.bank_spark(index, obstacle_hit.unwrap().0, obstacle_t * dt)
                {
                    index += 1;
                    continue;
                }
                self.contact_skill(index, obstacle_t * dt, false);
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
                if !b.first_contact(&self.players[target_index].id) {
                    self.bullets.remove(index);
                    continue;
                }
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
                self.contact_skill(index, t * dt, true);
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
                let mut weapon = get_weapon(weapon_index);
                weapon.knockback = self.projectile_push(weapon_index, &owner_id);
                let speed = (vx * vx + vy * vy).sqrt().max(f64::EPSILON);
                let attacker_name = self
                    .get_player(&owner_id)
                    .map(|p| p.name.clone())
                    .unwrap_or_else(|| {
                        if owner_id.starts_with("zombie-") {
                            MonsterKind::Zombie.name().into()
                        } else {
                            MonsterKind::Pallmoth.name().into()
                        }
                    });
                if weapon_index == FIRE_BOLT {
                    self.attach(&owner_id, self.players[target_index].id.clone(), BURN);
                }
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
            if let Some(vi) = self.vehicle_index_for_player(player_index) {
                let v = &self.vehicles[vi];
                if player.vehicle_seat == Some(VehicleSeat::Passenger)
                    || v.passenger_id.as_ref() == Some(&bullet.owner_id)
                {
                    continue;
                }
                let r = v.kind.spec().body_radius + bullet.radius;
                let z = bullet.z - player.z - elevation(v.x, v.y);
                let dz = bullet.height_at(length_sq.sqrt()) - bullet.z;
                for (px, py) in v.kind.hull(v.x, v.y, v.aim) {
                    if let Some(t) = swept_hull((x1 - px, y1 - py, z), (dx, dy, dz), r) {
                        if t < best_t {
                            best_t = t;
                            best = Some((player_index, t));
                        }
                    }
                }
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
}

// Intersect the horizontal disc and vertical slab over the same time interval.
fn swept_hull(
    (x, y, z): (f64, f64, f64),
    (dx, dy, dz): (f64, f64, f64),
    radius: f64,
) -> Option<f64> {
    let a = dx * dx + dy * dy;
    let b = x * dx + y * dy;
    let c = x * x + y * y - radius * radius;
    let mut lo: f64 = 0.;
    let mut hi: f64 = 1.;
    if a > 1e-9 {
        let disc = b * b - a * c;
        if disc < 0. {
            return None;
        }
        let root = disc.sqrt();
        lo = lo.max((-b - root) / a);
        hi = hi.min((-b + root) / a);
    } else if c > 0. {
        return None;
    }
    if dz.abs() > 1e-9 {
        let t1 = (-30. - z) / dz;
        let t2 = (30. - z) / dz;
        lo = lo.max(t1.min(t2));
        hi = hi.min(t1.max(t2));
    } else if z.abs() > 30. {
        return None;
    }
    (lo <= hi).then_some(lo)
}
