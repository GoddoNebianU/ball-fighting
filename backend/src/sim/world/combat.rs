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
            "sea" => return f64::NEG_INFINITY,
            "rock" => 18.,
            "pine" => 100.,
            "pier" | "cargo" | "lift" => 76.,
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
    pub(super) fn blocks_shot(&self, obstacle: &Obstacle, z: f64) -> bool {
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
    // Underbrush disappears with the living pine. Firing blind still works.
    pub(crate) fn concealed(&self, observer: &SimPlayer, target: &SimPlayer) -> bool {
        self.concealed_from(observer.x, observer.y, target)
    }

    pub(super) fn concealed_from(&self, x: f64, y: f64, target: &SimPlayer) -> bool {
        target.vehicle_id.is_none()
            && target.z <= 0.
            && matches!(target.state, PlayerAnimState::Idle | PlayerAnimState::Walk)
            && distance(x, y, target.x, target.y) > 225.
            && self
                .obstacles
                .iter()
                .any(|o| o.kind == "pine" && distance(target.x, target.y, o.x, o.y) < 95.)
    }

    pub(crate) fn clear_ground_fire(&self, (x, y): (f64, f64), (tx, ty): (f64, f64)) -> bool {
        let height = |x, y| {
            elevation(x, y)
                - if crate::sim::map::trench(x, y) {
                    32.
                } else {
                    0.
                }
        };
        let z = height(x, y);
        let dz = height(tx, ty) - z;
        !self.obstacles.iter().any(|o| {
            segment_rect_t(x, y, tx, ty, o, ARENA.bullet_radius)
                .is_some_and(|t| self.blocks_shot(o, z + dz * t))
        })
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
        if self.sustain(index, weapon.index) {
            return;
        }
        let guard = weapon.index == AEGIS && self.players[index].can_equip(AEGIS);
        let cost = if guard && self.players[index].caught > 0 {
            Some(0.)
        } else {
            weapon.mana_cost
        };
        if guard {
            let p = &self.players[index];
            let holding = p.input.touch_draw.unwrap_or(p.input.attack);
            if p.mana < cost.unwrap_or_default() || p.input.block || now < p.next_attack_at {
                self.players[index].draw_start = None;
                self.players[index].caught = 0;
                return;
            }
            if holding
                && now - *self.players[index].draw_start.get_or_insert(now) < weapon.charge_ms
            {
                self.catch_rounds(index);
                // Absorbed projectiles cannot be restored on cancel. Pay once on first contact.
                if self.players[index].caught > 0 {
                    self.players[index].mana -= cost.unwrap_or_default();
                    self.players[index].protected_until = 0.;
                }
                return;
            }
            if self.players[index].input.touch_draw.is_some() && !self.players[index].input.attack {
                self.players[index].draw_start = None;
                self.players[index].caught = 0;
                return;
            }
        } else {
            self.players[index].caught = 0;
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
                    && matches!(s.kind, 5 | 6 | NODE)
                    && s.due > now
                    && now >= s.start + ARM_MS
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
                    if s.kind == NODE {
                        s.kind = 5;
                        s.damage = get_weapon(SPARK).damage;
                    }
                    s.due = now;
                    triggered = true;
                }
            }
            if triggered {
                return;
            }
        }
        let p = &mut self.players[index];
        let charged = weapon.charge_ms > 0.
            && p.can_equip(weapon.index)
            && !p.input.block
            && now >= p.next_attack_at;
        if charged {
            if let Some(holding) = p.input.touch_draw {
                if holding {
                    p.draw_start.get_or_insert(now);
                    return;
                }
                if !p.input.attack {
                    p.draw_start = None;
                    return;
                }
                p.draw_start.get_or_insert(now);
            } else if p.input.attack && now - *p.draw_start.get_or_insert(now) < weapon.charge_ms {
                return;
            }
            let Some(start) = p.draw_start.take() else {
                return;
            };
            let charge = ((now - start) / weapon.charge_ms).clamp(0., 1.);
            if weapon.index == HEW {
                weapon.damage *= 1. + charge;
                weapon.range += 190. * charge;
            } else if weapon.index == DRAW {
                weapon.damage *= 1. + 2.35 * charge;
            }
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
            if let Some(cost) = cost {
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

        let caster = &self.players[index];
        if matches!(weapon.index, STORM_RING | SNARE | FIRE_WALL) && caster.input.throw_range > 0. {
            weapon.range = caster.input.throw_range.clamp(50., weapon.range);
        }
        if weapon.index == COMMAND && caster.input.throw_range > 0. {
            let d = caster
                .input
                .throw_range
                .clamp(50., weapon.placement_range.unwrap());
            let (x, y) = (
                caster.x + d * caster.aim.cos(),
                caster.y + d * caster.aim.sin(),
            );
            if x.abs() > ARENA.width / 2.
                || y.abs() > ARENA.height / 2.
                || self.houses.iter().any(|h| h.contains(x, y))
            {
                return;
            }
        }
        if (matches!(weapon.index, STORM_RING | SNARE | FIRE_WALL)
            && !self.valid_field(caster, weapon))
            || (weapon.index == COMMAND && self.guardian(&caster.id).is_none())
        {
            return;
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

        if let Some(cost) = cost {
            self.players[index].mana -= cost;
        }
        if !vehicle_only && self.class_attack(index, &mut weapon) {
            return;
        }
        if (FIREBALL..=FIRE_BOLT).contains(&weapon.index) {
            let p = &mut self.players[index];
            if weapon.index == MAGIC_MISSILE {
                p.channel = Some((MAGIC_MISSILE, now + 350.));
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
                    p.push_vx += p.aim.cos() * weapon.impulse;
                    p.push_vy += p.aim.sin() * weapon.impulse;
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
        } else if weapon.index == BREACH {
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
            let unit = if matches!(weapon.index, SHURIKEN) {
                f64::from(pellet) / f64::from(count - 1)
            } else {
                (f64::from(pellet) + self.rng.random()) / f64::from(count)
            };
            let aim = if weapon.index == FAN_BOW {
                shooter.aim
            } else {
                shooter.aim + (unit * 2. - 1.) * spread
            };
            let bullet = SimBullet {
                burst_hits: None,
                transformed: false,
                frozen: false,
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
}
