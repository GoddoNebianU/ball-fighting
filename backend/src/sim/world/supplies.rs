use super::*;
impl World {
    pub(super) fn update_packs(&mut self) {
        if self.server_time >= self.next_pack_at {
            if self.packs.len() < ARENA.max_health_packs {
                self.spawn_pack();
            }
            self.next_pack_at = self.server_time + ARENA.health_pack_spawn_ms;
        }

        let mut index = 0;
        while index < self.packs.len() {
            if self.server_time >= self.packs[index].expires_at {
                self.packs.remove(index);
                continue;
            }

            let (pack_id, pack_x, pack_y, heal_amount) = {
                let pack = &self.packs[index];
                (pack.id.clone(), pack.x, pack.y, pack.heal_amount)
            };
            // Closest wounded player wins a contested pickup, independent of
            // join order.
            let mut best_player: Option<(usize, f64)> = None;
            for (player_index, player) in self.players.iter().enumerate() {
                if player.is_dead
                    || !player.connected
                    || player.z > 0.
                    || player.health >= player.max_health
                {
                    continue;
                }
                let d = distance(player.x, player.y, pack_x, pack_y);
                if d > ARENA.player_radius + ARENA.health_pack_radius {
                    continue;
                }
                if best_player.is_none_or(|(_, best)| d < best) {
                    best_player = Some((player_index, d));
                }
            }

            let mut picked_up = false;
            if let Some((player_index, _)) = best_player {
                let player = &mut self.players[player_index];
                let healed =
                    (player.max_health.min(player.health + heal_amount) - player.health).max(0.0);
                let player_id = player.id.clone();
                player.health += healed;
                self.packs.remove(index);
                self.events.push(SimEvent::PackPickup {
                    pack_id,
                    player_id,
                    amount: healed,
                    x: pack_x,
                    y: pack_y,
                });
                picked_up = true;
            }

            if !picked_up {
                index += 1;
            }
        }
    }

    pub(super) fn spawn_pack(&mut self) {
        if self.packs.len() >= ARENA.max_health_packs {
            return;
        }
        let players: Vec<(f64, f64)> = self
            .players
            .iter()
            .filter(|player| !player.is_dead && player.connected)
            .map(|player| (player.x, player.y))
            .collect();
        let packs: Vec<(f64, f64)> = self.packs.iter().map(|pack| (pack.x, pack.y)).collect();
        let Some((x, y)) = pack_position(
            self.mode,
            self.pack_serial,
            &self.obstacles,
            &players,
            &packs,
        ) else {
            return;
        };
        let pack = SimPack {
            id: format!("p{}", self.pack_serial),
            x,
            y,
            heal_amount: ARENA.health_pack_heal,
            expires_at: self.server_time + ARENA.health_pack_lifetime_ms,
        };
        self.pack_serial += 1;
        self.events.push(SimEvent::PackSpawn {
            pack_id: pack.id.clone(),
            x: pack.x,
            y: pack.y,
        });
        self.packs.push(pack);
    }
}
