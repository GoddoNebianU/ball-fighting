use super::*;

const SHOPS: [Point; 3] = [
    Point { x: 0., y: 0. },
    Point { x: -875., y: 145. },
    Point { x: 875., y: -145. },
];
impl World {
    pub(super) fn shops(&self) -> [Point; 3] {
        let mut shops = SHOPS;
        // The middle zombie lane must stay readable through the entire bridge.
        if self.mode == GameMode::Zombie {
            shops[0] = Point { x: 430., y: -185. };
        }
        shops
    }

    /// Purchase an item from the nearest stall. The server validates position,
    /// gold, levels and vehicle state; the client menu only mirrors this.
    pub fn buy_shop_item(&mut self, player_id: &str, item: &str) -> bool {
        if self.status != GameStatus::Playing {
            return false;
        }
        let Some(index) = self.get_player_index(player_id) else {
            return false;
        };
        {
            let player = &self.players[index];
            if player.z > 0.
                || (item == "barrage" && player.skin != 0)
                || player.is_dead
                || !player.connected
                || !self.near_shop(player.x, player.y)
            {
                return false;
            }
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
                *count = (*count + amount).min(limit);
                p.gold -= price;
                true
            }
            _ => {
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
