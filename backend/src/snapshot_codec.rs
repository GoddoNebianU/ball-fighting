//! Compact binary encoding for `game:snapshot` payloads.
//!
//! The client decoder in `shared/net/snapshotCodec.ts` must read the same
//! fields in the same order. Keep the two files in lockstep and update their
//! shared fixture test when the layout changes.

use crate::sim::types::{
    BulletSnapshot, Defense, GameMode, GameSnapshot, GameStatus, KillFeedEntry, Monster,
    MonsterKind, PackSnapshot, PlayerAnimState, PlayerSnapshot, Point, TreeKind, TreeSnapshot,
    VehicleKind, VehicleSeat, VehicleSnapshot,
};

const VERSION: u8 = 14;

struct Writer {
    buf: Vec<u8>,
}

impl Writer {
    fn with_capacity(capacity: usize) -> Self {
        Self {
            buf: Vec::with_capacity(capacity),
        }
    }

    fn u8(&mut self, value: u8) {
        self.buf.push(value);
    }

    fn u16(&mut self, value: u16) {
        self.buf.extend_from_slice(&value.to_le_bytes());
    }

    fn u32(&mut self, value: u32) {
        self.buf.extend_from_slice(&value.to_le_bytes());
    }

    fn i32(&mut self, value: i32) {
        self.buf.extend_from_slice(&value.to_le_bytes());
    }

    fn i64(&mut self, value: i64) {
        self.buf.extend_from_slice(&value.to_le_bytes());
    }

    fn f32(&mut self, value: f64) {
        self.buf.extend_from_slice(&(value as f32).to_le_bytes());
    }

    fn f64(&mut self, value: f64) {
        self.buf.extend_from_slice(&value.to_le_bytes());
    }

    fn string(&mut self, value: &str) {
        let bytes = value.as_bytes();
        let len = u16::try_from(bytes.len()).expect("snapshot string too long");
        self.u16(len);
        self.buf.extend_from_slice(bytes);
    }

    fn optional_string(&mut self, value: &Option<String>) {
        match value {
            Some(text) => {
                self.u8(1);
                self.string(text);
            }
            None => self.u8(0),
        }
    }

    fn point(&mut self, point: &Point) {
        self.f32(point.x);
        self.f32(point.y);
    }

    fn finish(self) -> Vec<u8> {
        self.buf
    }
}

fn mode_code(mode: GameMode) -> u8 {
    match mode {
        GameMode::Ffa => 0,
        GameMode::Team => 1,
        GameMode::Zombie => 2,
    }
}

fn status_code(status: GameStatus) -> u8 {
    match status {
        GameStatus::Waiting => 0,
        GameStatus::Countdown => 1,
        GameStatus::Playing => 2,
        GameStatus::Finished => 3,
    }
}

fn state_code(state: PlayerAnimState) -> u8 {
    match state {
        PlayerAnimState::Idle => 0,
        PlayerAnimState::Walk => 1,
        PlayerAnimState::Attack => 2,
        PlayerAnimState::Block => 3,
        PlayerAnimState::Hit => 4,
    }
}

fn vehicle_kind_code(kind: Option<VehicleKind>) -> u8 {
    match kind {
        None => 0,
        Some(VehicleKind::Buggy) => 1,
        Some(VehicleKind::Tank) => 2,
        Some(VehicleKind::Horse) => 3,
        Some(VehicleKind::Heli) => 4,
    }
}

fn vehicle_seat_code(seat: Option<VehicleSeat>) -> u8 {
    match seat {
        None => 0,
        Some(VehicleSeat::Driver) => 1,
        Some(VehicleSeat::Passenger) => 2,
    }
}

fn tree_kind_code(kind: TreeKind) -> u8 {
    match kind {
        TreeKind::EyeTree => 1,
        TreeKind::TentacleTree => 2,
    }
}

fn write_vehicle(writer: &mut Writer, vehicle: &VehicleSnapshot) {
    writer.string(&vehicle.id);
    writer.u8(vehicle_kind_code(Some(vehicle.kind)));
    writer.f32(vehicle.x);
    writer.f32(vehicle.y);
    writer.f32(vehicle.aim);
    writer.f32(vehicle.speed);
    writer.f32(vehicle.turn_rate);
    writer.f32(vehicle.fuel);
    writer.f32(vehicle.health);
    writer.f32(vehicle.max_health);
    writer.f32(vehicle.ram_ready_at);
    writer.u8(vehicle.service);
    writer.optional_string(&vehicle.driver_id);
    writer.optional_string(&vehicle.passenger_id);
    if let Some(vehicle) = &vehicle.equipment {
        writer.u8(vehicle.id as u8);
        writer.f32(vehicle.ready);
        writer.f32(vehicle.active);
        writer.f32(vehicle.target.x);
        writer.f32(vehicle.target.y);
        writer.u16(vehicle.cargo);
        writer.u16(vehicle.speed_limit);
        writer.f32(vehicle.origin.x);
        writer.f32(vehicle.origin.y);
        writer.f32(vehicle.direction);
    } else {
        writer.u8(0);
    }
}

fn write_tree(writer: &mut Writer, tree: &TreeSnapshot) {
    writer.string(&tree.id);
    writer.u8(tree_kind_code(tree.kind));
    writer.f32(tree.x);
    writer.f32(tree.y);
    writer.f32(tree.health);
    writer.f32(tree.max_health);
}

fn write_monster(writer: &mut Writer, monster: &Monster) {
    writer.string(&monster.id);
    writer.f32(monster.x);
    writer.f32(monster.y);
    writer.f32(monster.z);
    writer.f32(monster.aim);
    writer.f32(monster.health);
    writer.f32(monster.max_health);
    writer.u8(monster.kind as u8);
    if monster.kind == MonsterKind::Grove {
        writer.string(monster.owner_id.as_deref().unwrap_or_default());
    } else if monster.kind != MonsterKind::Zombie {
        writer.u8(monster.cast.map_or(0, |c| c.kind as u8));
        if let Some(c) = monster.cast {
            writer.point(&c.origin);
            writer.point(&c.target);
            writer.f32(c.start);
            writer.f32(c.due);
        }
    }
}

fn write_player(writer: &mut Writer, player: &PlayerSnapshot) {
    writer.string(&player.id);
    writer.string(&player.name);
    writer.u32(player.color);
    let mut flags = 0u8;
    if player.is_ai {
        flags |= 1;
    }
    if player.connected {
        flags |= 2;
    }
    if player.is_host {
        flags |= 4;
    }
    if player.reloading {
        flags |= 8;
    }
    if player.is_dead {
        flags |= 16;
    }
    if player.driving {
        flags |= 32;
    }
    if player.swing.is_some() {
        flags |= 64;
    }
    if player.seal.is_some() {
        flags |= 128;
    }
    writer.u8(flags);
    writer.u8(state_code(player.state));
    writer.u8(player.team);
    writer.u8(player.skin);
    writer.u8(player.level);
    writer.f32(player.x);
    writer.f32(player.y);
    writer.f32(player.aim);
    writer.f32(player.z);
    writer.f32(player.health);
    writer.f32(player.max_health);
    writer.f32(player.ammo);
    writer.f32(player.protected_until);
    writer.f32(player.respawn_at);
    writer.i32(player.weapon_index);
    if player.reloading {
        writer.f32(player.reload_end_at);
    }
    if let Some(s) = player.swing {
        writer.u8(s.weapon as u8);
        writer.f32(s.angle);
        writer.f32(s.reach);
        writer.f32(s.back);
        writer.f32(s.width);
    }
    if let Some(id) = &player.seal {
        writer.string(id);
    }
    writer.u32(player.kills);
    writer.u32(player.deaths);
    writer.u32(player.gold);
    writer.i64(player.last_processed_seq);
    writer.u8(player.vitality_level);
    writer.u8(player.bounty);
    writer.f32(player.shield_ready_at);
    writer.f32(player.vehicle_ready_at);
    for socket in [player.offense, player.defense] {
        writer.u8(socket.module as u8);
        if socket.rank > 0 {
            writer.u8(socket.rank);
            writer.f32(socket.ready_at);
        }
    }
    writer.u8(player.shield);
    writer.u8(player.frenzy);
    writer.u8(player.barrage);
    writer.u8(player.storm);
    writer.u8(player.buff as u8);
    writer.f32(player.buff_until);
    writer.u8(vehicle_kind_code(player.vehicle_kind));
    writer.u8(vehicle_seat_code(player.vehicle_seat));
    writer.f32(player.vehicle_fuel);
}

fn write_bullet(writer: &mut Writer, bullet: &BulletSnapshot) {
    writer.string(&bullet.id);
    writer.string(&bullet.owner_id);
    writer.i32(bullet.weapon_index);
    writer.f32(bullet.x);
    writer.f32(bullet.y);
    writer.f32(bullet.vx);
    writer.f32(bullet.vy);
    writer.f32(bullet.z);
}

fn write_pack(writer: &mut Writer, pack: &PackSnapshot) {
    writer.string(&pack.id);
    writer.f32(pack.x);
    writer.f32(pack.y);
    writer.f32(pack.heal_amount);
    writer.f32(pack.expires_at);
}

fn write_kill(writer: &mut Writer, entry: &KillFeedEntry) {
    writer.string(&entry.killer_name);
    writer.string(&entry.victim_name);
    writer.string(&entry.weapon_name);
    writer.f32(entry.at);
}

fn write_defense(writer: &mut Writer, d: &Defense) {
    writer.point(&d.base);
    writer.u8(d.health);
    writer.u8(d.wave);
    writer.u8(d.waves);
    writer.u8(d.pending);
    writer.f32(d.next_wave_at);
}

pub fn encode_snapshot(snapshot: &GameSnapshot) -> Vec<u8> {
    let mut writer = Writer::with_capacity(2048);
    writer.u8(VERSION);
    writer.u8(mode_code(snapshot.mode));
    writer.u8(status_code(snapshot.status));
    writer.u32(snapshot.team_scores[0]);
    writer.u32(snapshot.team_scores[1]);
    writer.u8(snapshot.shops.len() as u8);
    for shop in &snapshot.shops {
        writer.point(shop);
    }
    writer.u16(snapshot.strikes.len() as u16);
    for s in &snapshot.strikes {
        writer.point(&s.origin);
        writer.point(&s.target);
        writer.f32(s.start);
        writer.f32(s.due);
        writer.u8(s.kind);
    }
    write_defense(&mut writer, &snapshot.defense);
    writer.u32(snapshot.tick.min(u32::MAX as u64) as u32);
    writer.f64(snapshot.server_time);
    writer.f32(snapshot.elapsed_ms);
    writer.f32(snapshot.time_left_ms);
    writer.u32(snapshot.score_limit);

    writer.u16(snapshot.coins.len().min(u16::MAX as usize) as u16);
    for coin in snapshot.coins.iter().take(u16::MAX as usize) {
        writer.point(coin);
    }

    writer.u16(snapshot.vehicles.len().min(u16::MAX as usize) as u16);
    for vehicle in snapshot.vehicles.iter().take(u16::MAX as usize) {
        write_vehicle(&mut writer, vehicle);
    }

    writer.u16(snapshot.trees.len().min(u16::MAX as usize) as u16);
    for tree in snapshot.trees.iter().take(u16::MAX as usize) {
        write_tree(&mut writer, tree);
    }

    writer.u16(snapshot.searched_houses.len().min(u16::MAX as usize) as u16);
    for house in snapshot.searched_houses.iter().take(u16::MAX as usize) {
        writer.string(house);
    }

    writer.u16(snapshot.monsters.len().min(u16::MAX as usize) as u16);
    for monster in snapshot.monsters.iter().take(u16::MAX as usize) {
        write_monster(&mut writer, monster);
    }

    writer.u16(snapshot.players.len().min(u16::MAX as usize) as u16);
    for player in snapshot.players.iter().take(u16::MAX as usize) {
        write_player(&mut writer, player);
    }

    writer.u16(snapshot.bullets.len().min(u16::MAX as usize) as u16);
    for bullet in snapshot.bullets.iter().take(u16::MAX as usize) {
        write_bullet(&mut writer, bullet);
    }

    writer.u16(snapshot.packs.len().min(u16::MAX as usize) as u16);
    for pack in snapshot.packs.iter().take(u16::MAX as usize) {
        write_pack(&mut writer, pack);
    }

    writer.u8(snapshot.kill_feed.len().min(u8::MAX as usize) as u8);
    for entry in snapshot.kill_feed.iter().take(u8::MAX as usize) {
        write_kill(&mut writer, entry);
    }

    writer.optional_string(&snapshot.winner_id);
    writer.optional_string(&snapshot.winner_name);
    writer.finish()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture_snapshot() -> GameSnapshot {
        GameSnapshot {
            mode: GameMode::Team,
            team_scores: [3, 7],
            monsters: vec![
                Monster {
                    id: "wild-0".to_string(),
                    z: 42.,
                    x: 1.5,
                    y: -2.25,
                    aim: 0.5,
                    kind: MonsterKind::Pallmoth,
                    cast: Some(crate::sim::types::WildCast {
                        kind: crate::sim::types::WildMove::Volley,
                        origin: Point { x: 1.5, y: -2.25 },
                        target: Point { x: 80., y: 120. },
                        start: 1100.,
                        due: 1620.,
                    }),
                    ranged: true,
                    health: 40.0,
                    max_health: 84.0,
                    ..Default::default()
                },
                Monster {
                    id: "grove-p1".into(),
                    kind: MonsterKind::Grove,
                    owner_id: Some("p1".into()),
                    health: 72.,
                    max_health: 72.,
                    ..Default::default()
                },
            ],
            vehicles: vec![VehicleSnapshot {
                ram_ready_at: 450.,
                service: 67,
                equipment: Some(crate::sim::types::EquipmentSnapshot {
                    id: crate::sim::types::Rig::Shield,
                    speed_limit: 145,
                    origin: Default::default(),
                    direction: 0.5,
                    ready: 2000.,
                    active: 1500.,
                    target: crate::sim::types::Point { x: 1., y: -2. },
                    cargo: 120,
                }),
                id: "v1".to_string(),
                kind: VehicleKind::Tank,
                x: -1300.0,
                y: 0.0,
                aim: 0.25,
                speed: 123.5,
                turn_rate: -0.5,
                fuel: 0.8,
                health: 210.0,
                max_health: 360.0,
                driver_id: None,
                passenger_id: None,
            }],
            trees: vec![TreeSnapshot {
                id: "tree-0".to_string(),
                kind: TreeKind::EyeTree,
                x: 20.0,
                y: 30.0,
                health: 70.0,
                max_health: 70.0,
            }],
            searched_houses: vec!["house-0".to_string()],
            coins: vec![Point { x: 12.5, y: -7.5 }],
            shops: vec![Point::default(), Point { x: 20., y: 40. }],
            strikes: vec![crate::sim::types::Strike {
                origin: Point::default(),
                target: Point { x: 50., y: -40. },
                start: 100.,
                due: 680.,
                kind: 2,
                owner: "p1".into(),
                damage: 78.,
            }],
            defense: Defense {
                base: Point { x: -400., y: -840. },
                health: 100,
                wave: 2,
                waves: 5,
                pending: 3,
                next_wave_at: 12345.5,
            },
            tick: 42,
            server_time: 1234.5,
            status: GameStatus::Playing,
            elapsed_ms: 1234.5,
            time_left_ms: 178765.5,
            score_limit: 15,
            players: vec![PlayerSnapshot {
                swing: Some(crate::sim::types::BladePose {
                    weapon: 21,
                    angle: 0.5,
                    reach: 114.,
                    back: 0.,
                    width: 12.,
                }),
                seal: Some("target".into()),
                z: 240.,
                id: "p1".to_string(),
                name: "球 Player".to_string(),
                color: 0x4488ff,
                is_ai: false,
                connected: true,
                is_host: true,
                x: 10.5,
                y: -20.25,
                aim: 1.25,
                health: 175.5,
                max_health: 200.0,
                weapon_index: 2,
                ammo: 7.0,
                reload_end_at: 2400.,
                reloading: true,
                protected_until: 1500.0,
                is_dead: false,
                respawn_at: 0.0,
                kills: 3,
                deaths: 2,
                team: 1,
                level: 2,
                gold: 42,
                driving: true,
                skin: 3,
                state: PlayerAnimState::Attack,
                last_processed_seq: 12345,
                shield: 50,
                frenzy: 8,
                barrage: 1,
                storm: 2,
                buff: crate::sim::types::Buff::Haste,
                buff_until: 12500.,
                vitality_level: 2,
                bounty: 8,
                shield_ready_at: 1000.,
                vehicle_ready_at: 25000.,
                offense: crate::sim::types::Socket {
                    module: crate::sim::types::Module::Siege,
                    rank: 2,
                    ready_at: 1000.,
                },
                defense: crate::sim::types::Socket {
                    module: crate::sim::types::Module::Guard,
                    rank: 1,
                    ready_at: 0.,
                },
                vehicle_kind: Some(VehicleKind::Buggy),
                vehicle_seat: Some(VehicleSeat::Driver),
                vehicle_fuel: 0.75,
            }],
            bullets: vec![BulletSnapshot {
                z: 120.,
                id: "b7".to_string(),
                owner_id: "p1".to_string(),
                weapon_index: 2,
                x: 15.5,
                y: -20.25,
                vx: 900.0,
                vy: -120.5,
            }],
            packs: vec![PackSnapshot {
                id: "p3".to_string(),
                x: 5.5,
                y: 6.5,
                heal_amount: 50.0,
                expires_at: 15000.0,
            }],
            kill_feed: vec![KillFeedEntry {
                killer_name: "球 Player".to_string(),
                victim_name: "AI 1".to_string(),
                weapon_name: "Pistol".to_string(),
                at: 1230.0,
            }],
            winner_id: Some("p1".to_string()),
            winner_name: Some("球 Player".to_string()),
        }
    }

    #[test]
    fn snapshot_binary_fixture_matches_client_decoder() {
        let bytes = encode_snapshot(&fixture_snapshot());
        let hex = bytes
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>();
        assert_eq!(
            hex,
            "0e010203000000070000000200000000000000000000a041000020420100000000000000000000004842000020c20000c84200002a44020000c8c3000052c46402050300e640462a00000000000000004a934000509a4460932e480f0000000100000048410000f0c0010002007631020080a2c4000000000000803e0000f742000000bfcdcc4c3f000052430000b4430000e143430000060000fa440080bb440000803f000000c07800910000000000000000000000003f01000600747265652d30010000a0410000f04100008c4200008c4201000700686f7573652d300200060077696c642d300000c03f000010c0000028420000003f000020420000a84201010000c03f000010c00000a0420000f042008089440080ca44080067726f76652d70310000000000000000000000000000000000009042000090420c020070310100020070310a00e7908320506c61796572ff884400ee02010302000028410000a2c10000a03f0000704300802f43000048430000e0400080bb44000000000200000000001645150000003f0000e4420000000000004041060074617267657403000000020000002a0000003930000000000000020800007a440050c346020200007a4404010000000032080102030050434601010000403f0100020062370200703102000000000078410000a2c1000061440000f1c20000f0420100020070330000b0400000d0400000484200606a46010a00e7908320506c617965720400414920310600506973746f6c00c099440102007031010a00e7908320506c61796572"
        );
    }
}
