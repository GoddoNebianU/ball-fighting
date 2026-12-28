use super::*;
use crate::sim::config::{spawn_points, SpawnPoint};
use crate::sim::map::layout;
const MONSTER_KINDS: [MonsterKind; 3] = [
    MonsterKind::StarSpawn,
    MonsterKind::DeepOne,
    MonsterKind::Shoggoth,
];

pub(super) fn pads(mode: GameMode, team: u8) -> [SpawnPoint; 10] {
    if mode == GameMode::Ffa {
        return spawn_points();
    }
    let side = if mode == GameMode::Team && team == 1 {
        -1.
    } else {
        1.
    };
    [
        (700, 0),
        (900, 0),
        (1200, 0),
        (1200, -620),
        (1200, 620),
        (720, 640),
        (720, -640),
        (580, 0),
        (970, -630),
        (970, 630),
    ]
    .map(|(x, y)| SpawnPoint {
        x: side * f64::from(x),
        y: side * f64::from(y),
    })
}
impl World {
    pub(super) fn start_island(&mut self) {
        self.defense = Defense::default();
        if self.mode != GameMode::Ffa {
            let mut slots = [0; 2];
            for p in &mut self.players {
                if self.mode == GameMode::Zombie {
                    p.team = 1;
                } else if p.team == 0 {
                    p.team = if slots[0] <= slots[1] { 1 } else { 2 };
                }
                let slot = &mut slots[p.team as usize - 1];
                let pad = pads(self.mode, p.team)[*slot];
                (p.x, p.y) = (pad.x, pad.y);
                *slot += 1;
            }
        }
        if self.mode == GameMode::Zombie {
            self.start_defense();
            return;
        }
        // Empty obstacle lists are used by isolated physics fixtures.
        if self.obstacles.is_empty() {
            return;
        }
        for side in [-1., 1.] {
            for (kind, x, y) in [
                (VehicleKind::Buggy, 1100., 150.),
                (VehicleKind::Tank, 1100., -150.),
                (VehicleKind::Horse, 645., 410.),
                (VehicleKind::Heli, 645., -410.),
            ] {
                self.spawn_vehicle(kind, side * x, side * y, 0., 1.);
            }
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
        let (was_interacting, upgrade, interact) =
            (p.interacting, p.input.upgrade, p.input.interact);
        let block_start = p.input.block && !p.was_blocking;
        if block_start && p.storm > 0 {
            self.cast_storm(index);
        }
        let p = &mut self.players[index];
        if !p.input.block {
            p.parry_until = 0.;
        }
        if block_start
            && p.skin == NINJA
            && p.vehicle_id.is_none()
            && p.climb == 0
            && matches!(p.input.weapon_index, SHADOW_THRUST | WHIRLWIND)
            && self.server_time >= p.parry_ready
        {
            p.parry_until = self.server_time + 240.;
            p.parry_ready = self.server_time + 1200.;
        }
        p.was_blocking = p.input.block;
        if upgrade && !self.players[index].upgrading {
            let id = self.players[index].id.clone();
            self.buy_shop_item(&id, "damage");
        }
        self.players[index].upgrading = upgrade;
        if interact
            && !was_interacting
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
        let reward = if p.skin == 0 && (self.rng.random() < 0.5 || p.storm >= 3) && p.barrage < 3 {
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

    pub(super) fn check_teams(&mut self) {
        let timed_out = self.server_time >= self.match_duration_ms();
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
        self.tick_defense(timed_out);
    }
    pub(super) fn update_monsters(&mut self, dt: f64) {
        let now = self.server_time;
        self.monsters.retain(|m| {
            m.kind != MonsterKind::Grove
                || (m.health > 0.
                    && m.expires_at > now
                    && self.players.iter().any(|p| {
                        Some(&p.id) == m.owner_id.as_ref()
                            && p.connected
                            && !p.is_dead
                            && p.skin == DRUID
                    }))
        });
        for i in 0..self.monsters.len() {
            let kind = self.monsters[i].kind;
            if self.monsters[i].health <= 0. {
                if matches!(kind, MonsterKind::Zombie | MonsterKind::Grove)
                    || now < self.monsters[i].respawn_at
                {
                    continue;
                }
                let m = &mut self.monsters[i];
                m.x = m.home.x;
                m.y = m.home.y;
                m.health = m.max_health;
                m.flight = None;
                m.z = 0.;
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
            if self.monster_flight(i, dt) {
                continue;
            }
            let (x, y, home, id) = {
                let m = &self.monsters[i];
                (m.x, m.y, m.home, m.id.clone())
            };
            if kind == MonsterKind::Zombie
                && distance(x, y, self.defense.base.x, self.defense.base.y) <= 45.
            {
                self.defense.health = self.defense.health.saturating_sub(10);
                self.monsters[i].health = 0.;
                continue;
            }
            if self.monsters[i].disabled_until > now {
                continue;
            }
            if kind == MonsterKind::Grove {
                self.step_grove(i, dt);
                continue;
            }
            let role = if kind == MonsterKind::Zombie {
                id.rsplit('-').next().unwrap_or_default()
            } else {
                ""
            };
            // Movement, engagement distance, recovery and damage.
            let (pace, range, cooldown, damage) = match role {
                "runner" => (1.65, 62., 520., 9.),
                "cop" => (0.8, 62., 1000., 18.),
                "chef" => (0.92, 180., 2200., 24.),
                "bloater" => (0.75, 330., 1750., 12.),
                "brute" => (0.72, 78., 1450., 34.),
                _ => (
                    1.,
                    kind.attack_range(),
                    kind.attack_cooldown(),
                    kind.damage(),
                ),
            };
            let prey = self
                .players
                .iter()
                .enumerate()
                .filter(|(_, p)| {
                    !p.is_dead
                        && p.connected
                        && p.z <= 0.
                        && (if kind == MonsterKind::Zombie {
                            distance(x, y, p.x, p.y) <= range
                        } else {
                            distance(home.x, home.y, p.x, p.y) < 550.
                        })
                        && distance(x, y, p.x, p.y) < 460.
                        && self.path_clear(x, y, p.x, p.y, 5.)
                })
                .min_by_key(|(_, p)| distance(x, y, p.x, p.y) as u32)
                .map(|(i, p)| (i, p.x, p.y));
            let phase = now / 2600. + i as f64;
            let (_, gx, gy) = prey.unwrap_or_else(|| {
                if kind == MonsterKind::Zombie {
                    if role != "brute" {
                        if let Some(v) = self.vehicles.iter().find(|v| {
                            v.equipment.rig == Rig::Lure
                                && v.equipment.active > now
                                && distance(x, y, v.equipment.target.x, v.equipment.target.y) < 200.
                                && self.path_clear(
                                    x,
                                    y,
                                    v.equipment.target.x,
                                    v.equipment.target.y,
                                    kind.radius(),
                                )
                        }) {
                            return (0, v.equipment.target.x, v.equipment.target.y);
                        }
                    }
                    // A sideways blast can put the horde behind a house or the sea wall.
                    if y.abs() > 150. {
                        let lane = (x, home.y);
                        if self.path_clear(x, y, lane.0, lane.1, kind.radius()) {
                            return (0, lane.0, lane.1);
                        }
                        if let Some(&(wx, wy)) = self
                            .nav
                            .path((x, y), (self.defense.base.x, 0.), &self.obstacles)
                            .first()
                        {
                            return (0, wx, wy);
                        }
                    }
                    (
                        0,
                        self.defense.base.x,
                        home.y * ((self.defense.base.x - x) / 350.).clamp(0., 1.),
                    )
                } else {
                    (0, home.x + 100. * phase.cos(), home.y + 80. * phase.sin())
                }
            });
            let aim = (gy - y).atan2(gx - x);
            self.monsters[i].aim = aim;
            let d = distance(x, y, gx, gy);
            if let Some((target, _, _)) = prey {
                if d <= range {
                    if now < self.monsters[i].next_attack {
                        continue;
                    }
                    self.monsters[i].next_attack = now + cooldown;
                    if kind == MonsterKind::Shoggoth || role == "chef" {
                        self.strikes.push(Strike {
                            origin: Point { x, y },
                            target: Point { x: gx, y: gy },
                            owner: id,
                            damage,
                            start: now,
                            due: now + 850.,
                            kind: 3,
                        });
                    } else if self.monsters[i].ranged {
                        self.events.push(SimEvent::Shot {
                            player_id: id.clone(),
                            weapon_index: 2,
                            x,
                            y,
                            aim,
                        });
                        self.bullets.push(SimBullet {
                            transformed: false,
                            frozen: false,
                            route: Vec::new(),
                            acceleration: Default::default(),
                            next_route_at: 0.,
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
                            damage,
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
                            damage,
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
                dt * if kind == MonsterKind::Zombie {
                    (102. + 4. * f64::from(self.defense.wave)) * pace
                } else if prey.is_some() {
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
        if self.monsters[i].health <= 0. || self.allied_summon(owner, &self.monsters[i]) {
            return;
        }
        let (kind, id, x, y) = {
            let m = &self.monsters[i];
            (m.kind, m.id.clone(), m.x, m.y)
        };
        self.monsters[i].health -= damage;
        if push > 0.0 {
            let m = &mut self.monsters[i];
            let push = if kind == MonsterKind::Zombie
                && (id.ends_with("-cop") || id.ends_with("-brute"))
            {
                push * 0.4
            } else {
                push
            };
            m.push_vx += dir_x * push;
            m.push_vy += dir_y * push;
            // Preserve a heavy single hit without adding a whole squad's
            // impulses into one launch across the map.
            if kind == MonsterKind::Zombie {
                let scale = 1700. / m.push_vx.hypot(m.push_vy).max(1700.);
                m.push_vx *= scale;
                m.push_vy *= scale;
            }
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
            if kind == MonsterKind::Shoggoth || id.ends_with("-chef") {
                self.strikes.retain(|s| s.owner != id);
            }
            if kind == MonsterKind::Shoggoth {
                if let Some(k) = self.get_player_index(owner) {
                    let p = &mut self.players[k];
                    p.shield = 50;
                    let mage = p.uses_mana();
                    if mage {
                        p.mana = MAX_MANA;
                    } else if p.skin != 0 {
                        p.storm = (p.storm + 1).min(3);
                    } else {
                        p.barrage = (p.barrage + 1).min(3);
                    }
                    self.events.push(SimEvent::EliteSlain {
                        mage,
                        lightning: !mage && p.skin != 0,
                        player_name: p.name.clone(),
                        x,
                        y,
                    });
                }
            }
            if kind == MonsterKind::Zombie {
                if let Some(k) = self.get_player_index(owner) {
                    self.players[k].kills += 1;
                    self.players[k].gold += 2;
                }
                return;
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
        if b.owner_id.starts_with("wild-") || b.owner_id.starts_with("zombie-") {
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
        if b.owner_id.starts_with("wild-") || b.owner_id.starts_with("zombie-") {
            return None;
        }
        let (dx, dy) = (x - b.x, y - b.y);
        self.monsters
            .iter()
            .enumerate()
            .filter(|(_, m)| {
                m.health > 0.
                    && !self.allied_summon(&b.owner_id, m)
                    && segment_circle_hit(b.x, b.y, x, y, m.x, m.y, m.kind.radius() + b.radius)
            })
            .filter_map(|(i, m)| {
                let t =
                    ((m.x - b.x) * dx + (m.y - b.y) * dy) / (dx * dx + dy * dy).max(f64::EPSILON);
                let t = t.clamp(0., 1.);
                ((b.height_at(t * dx.hypot(dy)) - elevation(m.x, m.y) - m.z).abs() <= 36.)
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
            if owner_id.starts_with("zombie-") {
                MonsterKind::Zombie
            } else {
                MonsterKind::Shoggoth
            }
            .name()
            .to_string()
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
        let center_height = z + elevation(x, y);
        let blast = |px, py, pz: f64| {
            (power
                * (1.
                    - distance(x, y, px, py).hypot(center_height - (pz + elevation(px, py)))
                        / radius))
                .round()
                .max(0.)
        };
        for i in 0..self.monsters.len() {
            let m = &self.monsters[i];
            let damage = blast(m.x, m.y, m.z);
            if weapon_index != 0
                && m.health > 0.
                && damage > 0.
                && !self.allied_summon(owner_id, m)
                && self.path_clear(x, y, m.x, m.y, 0.)
            {
                let range = distance(m.x, m.y, x, y).max(1.);
                let push = weapon.knockback * m.kind.ram_knockback_multiplier();
                self.hurt_monster_with_push(
                    i,
                    owner_id,
                    weapon_index,
                    damage,
                    (m.x - x) / range,
                    (m.y - y) / range,
                    push,
                );
                let rise = super::flight::launch_height(weapon_index, damage / power);
                let m = &mut self.monsters[i];
                if rise > 0. && m.health > 0. {
                    m.flight = Some(crate::sim::types::Flight::launch(
                        m.flight.take(),
                        m.z + elevation(m.x, m.y),
                        rise,
                        owner_id,
                    ));
                }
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
            if (p.z + elevation(p.x, p.y) - center_height).abs() >= radius {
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
                let rise = super::flight::launch_height(weapon_index, damage / power)
                    * if p.input.block { 0.4 } else { 1. };
                let eligible = seat.is_none()
                    && p.connected
                    && !p.is_dead
                    && p.id != owner_id
                    && p.protected_until <= self.server_time
                    && !self.friendly(owner_id, p);
                self.apply_damage(owner_id, &name, i, weapon, damage, p.x - x, p.y - y);
                if eligible && rise > 0. && !self.players[i].is_dead {
                    self.players[i].lift(rise, owner_id);
                }
                if self.is_finished() {
                    return;
                }
            }
        }
    }
}
