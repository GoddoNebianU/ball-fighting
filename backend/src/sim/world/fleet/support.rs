use super::*;

impl World {
    pub(super) fn rig_support(&mut self, driver: usize, vi: usize, p: Point, e: &mut Equipment) {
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
