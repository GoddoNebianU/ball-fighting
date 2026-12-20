use super::*;

impl World {
    /// Purchase an item from the central shop. The server validates position,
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
            if player.is_dead || !player.connected || distance(player.x, player.y, 0.0, 0.0) > 100.0
            {
                return false;
            }
        }
        match item {
            "damage" => {
                let player = &mut self.players[index];
                if player.level >= 3 || player.gold < 10 {
                    return false;
                }
                player.gold -= 10;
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
            "heal" => {
                let player = &mut self.players[index];
                if player.gold < 8 || player.health >= player.max_health {
                    return false;
                }
                player.gold -= 8;
                player.health = (player.health + 60.0).min(player.max_health);
                true
            }
            "buggy" | "horse" | "tank" | "heli" => {
                let (kind, price) = match item {
                    "buggy" => (VehicleKind::Buggy, 20),
                    "horse" => (VehicleKind::Horse, 15),
                    "tank" => (VehicleKind::Tank, 30),
                    _ => (VehicleKind::Heli, 35),
                };
                let (x, y, aim) = {
                    let player = &self.players[index];
                    if player.gold < price || player.driving || player.vehicle_id.is_some() {
                        return false;
                    }
                    (player.x, player.y, player.aim)
                };
                let vehicle = self.spawn_vehicle(kind, x, y, aim, 1.0);
                self.assign_seat(index, vehicle, VehicleSeat::Driver);
                let player = &mut self.players[index];
                player.gold -= price;
                player.push_vx = 0.0;
                player.push_vy = 0.0;
                true
            }
            _ => false,
        }
    }
}
