// Equipment belongs to the vehicle, so promotion and re-entry never reset cooldowns.
use super::*;
use std::f64::consts::{FRAC_PI_2, PI};
use Rig::*;

fn offset(p: Point, angle: f64, length: f64) -> Point {
    Point {
        x: p.x + angle.cos() * length,
        y: p.y + angle.sin() * length,
    }
}
fn gap(a: Point, b: Point) -> f64 {
    distance(a.x, a.y, b.x, b.y)
}
fn bearing(a: Point, b: Point) -> f64 {
    (b.y - a.y).atan2(b.x - a.x)
}

impl World {
    pub(super) fn operate_rig(&mut self, driver: usize, dt: f64) -> bool {
        let Some(vi) = self.vehicle_index_for_player(driver) else {
            return false;
        };
        let v = &self.vehicles[vi];
        if v.equipment.rig == Stock {
            return false;
        }
        let mut e = v.equipment.clone();
        let id = v.id.clone();
        let p = Point { x: v.x, y: v.y };
        let (heading, speed) = (v.aim, v.speed);
        let user = &self.players[driver];
        let (aim, now) = (user.aim, self.server_time);
        if e.rig == Roller {
            e.distance = if speed > 80. && v.turn_rate.abs() < 0.65 {
                (e.distance + speed * dt).min(200.)
            } else {
                0.
            };
            e.cargo = e.distance as u16;
        }
        if e.rig == Water && (280.0..=385.).contains(&p.x.abs()) && p.y.abs() > 200. {
            e.cargo = 3;
        }
        if e.rig == Magnet && e.grenade.as_ref().is_some_and(|b| b.dies_at <= now) {
            let b = e.grenade.take().unwrap();
            self.vehicles[vi].equipment.grenade = None;
            self.vehicles[vi].equipment.cargo = 0;
            self.explode(&b, p.x, p.y);
            return true;
        }
        if user.input.attack && !user.input.block && now >= e.ready && now >= e.active {
            let side = if (aim - heading).sin() >= 0. { 1. } else { -1. };
            let angle = match e.rig {
                Brush | Broadside => heading + FRAC_PI_2 * side,
                Plow | Roller | Shield => heading,
                Net | Drifter => heading + PI,
                _ => aim,
            };
            let (duration, cooldown, reach) = match e.rig {
                Plow => (3000., 6000., 59.),
                Roller if e.distance >= 200. => (450., 5000., 52.),
                Fork => (180., 500., 180.),
                Tow => (800., 2500., 280.),
                Brush => (2000., 6000., 62.),
                Hammer => (1100., 5500., 0.),
                Hopper => (350., 2400., 180.),
                Drifter if speed.abs() > 150. => (400., 1800., 58.),
                Jet => (180., if e.cargo == 1 { 5000. } else { 400. }, 78.),
                Rescue => (500., 1000., 130.),
                Cable => (350., 750., 420.),
                Hover => (900., 4500., 0.),
                Mortar => (1300., 3500., 300.),
                Broadside => (580., 2600., 320.),
                Rail => (750., 3200., 580.),
                Flame => (5000., 6500., 112.),
                Arc => (320., 2200., 220.),
                Saw => (1200., 1900., 280.),
                Shield => (3500., 7000., 56.),
                Net => (6000., 8000., 75.),
                Water if e.cargo > 0 => (1300., 1800., 108.),
                Magnet => (160., 320., 140.),
                Barrier => (6000., 9000., 90.),
                Hive => (6000., 6000., 145.),
                Medic => (3000., 6500., 115.),
                Weld => (320., 1000., 90.),
                Supply => (300., 650., 170.),
                Lure => (3000., 15000., 160.),
                Radar => (4000., 8000., 0.),
                Salvage => (350., 500., 155.),
                _ => return true,
            };
            self.players[driver].protected_until = 0.;
            e.direction = angle;
            e.active = now + duration;
            e.ready = now + cooldown;
            e.next = now;
            if matches!(e.rig, Lure | Barrier)
                && !self.path_clear(
                    p.x,
                    p.y,
                    offset(p, angle, reach).x,
                    offset(p, angle, reach).y,
                    4.,
                )
            {
                return true;
            }
            if e.rig != Cable {
                e.origin = p;
                e.target = offset(p, angle, reach);
            }
            match e.rig {
                Roller => e.distance = 0.,
                Shield => e.cargo = 220,
                Hive => e.cargo = 3,
                Water => e.cargo -= 1,
                Jet => e.cargo = 1 - e.cargo,
                Hammer | Rail => e.next = e.active - 80.,
                Mortar => {
                    self.strikes.push(Strike {
                        owner: self.players[driver].id.clone(),
                        origin: p,
                        target: e.target,
                        start: now,
                        due: e.active,
                        damage: 120.,
                        kind: 1,
                    });
                }
                _ => {}
            }
        }
        if now < e.active && now >= e.next {
            let period = match e.rig {
                Plow | Brush | Flame | Water | Saw => 150.,
                Broadside => 200.,
                Medic => 500.,
                Net => 80.,
                _ => 10000.,
            };
            e.next = now + period;
            match e.rig {
                Plow | Roller | Brush | Hammer | Drifter | Jet | Rail | Broadside | Flame
                | Water | Saw | Arc | Net => self.rig_attack(driver, vi, p, &mut e),
                Hopper | Cable | Hover | Tow => self.rig_travel(vi, p, &mut e),
                Mortar | Hive | Shield | Barrier | Lure => {}
                _ => self.rig_support(driver, vi, p, &mut e),
            }
        }
        if let Some(v) = self.vehicles.iter_mut().find(|v| v.id == id) {
            v.equipment = e;
        }
        true
    }

    fn relocate_rig(&mut self, vi: usize, to: Point) {
        let v = &mut self.vehicles[vi];
        v.x = to.x;
        v.y = to.y;
        v.speed = 0.;
        v.turn_rate = 0.;
        for player in &mut self.players {
            if player.vehicle_id.as_ref() == Some(&v.id) {
                player.x = to.x;
                player.y = to.y;
                player.vx = 0.;
                player.vy = 0.;
            }
        }
    }

    fn rig_travel(&mut self, vi: usize, p: Point, e: &mut Equipment) {
        let radius = self.vehicles[vi].kind.body_radius();
        let mut to = e.target;
        match e.rig {
            Tow => {
                let candidate = self
                    .vehicles
                    .iter()
                    .enumerate()
                    .filter(|(_, v)| v.driver_id.is_none() && v.passenger_id.is_none())
                    .map(|(i, v)| (i, Point { x: v.x, y: v.y }))
                    .filter(|(_, q)| {
                        gap(p, *q) <= 280.
                            && gap(p, *q) > 72.
                            && (bearing(p, *q) - e.direction).cos() > 0.5
                            && self.path_clear(p.x, p.y, q.x, q.y, 40.)
                    })
                    .min_by_key(|(_, q)| gap(p, *q) as u32);
                if let Some((i, q)) = candidate {
                    e.target = q;
                    self.relocate_rig(i, offset(p, bearing(p, q), 72.));
                }
                return;
            }
            Hover => {
                if !(310.0..=460.).contains(&p.x.abs()) || p.y.abs() < 225. {
                    e.active = 0.;
                    e.ready = 0.;
                    return;
                }
                to = Point { x: -p.x, y: p.y };
                e.target = to;
            }
            Cable => match e.cargo {
                0 => {
                    e.origin = p;
                    e.target = p;
                    e.cargo = 1;
                    return;
                }
                1 => {
                    if gap(p, e.origin) > 420.
                        || gap(p, e.origin) < 65.
                        || !self.path_clear(p.x, p.y, e.origin.x, e.origin.y, radius)
                    {
                        return;
                    }
                    e.target = p;
                    e.cargo = 2;
                    return;
                }
                _ => {
                    if gap(p, e.origin) < 65. {
                        to = e.target;
                    } else if gap(p, e.target) < 65. {
                        to = e.origin;
                    } else {
                        e.cargo = 0;
                        return;
                    }
                }
            },
            _ => {}
        }
        let blocked = self.obstacles.iter().any(|o| {
            if e.rig == Hover && o.kind == "sea" {
                return false;
            }
            if e.rig == Hopper && matches!(o.kind, "rock" | "sandbag") {
                return false;
            }
            segment_rect_t(p.x, p.y, to.x, to.y, o, radius).is_some()
        });
        if !blocked && self.nearest_free_position(to.x, to.y, radius) == (to.x, to.y) {
            e.transit = Some((p, to, self.server_time));
            self.vehicles[vi].speed = 0.;
            self.vehicles[vi].turn_rate = 0.;
        } else {
            e.active = 0.;
            e.ready = 0.;
        }
    }

    fn rig_attack(&mut self, driver: usize, vi: usize, p: Point, e: &mut Equipment) {
        let now = self.server_time;
        let mut angle = e.direction;
        let mut start = p;
        let end;
        let mut pierce = false;
        // Use the same swept segment for monsters and players. Zero-length segments are discs.
        let (radius, power, push) = match e.rig {
            Plow => {
                end = offset(p, angle, 65.);
                (46., 0., 590.)
            }
            Roller => {
                end = offset(p, angle, 72.);
                (45., 38., 310.)
            }
            Brush => {
                end = offset(p, angle, 92.);
                (47., 4., 480.)
            }
            Hammer => {
                start = e.origin;
                end = start;
                (125., 75., 1100.)
            }
            Drifter => {
                self.vehicles[vi].turn_rate = 2.9;
                end = offset(p, angle, 78.);
                (63., 32., 840.)
            }
            Jet => {
                self.players[driver].push_vx -= angle.cos() * 1260.;
                self.players[driver].push_vy -= angle.sin() * 1260.;
                end = offset(p, angle, 100.);
                (45., 29., 300.)
            }
            Rail => {
                start = e.origin;
                end = e.target;
                pierce = true;
                self.players[driver].push_vx -= angle.cos() * 500.;
                self.players[driver].push_vy -= angle.sin() * 500.;
                (20., 125., 370.)
            }
            Broadside => {
                let lane = if e.active - now > 380. {
                    1.
                } else if e.active - now > 180. {
                    0.
                } else {
                    -1.
                };
                start = offset(p, self.vehicles[vi].aim, lane * 36.);
                end = offset(start, angle, 320.);
                (19., 36., 230.)
            }
            Flame if e.active - now <= 2000. => {
                start = e.target;
                end = start;
                (52., 4., 0.)
            }
            Flame | Water => {
                angle = self.players[driver].aim;
                end = offset(p, angle, if e.rig == Flame { 117. } else { 175. });
                if !self.path_clear(p.x, p.y, end.x, end.y, 1.) {
                    e.active = 0.;
                    return;
                }
                if e.rig == Water {
                    for v in &mut self.vehicles {
                        if v.equipment.rig == Flame && gap(end, v.equipment.target) < 100. {
                            v.equipment.active = 0.;
                        }
                    }
                    (38., 0., 450.)
                } else {
                    (36., 11., 25.)
                }
            }
            Arc => {
                let mut points = self
                    .monsters
                    .iter()
                    .filter(|m| m.health > 0.)
                    .map(|m| Point { x: m.x, y: m.y })
                    .filter(|q| gap(p, *q) < 320. && self.path_clear(p.x, p.y, q.x, q.y, 1.))
                    .collect::<Vec<_>>();
                points.sort_by_key(|q| gap(*q, e.target) as u32);
                let Some(&a) = points.first() else { return };
                let Some(&b) = points
                    .iter()
                    .skip(1)
                    .find(|b| gap(a, **b) < 220. && self.path_clear(a.x, a.y, b.x, b.y, 1.))
                else {
                    return;
                };
                start = a;
                end = b;
                e.origin = a;
                (34., 61., 120.)
            }
            Saw => {
                let t = 1. - (e.active - now) / 1200.;
                let apex = offset(e.origin, angle, 280.);
                let from = if t < 0.5 { e.origin } else { p };
                end = offset(
                    from,
                    bearing(from, apex),
                    gap(from, apex) * (1. - (2. * t - 1.).abs()),
                );
                start = if t < 0.01 { e.origin } else { e.target };
                if !self.path_clear(start.x, start.y, end.x, end.y, 6.) {
                    e.active = 0.;
                    return;
                }
                (26., 29., 90.)
            }
            Net => {
                start = e.origin;
                end = e.target;
                (40., 0., 0.)
            }
            _ => return,
        };
        e.target = end;
        let owner = self.players[driver].id.clone();
        let name = self.players[driver].name.clone();
        let mut hits = Vec::new();
        for (i, m) in self.monsters.iter().enumerate() {
            if m.health > 0. && !self.allied_summon(&owner, m) {
                hits.push((true, i, Point { x: m.x, y: m.y }, m.kind.radius()));
            }
        }
        for (i, u) in self.players.iter().enumerate() {
            if i != driver
                && !u.is_dead
                && u.connected
                && u.z <= 0.
                && u.protected_until <= now
                && !self.friendly(&owner, u)
                && u.vehicle_id != self.players[driver].vehicle_id
            {
                hits.push((false, i, Point { x: u.x, y: u.y }, ARENA.player_radius));
            }
        }
        hits.sort_by_key(|h| gap(start, h.2) as u32);
        let mut damage: f64 = power;
        for (monster, i, q, r) in hits {
            if !(gap(start, q) <= radius + r
                || segment_circle_hit(start.x, start.y, end.x, end.y, q.x, q.y, radius + r))
                || !self.path_clear(start.x, start.y, q.x, q.y, 1.)
            {
                continue;
            }
            let dir = match e.rig {
                Plow => {
                    angle
                        + FRAC_PI_2
                            * if (bearing(p, q) - angle).sin() > 0. {
                                1.
                            } else {
                                -1.
                            }
                }
                Hammer | Drifter => bearing(start, q),
                _ => angle,
            };
            let (dx, dy) = (dir.cos(), dir.sin());
            let stun = match e.rig {
                Net => 1000.,
                Roller => 600.,
                Hammer => 450.,
                _ => 0.,
            };
            if monster {
                if damage > 0. {
                    self.hurt_monster_with_push(
                        i,
                        &owner,
                        VEHICLE_RAM_WEAPON_INDEX,
                        damage,
                        dx,
                        dy,
                        push,
                    );
                } else {
                    let m = &mut self.monsters[i];
                    m.push_vx += dx * push;
                    m.push_vy += dy * push;
                }
                if stun > 0. {
                    let m = &mut self.monsters[i];
                    m.disabled_until = now + stun;
                    self.strikes.retain(|s| s.owner != m.id);
                }
            } else {
                if damage > 0. {
                    let mut weapon = get_weapon(VEHICLE_RAM_WEAPON_INDEX);
                    weapon.knockback = push;
                    self.apply_damage(&owner, &name, i, weapon, damage, dx, dy);
                } else {
                    self.players[i].push_vx += dx * push;
                    self.players[i].push_vy += dy * push;
                }
                if stun > 0. {
                    self.players[i].next_attack_at = self.players[i].next_attack_at.max(now + stun);
                }
            }
            if e.rig == Net {
                e.active = 0.;
            }
            if pierce {
                damage = (damage * 0.75).max(1.);
            }
            if e.rig == Broadside || self.is_finished() {
                break;
            }
        }
    }

    fn rig_support(&mut self, driver: usize, vi: usize, p: Point, e: &mut Equipment) {
        let now = self.server_time;
        let user = &self.players[driver];
        let owner = user.id.clone();
        let ally = |u: &SimPlayer| u.connected && (u.id == owner || self.friendly(&owner, u));
        match e.rig {
            Fork => {
                if e.link.is_empty() {
                    if let Some(index) = self.monsters.iter().position(|m| {
                        self.path_clear(p.x, p.y, m.x, m.y, m.kind.radius())
                            && m.disabled_until <= now
                            && m.health > 0.
                            && distance(p.x, p.y, m.x, m.y) <= 95.
                            && !m.id.ends_with("-brute")
                            && m.kind != MonsterKind::Shoggoth
                            && ((m.y - p.y).atan2(m.x - p.x) - e.direction).cos() > 0.
                    }) {
                        let m = &mut self.monsters[index];
                        m.disabled_until = now + 3000.;
                        e.link = m.id.clone();
                        e.cargo = 1;
                    }
                } else {
                    if let Some(i) = self
                        .monsters
                        .iter()
                        .position(|m| m.id == e.link && m.health > 0. && m.disabled_until > now)
                    {
                        let m = &mut self.monsters[i];
                        (m.x, m.y) = resolve_obstacles(
                            p.x,
                            p.y,
                            e.target.x - p.x,
                            e.target.y - p.y,
                            m.kind.radius(),
                            &self.obstacles,
                        );
                        m.disabled_until = 0.;
                        let (x, y) = (m.x, m.y);
                        for j in 0..self.monsters.len() {
                            let other = &self.monsters[j];
                            if distance(x, y, other.x, other.y) < 90.
                                && self.path_clear(x, y, other.x, other.y, 1.)
                            {
                                self.hurt_monster(j, &owner, VEHICLE_RAM_WEAPON_INDEX, 36.);
                            }
                        }
                    }
                    e.link.clear();
                    e.cargo = 0;
                }
            }
            Rescue => {
                if let Some(u) = self
                    .players
                    .iter()
                    .find(|u| u.is_dead && ally(u) && distance(p.x, p.y, u.x, u.y) < 130.)
                {
                    e.link = u.id.clone();
                    e.cargo = 1;
                }
            }
            Magnet => {
                if let Some(mut b) = e.grenade.take() {
                    b.owner_id = owner;
                    b.x = p.x;
                    b.y = p.y;
                    b.z = elevation(p.x, p.y);
                    b.vz = 0.;
                    b.launch_roof = None;
                    b.vx = e.direction.cos() * 410.;
                    b.vy = e.direction.sin() * 410.;
                    self.bullets.push(b);
                    e.cargo = 0;
                } else if let Some(i) = self.bullets.iter().position(|b| {
                    b.weapon_index == 6
                        && distance(p.x, p.y, b.x, b.y) < 140.
                        && self.path_clear(p.x, p.y, b.x, b.y, 1.)
                }) {
                    e.grenade = Some(self.bullets.remove(i));
                    e.cargo = 1;
                }
            }
            Medic => {
                if user.hit_until > now {
                    e.active = 0.;
                    return;
                }
                if let Some(i) = self
                    .players
                    .iter()
                    .enumerate()
                    .filter(|(_, u)| {
                        ally(u)
                            && !u.is_dead
                            && u.health < u.max_health
                            && distance(p.x, p.y, u.x, u.y) < 115.
                            && self.path_clear(p.x, p.y, u.x, u.y, 1.)
                    })
                    .min_by_key(|(_, u)| distance(p.x, p.y, u.x, u.y) as u32)
                    .map(|(i, _)| i)
                {
                    let u = &mut self.players[i];
                    e.target = Point { x: u.x, y: u.y };
                    u.health = (u.health + 6.).min(u.max_health);
                }
            }
            Weld if user.gold > 0 => {
                if let Some(i) = self.vehicles.iter().enumerate().position(|(i, v)| {
                    i != vi
                        && v.health < v.max_health
                        && distance(p.x, p.y, v.x, v.y) <= 90.
                        && v.driver_id
                            .as_deref()
                            .and_then(|id| self.get_player(id))
                            .is_some_and(ally)
                        && self.path_clear(p.x, p.y, v.x, v.y, 1.)
                }) {
                    let v = &mut self.vehicles[i];
                    v.health = (v.health + 12.).min(v.max_health);
                    e.target = Point { x: v.x, y: v.y };
                    self.players[driver].gold -= 1;
                }
            }
            Supply => {
                if e.cargo < 2 {
                    if let Some(i) = self.packs.iter().position(|b| {
                        distance(p.x, p.y, b.x, b.y) < 105.
                            && self.path_clear(p.x, p.y, b.x, b.y, 1.)
                    }) {
                        self.vehicles[vi].kits.push(self.packs.remove(i));
                        e.cargo += 1;
                        return;
                    }
                }
                if self.path_clear(p.x, p.y, e.target.x, e.target.y, 5.) {
                    if let Some(mut kit) = self.vehicles[vi].kits.pop() {
                        e.cargo -= 1;
                        (kit.x, kit.y) = self.nearest_free_position(e.target.x, e.target.y, 10.);
                        self.packs.push(kit);
                    }
                }
            }
            Salvage => {
                if self.near_shop(p.x, p.y) && e.cargo > 0 {
                    let recipients = self
                        .players
                        .iter()
                        .enumerate()
                        .filter(|(_, u)| {
                            ally(u) && !u.is_dead && distance(p.x, p.y, u.x, u.y) < 220.
                        })
                        .map(|(i, _)| i)
                        .collect::<Vec<_>>();
                    let amount = u32::from(e.cargo) * 10;
                    let n = recipients.len() as u32;
                    for i in recipients {
                        self.players[i].gold += amount / n;
                    }
                    self.players[driver].gold += amount % n;
                    e.cargo = 0;
                } else {
                    for i in (0..self.coins.len()).rev() {
                        let q = self.coins[i];
                        if e.cargo < 50
                            && gap(p, q) < 155.
                            && self.path_clear(p.x, p.y, q.x, q.y, 1.)
                        {
                            self.coins.remove(i);
                            e.cargo += 1;
                        }
                    }
                }
            }
            Radar => {
                e.cargo = self.radar_contacts();
            }
            _ => {}
        }
    }
}

impl World {
    pub(super) fn advance_transit(&mut self, vi: usize) {
        let e = &self.vehicles[vi].equipment;
        let Some((start, end, at)) = e.transit else {
            return;
        };
        let fraction = ((self.server_time - at) / (e.active - at).max(1.)).clamp(0., 1.);
        let height = if e.rig == Hopper {
            320. * fraction * (1. - fraction)
        } else {
            0.
        };
        let point = Point {
            x: start.x + (end.x - start.x) * fraction,
            y: start.y + (end.y - start.y) * fraction,
        };
        self.relocate_rig(vi, point);
        if fraction >= 1. {
            self.vehicles[vi].equipment.transit = None;
        }
        let id = &self.vehicles[vi].id;
        for p in &mut self.players {
            if p.vehicle_id.as_ref() == Some(id) {
                p.z = height;
            }
        }
    }

    pub(super) fn tick_equipment(&mut self) {
        for vi in 0..self.vehicles.len() {
            if self.vehicles[vi].equipment.transit.is_some() {
                self.advance_transit(vi);
            }
        }
        for v in &mut self.vehicles {
            let e = &mut v.equipment;
            if e.rig == Fork && !e.link.is_empty() {
                if let Some(m) = self.monsters.iter_mut().find(|m| {
                    m.id == e.link && m.health > 0. && m.disabled_until > self.server_time
                }) {
                    (m.x, m.y) = resolve_obstacles(
                        v.x,
                        v.y,
                        45. * v.aim.cos(),
                        45. * v.aim.sin(),
                        m.kind.radius(),
                        &self.obstacles,
                    );
                } else {
                    e.link.clear();
                    e.cargo = 0;
                }
            }
            if e.rig == Magnet && v.driver_id.is_none() {
                if let Some(mut b) = e.grenade.take() {
                    b.x = v.x;
                    b.y = v.y;
                    self.bullets.push(b);
                    e.cargo = 0;
                }
            }
        }
    }

    pub(super) fn intercept(&mut self, index: usize, x: f64, y: f64) -> bool {
        let b = &self.bullets[index];
        for v in &mut self.vehicles {
            let e = &mut v.equipment;
            if e.active <= self.server_time
                || v.driver_id.as_ref() == Some(&b.owner_id)
                || v.passenger_id.as_ref() == Some(&b.owner_id)
            {
                continue;
            }
            match e.rig {
                Hive if e.cargo > 0
                    && (b.owner_id.starts_with("zombie-") || b.owner_id.starts_with("wild-"))
                    && distance(x, y, v.x, v.y) < 145. =>
                {
                    e.cargo -= 1;
                    return true;
                }
                Shield | Barrier => {
                    let center = if e.rig == Shield {
                        offset(Point { x: v.x, y: v.y }, e.direction, 56.)
                    } else {
                        e.target
                    };
                    let (c, s) = (e.direction.cos(), e.direction.sin());
                    let depth = |px: f64, py: f64| (px - center.x) * c + (py - center.y) * s;
                    let old = depth(b.x, b.y);
                    let new = depth(x, y);
                    if old * new > 0. || old == new || (e.rig == Shield && old < 0.) {
                        continue;
                    }
                    let t = old / (old - new);
                    if distance(b.x + (x - b.x) * t, b.y + (y - b.y) * t, center.x, center.y) > 78.
                    {
                        continue;
                    }
                    if e.rig == Shield {
                        e.cargo = e.cargo.saturating_sub(b.damage.ceil() as u16);
                        if e.cargo == 0 {
                            e.active = 0.;
                        }
                    }
                    return true;
                }
                _ => {}
            }
        }
        false
    }
}
