use super::*;

const SHOPS: [Point; 3] = [
    Point { x: 0., y: 0. },
    Point { x: -875., y: 145. },
    Point { x: 875., y: -145. },
];
impl Module {
    fn offer(item: &str) -> Option<Self> {
        Some(match item {
            "siphon" => Self::Siphon,
            "siege" => Self::Siege,
            "pursuit" => Self::Pursuit,
            "guard" => Self::Guard,
            "rescue" => Self::Rescue,
            "relay" => Self::Relay,
            _ => return None,
        })
    }
}

impl Socket {
    fn install(&mut self, module: Module, gold: &mut u32) -> bool {
        let cost = if self.rank == 0 {
            10
        } else if self.module != module {
            5
        } else if self.rank == 1 {
            20
        } else {
            return false;
        };
        if *gold < cost {
            return false;
        }
        *gold -= cost;
        // Rank and cooldown belong to the socket, even when refitting.
        if self.rank == 0 || self.module == module {
            self.rank += 1;
        }
        self.module = module;
        true
    }
}

impl World {
    pub(crate) fn shops(&self) -> [Point; 3] {
        let mut shops = SHOPS;
        // The middle zombie lane must stay readable through the entire bridge.
        if self.mode == GameMode::Zombie {
            shops[0] = Point { x: 430., y: -185. };
        }
        shops
    }

    pub(crate) fn field_shop(&self) -> bool {
        self.mode == GameMode::Zombie && self.defense.next_wave_at > self.server_time
    }

    pub fn buy_shop_item(&mut self, player_id: &str, item: &str) -> bool {
        let Some(index) = self.get_player_index(player_id) else {
            return false;
        };
        self.purchase(index, item)
    }

    pub(crate) fn purchase(&mut self, index: usize, item: &str) -> bool {
        let p = &self.players[index];
        if self.status != GameStatus::Playing
            || p.z > 0.
            || p.is_dead
            || !p.connected
            || (item == "barrage" && p.skin != 0)
        {
            return false;
        }
        let stall = self.near_shop(p.x, p.y);
        let before = p.gold;
        if (!stall && !self.field_shop()) || !self.fulfill(index, item, stall) {
            return false;
        }
        let p = &self.players[index];
        self.events.push(SimEvent::Trade {
            player_id: p.id.clone(),
            item: item.to_owned(),
            cost: before - p.gold,
        });
        true
    }

    fn fulfill(&mut self, index: usize, item: &str, stall: bool) -> bool {
        if let Some(module) = Module::offer(item) {
            let p = &mut self.players[index];
            let socket = match module {
                Module::Siphon | Module::Siege | Module::Pursuit => &mut p.offense,
                _ => &mut p.defense,
            };
            return socket.install(module, &mut p.gold);
        }
        match item {
            "bless" | "stoneskin" | "haste" => {
                let p = &mut self.players[index];
                let buff = match item {
                    "bless" => Buff::Bless,
                    "stoneskin" => Buff::Stoneskin,
                    _ => Buff::Haste,
                };
                if p.gold < 10 || (p.buff == buff && p.buff_until > self.server_time) {
                    return false;
                }
                p.gold -= 10;
                p.buff = buff;
                p.buff_until = self.server_time + 12000.;
                true
            }
            "damage" => {
                let player = &mut self.players[index];
                let price = 10 + 10 * u32::from(player.level);
                if player.level >= 3 || player.gold < price {
                    return false;
                }
                player.gold -= price;
                player.level += 1;
                true
            }
            "vitality" => {
                let player = &mut self.players[index];
                if player.vitality_level >= 2 || player.gold < 15 {
                    return false;
                }
                player.gold -= 15;
                player.vitality_level += 1;
                player.max_health += 25.0;
                player.health = (player.health + 25.0).min(player.max_health);
                true
            }
            "shield" | "frenzy" | "barrage" | "storm" => {
                let p = &mut self.players[index];
                let (count, price, limit, amount) = match item {
                    "shield" => (&mut p.shield, 10, 50, 50),
                    "frenzy" => (&mut p.frenzy, 15, 8, 8),
                    "barrage" => (&mut p.barrage, 20, 3, 1),
                    _ => (&mut p.storm, 20, 3, 1),
                };
                if *count >= limit || p.gold < price || (item == "frenzy" && *count > 0) {
                    return false;
                }
                if item == "shield" {
                    if p.shield_ready_at > self.server_time {
                        return false;
                    }
                    p.shield_ready_at = self.server_time + 12000.;
                }
                *count = (*count + amount).min(limit);
                p.gold -= price;
                true
            }
            _ => {
                if !stall {
                    return false;
                }
                let (rig, cost) = Rig::offer(item).unwrap_or((Rig::Stock, 0));
                let (kind, price) = match item {
                    "buggy" => (VehicleKind::Buggy, 20),
                    "horse" => (VehicleKind::Horse, 15),
                    "tank" => (VehicleKind::Tank, 40),
                    "heli" => (VehicleKind::Heli, 30),
                    _ if rig != Rig::Stock => (VehicleKind::Buggy, cost),
                    _ => return false,
                };
                let (x, y, aim) = {
                    let player = &self.players[index];
                    if player.gold < price || player.driving || player.vehicle_id.is_some() {
                        return false;
                    }
                    (player.x, player.y, player.aim)
                };
                let vehicle = self.spawn_vehicle(kind, x, y, aim, 1.0);
                let v = &mut self.vehicles[vehicle];
                v.equipment.rig = rig;
                if matches!(rig, Rig::Shield | Rig::Hammer) {
                    v.health = 360.;
                    v.max_health = 360.;
                }
                self.assign_seat(index, vehicle, VehicleSeat::Driver);
                let player = &mut self.players[index];
                player.gold -= price;
                player.push_vx = 0.0;
                player.push_vy = 0.0;
                true
            }
        }
    }
}
