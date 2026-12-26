use super::*;
use crate::sim::config::{spawn_points, SpawnPoint};
use crate::sim::map::layout;
const MONSTER_KINDS: [MonsterKind; 7] = [
    MonsterKind::StarSpawn,
    MonsterKind::DeepOne,
    MonsterKind::Shoggoth,
    MonsterKind::Nightgaunt,
    MonsterKind::ElderThing,
    MonsterKind::Nightgaunt,
    MonsterKind::ElderThing,
];

pub(super) fn pads(mode: GameMode, team: u8) -> [SpawnPoint; 10] {
    let coords = match mode {
        GameMode::Ffa => return spawn_points(),
        // Attackers approach from the south. Defenders start near the central bridge.
        GameMode::Bomb if team == 1 => [
            (-1580, 840),
            (-1580, 600),
            (-1580, 1080),
            (-1420, 840),
            (-1260, 600),
            (-1260, 960),
            (-1420, 1200),
            (-1580, 1320),
            (-1260, 1200),
            (-1580, 360),
        ],
        GameMode::Bomb => [
            (540, 0),
            (700, 0),
            (540, -120),
            (540, 120),
            (850, 0),
            (540, 240),
            (700, -480),
            (540, -480),
            (850, -480),
            (700, -600),
        ],
        GameMode::Team => {
            let side = if team == 1 { -1 } else { 1 };
            [
                (1580, 0),
                (1420, -240),
                (1580, 360),
                (1580, -600),
                (1420, 480),
                (1580, -360),
                (1580, 180),
                (1420, 120),
                (1580, 840),
                (1420, -840),
            ]
            .map(|(x, y)| (side * x, side * y))
        }
    };
    coords.map(|(x, y)| SpawnPoint {
        x: x.into(),
        y: y.into(),
    })
}

impl World {
    pub(super) fn start_island(&mut self) {
        self.bomb = Bomb {
            site: Point { x: -400., y: -840. },
            ..Bomb::default()
        };
        if self.mode != GameMode::Ffa {
            let mut slots = [0; 2];
            for p in &mut self.players {
                if p.team == 0 {
                    p.team = if slots[0] <= slots[1] { 1 } else { 2 };
                }
                let slot = &mut slots[p.team as usize - 1];
                let pad = pads(self.mode, p.team)[*slot];
                (p.x, p.y) = (pad.x, pad.y);
                *slot += 1;
            }
        }
        // Empty obstacle lists are used by isolated physics fixtures.
        if self.obstacles.is_empty() {
            return;
        }
        for (kind, x, y) in [
            (VehicleKind::Buggy, -1300., 0.),
            (VehicleKind::Buggy, 1300., 0.),
            (VehicleKind::Tank, -1300., -400.),
            (VehicleKind::Tank, 1300., -400.),
            (VehicleKind::Horse, -1780., 400.),
            (VehicleKind::Horse, 1780., 400.),
            (VehicleKind::Heli, -1300., 400.),
            (VehicleKind::Heli, 1300., 400.),
        ] {
            self.spawn_vehicle(kind, x, y, 0.0, 1.0);
        }
        let plan = layout();
        for (placed_monsters, (x, y)) in plan.monsters.into_iter().enumerate() {
            let kind = MONSTER_KINDS[placed_monsters % MONSTER_KINDS.len()];
            let (x, y) = (x.into(), y.into());
            self.monsters.push(Monster {
                id: format!("wild-{placed_monsters}"),
                kind,
                ranged: kind.ranged(),
                home: Point { x, y },
                x,
                y,
                health: kind.max_health(),
                max_health: kind.max_health(),
                ..Monster::default()
            });
        }
        for (placed_trees, (x, y)) in plan.trees.into_iter().enumerate() {
            let (x, y) = (x.into(), y.into());
            let kind = if placed_trees.is_multiple_of(2) {
                TreeKind::EyeTree
            } else {
                TreeKind::TentacleTree
            };
            let max_health = kind.max_health();
            self.trees.push(Tree {
                id: format!("tree-{placed_trees}"),
                kind,
                x,
                y,
                health: max_health,
                max_health,
                respawn_at: 0.0,
            });
        }
    }

    pub(super) fn friendly(&self, attacker: &str, target: &SimPlayer) -> bool {
        target.team != 0
            && self
                .get_player(attacker)
                .is_some_and(|p| p.team == target.team)
    }

    // E starts a climb. The server locks horizontal movement until the landing.
    fn ladder(&mut self, index: usize) -> bool {
        let p = &mut self.players[index];
        if p.vehicle_kind.is_some() {
            return false;
        }
        if p.z > 0. || p.climb != 0 {
            if p.climb == 0
                && self
                    .houses
                    .iter()
                    .any(|h| distance(p.x, p.y, h.x + 85., h.y + 59.) <= 65.)
            {
                p.climb = -1;
            }
            return true;
        }
        if let Some(h) = self.houses.iter().find(|h| {
            h.integrity[3] > 0
                && distance(p.x, p.y, h.x + 85., h.y + 135.) <= 62.
                && p.y > h.y + 100.
        }) {
            p.x = h.x + 85.;
            p.y = h.y + 135.;
            p.climb = 1;
            return true;
        }
        false
    }
    pub(super) fn step_ladder(&mut self, index: usize, dt: f64) -> bool {
        let p = &mut self.players[index];
        if p.climb == 0 {
            return false;
        }
        let Some(h) = self
            .houses
            .iter()
            .find(|h| (p.x - h.x - 85.).abs() < 66. && (p.y - h.y - 100.).abs() < 110.)
        else {
            p.climb = 0;
            p.z = 0.;
            return false;
        };
        let top = crate::sim::map::roof_height(h);
        p.vx = 0.;
        p.vy = 0.;
        p.push_vx = 0.;
        p.push_vy = 0.;
        p.x = h.x + 85.;
        p.y = h.y + 135.;
        p.z = (p.z + f64::from(p.climb) * dt * 180.).clamp(0., top);
        if p.z == top {
            p.y = h.y + 59.;
            p.climb = 0;
        } else if p.z == 0. {
            p.climb = 0;
        }
        true
    }
    pub(super) fn interactions(&mut self, index: usize) {
        let p = &self.players[index];
        let (x, y, team, was_interacting, upgrade, interact) = (
            p.x,
            p.y,
            p.team,
            p.interacting,
            p.input.upgrade,
            p.input.interact,
        );
        if p.input.block && !p.was_blocking && p.storm > 0 {
            self.cast_storm(index);
        }
        self.players[index].was_blocking = self.players[index].input.block;
        if upgrade && !self.players[index].upgrading {
            let id = self.players[index].id.clone();
            self.buy_shop_item(&id, "damage");
        }
        self.players[index].upgrading = upgrade;
        let bomb_priority = self.mode == GameMode::Bomb
            && team == if self.bomb.planted { 2 } else { 1 }
            && distance(x, y, self.bomb.site.x, self.bomb.site.y) <= 100.;
        if interact
            && !was_interacting
            && !bomb_priority
            && !self.ladder(index)
            && !self.handle_vehicle_interact(index)
        {
            self.try_search_house(index);
        }
        self.players[index].interacting = interact;
    }

    fn try_search_house(&mut self, index: usize) {
        let (px, py) = {
            let p = &self.players[index];
            (p.x, p.y)
        };
        let Some(house) = self
            .houses
            .iter()
            .find(|house| {
                house.integrity.iter().any(|hp| *hp > 0)
                    && !self.searched_houses.contains(&house.id)
                    && (px - house.x).abs() <= house.width / 2.0 - 8.0
                    && (py - house.y).abs() <= house.height / 2.0 - 8.0
            })
            .cloned()
        else {
            return;
        };
        self.searched_houses.push(house.id.clone());
        let gold = 10 + (self.rng.random() * 9.0) as u32;
        let (player_id, player_name) = {
            let player = &mut self.players[index];
            player.gold += gold;
            (player.id.clone(), player.name.clone())
        };
        // Every chest arms a skill. Overflow converts to currency.
        let p = &mut self.players[index];
        let reward =
            if p.skin != FIRE_MAGE && (self.rng.random() < 0.5 || p.storm >= 3) && p.barrage < 3 {
                p.barrage += 1;
                "barrage"
            } else if p.storm < 3 {
                p.storm += 1;
                "storm"
            } else {
                p.gold += 20;
                "bonus"
            };
        self.events.push(SimEvent::HouseSearched {
            reward,
            player_id,
            player_name,
            house_id: house.id,
            gold,
            x: house.x,
            y: house.y,
        });
    }

    pub(super) fn update_trees(&mut self) {
        let now = self.server_time;
        for tree in &mut self.trees {
            if tree.health <= 0.0 && now >= tree.respawn_at {
                tree.health = tree.max_health;
            }
        }
    }

    pub(super) fn hurt_tree(
        &mut self,
        index: usize,
        owner_id: &str,
        owner_name: &str,
        weapon_index: i32,
        damage: f64,
    ) {
        let (tree_id, x, y, alive) = {
            let tree = &self.trees[index];
            (tree.id.clone(), tree.x, tree.y, tree.health > 0.0)
        };
        if !alive {
            return;
        }
        let remaining = {
            let tree = &mut self.trees[index];
            tree.health = (tree.health - damage).max(0.0);
            tree.health
        };
        self.events.push(SimEvent::Damage {
            target_id: tree_id,
            attacker_id: owner_id.to_string(),
            amount: damage,
            weapon_index,
            x,
            y,
        });
        if remaining <= 0.0 {
            self.trees[index].respawn_at = self.server_time + 40_000.0;
            self.coins.push(Point {
                x: x - 10.0,
                y: y + 4.0,
            });
            self.coins.push(Point {
                x: x + 10.0,
                y: y - 4.0,
            });
            self.events.push(SimEvent::TreeChopped {
                player_id: owner_id.to_string(),
                player_name: owner_name.to_string(),
                x,
                y,
            });
        }
    }

    fn team_win(&mut self, team: u8) {
        self.status = GameStatus::Finished;
        let name = ["平局", "红队", "蓝队"][team as usize].to_owned();
        let id = if team == 0 {
            String::new()
        } else {
            format!("team{team}")
        };
        self.winner_id = (team != 0).then(|| id.clone());
        self.winner_name = Some(name.clone());
        self.events.push(SimEvent::MatchOver {
            winner_id: id,
            winner_name: name,
        });
    }

    pub(super) fn check_teams(&mut self, dt: f64) {
        let timed_out = self.server_time >= ARENA.match_duration_ms;
        if self.mode == GameMode::Team {
            let [a, b] = self.team_scores;
            if timed_out || a.max(b) >= ARENA.score_limit {
                self.team_win(if a == b {
                    0
                } else if a > b {
                    1
                } else {
                    2
                });
            }
            return;
        }
        let alive = |team| self.players.iter().any(|p| p.team == team && !p.is_dead);
        let b = &mut self.bomb;
        if !alive(2) || (b.planted && self.server_time >= b.explodes_at) {
            self.team_win(1);
            return;
        }
        if !b.planted && (!alive(1) || timed_out) {
            self.team_win(2);
            return;
        }
        let team = if b.planted { 2 } else { 1 };
        let actor = self
            .players
            .iter()
            .filter(|p| {
                p.team == team
                    && !p.is_dead
                    && p.connected
                    && p.input.interact
                    && !p.input.attack
                    && distance(p.x, p.y, b.site.x, b.site.y) <= 100.
            })
            .max_by_key(|p| p.id == b.actor_id);
        let actor_id = actor.map(|p| p.id.clone());
        let actor_name = actor.map(|p| p.name.clone()).unwrap_or_default();
        let id = actor_id.as_deref().unwrap_or("");
        if id != b.actor_id {
            b.actor_id = id.to_string();
            b.progress = 0.;
        }
        if id.is_empty() {
            return;
        }
        b.progress += dt / if b.planted { 5. } else { 3. };
        if b.progress >= 1. - 1e-9 {
            let actor_id = actor_id.unwrap_or_default();
            b.progress = 0.;
            b.actor_id.clear();
            if b.planted {
                b.planted = false;
                self.events.push(SimEvent::BombDefused {
                    player_id: actor_id,
                    player_name: actor_name,
                });
                self.team_win(2);
            } else {
                b.planted = true;
                b.explodes_at = self.server_time + 35000.;
                self.events.push(SimEvent::BombPlanted {
                    player_id: actor_id,
                    player_name: actor_name,
                });
            }
        }
    }

    pub(super) fn update_monsters(&mut self, dt: f64) {
        let now = self.server_time;
        for i in 0..self.monsters.len() {
            let kind = self.monsters[i].kind;
            if self.monsters[i].health <= 0. {
                if now < self.monsters[i].respawn_at {
                    continue;
                }
                let m = &mut self.monsters[i];
                m.x = m.home.x;
                m.y = m.home.y;
                m.health = m.max_health;
                m.next_attack = now + 1000.;
                m.push_vx = 0.0;
                m.push_vy = 0.0;
            }
            let (push_vx, push_vy) = {
                let m = &self.monsters[i];
                (m.push_vx, m.push_vy)
            };
            if push_vx != 0.0 || push_vy != 0.0 {
                let m = &mut self.monsters[i];
                let (mx, my) = resolve_obstacles(
                    m.x,
                    m.y,
                    push_vx * dt,
                    push_vy * dt,
                    m.kind.radius(),
                    &self.obstacles,
                );
                m.x = mx;
                m.y = my;
                let decay = (-9.0 * dt).exp();
                m.push_vx *= decay;
                m.push_vy *= decay;
                if m.push_vx.abs() < 0.5 {
                    m.push_vx = 0.0;
                }
                if m.push_vy.abs() < 0.5 {
                    m.push_vy = 0.0;
                }
            }
            let (x, y, home, id) = {
                let m = &self.monsters[i];
                (m.x, m.y, m.home, m.id.clone())
            };
            let prey = self
                .players
                .iter()
                .enumerate()
                .filter(|(_, p)| {
                    !p.is_dead
                        && p.connected
                        && p.z <= 0.
                        && distance(home.x, home.y, p.x, p.y) < 550.
                        && distance(x, y, p.x, p.y) < 460.
                        && self.path_clear(x, y, p.x, p.y, 5.)
                })
                .min_by_key(|(_, p)| distance(x, y, p.x, p.y) as u32)
                .map(|(i, p)| (i, p.x, p.y));
            let phase = now / 2600. + i as f64;
            let (_, gx, gy) =
                prey.unwrap_or((0, home.x + 100. * phase.cos(), home.y + 80. * phase.sin()));
            let aim = (gy - y).atan2(gx - x);
            self.monsters[i].aim = aim;
            let d = distance(x, y, gx, gy);
            if let Some((target, _, _)) = prey {
                if d <= kind.attack_range() {
                    if now < self.monsters[i].next_attack {
                        continue;
                    }
                    self.monsters[i].next_attack = now + kind.attack_cooldown();
                    if kind == MonsterKind::Shoggoth {
                        self.strikes.push(Strike {
                            origin: Point { x, y },
                            target: Point { x: gx, y: gy },
                            owner: id,
                            damage: kind.damage(),
                            start: now,
                            due: now + 850.,
                            kind: 3,
                        });
                    } else if kind.ranged() {
                        self.events.push(SimEvent::Shot {
                            player_id: id.clone(),
                            weapon_index: 2,
                            x,
                            y,
                            aim,
                        });
                        self.bullets.push(SimBullet {
                            #[cfg(test)]
                            fired_at: self.server_time,
                            travel: 0.,
                            launch_roof: None,
                            z: elevation(x, y),
                            vz: (elevation(gx, gy) - elevation(x, y)) * kind.projectile_speed()
                                / d.max(1.),
                            id: format!("b{}", self.bullet_serial),
                            owner_id: id,
                            weapon_index: 2,
                            x,
                            y,
                            vx: aim.cos() * kind.projectile_speed(),
                            vy: aim.sin() * kind.projectile_speed(),
                            damage: kind.damage(),
                            radius: 5.,
                            dies_at: now + 1500.,
                        });
                        self.bullet_serial += 1;
                    } else {
                        self.events.push(SimEvent::Melee {
                            player_id: id.clone(),
                            weapon_index: 0,
                            x,
                            y,
                            aim,
                        });
                        self.apply_damage(
                            &id,
                            kind.name(),
                            target,
                            get_weapon(0),
                            kind.damage(),
                            aim.cos(),
                            aim.sin(),
                        );
                        if self.status != GameStatus::Playing {
                            return;
                        }
                    }
                    continue;
                }
            }
            let step = d.min(
                dt * if prey.is_some() {
                    kind.speed()
                } else {
                    kind.speed() * 0.45
                },
            );
            let (mx, my) = resolve_obstacles(
                x,
                y,
                step * aim.cos(),
                step * aim.sin(),
                kind.radius(),
                &self.obstacles,
            );
            self.monsters[i].x = mx;
            self.monsters[i].y = my;
        }
    }

    pub(super) fn hurt_monster(&mut self, i: usize, owner: &str, weapon_index: i32, damage: f64) {
        self.hurt_monster_with_push(i, owner, weapon_index, damage, 0.0, 0.0, 0.0);
    }

    #[allow(clippy::too_many_arguments)]
    pub(super) fn hurt_monster_with_push(
        &mut self,
        i: usize,
        owner: &str,
        weapon_index: i32,
        damage: f64,
        dir_x: f64,
        dir_y: f64,
        push: f64,
    ) {
        if self.monsters[i].health <= 0. {
            return;
        }
        let (kind, id, x, y) = {
            let m = &self.monsters[i];
            (m.kind, m.id.clone(), m.x, m.y)
        };
        self.monsters[i].health -= damage;
        if push > 0.0 {
            self.monsters[i].push_vx += dir_x * push;
            self.monsters[i].push_vy += dir_y * push;
        }
        self.events.push(SimEvent::Damage {
            target_id: id.clone(),
            attacker_id: owner.to_string(),
            amount: damage,
            weapon_index,
            x,
            y,
        });
        if self.monsters[i].health <= 0. {
            let m = &mut self.monsters[i];
            m.respawn_at = self.server_time + kind.respawn_ms();
            m.push_vx = 0.0;
            m.push_vy = 0.0;
            if kind == MonsterKind::Shoggoth {
                self.strikes.retain(|s| s.owner != id);
                if let Some(k) = self.get_player_index(owner) {
                    let p = &mut self.players[k];
                    p.shield = 50;
                    let mage = p.skin == FIRE_MAGE;
                    if mage {
                        p.mana = MAX_MANA;
                    } else {
                        p.barrage = (p.barrage + 1).min(3);
                    }
                    self.events.push(SimEvent::EliteSlain {
                        mage,
                        player_name: p.name.clone(),
                        x,
                        y,
                    });
                }
            }
            let drops = kind.coin_drops();
            for drop in 0..drops {
                let angle = drop as f64 * std::f64::consts::TAU / drops.max(1) as f64;
                self.coins.push(Point {
                    x: x + angle.cos() * 12.0,
                    y: y + angle.sin() * 12.0,
                });
            }
        }
    }

    pub(super) fn collect_coins(&mut self) {
        self.coins.retain(|c| {
            if let Some(p) = self
                .players
                .iter_mut()
                .filter(|p| {
                    !p.is_dead && p.connected && p.z <= 0. && distance(p.x, p.y, c.x, c.y) <= 48.
                })
                .min_by_key(|p| distance(p.x, p.y, c.x, c.y) as u32)
            {
                p.gold += 10;
                false
            } else {
                true
            }
        });
    }
    pub(super) fn tree_hit(&self, index: usize, x: f64, y: f64) -> Option<(usize, f64)> {
        let b = &self.bullets[index];
        if b.owner_id.starts_with("wild-") {
            return None;
        }
        let (dx, dy) = (x - b.x, y - b.y);
        self.trees
            .iter()
            .enumerate()
            .filter(|(_, tree)| {
                tree.health > 0.
                    && segment_circle_hit(b.x, b.y, x, y, tree.x, tree.y, 26.0 + b.radius)
            })
            .filter_map(|(i, tree)| {
                let t = ((tree.x - b.x) * dx + (tree.y - b.y) * dy)
                    / (dx * dx + dy * dy).max(f64::EPSILON);
                let t = t.clamp(0., 1.);
                ((b.height_at(t * dx.hypot(dy)) - elevation(tree.x, tree.y)).abs() <= 36.)
                    .then_some((i, t))
            })
            .min_by(|a, b| a.1.total_cmp(&b.1))
    }

    pub(super) fn monster_hit(&self, index: usize, x: f64, y: f64) -> Option<(usize, f64)> {
        let b = &self.bullets[index];
        if b.owner_id.starts_with("wild-") {
            return None;
        }
        let (dx, dy) = (x - b.x, y - b.y);
        self.monsters
            .iter()
            .enumerate()
            .filter(|(_, m)| {
                m.health > 0.
                    && segment_circle_hit(b.x, b.y, x, y, m.x, m.y, m.kind.radius() + b.radius)
            })
            .filter_map(|(i, m)| {
                let t =
                    ((m.x - b.x) * dx + (m.y - b.y) * dy) / (dx * dx + dy * dy).max(f64::EPSILON);
                let t = t.clamp(0., 1.);
                ((b.height_at(t * dx.hypot(dy)) - elevation(m.x, m.y)).abs() <= 36.)
                    .then_some((i, t))
            })
            .min_by(|a, b| a.1.total_cmp(&b.1))
    }

    pub(super) fn explode(&mut self, b: &SimBullet, x: f64, y: f64) {
        let weapon_index = b.weapon_index;
        self.events.push(SimEvent::Impact { weapon_index, x, y });
        self.blast_at(
            &b.owner_id,
            weapon_index,
            b.damage,
            x,
            y,
            b.z - elevation(x, y),
        );
    }
    pub(super) fn blast_at(
        &mut self,
        owner_id: &str,
        weapon_index: i32,
        power: f64,
        x: f64,
        y: f64,
        z: f64,
    ) {
        let name = if weapon_index == 0 {
            MonsterKind::Shoggoth.name().to_string()
        } else if let Some(owner) = self.get_player(owner_id) {
            owner.name.clone()
        } else {
            return;
        };
        let radius = if weapon_index == VEHICLE_WEAPON_INDEX {
            175.0
        } else {
            155.0
        };
        let weapon = get_weapon(weapon_index);
        let blast = |px, py, pz: f64| {
            (power * (1. - distance(x, y, px, py).hypot(z - pz) / radius))
                .round()
                .max(0.)
        };
        for i in 0..self.monsters.len() {
            let m = &self.monsters[i];
            let damage = blast(m.x, m.y, 0.);
            if weapon_index != 0
                && m.health > 0.
                && damage > 0.
                && self.path_clear(x, y, m.x, m.y, 0.)
            {
                self.hurt_monster(i, owner_id, weapon_index, damage);
            }
        }
        for i in 0..self.trees.len() {
            let tree = &self.trees[i];
            let damage = blast(tree.x, tree.y, 0.);
            if tree.health > 0. && damage > 0. && self.path_clear(x, y, tree.x, tree.y, 0.) {
                self.hurt_tree(i, owner_id, &name, weapon_index, damage);
            }
        }
        // Capture seats before damage can eject both occupants.
        let seats: Vec<_> = self.players.iter().map(|p| p.vehicle_id.clone()).collect();
        let mut hit_vehicles = Vec::new();
        for (i, seat) in seats.iter().enumerate() {
            let p = &self.players[i];
            if (p.z - z).abs() >= radius {
                continue;
            }
            if let Some(id) = seat {
                if hit_vehicles.contains(&id)
                    || p.is_dead
                    || !p.connected
                    || p.protected_until > self.server_time
                    || p.id == owner_id
                    || self.friendly(owner_id, p)
                {
                    continue;
                }
                hit_vehicles.push(id);
            }
            let damage = blast(p.x, p.y, p.z);
            if damage > 0. && self.path_clear(x, y, p.x, p.y, 0.) {
                self.apply_damage(owner_id, &name, i, weapon, damage, p.x - x, p.y - y);
                if self.is_finished() {
                    return;
                }
            }
        }
    }
}
