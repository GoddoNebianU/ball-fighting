use super::*;

impl World {
    pub fn get_snapshot(&self) -> GameSnapshot {
        let players = self
            .players
            .iter()
            .map(|player| {
                let weapon = get_weapon(player.weapon_index);
                let raw_ammo = *player
                    .ammo
                    .get(player.weapon_index as usize)
                    .unwrap_or(&0.0);
                // A staff reports its single shared resource through the active ammo field.
                let ammo = if player.uses_mana() {
                    player.mana
                } else if weapon.max_ammo.is_finite() && raw_ammo.is_finite() {
                    raw_ammo
                } else {
                    -1.0
                };
                PlayerSnapshot {
                    swing: player
                        .swing
                        .as_ref()
                        .filter(|_| !player.is_dead)
                        .map(|s| s.pose),
                    seal: player
                        .seal
                        .as_ref()
                        .filter(|(_, end)| !player.is_dead && *end > self.server_time)
                        .map(|(id, _)| id.clone()),
                    z: player.z,
                    team: player.team,
                    shield: player.shield,
                    frenzy: player.frenzy,
                    barrage: player.barrage,
                    storm: player.storm,
                    buff: player.buff,
                    buff_until: player.buff_until,
                    gold: player.gold,
                    level: player.level,
                    driving: player.driving,
                    skin: player.skin,
                    id: player.id.clone(),
                    name: player.name.clone(),
                    color: player.color,
                    is_ai: player.is_ai,
                    connected: player.connected,
                    is_host: player.is_host,
                    x: player.x,
                    y: player.y,
                    aim: player.aim,
                    health: player.health.max(0.0),
                    max_health: player.max_health,
                    weapon_index: player.weapon_index,
                    ammo,
                    reload_end_at: player.reload_end_at,
                    reloading: player.reload_end_at > self.server_time,
                    protected_until: player.protected_until,
                    is_dead: player.is_dead,
                    respawn_at: player.respawn_at,
                    kills: player.kills,
                    deaths: player.deaths,
                    state: player.state,
                    last_processed_seq: player.last_processed_seq,
                    offense: player.offense,
                    defense: player.defense,
                    bounty: player.bounty(),
                    shield_ready_at: player.shield_ready_at,
                    vehicle_ready_at: player.vehicle_ready_at,
                    vitality_level: player.vitality_level,
                    vehicle_kind: player.vehicle_kind,
                    vehicle_seat: player.vehicle_seat,
                    vehicle_fuel: player.vehicle_fuel,
                }
            })
            .collect();

        let bullets = self
            .bullets
            .iter()
            .map(|bullet| BulletSnapshot {
                z: bullet.z,
                id: bullet.id.clone(),
                owner_id: bullet.owner_id.clone(),
                weapon_index: bullet.weapon_index,
                x: bullet.x,
                y: bullet.y,
                vx: if bullet.frozen { 0. } else { bullet.vx },
                vy: if bullet.frozen { 0. } else { bullet.vy },
            })
            .collect();

        let packs = self
            .packs
            .iter()
            .map(|pack| PackSnapshot {
                id: pack.id.clone(),
                x: pack.x,
                y: pack.y,
                heal_amount: pack.heal_amount,
                expires_at: pack.expires_at,
            })
            .collect();

        let vehicles = self
            .vehicles
            .iter()
            .map(|vehicle| VehicleSnapshot {
                ram_ready_at: vehicle.ram_ready_at,
                service: if vehicle.driver_id.is_some()
                    && vehicle.health < vehicle.max_health * 0.6
                    && !vehicle.kind.spec().flying
                {
                    ((self.server_time - vehicle.service_since) / 30.).clamp(0., 100.) as u8
                } else {
                    0
                },
                equipment: (vehicle.equipment.rig != Rig::Stock).then(|| {
                    crate::sim::types::EquipmentSnapshot {
                        id: vehicle.equipment.rig,
                        speed_limit: vehicle.equipment.speed_limit(self.server_time),
                        origin: vehicle.equipment.origin,
                        direction: vehicle.equipment.direction,
                        ready: vehicle.equipment.ready,
                        active: vehicle.equipment.active,
                        target: vehicle.equipment.target,
                        cargo: vehicle.equipment.cargo,
                    }
                }),
                id: vehicle.id.clone(),
                kind: vehicle.kind,
                x: vehicle.x,
                y: vehicle.y,
                aim: vehicle.aim,
                speed: vehicle.speed,
                turn_rate: vehicle.turn_rate,
                fuel: vehicle.fuel,
                health: vehicle.health,
                max_health: vehicle.max_health,
                driver_id: vehicle.driver_id.clone(),
                passenger_id: vehicle.passenger_id.clone(),
            })
            .collect();
        let trees = self
            .trees
            .iter()
            .filter(|tree| tree.health > 0.0)
            .map(|tree| TreeSnapshot {
                id: tree.id.clone(),
                kind: tree.kind,
                x: tree.x,
                y: tree.y,
                health: tree.health,
                max_health: tree.max_health,
            })
            .collect();
        GameSnapshot {
            mode: self.mode,
            team_scores: self.team_scores,
            vehicles,
            trees,
            searched_houses: self.searched_houses.clone(),
            coins: self.coins.clone(),
            monsters: self
                .monsters
                .iter()
                .filter(|m| m.health > 0.)
                .cloned()
                .collect(),
            shops: self.shops().to_vec(),
            strikes: self.effect_snapshot(),
            defense: self.defense.clone(),
            tick: self.tick,
            server_time: self.server_time,
            status: self.status,
            elapsed_ms: self.server_time,
            time_left_ms: (self.match_duration_ms() - self.server_time).max(0.0),
            score_limit: ARENA.score_limit,
            players,
            bullets,
            packs,
            kill_feed: self
                .kill_feed
                .iter()
                .rev()
                .take(KILL_FEED_LIMIT)
                .rev()
                .cloned()
                .collect(),
            winner_id: self.winner_id.clone(),
            winner_name: self.winner_name.clone(),
        }
    }
}
