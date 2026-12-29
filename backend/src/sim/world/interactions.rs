use super::*;

const ZIPLINE: i8 = 2;
impl House {
    pub(crate) fn cable(&self, houses: &[House]) -> Option<(Point, Point, f64)> {
        let lower = houses
            .iter()
            .find(|h| h.x == self.x && h.roof_height < self.roof_height)?;
        let anchor = |h: &House| Point {
            x: h.x - 75.,
            y: h.y - h.y.signum() * 47.,
        };
        let a = anchor(self);
        let b = anchor(lower);
        (self.supports(a.x, a.y) && lower.supports(b.x, b.y)).then_some((a, b, lower.roof_height))
    }
}

impl World {
    // E starts a climb. The server locks horizontal movement until the landing.
    fn ladder(&mut self, index: usize) -> bool {
        let p = &mut self.players[index];
        if p.vehicle_kind.is_some() {
            return false;
        }
        if p.z > 0. || p.climb != 0 {
            if p.climb != 0 {
                return true;
            }
            for h in &self.houses {
                if p.z == h.roof_height {
                    if let Some((a, _, _)) = h.cable(&self.houses) {
                        if distance(p.x, p.y, a.x, a.y) <= 58. {
                            (p.x, p.y) = (a.x, a.y);
                            p.climb = ZIPLINE;
                            return true;
                        }
                    }
                }
            }
            if self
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
        if p.climb == ZIPLINE {
            let cable = self
                .houses
                .iter()
                .filter(|h| h.x - 75. == p.x)
                .find_map(|h| {
                    h.cable(&self.houses)
                        .map(|(a, b, z)| (a, b, h.roof_height, z))
                });
            if let Some((a, b, top, bottom)) = cable {
                let remaining = (b.y - p.y).abs();
                let t = 1. - (remaining - 480. * dt).max(0.) / (b.y - a.y).abs();
                p.y = a.y + (b.y - a.y) * t;
                p.z = top + (bottom - top) * t;
                p.push_vx = 0.;
                p.push_vy = 0.;
                p.vx = 0.;
                p.vy = 0.;
                if t >= 1. {
                    p.climb = 0;
                }
            } else {
                let (x, y) = (p.x, p.y);
                let safe = self.nearest_free_position(x, y, ARENA.player_radius);
                let p = &mut self.players[index];
                (p.x, p.y) = safe;
                p.lift(0., "");
            }
            return true;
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
            && !self.repair_coil(index)
            && !self.lower_bridge(index)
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
}
