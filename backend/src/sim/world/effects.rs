use super::techniques::Target;
use super::*;

// Render through the existing timed area protocol. Only the simulation binds
// a moving effect to an entity, clients receive resolved endpoints.
pub(super) const FLAME: u8 = 11;
pub(super) const SEED: u8 = 12;
pub(super) const NODE: u8 = 13;
pub(super) const ORDER: u8 = 14;
pub(super) const BOND: u8 = 15;
pub(super) const LEECH: u8 = 16;
pub(super) const BURN: u8 = 17; // 17..19 = one to three stacks
pub(super) const GUARD: u8 = 20;
pub(super) const WINDUP: u8 = 21;

pub(super) struct Link {
    pub owner: String,
    pub target: String,
    kind: u8,
    start: f64,
    due: f64,
    next: f64,
}

impl World {
    pub(super) fn patch(&mut self, owner: &str, kind: u8, target: Point) {
        let (cap, life) = match kind {
            FLAME => (12, 3500.),
            NODE => (4, 8000.),
            SEED => (5, 7000.),
            _ => unreachable!(),
        };
        if target.x.abs() > ARENA.width / 2.
            || target.y.abs() > ARENA.height / 2.
            || self.houses.iter().any(|h| h.contains(target.x, target.y))
        {
            return;
        }
        self.strikes.retain(|s| {
            s.kind != kind
                || s.owner != owner
                || distance(s.target.x, s.target.y, target.x, target.y) > 24.
        });
        let mut existing = self
            .strikes
            .iter()
            .enumerate()
            .filter(|(_, s)| s.kind == kind && s.owner == owner);
        if let Some((i, _)) = existing.next() {
            if existing.count() + 1 >= cap {
                self.strikes.remove(i);
            }
        }
        self.strikes.push(Strike {
            origin: target,
            target,
            owner: owner.into(),
            kind,
            start: self.server_time,
            due: self.server_time + life,
            damage: 0.,
        });
    }

    pub(super) fn target_id(&self, t: Target) -> String {
        if t.monster {
            self.monsters[t.index].id.clone()
        } else {
            self.players[t.index].id.clone()
        }
    }

    fn locate(&self, id: &str) -> Option<(Target, f64)> {
        if let Some(i) = self.get_player_index(id) {
            let p = &self.players[i];
            return (p.connected && !p.is_dead && p.protected_until <= self.server_time).then_some(
                (
                    Target {
                        index: i,
                        monster: false,
                        pos: Point { x: p.x, y: p.y },
                        health: p.health,
                    },
                    p.z,
                ),
            );
        }
        self.monsters
            .iter()
            .enumerate()
            .find(|(_, m)| m.id == id && m.health > 0.)
            .map(|(i, m)| {
                (
                    Target {
                        index: i,
                        monster: true,
                        pos: Point { x: m.x, y: m.y },
                        health: m.health,
                    },
                    m.z,
                )
            })
    }

    pub(super) fn burning(&self, owner: &str, target: &str) -> bool {
        self.links.iter().any(|l| {
            l.owner == owner && l.target == target && l.kind >= BURN && l.due > self.server_time
        })
    }

    pub(super) fn attach(&mut self, owner: &str, target: String, mut kind: u8) {
        let now = self.server_time;
        if let Some(i) = self.links.iter().position(|l| {
            l.owner == owner
                && if kind == BURN {
                    l.target == target && l.kind >= BURN
                } else {
                    l.kind == kind
                }
        }) {
            let old = self.links.remove(i);
            if kind == BURN && old.due > now {
                kind = (old.kind + 1).min(BURN + 2);
            }
        }
        self.links.push(Link {
            owner: owner.into(),
            target,
            kind,
            start: now,
            due: now + if kind == BOND { 5000. } else { 3100. },
            next: now + 500.,
        });
    }

    pub(super) fn link_ally(&mut self, i: usize) {
        let p = &self.players[i];
        let ally = self
            .players
            .iter()
            .filter(|a| {
                a.id != p.id
                    && a.connected
                    && !a.is_dead
                    && self.friendly(&p.id, a)
                    && (a.z - p.z).abs() <= 40.
                    && distance(p.x, p.y, a.x, a.y) <= 270.
                    && self.path_clear(p.x, p.y, a.x, a.y, 0.)
            })
            .min_by(|a, b| {
                let angle = |q: &SimPlayer| angle_difference(p.aim, (q.y - p.y).atan2(q.x - p.x));
                angle(a).total_cmp(&angle(b))
            });
        if let Some(a) = ally {
            self.attach(&p.id.clone(), a.id.clone(), BOND);
        }
    }

    pub(super) fn leech_target(&self, owner: &str) -> Option<&str> {
        self.links
            .iter()
            .find(|l| l.owner == owner && l.kind == LEECH && l.due > self.server_time)
            .map(|l| l.target.as_str())
    }

    fn linked(&self, l: &Link) -> Option<(usize, Target, f64)> {
        let i = self.get_player_index(&l.owner)?;
        let p = &self.players[i];
        if p.is_dead || !p.connected || l.due <= self.server_time {
            return None;
        }
        let (t, z) = self.locate(&l.target)?;
        if l.kind == LEECH
            && (distance(p.x, p.y, t.pos.x, t.pos.y) > get_weapon(DRAIN).range
                || (p.z - z).abs() > 40.
                || !self.path_clear(p.x, p.y, t.pos.x, t.pos.y, 0.))
        {
            return None;
        }
        if l.kind == BOND
            && (t.monster
                || !self.friendly(&p.id, &self.players[t.index])
                || (p.z - z).abs() > 40.
                || distance(p.x, p.y, t.pos.x, t.pos.y) > 360.
                || !self.path_clear(p.x, p.y, t.pos.x, t.pos.y, 0.))
        {
            return None;
        }
        Some((i, t, z))
    }

    // Transfer once, after mitigation. A guardian cannot die from a transfer
    // or redirect it through a second oath.
    pub(super) fn share_hit(&mut self, target: &str, amount: f64) -> f64 {
        let Some(i) = self
            .links
            .iter()
            .filter(|l| l.kind == BOND && l.target == target)
            .find_map(|l| self.linked(l).map(|v| v.0))
        else {
            return amount;
        };
        let p = &mut self.players[i];
        if p.vehicle_id.is_some() {
            return amount;
        }
        let share = (amount * 0.4)
            .floor()
            .min((p.health - 1.).max(0.) + f64::from(p.shield));
        let shield = p.shield.min(share as u8);
        p.shield -= shield;
        p.health -= share - f64::from(shield);
        p.hit_until = self.server_time + HIT_FLASH_MS;
        amount - share
    }

    pub(super) fn effect_snapshot(&self) -> Vec<Strike> {
        let mut out = self.strikes.clone();
        for m in &self.monsters {
            if m.health <= 0.
                && !matches!(m.kind, MonsterKind::Zombie | MonsterKind::Grove)
                && m.id != "wild-guard"
            {
                out.push(Strike {
                    origin: m.home,
                    target: m.home,
                    owner: m.id.clone(),
                    kind: if m.kind.elite() { 23 } else { 22 },
                    start: m.respawn_at - m.kind.respawn_ms(),
                    due: m.respawn_at,
                    damage: 0.,
                });
            }
        }
        for l in &self.links {
            if let Some((i, t, _)) = self.linked(l) {
                let p = &self.players[i];
                out.push(Strike {
                    origin: Point { x: p.x, y: p.y },
                    target: t.pos,
                    owner: l.owner.clone(),
                    kind: l.kind,
                    start: l.start,
                    due: l.due,
                    damage: 0.,
                });
            }
        }
        for p in &self.players {
            if let Some(start) = p.draw_start.filter(|start| {
                matches!(p.weapon_index, AEGIS | HEW)
                    && !p.is_dead
                    && self.server_time < start + get_weapon(p.weapon_index).charge_ms
            }) {
                let weapon = get_weapon(p.weapon_index);
                let reach = if p.weapon_index == HEW {
                    weapon.range
                        + 190. * ((self.server_time - start) / weapon.charge_ms).clamp(0., 1.)
                } else {
                    80.
                };
                out.push(Strike {
                    origin: Point { x: p.x, y: p.y },
                    target: Point {
                        x: p.x + p.aim.cos() * reach,
                        y: p.y + p.aim.sin() * reach,
                    },
                    owner: p.id.clone(),
                    kind: if p.weapon_index == HEW { WINDUP } else { GUARD },
                    start,
                    due: start + weapon.charge_ms,
                    damage: 0.,
                });
            }
        }
        out
    }

    pub(super) fn pulse_hit(&mut self, i: usize, t: Target, k: i32, damage: f64) -> f64 {
        let p = &self.players[i];
        let (owner, name) = (p.id.clone(), p.name.clone());
        let a = (t.pos.y - p.y).atan2(t.pos.x - p.x);
        let mut w = get_weapon(k);
        if k != FIRE_WALL {
            w.knockback = 0.;
        }
        let remaining = if t.monster {
            self.hurt_monster_with_push(t.index, &owner, k, damage, a.cos(), a.sin(), w.knockback);
            self.monsters[t.index].health
        } else {
            self.apply_damage(&owner, &name, t.index, w, damage, a.cos(), a.sin());
            self.players[t.index].health
        };
        (t.health - remaining.max(0.)).max(0.)
    }

    pub(super) fn tick_effects(&mut self, previous: f64) {
        let now = self.server_time;
        let mut ticks = Vec::new();
        for mut l in std::mem::take(&mut self.links) {
            let Some((i, t, _)) = self.linked(&l) else {
                continue;
            };
            if l.kind == LEECH && now >= l.next {
                let boosted = self.guardian(&l.owner).is_some_and(|m| {
                    distance(m.x, m.y, t.pos.x, t.pos.y) < 180.
                        && self.path_clear(m.x, m.y, t.pos.x, t.pos.y, 0.)
                });
                l.next = now + if boosted { 250. } else { 500. };
                ticks.push((i, t));
            }
            self.links.push(l);
        }
        for (i, t) in ticks {
            if self.players[i].is_dead {
                continue;
            }
            let healed = self.pulse_hit(i, t, DRAIN, 4.) * 0.65;
            self.heal_grove(i, healed);
            if self.is_finished() {
                return;
            }
        }
        if (now / 500.).floor() == (previous / 500.).floor() {
            return;
        }
        for i in 0..self.players.len() {
            let p = &self.players[i];
            if p.skin != FIRE_MAGE || p.is_dead || !p.connected {
                continue;
            }
            let owner = p.id.clone();
            let fires: Vec<_> = self
                .strikes
                .iter()
                .filter(|s| s.owner == owner && s.kind == FLAME && s.due > now)
                .map(|s| s.target)
                .collect();
            if fires.is_empty() {
                continue;
            }
            for t in self.targets(i, 0.) {
                if fires.iter().any(|f| {
                    distance(f.x, f.y, t.pos.x, t.pos.y) <= 70.
                        && self.path_clear(f.x, f.y, t.pos.x, t.pos.y, 0.)
                }) {
                    self.attach(&owner, self.target_id(t), BURN);
                    self.pulse_hit(i, t, FIRE_WALL, get_weapon(FIRE_WALL).damage);
                    if self.is_finished() {
                        return;
                    }
                }
            }
        }
    }

    pub(super) fn heal_grove(&mut self, i: usize, heal: f64) {
        let p = &mut self.players[i];
        p.health = (p.health + heal * 0.5).min(p.max_health);
        for m in &mut self.monsters {
            if m.owner_id.as_ref() == Some(&p.id) && m.health > 0. {
                m.health = (m.health + heal).min(m.max_health);
            }
        }
    }
}

impl World {
    pub(super) fn ignite_area(&mut self, id: &str, center: Point, meteor: bool) {
        let Some(i) = self.get_player_index(id) else {
            return;
        };
        if self.players[i].skin != FIRE_MAGE || self.players[i].is_dead {
            return;
        }
        let spread = meteor
            && self.strikes.iter().any(|s| {
                s.kind == FLAME
                    && s.owner == id
                    && distance(center.x, center.y, s.target.x, s.target.y) < 240.
                    && self.path_clear(center.x, center.y, s.target.x, s.target.y, 0.)
            });
        self.patch(id, FLAME, center);
        if spread {
            for n in 0..8 {
                let a = f64::from(n) * std::f64::consts::FRAC_PI_4;
                let pos = Point {
                    x: center.x + 125. * a.cos(),
                    y: center.y + 125. * a.sin(),
                };
                if self.path_clear(center.x, center.y, pos.x, pos.y, 0.) {
                    self.patch(id, FLAME, pos);
                }
            }
        }
    }

    pub(super) fn fire_wall(&mut self, i: usize, range: f64) {
        let p = &self.players[i];
        let (x, y, id) = (p.x, p.y, p.id.clone());
        let (dx, dy) = (p.aim.cos(), p.aim.sin());
        let center = Point {
            x: x + range * dx,
            y: y + range * dy,
        };
        for side in -2..=2 {
            let offset = f64::from(side) * 88.;
            let q = Point {
                x: center.x - dy * offset,
                y: center.y + dx * offset,
            };
            if self.path_clear(center.x, center.y, q.x, q.y, 0.) {
                self.patch(&id, FLAME, q);
            }
        }
    }

    pub(super) fn burn_chain(&mut self, i: usize, target: Target) {
        let id = self.players[i].id.clone();
        let mut queue = vec![self.target_id(target)];
        // Resolve the connected component before dealing damage. A lethal
        // first pulse must not erase the next host and break the chain.
        let mut pulses = vec![];
        while let Some(key) = queue.pop() {
            let Some(j) = self.links.iter().position(|l| {
                l.owner == id && l.kind >= BURN && l.target == key && l.due > self.server_time
            }) else {
                continue;
            };
            let burn = self.links.remove(j);
            let Some((t, z)) = self.locate(&key) else {
                continue;
            };
            let from = t.pos;
            for q in self.targets(i, z) {
                if distance(from.x, from.y, q.pos.x, q.pos.y) > 155.
                    || !self.path_clear(from.x, from.y, q.pos.x, q.pos.y, 0.)
                {
                    continue;
                }
                let next = self.target_id(q);
                if self
                    .links
                    .iter()
                    .any(|l| l.owner == id && l.kind >= BURN && l.target == next)
                {
                    queue.push(next);
                }
                pulses.push((q, 12. * f64::from(burn.kind - BURN + 1)));
            }
            self.events.push(SimEvent::Impact {
                weapon_index: BURNOUT,
                x: from.x,
                y: from.y,
            });
        }
        for (q, damage) in pulses {
            self.pulse_hit(i, q, BURNOUT, damage);
            if self.is_finished() {
                return;
            }
        }
    }

    pub(super) fn breath(&mut self, i: usize) {
        let p = &self.players[i];
        let (id, x, y, z, aim) = (p.id.clone(), p.x, p.y, p.z, p.aim);
        for t in self.targets(i, z) {
            let q = t.pos;
            if distance(x, y, q.x, q.y) <= 285.
                && angle_difference(aim, (q.y - y).atan2(q.x - x)) < 0.46
                && self.path_clear(x, y, q.x, q.y, 0.)
            {
                self.attach(&id, self.target_id(t), BURN);
                self.pulse_hit(i, t, MAGIC_MISSILE, 9.);
                if self.is_finished() {
                    return;
                }
            }
        }
        for offset in [-0.4, 0., 0.4] {
            let a = aim + offset;
            let (dx, dy) = (285. * a.cos(), 285. * a.sin());
            let f = self
                .obstacles
                .iter()
                .filter_map(|o| segment_rect_t(x, y, x + dx, y + dy, o, 0.))
                .fold(1., f64::min);
            self.events.push(SimEvent::CastPath {
                weapon_index: MAGIC_MISSILE,
                from: [x, y, z + 24.],
                to: [x + dx * f, y + dy * f, z + 24.],
                hop: 0,
            });
        }
    }
}
