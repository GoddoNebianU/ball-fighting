use super::*;
impl World {
    // Separate occupied hulls once per pair. Parked vehicles stay passable so
    // abandoned purchases can't permanently barricade a bridge.
    fn resolve_vehicle_contacts(&mut self) {
        let mut impacts = Vec::new();
        for i in 0..self.vehicles.len() {
            let (left, right) = self.vehicles.split_at_mut(i + 1);
            let a = &mut left[i];
            if a.driver_id.is_none() {
                continue;
            };
            for b in right {
                if b.driver_id.is_none() {
                    continue;
                };
                let (sa, sb) = (a.kind.spec(), b.kind.spec());
                let reach = sa.body_radius + sb.body_radius;
                if sa.flying != sb.flying
                    || distance(a.x, a.y, b.x, b.y) >= reach + sa.axle_offset + sb.axle_offset
                {
                    continue;
                }
                let mut closest = (reach, 0., 0.);
                for (ax, ay) in a.kind.hull(a.x, a.y, a.aim) {
                    for (bx, by) in b.kind.hull(b.x, b.y, b.aim) {
                        let d = distance(ax, ay, bx, by);
                        if d < closest.0 {
                            closest = (d, bx - ax, by - ay);
                        }
                    }
                }
                let (d, dx, dy) = closest;
                if d >= reach {
                    continue;
                }
                let (nx, ny) = if d > 0.01 { (dx / d, dy / d) } else { (1., 0.) };
                let ca = a.aim.cos() * nx + a.aim.sin() * ny;
                let cb = b.aim.cos() * nx + b.aim.sin() * ny;
                let va = a.speed * ca;
                let vb = -b.speed * cb;
                let closing = (va + vb).max(0.);
                let share = sa.knockback / (sa.knockback + sb.knockback);
                let shift = |v: &mut Vehicle, k: f64| {
                    let depth = k * (reach - d + 0.1);
                    (v.x, v.y) = move_hull(
                        v.kind,
                        (v.x, v.y),
                        v.aim,
                        (nx * depth, ny * depth),
                        &self.obstacles,
                    );
                };
                shift(a, -share);
                shift(b, 1. - share);
                if closing <= 0. {
                    continue;
                }
                let (a_id, b_id) = (a.driver_id.as_ref().unwrap(), b.driver_id.as_ref().unwrap());
                a.speed -= closing * ca * share;
                b.speed += closing * cb * (1. - share);
                for (id, other, approach, spec, ready, x, y) in [
                    (a_id, b_id, va, sa, a.ram_ready_at, nx, ny),
                    (b_id, a_id, vb, sb, b.ram_ready_at, -nx, -ny),
                ] {
                    if !spec.flying
                        && approach.min(closing) >= spec.ram_min_speed
                        && ready <= self.server_time
                    {
                        impacts.push((
                            id.clone(),
                            other.clone(),
                            spec.ram_damage * approach.min(closing) / spec.max_forward_speed,
                            x,
                            y,
                        ));
                    }
                }
            }
        }
        for v in &self.vehicles {
            if v.driver_id.is_none() {
                continue;
            }
            for p in &mut self.players {
                if p.vehicle_id.as_ref() == Some(&v.id) {
                    (p.x, p.y) = (v.x, v.y);
                }
            }
        }
        // Queue both sides before damage so a head-on collision is symmetric.
        for (id, other, damage, x, y) in impacts {
            let Some(i) = self.get_player_index(&other) else {
                continue;
            };
            let Some(p) = self.get_player(&id) else {
                continue;
            };
            if self.friendly(&id, &self.players[i])
                || self.players[i].vehicle_id.is_none()
                || self.players[i].protected_until > self.server_time
            {
                continue;
            }
            let name = p.name.clone();
            if let Some(v) = self
                .vehicles
                .iter_mut()
                .find(|v| v.driver_id.as_ref() == Some(&id))
            {
                v.ram_ready_at = self.server_time + v.kind.spec().ram_cooldown_ms;
            }
            let mut ram = get_weapon(VEHICLE_RAM_WEAPON_INDEX);
            ram.knockback = damage * 10.;
            self.apply_damage(&id, &name, i, ram, damage, x, y);
        }
    }
    pub(super) fn update_vehicle_rams(&mut self) {
        self.resolve_vehicle_contacts();
        let now = self.server_time;
        for vi in 0..self.vehicles.len() {
            let v = &self.vehicles[vi];
            let Some(driver_id) = v.driver_id.clone() else {
                continue;
            };
            let Some(driver) = self.get_player(&driver_id) else {
                continue;
            };
            let spec = v.kind.spec();
            if spec.flying || v.speed.abs() < 1. {
                continue;
            }
            let name = driver.name.clone();
            let sign = v.speed.signum();
            let (dx, dy) = (v.aim.cos() * sign, v.aim.sin() * sign);
            let speed = v.speed.abs();
            let ratio = (speed / spec.max_forward_speed).min(1.);
            let ready = now >= v.ram_ready_at;
            let (x, y) = (v.x, v.y);
            // Contact with the leading disc. Preserve lateral offset so a graze
            // slides off instead of magnetically snapping to the centreline.
            let bumper = |tx: f64, ty: f64, r: f64| {
                let along = (tx - x) * dx + (ty - y) * dy;
                let cross = (ty - y) * dx - (tx - x) * dy;
                let reach = spec.body_radius + r;
                if along < 0. || cross.abs() >= reach || along > spec.axle_offset + reach {
                    return None;
                }
                let forward = (reach * reach - cross * cross).sqrt();
                let depth = spec.axle_offset + forward - along;
                if depth < 0. || !self.path_clear(x, y, tx, ty, 0.) {
                    return None;
                }
                let normal = forward / reach;
                let (nx, ny) = (
                    dx * normal - dy * cross / reach,
                    dy * normal + dx * cross / reach,
                );
                let pos = resolve_obstacles(
                    tx,
                    ty,
                    nx * (depth + 0.1) * normal,
                    ny * (depth + 0.1) * normal,
                    r,
                    &self.obstacles,
                );
                Some((pos, normal))
            };
            let mut hits = Vec::new();
            for (i, p) in self.players.iter().enumerate() {
                if p.is_dead
                    || !p.connected
                    || p.z > 0.
                    || p.vehicle_id.is_some()
                    || p.protected_until > now
                    || self.friendly(&driver_id, p)
                {
                    continue;
                }
                if let Some((pos, normal)) = bumper(p.x, p.y, ARENA.player_radius) {
                    hits.push((false, i, pos, normal));
                }
            }
            for (i, m) in self.monsters.iter().enumerate() {
                if m.health <= 0. || m.z > 0. || self.allied_summon(&driver_id, m) {
                    continue;
                }
                if let Some((pos, normal)) = bumper(m.x, m.y, m.kind.radius()) {
                    hits.push((true, i, pos, normal));
                }
            }
            let mut strongest: f64 = 0.;
            for (monster, i, (px, py), normal) in hits {
                if monster {
                    let m = &mut self.monsters[i];
                    (m.x, m.y) = (px, py);
                } else {
                    let p = &mut self.players[i];
                    (p.x, p.y) = (px, py);
                }
                if !ready || speed * normal < spec.ram_min_speed {
                    continue;
                }
                strongest = strongest.max(normal);
                let mut ram = get_weapon(VEHICLE_RAM_WEAPON_INDEX);
                ram.knockback = spec.ram_knockback * (0.2 + ratio) * normal;
                let damage = spec.ram_damage * (0.35 + 0.65 * ratio) * normal;
                if monster {
                    let push = ram.knockback * self.monsters[i].kind.ram_knockback_multiplier();
                    self.hurt_monster_with_push(
                        i,
                        &driver_id,
                        VEHICLE_RAM_WEAPON_INDEX,
                        (damage * 1.45).round(),
                        dx,
                        dy,
                        push,
                    );
                } else {
                    self.apply_damage(&driver_id, &name, i, ram, damage, dx, dy);
                }
                if self.is_finished() {
                    return;
                }
            }
            if strongest > 0. {
                let v = &mut self.vehicles[vi];
                v.ram_ready_at = now + spec.ram_cooldown_ms;
                v.speed *= 1. - 0.18 * strongest;
            }
        }
    }
}
