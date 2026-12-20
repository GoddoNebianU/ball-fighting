mod island_rules;

use super::config::{get_spawn_point, ARENA};
use super::geometry::{
    angle_difference, circle_rect_overlap, distance, normalize_angle, segment_circle_hit,
    segment_rect_t,
};
use super::map::{island, random_pack_position};
use super::movement::{resolve_obstacles, step_movement, step_vehicle_motion, MovementOptions};
use super::nav::NavGrid;
use super::types::{
    AiDifficulty, AiState, Bomb, BulletSnapshot, GameMap, GameMode, GameSnapshot, GameStatus,
    House, KillFeedEntry, Monster, MonsterKind, MoveInput, Obstacle, PackSnapshot, PlayerAnimState,
    PlayerSnapshot, Point, SimBullet, SimEvent, SimPack, SimPlayer, Tree, TreeKind, TreeSnapshot,
    Vehicle, VehicleKind, VehicleSeat, VehicleSnapshot,
};
use super::weapons::{
    get_weapon, WeaponDef, WeaponKind, DEFAULT_WEAPON_INDEX, PLAYER_WEAPON_COUNT,
    VEHICLE_RAM_WEAPON_INDEX, VEHICLE_WEAPON_INDEX, WEAPONS,
};
use crate::rng::Rng;

const SWITCH_LOCK_MS: f64 = 120.0;
const HIT_FLASH_MS: f64 = 150.0;
const KILL_FEED_LIMIT: usize = 8;
const MAX_STEP_SECONDS: f64 = 0.1;

pub struct AddPlayerOptions {
    pub id: String,
    pub name: String,
    pub color: u32,
    pub is_ai: bool,
    pub is_host: Option<bool>,
    pub connected: Option<bool>,
    pub spawn_index: Option<usize>,
}

fn create_ai_state(difficulty: AiDifficulty) -> AiState {
    AiState {
        difficulty,
        strafe_dir: 1,
        ..AiState::default()
    }
}

fn sanitize_axis(value: f64) -> f64 {
    if !value.is_finite() {
        return 0.0;
    }
    value.clamp(-1.0, 1.0)
}

pub fn sanitize_input(input: &MoveInput) -> MoveInput {
    let weapon_index = input.weapon_index;
    MoveInput {
        move_x: sanitize_axis(input.move_x),
        move_y: sanitize_axis(input.move_y),
        aim: if input.aim.is_finite() {
            normalize_angle(input.aim)
        } else {
            0.0
        },
        attack: input.attack,
        block: input.block,
        weapon_index: weapon_index.clamp(0, PLAYER_WEAPON_COUNT as i32 - 1),
        reload: input.reload,
        interact: input.interact,
        upgrade: input.upgrade,
    }
}

pub struct World {
    pub season: String,
    pub mode: GameMode,
    pub(crate) bomb: Bomb,
    pub(crate) monsters: Vec<Monster>,
    pub(crate) trees: Vec<Tree>,
    pub(crate) houses: Vec<House>,
    pub(crate) searched_houses: Vec<String>,
    coins: Vec<Point>,
    pub(crate) vehicles: Vec<Vehicle>,
    team_scores: [u32; 2],
    pub players: Vec<SimPlayer>,
    pub bullets: Vec<SimBullet>,
    pub packs: Vec<SimPack>,
    pub obstacles: Vec<Obstacle>,
    pub status: GameStatus,
    pub tick: u64,
    pub server_time: f64,
    pub winner_id: Option<String>,
    pub winner_name: Option<String>,
    pub events: Vec<SimEvent>,
    pub kill_feed: Vec<KillFeedEntry>,

    max_players: usize,
    spawn_counter: usize,
    bullet_serial: u64,
    pack_serial: u64,
    vehicle_serial: u64,
    next_pack_at: f64,
    pub(crate) rng: Rng,
    pub(crate) nav: NavGrid,
}

impl World {
    pub fn new(max_players: usize) -> Self {
        Self::with_seed(max_players, Rng::from_entropy().next_u64())
    }

    /// Deterministic world used by tests and the AI benchmark.
    pub fn with_seed(max_players: usize, seed: u64) -> Self {
        Self {
            season: "summer".into(),
            mode: GameMode::Ffa,
            bomb: Bomb::default(),
            monsters: Vec::new(),
            trees: Vec::new(),
            houses: Vec::new(),
            searched_houses: Vec::new(),
            coins: vec![],
            vehicles: Vec::new(),
            team_scores: [0, 0],
            players: Vec::new(),
            bullets: Vec::new(),
            packs: Vec::new(),
            obstacles: Vec::new(),
            status: GameStatus::Waiting,
            tick: 0,
            server_time: 0.0,
            winner_id: None,
            winner_name: None,
            events: Vec::new(),
            kill_feed: Vec::new(),
            max_players: max_players.clamp(1, ARENA.max_players),
            spawn_counter: 0,
            bullet_serial: 0,
            pack_serial: 0,
            vehicle_serial: 0,
            next_pack_at: 0.0,
            rng: Rng::new(seed),
            nav: NavGrid::empty(),
        }
    }

    pub fn add_player(&mut self, options: AddPlayerOptions) -> Option<usize> {
        if self.players.iter().any(|p| p.id == options.id) {
            return None;
        }
        if self.players.len() >= self.max_players {
            if options.is_ai {
                return None;
            }
            // A finished room keeps its AI roster until the host restarts.
            // Replace one AI so humans can still join the next match.
            let ai_index = self.players.iter().position(|p| p.is_ai)?;
            self.players.remove(ai_index);
        }

        let spawn_index = options.spawn_index.unwrap_or_else(|| {
            let mut candidate = 0usize;
            while self.players.iter().any(|p| p.spawn_index == candidate) {
                candidate += 1;
            }
            candidate
        });
        self.spawn_counter = self.spawn_counter.max(spawn_index + 1);
        let spawn = get_spawn_point(spawn_index);
        let wants_host = options.is_host.unwrap_or(false);
        let is_host = wants_host && self.get_host_id().is_none();

        let team = if self.mode == GameMode::Ffa {
            0
        } else {
            let red = self.players.iter().filter(|p| p.team == 1).count();
            if red * 2 <= self.players.len() {
                1
            } else {
                2
            }
        };
        let player = SimPlayer {
            team,
            level: 0,
            gold: 0,
            driving: false,
            skin: 0,
            vitality_level: 0,
            vehicle_id: None,
            vehicle_kind: None,
            vehicle_seat: None,
            vehicle_fuel: 0.0,
            interacting: false,
            upgrading: false,
            id: options.id,
            name: options.name,
            color: options.color,
            is_ai: options.is_ai,
            connected: options.connected.unwrap_or(true),
            is_host,
            x: spawn.x,
            y: spawn.y,
            vx: 0.0,
            vy: 0.0,
            push_vx: 0.0,
            push_vy: 0.0,
            aim: 0.0,
            spawn_index,
            health: ARENA.max_health,
            max_health: ARENA.max_health,
            weapon_index: DEFAULT_WEAPON_INDEX,
            ammo: WEAPONS.iter().map(|w| w.max_ammo).collect(),
            next_attack_at: 0.0,
            attack_until: 0.0,
            reload_end_at: 0.0,
            hit_until: 0.0,
            protected_until: self.server_time + ARENA.spawn_protection_ms,
            last_input_at: self.server_time,
            state: PlayerAnimState::Idle,
            is_dead: false,
            respawn_at: 0.0,
            kills: 0,
            deaths: 0,
            input: MoveInput::default(),
            last_processed_seq: -1,
            ai: create_ai_state(AiDifficulty::Normal),
        };

        self.players.push(player);
        Some(self.players.len() - 1)
    }

    /// 让一名真人顶替 AI 的槽位：保留位置、血量与战绩，只替换身份。
    /// 用于“允许中途加入”的房间，不打断进行中的对局。
    pub fn replace_ai_with_player(
        &mut self,
        ai_id: &str,
        id: String,
        name: String,
        color: u32,
    ) -> Option<usize> {
        let index = self
            .players
            .iter()
            .position(|player| player.id == ai_id && player.is_ai)?;
        if self.players.iter().any(|player| player.id == id) {
            return None;
        }
        // 该 AI 在飞的子弹不能无主：否则命中结算找不到攻击者。
        self.bullets.retain(|bullet| bullet.owner_id != ai_id);

        let server_time = self.server_time;
        let player = &mut self.players[index];
        let difficulty = player.ai.difficulty;
        player.id = id;
        player.name = name;
        player.color = color;
        player.is_ai = false;
        player.connected = true;
        player.is_host = false;
        player.input = MoveInput::default();
        player.last_processed_seq = -1;
        player.last_input_at = server_time;
        player.ai = create_ai_state(difficulty);
        Some(index)
    }

    /// 加载固定岛屿（倒计时阶段即广播给客户端）。
    pub fn regenerate_map(&mut self) {
        let map = island(&self.season);
        self.obstacles = map.obstacles;
        self.houses = map.houses;
        self.nav = NavGrid::build(&self.obstacles);
        for player in &mut self.players {
            player.ai.path.clear();
            player.ai.path_index = 0;
            player.ai.path_goal = None;
            player.ai.cover_until = 0.0;
        }
    }

    pub fn map(&self) -> GameMap {
        GameMap {
            season: self.season.clone(),
            width: ARENA.width,
            height: ARENA.height,
            obstacles: self.obstacles.clone(),
            houses: self.houses.clone(),
        }
    }

    /// 两点之间是否没有障碍物阻挡（AI 视线/寻路使用）。
    pub fn path_clear(&self, x1: f64, y1: f64, x2: f64, y2: f64, padding: f64) -> bool {
        !self
            .obstacles
            .iter()
            .any(|obstacle| segment_rect_t(x1, y1, x2, y2, obstacle, padding).is_some())
    }

    pub fn remove_player(&mut self, player_id: &str) {
        if let Some(index) = self.get_player_index(player_id) {
            self.leave_vehicle(index, false);
        }
        let before = self.players.len();
        self.players.retain(|p| p.id != player_id);
        if self.players.len() == before {
            return;
        }
        self.bullets.retain(|b| b.owner_id != player_id);
    }

    pub fn get_player_index(&self, player_id: &str) -> Option<usize> {
        self.players.iter().position(|p| p.id == player_id)
    }

    pub fn get_player(&self, player_id: &str) -> Option<&SimPlayer> {
        self.players.iter().find(|p| p.id == player_id)
    }

    pub fn get_human_count(&self) -> usize {
        self.players.iter().filter(|p| !p.is_ai).count()
    }

    fn vehicle_index_for_player(&self, player_index: usize) -> Option<usize> {
        let id = self.players.get(player_index)?.vehicle_id.as_deref()?;
        self.vehicles.iter().position(|vehicle| vehicle.id == id)
    }

    fn nearest_free_position(&self, x: f64, y: f64, radius: f64) -> (f64, f64) {
        let half_w = ARENA.width / 2.0 - radius;
        let half_h = ARENA.height / 2.0 - radius;
        let is_free = |px: f64, py: f64| {
            px >= -half_w
                && px <= half_w
                && py >= -half_h
                && py <= half_h
                && !self.obstacles.iter().any(|obstacle| {
                    circle_rect_overlap(
                        px,
                        py,
                        radius,
                        obstacle.x,
                        obstacle.y,
                        obstacle.width / 2.0,
                        obstacle.height / 2.0,
                    )
                })
        };
        if is_free(x, y) {
            return (x, y);
        }
        for ring in 1..=32 {
            let dist = ring as f64 * 40.0;
            for step in 0..24 {
                let angle = step as f64 * std::f64::consts::TAU / 24.0;
                let px = x + angle.cos() * dist;
                let py = y + angle.sin() * dist;
                if is_free(px, py) {
                    return (px, py);
                }
            }
        }
        (0.0, 0.0)
    }

    fn spawn_vehicle(&mut self, kind: VehicleKind, x: f64, y: f64, aim: f64, fuel: f64) -> String {
        self.vehicle_serial += 1;
        let id = format!("v{}", self.vehicle_serial);
        let max_health = kind.max_health();
        self.vehicles.push(Vehicle {
            id: id.clone(),
            kind,
            x,
            y,
            aim,
            speed: 0.0,
            turn_rate: 0.0,
            fuel,
            health: max_health,
            max_health,
            driver_id: None,
            passenger_id: None,
            ram_ready_at: 0.0,
        });
        id
    }

    /// Durability damage. At zero the vehicle explodes, ejects every occupant
    /// and is removed from the world.
    fn damage_vehicle(&mut self, vehicle_id: &str, amount: f64) {
        let Some(vi) = self.vehicles.iter().position(|v| v.id == vehicle_id) else {
            return;
        };
        self.vehicles[vi].health -= amount;
        if self.vehicles[vi].health > 0.0 {
            return;
        }
        let (kind, vx, vy, driver_id, passenger_id) = {
            let vehicle = &self.vehicles[vi];
            (
                vehicle.kind,
                vehicle.x,
                vehicle.y,
                vehicle.driver_id.clone(),
                vehicle.passenger_id.clone(),
            )
        };
        let (x, y) = self.nearest_free_position(vx, vy, ARENA.player_radius + 12.0);
        let mut occupant_ids = Vec::new();
        let mut player_name = String::new();
        for occupant in [driver_id.as_deref(), passenger_id.as_deref()]
            .into_iter()
            .flatten()
        {
            if let Some(index) = self.get_player_index(occupant) {
                occupant_ids.push(occupant.to_string());
                let player = &mut self.players[index];
                if player_name.is_empty() {
                    player_name = player.name.clone();
                }
                player.x = x;
                player.y = y;
                player.vx = 0.0;
                player.vy = 0.0;
                player.push_vx = 0.0;
                player.push_vy = 0.0;
                player.driving = false;
                player.vehicle_id = None;
                player.vehicle_kind = None;
                player.vehicle_seat = None;
                player.vehicle_fuel = 0.0;
            } else if player_name.is_empty() {
                player_name = occupant.to_string();
            }
        }
        self.vehicles.remove(vi);
        self.events.push(SimEvent::VehicleDestroyed {
            vehicle_id: vehicle_id.to_string(),
            kind,
            x,
            y,
            occupant_ids,
            player_name,
        });
    }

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
                let vehicle_id = self.spawn_vehicle(kind, x, y, aim, 1.0);
                if let Some(vehicle) = self.vehicles.iter_mut().find(|v| v.id == vehicle_id) {
                    vehicle.driver_id = Some(player_id.to_string());
                }
                let player = &mut self.players[index];
                player.gold -= price;
                player.driving = true;
                player.vehicle_id = Some(vehicle_id);
                player.vehicle_kind = Some(kind);
                player.vehicle_seat = Some(VehicleSeat::Driver);
                player.vehicle_fuel = 1.0;
                player.push_vx = 0.0;
                player.push_vy = 0.0;
                true
            }
            _ => false,
        }
    }

    fn enter_vehicle(&mut self, player_index: usize, vehicle_index: usize, seat: VehicleSeat) {
        let (vehicle_id, kind, fuel, vx, vy, vaim) = {
            let vehicle = &self.vehicles[vehicle_index];
            (
                vehicle.id.clone(),
                vehicle.kind,
                vehicle.fuel,
                vehicle.x,
                vehicle.y,
                vehicle.aim,
            )
        };
        let player_id = self.players[player_index].id.clone();
        {
            let vehicle = &mut self.vehicles[vehicle_index];
            match seat {
                VehicleSeat::Driver => {
                    vehicle.driver_id = Some(player_id);
                    vehicle.aim = vaim;
                }
                VehicleSeat::Passenger => vehicle.passenger_id = Some(player_id),
            }
        }
        let player = &mut self.players[player_index];
        player.driving = true;
        player.vehicle_id = Some(vehicle_id);
        player.vehicle_kind = Some(kind);
        player.vehicle_seat = Some(seat);
        player.vehicle_fuel = fuel;
        player.x = vx;
        player.y = vy;
        player.vx = 0.0;
        player.vy = 0.0;
        player.push_vx = 0.0;
        player.push_vy = 0.0;
    }

    /// Exit the current vehicle. A promoted passenger takes the driver seat;
    /// helicopters always land on the nearest free ground first.
    fn leave_vehicle(&mut self, player_index: usize, _removed: bool) {
        let Some(vehicle_id) = self.players[player_index].vehicle_id.clone() else {
            let player = &mut self.players[player_index];
            player.driving = false;
            player.vehicle_kind = None;
            player.vehicle_seat = None;
            player.vehicle_fuel = 0.0;
            return;
        };
        let Some(vi) = self.vehicles.iter().position(|v| v.id == vehicle_id) else {
            let player = &mut self.players[player_index];
            player.driving = false;
            player.vehicle_kind = None;
            player.vehicle_seat = None;
            player.vehicle_fuel = 0.0;
            player.vehicle_id = None;
            return;
        };
        let kind = self.vehicles[vi].kind;
        let seat = self.players[player_index].vehicle_seat;
        let fuel = self.vehicles[vi].fuel;
        let mut x = self.vehicles[vi].x;
        let mut y = self.vehicles[vi].y;
        if kind == VehicleKind::Heli {
            let (nx, ny) = self.nearest_free_position(x, y, ARENA.player_radius + 12.0);
            x = nx;
            y = ny;
        }
        let driver_id = self.vehicles[vi].driver_id.clone();
        let passenger_id = self.vehicles[vi].passenger_id.clone();
        if kind == VehicleKind::Heli {
            for occupant in [driver_id.as_deref(), passenger_id.as_deref()]
                .into_iter()
                .flatten()
            {
                if let Some(index) = self.get_player_index(occupant) {
                    let player = &mut self.players[index];
                    player.x = x;
                    player.y = y;
                    player.vx = 0.0;
                    player.vy = 0.0;
                    player.push_vx = 0.0;
                    player.push_vy = 0.0;
                }
            }
        }
        {
            let vehicle = &mut self.vehicles[vi];
            vehicle.x = x;
            vehicle.y = y;
        }
        let player_id = self.players[player_index].id.clone();
        {
            let player = &mut self.players[player_index];
            player.driving = false;
            player.vehicle_id = None;
            player.vehicle_kind = None;
            player.vehicle_seat = None;
            player.vehicle_fuel = 0.0;
            player.x = x;
            player.y = y;
            player.vx = 0.0;
            player.vy = 0.0;
            player.push_vx = 0.0;
            player.push_vy = 0.0;
        }
        let promote = seat == Some(VehicleSeat::Driver) && passenger_id.is_some();
        match seat {
            Some(VehicleSeat::Passenger) => {
                self.vehicles[vi].passenger_id = None;
            }
            Some(VehicleSeat::Driver) => {
                self.vehicles[vi].driver_id = None;
                self.vehicles[vi].passenger_id = None;
            }
            None => {}
        }
        if promote {
            if let Some(pass_id) = passenger_id {
                self.vehicles[vi].driver_id = Some(pass_id.clone());
                if let Some(pass_index) = self.get_player_index(&pass_id) {
                    let player = &mut self.players[pass_index];
                    player.vehicle_seat = Some(VehicleSeat::Driver);
                    player.vehicle_kind = Some(kind);
                    player.vehicle_id = Some(vehicle_id);
                    player.vehicle_fuel = fuel;
                    player.driving = true;
                    player.x = x;
                    player.y = y;
                }
            }
        }
        // An unoccupied vehicle keeps no momentum; a promoted passenger keeps
        // the coasting state because the driver seat stays occupied.
        if self.vehicles[vi].driver_id.is_none() {
            self.vehicles[vi].speed = 0.0;
            self.vehicles[vi].turn_rate = 0.0;
        }
        // If the exiting player was not in this vehicle for some reason,
        // clear any occupant ids that still point to them.
        if seat.is_none() {
            for vehicle in &mut self.vehicles {
                if vehicle.driver_id.as_deref() == Some(player_id.as_str()) {
                    vehicle.driver_id = None;
                    vehicle.speed = 0.0;
                    vehicle.turn_rate = 0.0;
                }
                if vehicle.passenger_id.as_deref() == Some(player_id.as_str()) {
                    vehicle.passenger_id = None;
                }
            }
        }
    }

    fn handle_vehicle_interact(&mut self, player_index: usize) -> bool {
        if self.players[player_index].is_dead || !self.players[player_index].connected {
            return false;
        }
        if self.players[player_index].vehicle_id.is_some() {
            self.leave_vehicle(player_index, false);
            return true;
        }
        let (px, py) = {
            let player = &self.players[player_index];
            (player.x, player.y)
        };
        let player_id = self.players[player_index].id.clone();
        let candidate = self
            .vehicles
            .iter()
            .enumerate()
            .filter(|(_, vehicle)| distance(px, py, vehicle.x, vehicle.y) <= 80.0)
            .filter(|(_, vehicle)| {
                vehicle.driver_id.is_none()
                    || (vehicle.kind.seats() > 1
                        && vehicle.passenger_id.is_none()
                        && vehicle.driver_id.as_deref() != Some(player_id.as_str()))
            })
            .filter(|(_, vehicle)| vehicle.kind != VehicleKind::Heli || vehicle.fuel >= 0.999)
            .min_by(|a, b| {
                distance(px, py, a.1.x, a.1.y).total_cmp(&distance(px, py, b.1.x, b.1.y))
            })
            .map(|(index, _)| index);
        let Some(vehicle_index) = candidate else {
            return false;
        };
        let driver_taken = self.vehicles[vehicle_index].driver_id.is_some();
        let seat = if !driver_taken {
            VehicleSeat::Driver
        } else {
            VehicleSeat::Passenger
        };
        self.enter_vehicle(player_index, vehicle_index, seat);
        true
    }

    fn tick_vehicles(&mut self, dt: f64) {
        for vehicle in &mut self.vehicles {
            if vehicle.driver_id.is_none() {
                vehicle.speed = 0.0;
                vehicle.turn_rate = 0.0;
            }
            if vehicle.kind == VehicleKind::Heli
                && vehicle.driver_id.is_none()
                && vehicle.fuel < 1.0
            {
                let refuel = vehicle.kind.refuel_seconds().max(0.1);
                vehicle.fuel = (vehicle.fuel + dt / refuel).min(1.0);
            }
        }
        let occupant_fuels: Vec<(usize, f64)> = (0..self.players.len())
            .filter_map(|index| {
                let vehicle_id = self.players[index].vehicle_id.as_deref()?;
                let vehicle = self.vehicles.iter().find(|v| v.id == vehicle_id)?;
                Some((index, vehicle.fuel))
            })
            .collect();
        for (index, fuel) in occupant_fuels {
            self.players[index].vehicle_fuel = fuel;
        }
        let empty_heli: Vec<(String, Option<String>)> = self
            .vehicles
            .iter()
            .filter(|vehicle| {
                vehicle.kind == VehicleKind::Heli
                    && vehicle.driver_id.is_some()
                    && vehicle.fuel <= 0.0
            })
            .map(|vehicle| {
                (
                    vehicle.driver_id.clone().unwrap_or_default(),
                    vehicle.passenger_id.clone(),
                )
            })
            .collect();
        for (driver_id, passenger_id) in empty_heli {
            if let Some(pass_id) = passenger_id {
                if let Some(index) = self.get_player_index(&pass_id) {
                    self.leave_vehicle(index, false);
                }
            }
            if let Some(index) = self.get_player_index(&driver_id) {
                self.leave_vehicle(index, false);
            }
            self.events.push(SimEvent::VehicleOutOfFuel {
                player_id: driver_id,
            });
        }
    }

    fn update_vehicle_rams(&mut self) {
        struct RamVehicle {
            id: String,
            kind: VehicleKind,
            x: f64,
            y: f64,
            speed: f64,
            heading: f64,
            driver_id: String,
            ready: bool,
        }
        let now = self.server_time;
        let vehicles: Vec<RamVehicle> = self
            .vehicles
            .iter()
            .filter_map(|vehicle| {
                let driver_id = vehicle.driver_id.clone()?;
                Some(RamVehicle {
                    id: vehicle.id.clone(),
                    kind: vehicle.kind,
                    x: vehicle.x,
                    y: vehicle.y,
                    speed: vehicle.speed,
                    heading: vehicle.aim,
                    driver_id,
                    ready: vehicle.ram_ready_at <= now,
                })
            })
            .collect();
        for RamVehicle {
            id: vehicle_id,
            kind,
            x: vehicle_x,
            y: vehicle_y,
            speed: vehicle_speed,
            heading: vehicle_heading,
            driver_id,
            ready: ram_ready,
        } in vehicles
        {
            let Some(driver_index) = self.get_player_index(&driver_id) else {
                continue;
            };
            let driver = &self.players[driver_index];
            if driver.vehicle_id.as_deref() != Some(vehicle_id.as_str()) {
                continue;
            }
            if vehicle_speed.abs() < 1.0 {
                continue;
            }
            let motion_sign = if vehicle_speed < 0.0 { -1.0 } else { 1.0 };
            let motion_x = vehicle_heading.cos() * motion_sign;
            let motion_y = vehicle_heading.sin() * motion_sign;
            let speed_max = kind.max_forward_speed().max(1.0);
            let speed_ratio = (vehicle_speed.abs() / speed_max).min(1.0);
            let driver_name = driver.name.clone();
            let reach = kind.ram_radius() + ARENA.player_radius;
            let contact_reach = reach + 1.0;
            let targets: Vec<usize> = self
                .players
                .iter()
                .enumerate()
                .filter_map(|(index, target)| {
                    if target.is_dead || !target.connected {
                        return None;
                    }
                    if target.vehicle_id.as_deref() == Some(vehicle_id.as_str()) {
                        return None;
                    }
                    if self.friendly(&driver_id, target) || target.protected_until > now {
                        return None;
                    }
                    let rel_x = target.x - vehicle_x;
                    let rel_y = target.y - vehicle_y;
                    let dist = rel_x.hypot(rel_y);
                    if dist > contact_reach {
                        return None;
                    }
                    // Only push people in front of the vehicle's travel direction;
                    // a reversing vehicle pushes with its rear bumper.
                    if rel_x * motion_x + rel_y * motion_y < -contact_reach * 0.25 {
                        return None;
                    }
                    Some(index)
                })
                .collect();
            let monster_targets: Vec<(usize, f64)> = self
                .monsters
                .iter()
                .enumerate()
                .filter_map(|(index, monster)| {
                    if monster.health <= 0.0 {
                        return None;
                    }
                    let reach = kind.ram_radius() + monster.kind.radius() + 1.0;
                    let rel_x = monster.x - vehicle_x;
                    let rel_y = monster.y - vehicle_y;
                    if rel_x.hypot(rel_y) > reach {
                        return None;
                    }
                    if rel_x * motion_x + rel_y * motion_y < -reach * 0.25 {
                        return None;
                    }
                    Some((index, reach))
                })
                .collect();
            if targets.is_empty() && monster_targets.is_empty() {
                continue;
            }

            // Keep overlapping enemies pinned to the moving bumper so a
            // continuing drive literally pushes them forward instead of
            // passing through them between impact cooldowns.
            for &target_index in &targets {
                let (target_x, target_y) = {
                    let target = &self.players[target_index];
                    (target.x, target.y)
                };
                let rel_x = target_x - vehicle_x;
                let rel_y = target_y - vehicle_y;
                let dist = rel_x.hypot(rel_y);
                let (radial_x, radial_y) = if dist > 1e-6 {
                    (rel_x / dist, rel_y / dist)
                } else {
                    (motion_x, motion_y)
                };
                let blend_x = motion_x * 0.75 + radial_x * 0.25;
                let blend_y = motion_y * 0.75 + radial_y * 0.25;
                let blend_len = blend_x.hypot(blend_y).max(1e-6);
                let goal_x = vehicle_x + blend_x / blend_len * contact_reach;
                let goal_y = vehicle_y + blend_y / blend_len * contact_reach;
                let (next_x, next_y) = resolve_obstacles(
                    target_x,
                    target_y,
                    goal_x - target_x,
                    goal_y - target_y,
                    ARENA.player_radius,
                    &self.obstacles,
                );
                let target = &mut self.players[target_index];
                target.x = next_x;
                target.y = next_y;
            }
            for &(monster_index, contact_reach) in &monster_targets {
                let monster = &self.monsters[monster_index];
                let (monster_x, monster_y, radius) = (monster.x, monster.y, monster.kind.radius());
                let rel_x = monster_x - vehicle_x;
                let rel_y = monster_y - vehicle_y;
                let dist = rel_x.hypot(rel_y);
                let (radial_x, radial_y) = if dist > 1e-6 {
                    (rel_x / dist, rel_y / dist)
                } else {
                    (motion_x, motion_y)
                };
                let blend_x = motion_x * 0.75 + radial_x * 0.25;
                let blend_y = motion_y * 0.75 + radial_y * 0.25;
                let blend_len = blend_x.hypot(blend_y).max(1e-6);
                let goal_x = vehicle_x + blend_x / blend_len * contact_reach;
                let goal_y = vehicle_y + blend_y / blend_len * contact_reach;
                let (next_x, next_y) = resolve_obstacles(
                    monster_x,
                    monster_y,
                    goal_x - monster_x,
                    goal_y - monster_y,
                    radius,
                    &self.obstacles,
                );
                let monster = &mut self.monsters[monster_index];
                monster.x = next_x;
                monster.y = next_y;
            }

            if ram_ready && vehicle_speed.abs() >= kind.ram_min_speed() {
                let mut ram = get_weapon(VEHICLE_RAM_WEAPON_INDEX);
                ram.knockback = kind.ram_knockback() * (0.2 + speed_ratio);
                let mut hit = false;
                for target_index in targets {
                    let target = &self.players[target_index];
                    if target.is_dead || !target.connected {
                        continue;
                    }
                    self.apply_damage(
                        &driver_id,
                        &driver_name,
                        target_index,
                        ram,
                        kind.ram_damage(),
                        motion_x,
                        motion_y,
                    );
                    hit = true;
                    if self.status != GameStatus::Playing {
                        break;
                    }
                }
                if self.status == GameStatus::Playing {
                    for &(monster_index, _) in &monster_targets {
                        let monster = &self.monsters[monster_index];
                        if monster.health <= 0.0 {
                            continue;
                        }
                        let damage = (kind.ram_damage() * (1.0 + speed_ratio)).round().max(1.0);
                        let push = kind.ram_knockback()
                            * (0.2 + speed_ratio)
                            * monster.kind.ram_knockback_multiplier();
                        self.hurt_monster_with_push(
                            monster_index,
                            &driver_id,
                            VEHICLE_RAM_WEAPON_INDEX,
                            damage,
                            motion_x,
                            motion_y,
                            push,
                        );
                        hit = true;
                    }
                }
                if hit {
                    if let Some(vehicle) = self
                        .vehicles
                        .iter_mut()
                        .find(|vehicle| vehicle.id == vehicle_id)
                    {
                        vehicle.ram_ready_at = now + kind.ram_cooldown_ms();
                        vehicle.speed *= 0.9;
                    }
                }
            }
            if self.status != GameStatus::Playing {
                return;
            }
        }
    }

    pub fn get_host_id(&self) -> Option<&str> {
        self.players
            .iter()
            .find(|p| p.is_host)
            .map(|p| p.id.as_str())
    }

    pub fn set_host(&mut self, player_id: &str, is_host: bool) {
        if is_host {
            for player in &mut self.players {
                player.is_host = player.id == player_id;
            }
            return;
        }
        if let Some(player) = self.players.iter_mut().find(|p| p.id == player_id) {
            player.is_host = false;
        }
    }

    pub fn update_roster(
        &mut self,
        difficulty: AiDifficulty,
        teams: &std::collections::HashMap<String, u8>,
    ) {
        for player in &mut self.players {
            if let Some(&team) = teams.get(&player.id).filter(|&&team| team != player.team) {
                player.team = team;
                // Shots fired before a switch must not score for the new side.
                self.bullets.retain(|b| b.owner_id != player.id);
                if self.bomb.actor_id == player.id {
                    self.bomb.actor_id.clear();
                    self.bomb.progress = 0.;
                }
            }
            if player.is_ai {
                if let Some((name, _)) = player.name.split_once('·') {
                    player.name = format!("{}·{}", name, difficulty.label());
                }
                // A cached target may now be an ally. Re-evaluate immediately.
                player.ai = create_ai_state(difficulty);
            }
        }
    }

    pub fn set_connected(&mut self, player_id: &str, connected: bool) {
        if let Some(player) = self.players.iter_mut().find(|p| p.id == player_id) {
            player.connected = connected;
        }
    }

    pub fn set_input(&mut self, player_id: &str, seq: i64, input: &MoveInput) -> bool {
        let Some(player) = self.players.iter_mut().find(|p| p.id == player_id) else {
            return false;
        };
        if seq <= player.last_processed_seq {
            return false;
        }
        player.input = sanitize_input(input);
        player.last_processed_seq = seq;
        player.last_input_at = self.server_time;
        true
    }

    pub fn start_match(&mut self) {
        self.status = GameStatus::Playing;
        self.tick = 0;
        self.server_time = 0.0;
        self.winner_id = None;
        self.winner_name = None;
        self.events.clear();
        self.kill_feed.clear();
        self.bullets.clear();
        self.packs.clear();
        self.bullet_serial = 0;
        self.pack_serial = 0;
        self.next_pack_at = ARENA.health_pack_spawn_ms;

        for player in &mut self.players {
            reset_player(player);
            player.protected_until = ARENA.spawn_protection_ms;
            player.last_input_at = 0.0;
        }
        self.start_island();
        for _ in 0..ARENA.initial_health_packs {
            self.spawn_pack();
        }
    }

    pub fn reset_to_waiting(&mut self) {
        self.status = GameStatus::Waiting;
        self.tick = 0;
        self.server_time = 0.0;
        self.winner_id = None;
        self.winner_name = None;
        self.events.clear();
        self.kill_feed.clear();
        self.bullets.clear();
        self.packs.clear();
        self.bullet_serial = 0;
        self.pack_serial = 0;
        self.next_pack_at = 0.0;
        self.coins.clear();
        self.monsters.clear();
        self.trees.clear();
        self.searched_houses.clear();
        self.vehicles.clear();
        self.team_scores = [0, 0];
        self.bomb = Bomb::default();

        for player in &mut self.players {
            reset_player(player);
        }
    }

    pub fn step(&mut self, delta_seconds: f64) {
        if self.status != GameStatus::Playing {
            return;
        }
        if !delta_seconds.is_finite() || delta_seconds <= 0.0 {
            return;
        }
        let dt = delta_seconds.min(MAX_STEP_SECONDS);
        self.tick += 1;
        self.server_time += dt * 1000.0;
        // Run the AI every tick: cheap target decisions are rate-limited
        // inside `update_ai`, while aim/dodge/steering need every frame.
        self.update_ai(dt);

        let mut index = 0;
        while index < self.players.len() {
            if self.players[index].is_dead {
                let player = &mut self.players[index];
                player.vx = 0.0;
                player.vy = 0.0;
                player.push_vx = 0.0;
                player.push_vy = 0.0;
                player.state = PlayerAnimState::Idle;
                if self.mode != GameMode::Bomb && self.server_time >= player.respawn_at {
                    self.respawn_player(index);
                }
                index += 1;
                continue;
            }

            if !self.players[index].connected {
                let player = &mut self.players[index];
                player.vx = 0.0;
                player.vy = 0.0;
                player.push_vx = 0.0;
                player.push_vy = 0.0;
                player.state = PlayerAnimState::Idle;
                index += 1;
                continue;
            }

            if !self.players[index].is_ai
                && self.server_time - self.players[index].last_input_at > ARENA.input_timeout_ms
            {
                let weapon_index = self.players[index].weapon_index;
                self.players[index].input = MoveInput {
                    weapon_index,
                    ..MoveInput::default()
                };
            }

            self.interactions(index);
            self.update_player(index, dt);
            if self.status != GameStatus::Playing {
                return;
            }
            index += 1;
        }
        if self.status != GameStatus::Playing {
            return;
        }
        self.tick_vehicles(dt);
        self.update_vehicle_rams();
        if self.status != GameStatus::Playing {
            return;
        }
        self.update_trees();

        self.update_monsters(dt);
        self.update_bullets(dt);
        if self.status != GameStatus::Playing {
            return;
        }
        self.collect_coins();
        self.update_packs();
        if self.mode == GameMode::Ffa {
            self.check_match_end();
        } else {
            self.check_teams(dt);
        }
    }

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
                let ammo = if weapon.max_ammo.is_finite() && raw_ammo.is_finite() {
                    raw_ammo
                } else {
                    -1.0
                };
                PlayerSnapshot {
                    team: player.team,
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
                    reloading: player.reload_end_at > self.server_time,
                    protected_until: player.protected_until,
                    is_dead: player.is_dead,
                    respawn_at: player.respawn_at,
                    kills: player.kills,
                    deaths: player.deaths,
                    state: player.state,
                    last_processed_seq: player.last_processed_seq,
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
                id: bullet.id.clone(),
                owner_id: bullet.owner_id.clone(),
                weapon_index: bullet.weapon_index,
                x: bullet.x,
                y: bullet.y,
                vx: bullet.vx,
                vy: bullet.vy,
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
            shop: Point::default(),
            bomb: self.bomb.clone(),
            tick: self.tick,
            server_time: self.server_time,
            status: self.status,
            elapsed_ms: self.server_time,
            time_left_ms: (ARENA.match_duration_ms - self.server_time).max(0.0),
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

    pub fn drain_events(&mut self) -> Vec<SimEvent> {
        std::mem::take(&mut self.events)
    }

    pub fn is_playing(&self) -> bool {
        self.status == GameStatus::Playing
    }

    pub fn is_finished(&self) -> bool {
        self.status == GameStatus::Finished
    }

    fn update_player(&mut self, index: usize, dt: f64) {
        let now = self.server_time;
        let (seat, kind) = {
            let p = &self.players[index];
            (p.vehicle_seat, p.vehicle_kind)
        };
        let is_passenger = seat == Some(VehicleSeat::Passenger);
        let is_driver = seat == Some(VehicleSeat::Driver);

        if is_passenger {
            if let Some(vi) = self.vehicle_index_for_player(index) {
                let (vx, vy) = {
                    let v = &self.vehicles[vi];
                    (v.x, v.y)
                };
                let p = &mut self.players[index];
                p.x = vx;
                p.y = vy;
                p.vx = 0.0;
                p.vy = 0.0;
                p.push_vx = 0.0;
                p.push_vy = 0.0;
            }
        }

        let obstacles: &[Obstacle] = &self.obstacles;
        let weapon = {
            let player = &mut self.players[index];
            player.aim = normalize_angle(player.input.aim);

            if player.input.weapon_index != player.weapon_index
                && player.input.weapon_index >= 0
                && (player.input.weapon_index as usize) < PLAYER_WEAPON_COUNT
            {
                player.weapon_index = player.input.weapon_index;
                player.reload_end_at = 0.0;
                player.next_attack_at = player.next_attack_at.max(now + SWITCH_LOCK_MS);
            }

            let weapon = get_weapon(player.weapon_index);
            let ammo_index = player.weapon_index as usize;

            if player.reload_end_at > 0.0 && now >= player.reload_end_at {
                player.ammo[ammo_index] = weapon.max_ammo;
                player.reload_end_at = 0.0;
            }

            let current_ammo = *player.ammo.get(ammo_index).unwrap_or(&0.0);
            if weapon.reload_ms > 0.0
                && player.reload_end_at == 0.0
                && (current_ammo <= 0.0 || (player.input.reload && current_ammo < weapon.max_ammo))
            {
                player.reload_end_at = now + weapon.reload_ms;
            }

            if !is_passenger && !is_driver {
                let old_x = player.x;
                let old_y = player.y;
                let moved = step_movement(
                    player.x,
                    player.y,
                    &player.input,
                    dt,
                    MovementOptions {
                        speed: Some(ARENA.player_speed),
                        blocking: player.input.block,
                        radius: Some(ARENA.player_radius),
                    },
                    obstacles,
                );
                let resolved = resolve_obstacles(
                    old_x,
                    old_y,
                    moved.0 - old_x + player.push_vx * dt,
                    moved.1 - old_y + player.push_vy * dt,
                    ARENA.player_radius,
                    obstacles,
                );
                player.x = resolved.0;
                player.y = resolved.1;
                if dt > 0.0 {
                    player.vx = (player.x - old_x) / dt;
                    player.vy = (player.y - old_y) / dt;
                }

                let decay = (-9.0 * dt).exp();
                player.push_vx *= decay;
                player.push_vy *= decay;
                if player.push_vx.abs() < 0.5 {
                    player.push_vx = 0.0;
                }
                if player.push_vy.abs() < 0.5 {
                    player.push_vy = 0.0;
                }
            }

            weapon
        };

        if is_driver {
            if let Some(vi) = self.vehicle_index_for_player(index) {
                let (motion, fuel_after, vehicle_kind, passenger_id, vehicle_id) = {
                    let v = &self.vehicles[vi];
                    let input = &self.players[index].input;
                    let fuel = if v.kind.flying() && v.kind.flight_seconds() > 0.0 {
                        (v.fuel - dt / v.kind.flight_seconds()).max(0.0)
                    } else {
                        v.fuel
                    };
                    let motion = step_vehicle_motion(
                        v.x,
                        v.y,
                        v.aim,
                        v.speed,
                        v.turn_rate,
                        input,
                        dt,
                        v.kind,
                        obstacles,
                    );
                    (motion, fuel, v.kind, v.passenger_id.clone(), v.id.clone())
                };
                let (push_vx, push_vy) = {
                    let p = &self.players[index];
                    (p.push_vx, p.push_vy)
                };
                let (px, py) = if dt > 0.0 && (push_vx != 0.0 || push_vy != 0.0) {
                    resolve_obstacles(
                        motion.x,
                        motion.y,
                        push_vx * dt,
                        push_vy * dt,
                        vehicle_kind.body_radius(),
                        if vehicle_kind.flying() {
                            &[]
                        } else {
                            obstacles
                        },
                    )
                } else {
                    (motion.x, motion.y)
                };
                {
                    let v = &mut self.vehicles[vi];
                    v.x = px;
                    v.y = py;
                    v.aim = motion.heading;
                    v.speed = motion.speed;
                    v.turn_rate = motion.turn_rate;
                    v.fuel = fuel_after;
                }
                {
                    let p = &mut self.players[index];
                    p.x = px;
                    p.y = py;
                    p.vx = motion.heading.cos() * motion.speed;
                    p.vy = motion.heading.sin() * motion.speed;
                    let decay = if dt > 0.0 { (-9.0 * dt).exp() } else { 1.0 };
                    p.push_vx *= decay;
                    p.push_vy *= decay;
                    if p.push_vx.abs() < 0.5 {
                        p.push_vx = 0.0;
                    }
                    if p.push_vy.abs() < 0.5 {
                        p.push_vy = 0.0;
                    }
                    p.vehicle_fuel = fuel_after;
                    p.vehicle_kind = Some(vehicle_kind);
                    p.vehicle_id = Some(vehicle_id);
                    p.vehicle_seat = Some(VehicleSeat::Driver);
                    p.driving = true;
                }
                if let Some(pass_id) = passenger_id {
                    if let Some(pi) = self.get_player_index(&pass_id) {
                        let p = &mut self.players[pi];
                        p.x = px;
                        p.y = py;
                        p.vx = 0.0;
                        p.vy = 0.0;
                        p.push_vx = 0.0;
                        p.push_vy = 0.0;
                        p.vehicle_fuel = fuel_after;
                    }
                }
            }
        }

        let mut weapon = weapon;
        if is_driver && kind == Some(VehicleKind::Tank) {
            weapon = get_weapon(VEHICLE_WEAPON_INDEX);
        }
        weapon.damage *= 1. + 0.2 * self.players[index].level as f64;
        self.try_attack(index, weapon);
        self.update_player_state(index);
    }

    fn try_attack(&mut self, index: usize, weapon: WeaponDef) {
        let now = self.server_time;
        let vehicle_only = weapon.vehicle_only;
        {
            let player = &self.players[index];
            if !player.input.attack || player.input.block || now < player.next_attack_at {
                return;
            }
            if !vehicle_only {
                if player.reload_end_at > 0.0 {
                    return;
                }
                let ammo = *player
                    .ammo
                    .get(player.weapon_index as usize)
                    .unwrap_or(&0.0);
                if ammo <= 0.0 {
                    return;
                }
            }
        }

        let ammo_before = {
            let player = &mut self.players[index];
            player.protected_until = 0.0;
            player.next_attack_at = now + weapon.cooldown_ms;
            player.attack_until = now + weapon.duration_ms;
            player.state = PlayerAnimState::Attack;
            *player
                .ammo
                .get(player.weapon_index as usize)
                .unwrap_or(&0.0)
        };

        if weapon.kind == WeaponKind::Melee {
            self.perform_melee(index, weapon);
            return;
        }

        self.spawn_bullet(index, weapon);

        if vehicle_only {
            return;
        }

        let player = &mut self.players[index];
        let ammo_index = player.weapon_index as usize;
        if ammo_before.is_finite() {
            player.ammo[ammo_index] = ammo_before - 1.0;
        }
        if weapon.reload_ms > 0.0 && *player.ammo.get(ammo_index).unwrap_or(&0.0) <= 0.0 {
            player.reload_end_at = now + weapon.reload_ms;
        }
    }

    fn perform_melee(&mut self, shooter_index: usize, weapon: WeaponDef) {
        let (shooter_id, shooter_name, shooter_x, shooter_y, shooter_aim) = {
            let shooter = &self.players[shooter_index];
            (
                shooter.id.clone(),
                shooter.name.clone(),
                shooter.x,
                shooter.y,
                shooter.aim,
            )
        };

        self.events.push(SimEvent::Melee {
            player_id: shooter_id.clone(),
            weapon_index: weapon.index,
            x: shooter_x,
            y: shooter_y,
            aim: shooter_aim,
        });

        for i in 0..self.monsters.len() {
            let m = &self.monsters[i];
            if m.health > 0.
                && distance(shooter_x, shooter_y, m.x, m.y) <= weapon.range + m.kind.radius()
                && angle_difference(shooter_aim, (m.y - shooter_y).atan2(m.x - shooter_x)) <= 0.9
                && self.path_clear(shooter_x, shooter_y, m.x, m.y, 0.)
            {
                self.hurt_monster(i, &shooter_id, weapon.index, weapon.damage);
            }
        }
        for i in 0..self.trees.len() {
            let tree = &self.trees[i];
            if tree.health > 0.
                && distance(shooter_x, shooter_y, tree.x, tree.y) <= weapon.range + 26.0
                && angle_difference(shooter_aim, (tree.y - shooter_y).atan2(tree.x - shooter_x))
                    <= 0.9
                && self.path_clear(shooter_x, shooter_y, tree.x, tree.y, 0.)
            {
                self.hurt_tree(i, &shooter_id, &shooter_name, weapon.index, weapon.damage);
            }
        }
        for target_index in 0..self.players.len() {
            if target_index == shooter_index {
                continue;
            }
            let target = &self.players[target_index];
            if target.is_dead || !target.connected {
                continue;
            }
            let dist = distance(shooter_x, shooter_y, target.x, target.y);
            if dist > weapon.range + ARENA.player_radius {
                continue;
            }
            let angle_to_target = (target.y - shooter_y).atan2(target.x - shooter_x);
            if angle_difference(shooter_aim, angle_to_target) > 0.9 {
                continue;
            }
            if !self.path_clear(shooter_x, shooter_y, target.x, target.y, 0.0) {
                continue;
            }
            self.apply_damage(
                &shooter_id,
                &shooter_name,
                target_index,
                weapon,
                weapon.damage,
                angle_to_target.cos(),
                angle_to_target.sin(),
            );
            if self.status != GameStatus::Playing {
                return;
            }
        }
    }

    fn spawn_bullet(&mut self, shooter_index: usize, weapon: WeaponDef) {
        let shooter = &self.players[shooter_index];
        let speed = weapon.projectile_speed;
        let muzzle_x = shooter.x + shooter.aim.cos() * (ARENA.player_radius + 8.0);
        let muzzle_y = shooter.y + shooter.aim.sin() * (ARENA.player_radius + 8.0);
        let bullet = SimBullet {
            id: format!("b{}", self.bullet_serial),
            owner_id: shooter.id.clone(),
            weapon_index: weapon.index,
            x: muzzle_x,
            y: muzzle_y,
            vx: shooter.aim.cos() * speed,
            vy: shooter.aim.sin() * speed,
            damage: weapon.damage,
            radius: ARENA.bullet_radius,
            dies_at: self.server_time + (weapon.range / speed) * 1000.0,
        };
        self.bullet_serial += 1;
        self.events.push(SimEvent::Shot {
            player_id: shooter.id.clone(),
            weapon_index: weapon.index,
            x: muzzle_x,
            y: muzzle_y,
            aim: shooter.aim,
        });
        self.bullets.push(bullet);
    }

    fn update_bullets(&mut self, dt: f64) {
        let half_width = ARENA.width / 2.0;
        let half_height = ARENA.height / 2.0;
        let mut index = 0;

        while index < self.bullets.len() && self.is_playing() {
            if self.server_time >= self.bullets[index].dies_at {
                let b = self.bullets.remove(index);
                if matches!(b.weapon_index, 6 | 7) {
                    self.explode(&b, b.x, b.y);
                }
                continue;
            }

            let (old_x, old_y, vx, vy, owner_id) = {
                let bullet = &self.bullets[index];
                (
                    bullet.x,
                    bullet.y,
                    bullet.vx,
                    bullet.vy,
                    bullet.owner_id.clone(),
                )
            };
            let new_x = old_x + vx * dt;
            let new_y = old_y + vy * dt;
            let bullet_radius = self.bullets[index].radius;
            let hit = self.find_bullet_hit(index, old_x, old_y, new_x, new_y);
            let player_t = hit.map_or(f64::INFINITY, |(_, t)| t);
            let obstacle_t = self
                .obstacles
                .iter()
                .filter_map(|obstacle| {
                    segment_rect_t(old_x, old_y, new_x, new_y, obstacle, bullet_radius)
                })
                .fold(f64::INFINITY, f64::min);

            let monster_hit = self.monster_hit(index, new_x, new_y);
            let monster_t = monster_hit.map_or(f64::INFINITY, |(_, t)| t);
            let tree_hit = self.tree_hit(index, new_x, new_y);
            let tree_t = tree_hit.map_or(f64::INFINITY, |(_, t)| t);
            let nearest = obstacle_t.min(player_t).min(monster_t).min(tree_t);
            if nearest.is_finite() && matches!(self.bullets[index].weapon_index, 6 | 7) {
                let b = self.bullets.remove(index);
                self.explode(
                    &b,
                    old_x + (new_x - old_x) * nearest,
                    old_y + (new_y - old_y) * nearest,
                );
                continue;
            }
            if let Some((m, t)) = monster_hit {
                if t < obstacle_t && t < player_t && t < tree_t {
                    let b = self.bullets.remove(index);
                    self.hurt_monster(m, &owner_id, b.weapon_index, b.damage);
                    continue;
                }
            }
            if let Some((tree_index, t)) = tree_hit {
                if t < obstacle_t && t < player_t && t < monster_t {
                    let b = self.bullets.remove(index);
                    let attacker_name = self
                        .get_player(&owner_id)
                        .map(|player| player.name.clone())
                        .unwrap_or_default();
                    self.hurt_tree(
                        tree_index,
                        &owner_id,
                        &attacker_name,
                        b.weapon_index,
                        b.damage,
                    );
                    continue;
                }
            }
            if obstacle_t.is_finite() && obstacle_t <= player_t {
                let weapon_index = self.bullets[index].weapon_index;
                self.events.push(SimEvent::Impact {
                    weapon_index,
                    x: old_x + (new_x - old_x) * obstacle_t,
                    y: old_y + (new_y - old_y) * obstacle_t,
                });
                self.bullets.remove(index);
                continue;
            }

            if let Some((target_index, _)) = hit {
                let (weapon_index, damage) = {
                    let bullet = &self.bullets[index];
                    (bullet.weapon_index, bullet.damage)
                };
                let weapon = get_weapon(weapon_index);
                let speed = (vx * vx + vy * vy).sqrt().max(f64::EPSILON);
                let attacker_name = self
                    .get_player(&owner_id)
                    .map(|p| p.name.clone())
                    .unwrap_or_else(|| "游猎者".into());
                self.apply_damage(
                    &owner_id,
                    &attacker_name,
                    target_index,
                    weapon,
                    damage,
                    vx / speed,
                    vy / speed,
                );
                self.bullets.remove(index);
                if self.status != GameStatus::Playing {
                    return;
                }
                continue;
            }

            if new_x < -half_width
                || new_x > half_width
                || new_y < -half_height
                || new_y > half_height
            {
                self.bullets.remove(index);
                continue;
            }

            let bullet = &mut self.bullets[index];
            bullet.x = new_x;
            bullet.y = new_y;
            index += 1;
        }
    }

    fn find_bullet_hit(
        &self,
        bullet_index: usize,
        x1: f64,
        y1: f64,
        x2: f64,
        y2: f64,
    ) -> Option<(usize, f64)> {
        let bullet = &self.bullets[bullet_index];
        let dx = x2 - x1;
        let dy = y2 - y1;
        let length_sq = dx * dx + dy * dy;
        let mut best: Option<(usize, f64)> = None;
        let mut best_t = f64::INFINITY;

        for (player_index, player) in self.players.iter().enumerate() {
            if player.id == bullet.owner_id
                || player.is_dead
                || !player.connected
                || self.friendly(&bullet.owner_id, player)
            {
                continue;
            }
            if !segment_circle_hit(
                x1,
                y1,
                x2,
                y2,
                player.x,
                player.y,
                ARENA.player_radius + bullet.radius,
            ) {
                continue;
            }
            let mut t = 0.0;
            if length_sq > 0.0 {
                t = ((player.x - x1) * dx + (player.y - y1) * dy) / length_sq;
            }
            t = t.clamp(0.0, 1.0);
            if t < best_t {
                best_t = t;
                best = Some((player_index, t));
            }
        }
        best
    }

    fn update_packs(&mut self) {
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
                if player.is_dead || !player.connected || player.health >= player.max_health {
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

    fn spawn_pack(&mut self) {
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
        let Some((x, y)) = random_pack_position(&self.obstacles, &players, &packs, &mut self.rng)
        else {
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

    #[allow(clippy::too_many_arguments)]
    fn apply_damage(
        &mut self,
        attacker_id: &str,
        attacker_name: &str,
        target_index: usize,
        weapon: WeaponDef,
        damage: f64,
        dir_x: f64,
        dir_y: f64,
    ) {
        let target_id;
        let target_name;
        let target_x;
        let target_y;
        {
            let target = &self.players[target_index];
            if target.is_dead || !target.connected {
                return;
            }
            if target.protected_until > self.server_time || self.friendly(attacker_id, target) {
                return;
            }
            if !attacker_id.is_empty() && attacker_id == target.id {
                return;
            }
            target_id = target.id.clone();
            target_name = target.name.clone();
            target_x = target.x;
            target_y = target.y;
        }

        let blocked = self.players[target_index].input.block;
        let target_vehicle = self.players[target_index].vehicle_kind;
        let target_vehicle_id = self.players[target_index].vehicle_id.clone();
        let vehicle_damage = target_vehicle.map_or(1.0, VehicleKind::damage_taken_multiplier);
        let amount = (damage * if blocked { 0.5 } else { 1.0 } * vehicle_damage)
            .round()
            .max(1.0);
        let push = weapon.knockback
            * if blocked { 0.5 } else { 1.0 }
            * target_vehicle.map_or(1.0, VehicleKind::knockback_multiplier);
        let length = (dir_x * dir_x + dir_y * dir_y).sqrt().max(f64::EPSILON);

        {
            let target = &mut self.players[target_index];
            target.health = (target.health - amount).max(0.0);
            target.hit_until = self.server_time + HIT_FLASH_MS;
            target.push_vx += (dir_x / length) * push;
            target.push_vy += (dir_y / length) * push;
        }

        self.events.push(SimEvent::Damage {
            target_id: target_id.clone(),
            attacker_id: attacker_id.to_string(),
            amount,
            weapon_index: weapon.index,
            x: target_x,
            y: target_y,
        });

        // Being hit is a perception cue: the bot remembers where the shot came
        // from even if the attacker is currently behind cover.
        if self.players[target_index].is_ai && !attacker_id.is_empty() {
            if let Some(attacker_index) = self.get_player_index(attacker_id) {
                let attacker_x = self.players[attacker_index].x;
                let attacker_y = self.players[attacker_index].y;
                let now = self.server_time;
                let ai = &mut self.players[target_index].ai;
                ai.last_seen_x = attacker_x;
                ai.last_seen_y = attacker_y;
                ai.last_seen_at = now;
                if ai.target_id.is_none()
                    || (ai.target_id.as_deref() != Some(attacker_id) && !ai.target_visible)
                {
                    ai.target_id = Some(attacker_id.to_string());
                    ai.target_visible = false;
                    ai.reaction_until = now + 180.0;
                }
            }
        }

        if let Some(vehicle_id) = target_vehicle_id {
            self.damage_vehicle(&vehicle_id, amount);
        }
        if self.players[target_index].health > 0.0 {
            return;
        }

        self.leave_vehicle(target_index, true);
        {
            let target = &mut self.players[target_index];
            target.is_dead = true;
            target.deaths += 1;
            target.respawn_at = self.server_time + ARENA.respawn_ms;
            target.input = MoveInput {
                weapon_index: target.weapon_index,
                ..MoveInput::default()
            };
            target.attack_until = 0.0;
            target.reload_end_at = 0.0;
            target.next_attack_at = 0.0;
            target.vx = 0.0;
            target.vy = 0.0;
            target.push_vx = 0.0;
            target.push_vy = 0.0;
            target.state = PlayerAnimState::Idle;
        }

        let mut attacker_kills = None;
        if !attacker_id.is_empty() && attacker_id != target_id {
            if let Some(attacker_index) = self.get_player_index(attacker_id) {
                let loot = std::mem::take(&mut self.players[target_index].gold);
                let attacker = &mut self.players[attacker_index];
                attacker.gold += loot;
                if attacker.team > 0 {
                    self.team_scores[attacker.team as usize - 1] += 1;
                }
                attacker.kills += 1;
                attacker_kills = Some(self.players[attacker_index].kills);
            }
        }

        self.events.push(SimEvent::Death {
            player_id: target_id.clone(),
            killer_id: attacker_id.to_string(),
            killer_name: attacker_name.to_string(),
            victim_name: target_name.clone(),
            weapon_name: weapon.name.to_string(),
            x: target_x,
            y: target_y,
        });

        self.kill_feed.push(KillFeedEntry {
            killer_name: if attacker_name.is_empty() {
                "环境".to_string()
            } else {
                attacker_name.to_string()
            },
            victim_name: target_name,
            weapon_name: weapon.name.to_string(),
            at: self.server_time,
        });
        if self.kill_feed.len() > KILL_FEED_LIMIT {
            let excess = self.kill_feed.len() - KILL_FEED_LIMIT;
            self.kill_feed.drain(0..excess);
        }

        if self.mode == GameMode::Ffa
            && attacker_kills.is_some_and(|kills| kills >= ARENA.score_limit)
        {
            self.finish_match();
        }
    }

    fn respawn_player(&mut self, index: usize) {
        let spawn = get_spawn_point(self.players[index].spawn_index);
        let slot = self.players[..index]
            .iter()
            .filter(|p| p.team == self.players[index].team)
            .count();
        let player = &mut self.players[index];
        player.x = spawn.x;
        player.y = spawn.y;
        island_rules::team_spawn(player, slot);
        player.vx = 0.0;
        player.vy = 0.0;
        player.push_vx = 0.0;
        player.push_vy = 0.0;
        player.health = player.max_health;
        player.ammo = WEAPONS.iter().map(|w| w.max_ammo).collect();
        player.next_attack_at = 0.0;
        player.attack_until = 0.0;
        player.reload_end_at = 0.0;
        player.hit_until = 0.0;
        player.state = PlayerAnimState::Idle;
        player.is_dead = false;
        player.respawn_at = 0.0;
        player.ai.path.clear();
        player.ai.path_index = 0;
        player.ai.path_goal = None;
        player.ai.cover_until = 0.0;
        player.ai.target_id = None;
        player.ai.target_visible = false;
        let player_id = player.id.clone();
        let x = player.x;
        let y = player.y;
        self.events.push(SimEvent::Respawn { player_id, x, y });
    }

    fn update_player_state(&mut self, index: usize) {
        let now = self.server_time;
        let player = &mut self.players[index];
        if player.is_dead {
            player.state = PlayerAnimState::Idle;
            return;
        }
        if player.hit_until > now {
            player.state = PlayerAnimState::Hit;
            return;
        }
        if player.attack_until > now {
            player.state = PlayerAnimState::Attack;
            return;
        }
        if player.input.block {
            player.state = PlayerAnimState::Block;
            return;
        }
        let moving = player.input.move_x.abs() > 0.01 || player.input.move_y.abs() > 0.01;
        player.state = if moving {
            PlayerAnimState::Walk
        } else {
            PlayerAnimState::Idle
        };
    }

    fn check_match_end(&mut self) {
        if self.server_time >= ARENA.match_duration_ms {
            self.finish_match();
            return;
        }
        if self.players.iter().any(|p| p.kills >= ARENA.score_limit) {
            self.finish_match();
        }
    }

    fn finish_match(&mut self) {
        if self.status != GameStatus::Playing {
            return;
        }
        self.status = GameStatus::Finished;

        let mut winner_index: Option<usize> = None;
        let mut tied = false;
        for (index, player) in self.players.iter().enumerate() {
            match winner_index {
                None => {
                    winner_index = Some(index);
                    tied = false;
                }
                Some(current_index) => {
                    let current = &self.players[current_index];
                    if player.kills > current.kills
                        || (player.kills == current.kills && player.deaths < current.deaths)
                    {
                        winner_index = Some(index);
                        tied = false;
                    } else if player.kills == current.kills && player.deaths == current.deaths {
                        tied = true;
                    }
                }
            }
        }

        let winner = if tied {
            None
        } else {
            winner_index.map(|index| &self.players[index])
        };
        self.winner_id = winner.map(|p| p.id.clone());
        self.winner_name = winner.map(|p| p.name.clone()).or_else(|| {
            if tied {
                Some("平局".to_string())
            } else {
                None
            }
        });
        self.events.push(SimEvent::MatchOver {
            winner_id: self.winner_id.clone().unwrap_or_default(),
            winner_name: self.winner_name.clone().unwrap_or_default(),
        });
    }
}

fn reset_player(player: &mut SimPlayer) {
    player.level = 0;
    player.gold = 0;
    player.driving = false;
    player.interacting = false;
    player.upgrading = false;
    let spawn = get_spawn_point(player.spawn_index);
    player.x = spawn.x;
    player.y = spawn.y;
    player.vx = 0.0;
    player.vy = 0.0;
    player.push_vx = 0.0;
    player.push_vy = 0.0;
    player.aim = 0.0;
    player.health = player.max_health;
    player.weapon_index = DEFAULT_WEAPON_INDEX;
    player.ammo = WEAPONS.iter().map(|w| w.max_ammo).collect();
    player.next_attack_at = 0.0;
    player.attack_until = 0.0;
    player.reload_end_at = 0.0;
    player.hit_until = 0.0;
    player.protected_until = 0.0;
    player.last_input_at = 0.0;
    player.state = PlayerAnimState::Idle;
    player.is_dead = false;
    player.respawn_at = 0.0;
    player.kills = 0;
    player.deaths = 0;
    player.vitality_level = 0;
    player.max_health = ARENA.max_health;
    player.health = ARENA.max_health;
    player.driving = false;
    player.vehicle_id = None;
    player.vehicle_kind = None;
    player.vehicle_seat = None;
    player.vehicle_fuel = 0.0;
    player.input = MoveInput {
        weapon_index: DEFAULT_WEAPON_INDEX,
        ..MoveInput::default()
    };
    player.last_processed_seq = -1;
    let difficulty = player.ai.difficulty;
    player.ai = create_ai_state(difficulty);
}

#[cfg(test)]
mod tests {
    use super::*;

    const STEP: f64 = 1.0 / 60.0;

    fn make_fixture() -> World {
        let mut world = World::new(4);
        world.add_player(AddPlayerOptions {
            id: "attacker".to_string(),
            name: "Attacker".to_string(),
            color: 0xff0000,
            is_ai: false,
            is_host: Some(true),
            connected: Some(true),
            spawn_index: None,
        });
        world.add_player(AddPlayerOptions {
            id: "target".to_string(),
            name: "Target".to_string(),
            color: 0x00ff00,
            is_ai: false,
            is_host: None,
            connected: Some(true),
            spawn_index: None,
        });
        world.start_match();
        world.packs.clear();
        for player in &mut world.players {
            player.protected_until = 0.0;
        }
        world
    }

    #[test]
    fn team_damage_and_score_and_loot() {
        let mut w = make_fixture();
        add_human(&mut w, "ally");
        w.mode = GameMode::Team;
        w.start_match();
        w.server_time = 2000.;
        w.players[1].gold = 27;
        w.players[0].gold = 3;
        for index in [2, 1] {
            w.apply_damage("attacker", "A", index, get_weapon(5), 250., 1., 0.);
        }
        assert!(!w.players[2].is_dead);
        assert_eq!(w.team_scores, [1, 0]);
        assert_eq!(w.players[0].gold, 30);
        assert_eq!(w.players[1].gold, 0);
        w.players[0].input.upgrade = true;
        w.interactions(0);
        assert_eq!(w.players[0].level, 0);
        w.players[0].input.upgrade = false;
        w.interactions(0);
        place_duel(&mut w);
        w.players[0].input.upgrade = true;
        w.interactions(0);
        w.interactions(0);
        assert_eq!((w.players[0].level, w.players[0].gold), (1, 20));
        w.team_scores = [ARENA.score_limit, 3];
        w.step(STEP);
        assert_eq!(w.winner_id.as_deref(), Some("team1"));
    }

    #[test]
    fn plant_interrupt_defuse_and_fuse() {
        for defuse in [true, false] {
            let mut w = make_fixture();
            w.mode = GameMode::Bomb;
            w.start_match();
            for p in &mut w.players {
                p.x = w.bomb.site.x;
                p.y = w.bomb.site.y;
            }
            w.players[0].input.interact = true;
            w.check_teams(2.);
            w.players[0].input.interact = false;
            w.check_teams(STEP);
            assert_eq!(w.bomb.progress, 0.);
            w.players[0].input.interact = true;
            w.check_teams(3.);
            assert!(w.bomb.planted);
            w.players[0].is_dead = true;
            w.step(STEP);
            assert!(w.players[0].is_dead && w.is_playing());
            if defuse {
                w.players[1].input.interact = true;
                w.check_teams(5.);
                assert_eq!(w.winner_id.as_deref(), Some("team2"));
            } else {
                w.server_time = w.bomb.explodes_at;
                w.step(STEP);
                assert_eq!(w.winner_id.as_deref(), Some("team1"));
            }
        }
    }

    #[test]
    fn bots_can_plant_on_both_islands() {
        for season in ["summer", "winter"] {
            let mut w = World::with_seed(2, 99);
            add_bot(&mut w, "bot", AiDifficulty::Normal);
            add_human(&mut w, "defender");
            w.mode = GameMode::Bomb;
            w.season = season.into();
            w.regenerate_map();
            w.start_match();
            for _ in 0..900 {
                w.step(0.05);
                if w.bomb.planted {
                    break;
                }
            }
            assert!(w.bomb.planted, "{season} {:?}", w.players[0]);
        }
    }

    #[test]
    fn bots_can_defuse_on_both_islands() {
        for season in ["summer", "winter"] {
            let mut w = World::with_seed(2, 99);
            add_human(&mut w, "attacker");
            add_bot(&mut w, "bot", AiDifficulty::Normal);
            w.mode = GameMode::Bomb;
            w.season = season.into();
            w.regenerate_map();
            w.start_match();
            w.bomb.planted = true;
            w.bomb.explodes_at = 35000.;
            step_for(&mut w, 36.);
            assert_eq!(
                w.winner_id.as_deref(),
                Some("team2"),
                "{season} {:?}",
                w.players[1]
            );
        }
    }

    #[test]
    fn vehicles_drop_on_exit_and_monsters_reward_once() {
        let mut w = make_fixture();
        w.regenerate_map();
        w.start_match();
        let v = w.vehicles[0].clone();
        w.players[0].x = v.x;
        w.players[0].y = v.y;
        w.players[0].input.interact = true;
        w.step(STEP);
        w.step(STEP);
        assert!(w.players[0].driving);
        assert_eq!(w.vehicles[0].driver_id.as_deref(), Some("attacker"));
        w.players[0].input.interact = false;
        w.step(STEP);
        w.players[0].input.interact = true;
        w.step(STEP);
        assert!(!w.players[0].driving);
        assert!(w.vehicles[0].driver_id.is_none());
        let index = w
            .monsters
            .iter()
            .position(|m| !m.kind.ranged() && m.max_health <= 60.0)
            .expect("melee monster");
        let mkind = w.monsters[index].kind;
        let mx = w.monsters[index].x;
        let my = w.monsters[index].y;
        let monster_count = w.monsters.len();
        w.players[0].x = mx - 20.;
        w.players[0].y = my;
        w.server_time = 2000.;
        w.update_monsters(STEP);
        assert!(w.players[0].health < ARENA.max_health);
        for _ in 0..3 {
            w.perform_melee(0, get_weapon(5));
        }
        let drops = mkind.coin_drops();
        assert_eq!(w.get_snapshot().coins.len(), drops);
        w.collect_coins();
        assert!(w.coins.is_empty());
        assert_eq!(w.players[0].gold as usize, drops * 10);
        assert_eq!(w.get_snapshot().monsters.len(), monster_count - 1);
        assert_eq!(w.players[0].kills, 0);
    }

    #[test]
    fn monsters_spawn_all_eldritch_kinds() {
        let mut w = make_fixture();
        w.regenerate_map();
        w.start_match();
        assert_eq!(w.monsters.len(), 20, "monster count {}", w.monsters.len());
        for kind in [
            MonsterKind::StarSpawn,
            MonsterKind::DeepOne,
            MonsterKind::Shoggoth,
            MonsterKind::Nightgaunt,
            MonsterKind::ElderThing,
        ] {
            assert!(w.monsters.iter().any(|m| m.kind == kind), "{kind:?}");
        }
        assert_eq!(w.trees.len(), 14, "tree count {}", w.trees.len());
    }

    #[test]
    fn vehicle_durability_reaches_zero_in_explosion() {
        let mut w = make_fixture();
        w.regenerate_map();
        w.start_match();
        w.players[0].x = 0.0;
        w.players[0].y = 0.0;
        w.players[0].gold = 100;
        w.players[0].protected_until = 0.0;
        w.monsters.clear();
        assert!(w.buy_shop_item("attacker", "buggy"));
        let vehicle_id = w.players[0].vehicle_id.clone().unwrap();
        let vi = w
            .vehicles
            .iter()
            .position(|vehicle| vehicle.id == vehicle_id)
            .unwrap();
        w.vehicles[vi].health = 5.0;
        w.apply_damage("target", "Target", 0, get_weapon(2), 15.0, 1.0, 0.0);
        assert!(!w.players[0].driving);
        assert!(w.players[0].vehicle_id.is_none());
        assert!(w.vehicles.iter().all(|vehicle| vehicle.id != vehicle_id));
        assert!(w.events.iter().any(|event| matches!(
            event,
            SimEvent::VehicleDestroyed { vehicle_id: id, occupant_ids, .. }
                if id == &vehicle_id && occupant_ids.contains(&"attacker".to_string())
        )));
    }

    #[test]
    fn houses_can_be_searched_once_for_gold() {
        let mut w = make_fixture();
        w.regenerate_map();
        w.start_match();
        let house = w.houses[0].clone();
        w.players[0].x = house.x;
        w.players[0].y = house.y;
        w.players[0].gold = 0;
        w.players[0].input.interact = true;
        w.interactions(0);
        assert!(w.searched_houses.contains(&house.id));
        let gold = w.players[0].gold;
        assert!((10..=18).contains(&gold));
        assert!(w.events.iter().any(|event| matches!(
            event,
            SimEvent::HouseSearched { gold: reward, .. } if *reward == gold
        )));
        w.players[0].input.interact = false;
        w.interactions(0);
        w.players[0].input.interact = true;
        w.interactions(0);
        assert_eq!(w.players[0].gold, gold);
    }

    #[test]
    fn chopping_trees_drops_coins_and_respawns() {
        let mut w = make_fixture();
        w.regenerate_map();
        w.start_match();
        let tree = w.trees[0].clone();
        // The map is seeded from entropy; isolate the tree mechanics from
        // random nearby cover, monsters and other trees in melee range.
        w.obstacles.clear();
        w.monsters.clear();
        w.trees.truncate(1);
        w.players[0].x = tree.x - 40.0;
        w.players[0].y = tree.y;
        w.players[0].aim = 0.0;
        let before = w.coins.len();
        for _ in 0..6 {
            w.perform_melee(0, get_weapon(5));
        }
        assert_eq!(w.coins.len(), before + 2);
        assert!(w.events.iter().any(|event| matches!(
            event,
            SimEvent::TreeChopped { player_id, .. } if player_id == "attacker"
        )));
        assert!(w.trees[0].health <= 0.0);
        w.server_time = w.trees[0].respawn_at + 1.0;
        w.update_trees();
        assert!(w.trees[0].health > 0.0);
    }

    #[test]
    fn grenade_splash_respects_walls() {
        let mut w = make_fixture();
        add_human(&mut w, "behind");
        w.server_time = 2000.;
        place_duel(&mut w);
        w.players[2].x = 280.;
        w.players[2].y = 0.;
        w.obstacles = vec![Obstacle {
            kind: "rock",
            x: 240.,
            y: 0.,
            width: 10.,
            height: 100.,
        }];
        w.spawn_bullet(0, get_weapon(6));
        step_for(&mut w, 0.5);
        assert!(w.players[1].health < ARENA.max_health);
        assert_eq!(w.players[2].health, ARENA.max_health);
        assert!(w.events.iter().any(|e| matches!(
            e,
            SimEvent::Impact {
                weapon_index: 6,
                ..
            }
        )));
    }

    #[test]
    fn takeover_keeps_team_and_wild_death_ends_round() {
        let mut w = World::with_seed(2, 11);
        add_human(&mut w, "a");
        add_bot(&mut w, "b", AiDifficulty::Hard);
        w.mode = GameMode::Bomb;
        w.regenerate_map();
        w.start_match();
        w.replace_ai_with_player("b", "human".into(), "Player".into(), 0)
            .unwrap();
        assert_eq!(w.players[1].team, 2);
        w.players[1].x = w.monsters[0].x;
        w.players[1].y = w.monsters[0].y;
        w.players[1].health = 1.;
        w.server_time = 2000.;
        w.step(STEP);
        assert_eq!(w.winner_id.as_deref(), Some("team1"));
        assert_eq!(w.players[0].kills, 0);
    }
    fn place_duel(world: &mut World) {
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[1].x = 200.0;
        world.players[1].y = 0.0;
    }

    fn step_for(world: &mut World, seconds: f64) {
        let mut elapsed = 0.0;
        while elapsed < seconds {
            world.step(STEP);
            elapsed += STEP;
        }
    }

    fn fire_pistol(world: &mut World) {
        world.set_input(
            "attacker",
            1,
            &MoveInput {
                weapon_index: 2,
                aim: 0.0,
                attack: true,
                ..Default::default()
            },
        );
    }

    #[test]
    fn ignores_stale_input_packets() {
        let mut world = make_fixture();
        assert!(world.set_input(
            "attacker",
            2,
            &MoveInput {
                move_x: 1.0,
                ..Default::default()
            }
        ));
        assert!(!world.set_input(
            "attacker",
            2,
            &MoveInput {
                move_x: -1.0,
                ..Default::default()
            }
        ));
        assert!(!world.set_input(
            "attacker",
            1,
            &MoveInput {
                move_x: -1.0,
                ..Default::default()
            }
        ));
        assert_eq!(world.players[0].input.move_x, 1.0);
        assert_eq!(world.players[0].last_processed_seq, 2);
    }

    #[test]
    fn does_not_fire_without_attack_input() {
        let mut world = make_fixture();
        place_duel(&mut world);
        world.set_input(
            "attacker",
            1,
            &MoveInput {
                weapon_index: 3,
                ..Default::default()
            },
        );
        step_for(&mut world, 1.0);
        assert!(world.bullets.is_empty());
        assert_eq!(world.players[1].health, ARENA.max_health);
        assert_eq!(world.players[0].ammo[3], 30.0);
    }

    #[test]
    fn reset_keeps_the_default_weapon() {
        let mut world = World::new(2);
        world.add_player(AddPlayerOptions {
            id: "p".to_string(),
            name: "P".to_string(),
            color: 0xffffff,
            is_ai: false,
            is_host: Some(true),
            connected: Some(true),
            spawn_index: None,
        });
        world.start_match();
        step_for(&mut world, 0.2);
        assert_eq!(world.players[0].weapon_index, DEFAULT_WEAPON_INDEX);
    }

    #[test]
    fn ai_input_survives_the_human_input_timeout() {
        let mut world = World::new(2);
        world.add_player(AddPlayerOptions {
            id: "human".to_string(),
            name: "Human".to_string(),
            color: 0xffffff,
            is_ai: false,
            is_host: Some(true),
            connected: Some(true),
            spawn_index: None,
        });
        world.add_player(AddPlayerOptions {
            id: "bot".to_string(),
            name: "Bot".to_string(),
            color: 0xff0000,
            is_ai: true,
            is_host: None,
            connected: Some(true),
            spawn_index: None,
        });
        world.start_match();
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[1].x = 200.0;
        world.players[1].y = 0.0;
        step_for(&mut world, 1.0);
        assert!(world.players[1].input.aim.abs() > 0.1);
    }

    fn add_bot(world: &mut World, id: &str, difficulty: AiDifficulty) -> usize {
        let index = world
            .add_player(AddPlayerOptions {
                id: id.to_string(),
                name: id.to_string(),
                color: 0xff0000,
                is_ai: true,
                is_host: None,
                connected: Some(true),
                spawn_index: None,
            })
            .expect("bot added");
        world.players[index].ai.difficulty = difficulty;
        index
    }

    fn add_human(world: &mut World, id: &str) -> usize {
        world
            .add_player(AddPlayerOptions {
                id: id.to_string(),
                name: id.to_string(),
                color: 0xffffff,
                is_ai: false,
                is_host: Some(true),
                connected: Some(true),
                spawn_index: None,
            })
            .expect("human added")
    }

    #[test]
    fn ai_only_fires_within_its_sight_range() {
        let mut world = World::new(2);
        add_human(&mut world, "human");
        let bot = add_bot(&mut world, "bot", AiDifficulty::Easy);
        world.start_match();
        world.packs.clear();
        for player in &mut world.players {
            player.protected_until = 0.0;
            player.x = 0.0;
            player.y = 0.0;
        }

        // Easy bots see 380 units. 500 is inside sniper range but outside
        // perception, so they must not track or fire.
        world.players[0].x = 500.0;
        world.players[bot].input.weapon_index = 4;
        world.server_time = 1_000.0;
        world.update_ai(0.1);
        assert!(!world.players[bot].input.attack);
        assert!(world.players[bot].ai.target_id.is_none());

        // 300 units is inside perception; after the reaction window the bot
        // should take the shot.
        world.players[0].x = 120.0;
        world.server_time = 1_600.0;
        for _ in 0..12 {
            world.update_ai(0.05);
            world.server_time += 50.0;
        }
        assert!(world.players[bot].input.attack);
    }

    #[test]
    fn ai_holds_fire_on_a_protected_target() {
        let mut world = World::new(2);
        add_human(&mut world, "human");
        let bot = add_bot(&mut world, "bot", AiDifficulty::Normal);
        world.start_match();
        world.packs.clear();
        world.players[0].x = 300.0;
        world.players[0].y = 0.0;
        world.players[bot].x = 0.0;
        world.players[bot].y = 0.0;
        world.players[0].protected_until = 5_000.0;
        world.server_time = 1_000.0;
        for _ in 0..40 {
            world.update_ai(0.05);
            world.server_time += 50.0;
        }
        assert!(world.players[bot].ai.target_id.is_some());
        assert!(!world.players[bot].input.attack);
    }

    #[test]
    fn ai_switches_off_an_empty_weapon() {
        let mut world = World::new(2);
        add_human(&mut world, "human");
        let bot = add_bot(&mut world, "bot", AiDifficulty::Normal);
        world.start_match();
        world.packs.clear();
        world.players[0].x = 200.0;
        world.players[0].y = 0.0;
        world.players[bot].x = 0.0;
        world.players[bot].y = 0.0;
        world.players[bot].ammo[2] = 0.0;
        world.players[bot].ammo[4] = 0.0;
        world.players[bot].ammo[6] = 0.0;
        world.server_time = 1_000.0;
        world.update_ai(0.1);
        assert_eq!(world.players[bot].input.weapon_index, 3);
    }

    #[test]
    fn ai_does_not_fire_through_walls() {
        let mut world = World::new(2);
        add_human(&mut world, "human");
        let bot = add_bot(&mut world, "bot", AiDifficulty::Normal);
        world.start_match();
        world.packs.clear();
        world.obstacles = vec![Obstacle {
            kind: "rock",
            x: 150.0,
            y: 0.0,
            width: 40.0,
            height: 300.0,
        }];
        world.nav = NavGrid::build(&world.obstacles);
        world.players[0].x = 300.0;
        world.players[0].y = 0.0;
        world.players[bot].x = 0.0;
        world.players[bot].y = 0.0;
        world.server_time = 1_000.0;
        for _ in 0..30 {
            world.update_ai(0.1);
            world.server_time += 100.0;
        }
        assert!(!world.players[bot].input.attack);
        assert!(world.players[bot].ai.target_id.is_none());
    }

    #[test]
    fn ai_navigates_around_a_wall_to_a_health_pack() {
        let mut world = World::with_seed(2, 11);
        let bot = add_bot(&mut world, "bot", AiDifficulty::Normal);
        world.regenerate_map();
        world.obstacles = vec![Obstacle {
            kind: "rock",
            x: 0.0,
            y: 0.0,
            width: 60.0,
            height: 600.0,
        }];
        world.nav = NavGrid::build(&world.obstacles);
        world.start_match();
        world.packs.clear();
        world.players[bot].x = -300.0;
        world.players[bot].y = 0.0;
        world.players[bot].health = 100.0;
        world.packs.push(SimPack {
            id: "goal".to_string(),
            x: 300.0,
            y: 0.0,
            heal_amount: ARENA.health_pack_heal,
            expires_at: ARENA.match_duration_ms,
        });
        step_for(&mut world, 6.0);
        assert!(
            world.players[bot].x > 50.0,
            "bot did not get around the wall: ({}, {})",
            world.players[bot].x,
            world.players[bot].y
        );
    }

    #[test]
    fn ai_dodges_a_collision_course_bullet() {
        let mut world = World::new(2);
        add_human(&mut world, "human");
        let bot = add_bot(&mut world, "bot", AiDifficulty::Hard);
        world.start_match();
        world.packs.clear();
        world.players[0].x = 800.0;
        world.players[0].y = 0.0;
        world.players[bot].x = 0.0;
        world.players[bot].y = 0.0;
        world.bullets.push(SimBullet {
            id: "threat".to_string(),
            owner_id: "human".to_string(),
            weapon_index: 2,
            x: -200.0,
            y: 0.0,
            vx: 900.0,
            vy: 0.0,
            damage: 15.0,
            radius: 5.0,
            dies_at: 10_000.0,
        });
        let ai = &mut world.players[bot].ai;
        ai.dodge_threat_id = Some("threat".to_string());
        ai.dodge_react_at = 0.0;
        ai.dodge_will = true;
        ai.block_will = false;
        world.server_time = 1_000.0;
        world.update_ai(0.016);
        assert!(
            world.players[bot].input.move_y.abs() > 0.4,
            "bot did not dodge: {:?}",
            world.players[bot].input
        );
    }

    #[test]
    fn seeded_worlds_are_deterministic() {
        fn build(seed: u64) -> World {
            let mut world = World::with_seed(4, seed);
            add_bot(&mut world, "a", AiDifficulty::Easy);
            add_bot(&mut world, "b", AiDifficulty::Normal);
            add_bot(&mut world, "c", AiDifficulty::Hard);
            world.regenerate_map();
            world.start_match();
            step_for(&mut world, 2.0);
            world
        }

        let a = build(99);
        let b = build(99);
        assert_eq!(a.players.len(), b.players.len());
        for (left, right) in a.players.iter().zip(b.players.iter()) {
            assert!((left.x - right.x).abs() < 1e-9);
            assert!((left.y - right.y).abs() < 1e-9);
            assert!((left.aim - right.aim).abs() < 1e-9);
            assert_eq!(left.kills, right.kills);
            assert_eq!(left.weapon_index, right.weapon_index);
        }
        assert_eq!(a.packs.len(), b.packs.len());
        assert_eq!(a.bullets.len(), b.bullets.len());
    }

    #[test]
    #[ignore = "AI tuning benchmark; run with --ignored --nocapture"]
    fn ai_match_benchmark() {
        let difficulties = [
            AiDifficulty::Easy,
            AiDifficulty::Normal,
            AiDifficulty::Hard,
            AiDifficulty::Normal,
            AiDifficulty::Hard,
            AiDifficulty::Easy,
        ];
        let mut total_shots = 0usize;
        let mut total_hits = 0usize;
        let mut total_damage = 0.0;
        let mut total_packs = 0usize;
        let mut total_stuck = 0usize;
        let mut total_seconds = 0.0;

        for seed in 0..4u64 {
            let mut world = World::with_seed(difficulties.len(), 1_000 + seed);
            for (index, difficulty) in difficulties.iter().enumerate() {
                let id = format!("bot{index}");
                let bot = add_bot(&mut world, &id, *difficulty);
                world.players[bot].name = format!("Bot {index}");
            }
            world.regenerate_map();
            world.start_match();
            let mut steps = 0usize;
            let mut last_positions: Vec<(f64, f64)> = world
                .players
                .iter()
                .map(|player| (player.x, player.y))
                .collect();
            let mut shots = 0usize;
            let mut hits = 0usize;
            let mut damage = 0.0;
            let mut packs = 0usize;
            let mut stuck = 0usize;

            while world.status == GameStatus::Playing && steps < 180 * 60 {
                world.step(STEP);
                steps += 1;
                for event in world.drain_events() {
                    match event {
                        SimEvent::Shot { .. } | SimEvent::Melee { .. } => shots += 1,
                        SimEvent::Damage { amount, .. } => {
                            hits += 1;
                            damage += amount;
                        }
                        SimEvent::PackPickup { .. } => packs += 1,
                        _ => {}
                    }
                }
                if steps.is_multiple_of(60) {
                    for (index, player) in world.players.iter().enumerate() {
                        if player.is_dead {
                            last_positions[index] = (player.x, player.y);
                            continue;
                        }
                        let (last_x, last_y) = last_positions[index];
                        if distance(last_x, last_y, player.x, player.y) < 5.0 {
                            stuck += 1;
                        }
                        last_positions[index] = (player.x, player.y);
                    }
                }
            }

            let seconds = steps as f64 * STEP;
            total_shots += shots;
            total_hits += hits;
            total_damage += damage;
            total_packs += packs;
            total_stuck += stuck;
            total_seconds += seconds;
            println!(
                "seed {seed}: {seconds:.1}s shots={shots} hits={hits} damage={damage:.0} packs={packs} stuck-samples={stuck}"
            );
        }

        println!(
            "TOTAL: {:.1}s matches, shots={total_shots}, hits={total_hits}, hit-rate={:.0}%, damage={total_damage:.0}, packs={total_packs}, stuck-samples={total_stuck}",
            total_seconds,
            total_hits as f64 / total_shots.max(1) as f64 * 100.0
        );
        assert!(total_shots > 0, "AI never fired");
    }

    #[test]
    fn input_timeout_keeps_the_selected_weapon() {
        let mut world = make_fixture();
        world.set_input(
            "attacker",
            1,
            &MoveInput {
                weapon_index: 3,
                ..Default::default()
            },
        );
        step_for(&mut world, 0.7);
        assert_eq!(world.players[0].weapon_index, 3);
        assert_eq!(world.players[0].input.weapon_index, 3);
    }

    #[test]
    fn spawn_protection_blocks_damage() {
        let mut world = make_fixture();
        place_duel(&mut world);
        world.players[1].protected_until = world.server_time + ARENA.spawn_protection_ms;
        fire_pistol(&mut world);
        step_for(&mut world, 0.3);
        assert_eq!(world.players[1].health, ARENA.max_health);

        world.players[1].protected_until = 0.0;
        world.set_input(
            "attacker",
            2,
            &MoveInput {
                weapon_index: 2,
                aim: 0.0,
                attack: true,
                ..Default::default()
            },
        );
        world.players[0].next_attack_at = 0.0;
        step_for(&mut world, 0.35);
        assert_eq!(world.players[1].health, ARENA.max_health - 15.0);
    }

    #[test]
    fn projectile_hit_applies_weapon_damage() {
        let mut world = make_fixture();
        place_duel(&mut world);
        fire_pistol(&mut world);
        step_for(&mut world, 0.3);
        assert_eq!(world.players[1].health, ARENA.max_health - 15.0);
        assert!(world.bullets.is_empty());
    }

    #[test]
    fn blocking_halves_projectile_damage() {
        let mut world = make_fixture();
        place_duel(&mut world);
        world.set_input(
            "target",
            1,
            &MoveInput {
                block: true,
                ..Default::default()
            },
        );
        fire_pistol(&mut world);
        step_for(&mut world, 0.3);
        assert_eq!(world.players[1].health, ARENA.max_health - 8.0);
    }

    #[test]
    fn kill_credits_attacker_and_respawns_target() {
        let mut world = make_fixture();
        place_duel(&mut world);
        world.players[1].health = 10.0;
        fire_pistol(&mut world);
        step_for(&mut world, 0.3);

        assert!(world.players[1].is_dead);
        assert_eq!(world.players[0].kills, 1);
        assert_eq!(world.players[1].deaths, 1);
        assert_eq!(world.kill_feed.len(), 1);
        let events = world.drain_events();
        assert!(events.iter().any(|event| matches!(
            event,
            SimEvent::Death { player_id, .. } if player_id == "target"
        )));

        world.set_input(
            "attacker",
            2,
            &MoveInput {
                weapon_index: 2,
                ..Default::default()
            },
        );
        step_for(&mut world, ARENA.respawn_ms / 1000.0 + 0.2);
        let events = world.drain_events();
        assert!(!world.players[1].is_dead);
        assert_eq!(world.players[1].health, ARENA.max_health);
        assert!(events.iter().any(|event| matches!(
            event,
            SimEvent::Respawn { player_id, .. } if player_id == "target"
        )));
    }

    #[test]
    fn score_limit_finishes_match_immediately() {
        let mut world = make_fixture();
        place_duel(&mut world);
        world.players[0].kills = ARENA.score_limit - 1;
        world.players[1].health = 1.0;
        fire_pistol(&mut world);
        step_for(&mut world, 0.3);
        assert_eq!(world.status, GameStatus::Finished);
        assert_eq!(world.winner_id.as_deref(), Some("attacker"));
    }

    #[test]
    fn duration_finishes_match() {
        let mut world = make_fixture();
        world.server_time = ARENA.match_duration_ms - 1.0;
        world.step(0.05);
        assert_eq!(world.status, GameStatus::Finished);
    }

    #[test]
    fn equal_scores_are_a_draw() {
        let mut world = make_fixture();
        world.players[0].kills = 4;
        world.players[0].deaths = 2;
        world.players[1].kills = 4;
        world.players[1].deaths = 2;
        world.server_time = ARENA.match_duration_ms - 1.0;
        world.step(0.05);
        assert_eq!(world.status, GameStatus::Finished);
        assert!(world.winner_id.is_none());
        assert_eq!(world.winner_name.as_deref(), Some("平局"));
    }

    #[test]
    fn health_packs_heal_wounded_players_only() {
        let mut world = make_fixture();
        world.packs.clear();
        world.packs.push(SimPack {
            id: "wounded".to_string(),
            x: world.players[0].x,
            y: world.players[0].y,
            heal_amount: ARENA.health_pack_heal,
            expires_at: ARENA.match_duration_ms,
        });
        world.packs.push(SimPack {
            id: "full".to_string(),
            x: world.players[1].x,
            y: world.players[1].y,
            heal_amount: ARENA.health_pack_heal,
            expires_at: ARENA.match_duration_ms,
        });
        world.players[0].health = 100.0;
        world.step(STEP);
        assert_eq!(world.players[0].health, 100.0 + ARENA.health_pack_heal);
        assert!(world.packs.iter().all(|pack| pack.id != "wounded"));
        assert!(world.packs.iter().any(|pack| pack.id == "full"));
    }

    #[test]
    fn start_match_resets_scores_health_and_ammo() {
        let mut world = make_fixture();
        world.players[0].kills = 5;
        world.players[1].deaths = 3;
        world.players[0].health = 1.0;
        world.players[0].ammo[3] = 0.0;
        world.start_match();
        assert_eq!(world.players[0].kills, 0);
        assert_eq!(world.players[1].deaths, 0);
        assert_eq!(world.players[0].health, ARENA.max_health);
        assert_eq!(world.players[0].ammo[3], 30.0);
    }

    #[test]
    fn obstacles_stop_player_movement() {
        let mut world = make_fixture();
        place_duel(&mut world);
        world.players[1].x = 600.0;
        world.obstacles = vec![Obstacle {
            kind: "rock",
            x: 100.0,
            y: 0.0,
            width: 40.0,
            height: 300.0,
        }];
        world.set_input(
            "attacker",
            1,
            &MoveInput {
                move_x: 1.0,
                ..Default::default()
            },
        );
        step_for(&mut world, 1.0);
        assert!(world.players[0].x <= 55.0 + 0.01);
        assert!(world.players[0].x > 50.0);
    }

    #[test]
    fn obstacles_block_bullets() {
        let mut world = make_fixture();
        place_duel(&mut world);
        world.players[1].x = 300.0;
        world.obstacles = vec![Obstacle {
            kind: "rock",
            x: 150.0,
            y: 0.0,
            width: 40.0,
            height: 200.0,
        }];
        fire_pistol(&mut world);
        step_for(&mut world, 0.5);
        assert_eq!(world.players[1].health, ARENA.max_health);
        assert!(world.bullets.is_empty());
    }

    #[test]
    fn generated_map_avoids_spawn_points() {
        let map = crate::sim::map::generate_map();
        assert!(!map.obstacles.is_empty());
        for pad in crate::sim::config::spawn_points() {
            for obstacle in &map.obstacles {
                let distance = crate::sim::geometry::point_rect_distance(
                    pad.x,
                    pad.y,
                    obstacle.x,
                    obstacle.y,
                    obstacle.width / 2.0,
                    obstacle.height / 2.0,
                );
                assert!(distance >= 135.0, "spawn pad blocked by obstacle");
            }
        }
        for (index, obstacle) in map.obstacles.iter().enumerate() {
            for other in map.obstacles.iter().skip(index + 1) {
                let overlap = (obstacle.x - other.x).abs() < (obstacle.width + other.width) / 2.0
                    && (obstacle.y - other.y).abs() < (obstacle.height + other.height) / 2.0;
                assert!(!overlap, "obstacles overlap");
            }
        }
    }

    #[test]
    fn start_match_keeps_the_generated_map() {
        let mut world = make_fixture();
        world.regenerate_map();
        let count = world.obstacles.len();
        world.start_match();
        assert_eq!(world.obstacles.len(), count);
        assert!(
            world.packs.len() >= ARENA.initial_health_packs.min(ARENA.max_health_packs),
            "packs: {}, obstacles: {}",
            world.packs.len(),
            world.obstacles.len()
        );
        for pack in &world.packs {
            assert!(world.obstacles.iter().all(|obstacle| {
                !crate::sim::geometry::circle_rect_overlap(
                    pack.x,
                    pack.y,
                    ARENA.health_pack_radius,
                    obstacle.x,
                    obstacle.y,
                    obstacle.width / 2.0,
                    obstacle.height / 2.0,
                )
            }));
        }
    }

    #[test]
    fn machine_gun_consumes_one_round_per_shot() {
        let mut world = make_fixture();
        place_duel(&mut world);
        world.set_input(
            "attacker",
            1,
            &MoveInput {
                weapon_index: 3,
                aim: 0.0,
                attack: true,
                ..Default::default()
            },
        );
        step_for(&mut world, 0.2);
        assert_eq!(world.players[0].ammo[3], 29.0);
    }

    #[test]
    fn shop_sells_upgrades_healing_and_vehicles() {
        let mut world = make_fixture();
        world.regenerate_map();
        world.start_match();
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[0].gold = 100;
        assert!(world.buy_shop_item("attacker", "damage"));
        assert_eq!((world.players[0].level, world.players[0].gold), (1, 90));
        assert!(world.buy_shop_item("attacker", "vitality"));
        assert_eq!(world.players[0].vitality_level, 1);
        assert_eq!(world.players[0].max_health, 225.0);
        assert_eq!(world.players[0].health, 225.0);
        world.players[0].health = 100.0;
        assert!(world.buy_shop_item("attacker", "heal"));
        assert_eq!(world.players[0].health, 160.0);
        world.players[0].health = world.players[0].max_health;
        assert!(!world.buy_shop_item("attacker", "heal"));
        assert!(world.buy_shop_item("attacker", "tank"));
        assert!(world.players[0].driving);
        assert_eq!(world.players[0].vehicle_kind, Some(VehicleKind::Tank));
        assert_eq!(world.players[0].vehicle_seat, Some(VehicleSeat::Driver));
        assert!(!world.buy_shop_item("attacker", "heli"));
        world.players[0].x = 500.0;
        world.players[0].gold = 100;
        assert!(!world.buy_shop_item("attacker", "damage"));
    }

    #[test]
    fn buggy_carries_two_players_and_promotes_the_passenger() {
        let mut world = make_fixture();
        world.regenerate_map();
        world.start_match();
        world.players[0].x = -1300.0;
        world.players[0].y = 0.0;
        world.players[1].x = -1290.0;
        world.players[1].y = 0.0;
        world.handle_vehicle_interact(0);
        assert_eq!(world.vehicles[0].driver_id.as_deref(), Some("attacker"));
        world.handle_vehicle_interact(1);
        assert_eq!(world.vehicles[0].passenger_id.as_deref(), Some("target"));
        assert_eq!(world.players[1].vehicle_seat, Some(VehicleSeat::Passenger));
        world.players[0].input = MoveInput {
            move_x: 1.0,
            ..Default::default()
        };
        world.step(STEP);
        assert!(world.players[0].x > -1300.0, "driver should move the buggy");
        assert_eq!(world.players[0].x, world.players[1].x);
        assert_eq!(world.players[0].y, world.players[1].y);
        world.vehicles[0].speed = 180.0;
        world.vehicles[0].turn_rate = 0.4;
        world.handle_vehicle_interact(0);
        assert!(!world.players[0].driving);
        assert_eq!(world.players[1].vehicle_seat, Some(VehicleSeat::Driver));
        assert_eq!(world.vehicles[0].driver_id.as_deref(), Some("target"));
        assert_eq!(world.vehicles[0].speed, 180.0);
        assert_eq!(world.vehicles[0].turn_rate, 0.4);
        world.handle_vehicle_interact(1);
        assert!(!world.players[1].driving);
        assert_eq!(world.vehicles[0].speed, 0.0);
        assert_eq!(world.vehicles[0].turn_rate, 0.0);
    }

    #[test]
    fn tank_fires_its_cannon_without_using_personal_ammo() {
        let mut world = make_fixture();
        world.regenerate_map();
        world.start_match();
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[0].gold = 100;
        assert!(world.buy_shop_item("attacker", "tank"));
        let tank_id = world.players[0].vehicle_id.clone().unwrap();
        let tank_index = world
            .vehicles
            .iter()
            .position(|vehicle| vehicle.id == tank_id)
            .unwrap();
        world.vehicles[tank_index].aim = std::f64::consts::PI;
        world.players[1].x = 180.0;
        world.players[1].y = 0.0;
        world.players[1].protected_until = 0.0;
        let ammo = world.players[0].ammo[2];
        world.players[0].input = MoveInput {
            weapon_index: 2,
            aim: 0.0,
            attack: true,
            ..Default::default()
        };
        world.step(STEP);
        assert!(world
            .bullets
            .iter()
            .any(|bullet| bullet.owner_id == "attacker"
                && bullet.weapon_index == VEHICLE_WEAPON_INDEX
                && bullet.vx > 0.0));
        assert_eq!(world.players[0].ammo[2], ammo);
        step_for(&mut world, 0.4);
        assert!(world.players[1].health < ARENA.max_health);
    }

    #[test]
    fn helicopter_flies_over_walls_and_must_land_to_refuel() {
        let mut world = make_fixture();
        world.regenerate_map();
        world.start_match();
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[0].gold = 100;
        world.monsters.clear();
        world.trees.clear();
        world.obstacles = vec![Obstacle {
            kind: "rock",
            x: 100.0,
            y: 0.0,
            width: 40.0,
            height: 200.0,
        }];
        assert!(world.buy_shop_item("attacker", "heli"));
        world.players[0].input = MoveInput {
            move_x: 1.0,
            ..Default::default()
        };
        step_for(&mut world, 0.6);
        assert!(world.players[0].driving);
        assert!(
            world.players[0].x > 130.0,
            "helicopter should fly over the wall"
        );
        let vehicle_id = world.players[0].vehicle_id.clone().unwrap();
        let vi = world
            .vehicles
            .iter()
            .position(|vehicle| vehicle.id == vehicle_id)
            .unwrap();
        world.vehicles[vi].fuel = 0.01;
        step_for(&mut world, 0.2);
        assert!(!world.players[0].driving);
        assert!(world.events.iter().any(|event| matches!(
            event,
            SimEvent::VehicleOutOfFuel { player_id } if player_id == "attacker"
        )));
        world.players[0].input = MoveInput::default();
        world.handle_vehicle_interact(0);
        assert!(
            !world.players[0].driving,
            "empty helicopter must refuel before reuse"
        );
        step_for(&mut world, 4.1);
        world.handle_vehicle_interact(0);
        assert!(world.players[0].driving);
    }

    #[test]
    fn bomb_plant_and_defuse_emit_events() {
        let mut world = make_fixture();
        world.mode = GameMode::Bomb;
        world.start_match();
        for player in &mut world.players {
            player.x = world.bomb.site.x;
            player.y = world.bomb.site.y;
        }
        world.players[0].input.interact = true;
        world.check_teams(3.0);
        assert!(world.events.iter().any(|event| matches!(
            event,
            SimEvent::BombPlanted { player_id, .. } if player_id == "attacker"
        )));
        world.players[0].is_dead = true;
        world.players[1].input.interact = true;
        world.check_teams(5.0);
        assert!(world.events.iter().any(|event| matches!(
            event,
            SimEvent::BombDefused { player_id, .. } if player_id == "target"
        )));
    }

    #[test]
    fn moving_vehicles_ram_enemies() {
        let mut world = make_fixture();
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[0].gold = 100;
        assert!(world.buy_shop_item("attacker", "buggy"));
        world.players[1].x = 140.0;
        world.players[1].y = 0.0;
        world.players[1].protected_until = 0.0;
        world.players[0].input = MoveInput {
            move_x: 1.0,
            aim: 0.0,
            ..Default::default()
        };
        step_for(&mut world, 0.7);
        assert!(world.players[1].health < ARENA.max_health);
        assert!(
            world.players[1].x > 140.0 + 80.0,
            "ram should launch the target away: x={}",
            world.players[1].x
        );
        assert!(
            world.players[1].y.abs() < 1.0,
            "ram direction should follow the away vector"
        );
        assert!(world.events.iter().any(|event| matches!(
            event,
            SimEvent::Damage {
                target_id,
                attacker_id,
                weapon_index,
                ..
            } if target_id == "target"
                && attacker_id == "attacker"
                && *weapon_index == VEHICLE_RAM_WEAPON_INDEX
        )));
    }

    #[test]
    fn moving_vehicles_ram_and_launch_monsters() {
        let mut world = make_fixture();
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[0].gold = 100;
        world.players[1].x = 1800.0;
        world.players[1].y = 1500.0;
        world.monsters.clear();
        world.monsters.push(Monster {
            id: "wild-test".to_string(),
            kind: MonsterKind::DeepOne,
            ranged: false,
            x: 58.0,
            y: 0.0,
            home: Point { x: 58.0, y: 0.0 },
            health: 500.0,
            max_health: 500.0,
            ..Monster::default()
        });
        assert!(world.buy_shop_item("attacker", "buggy"));
        let vehicle_id = world.players[0].vehicle_id.clone().unwrap();
        let vi = world
            .vehicles
            .iter()
            .position(|vehicle| vehicle.id == vehicle_id)
            .unwrap();
        world.vehicles[vi].aim = 0.0;
        world.vehicles[vi].speed = 200.0;
        world.vehicles[vi].turn_rate = 0.0;
        world.vehicles[vi].ram_ready_at = 0.0;
        world.players[0].input = MoveInput {
            move_x: 1.0,
            ..Default::default()
        };
        step_for(&mut world, 0.25);
        let monster = &world.monsters[0];
        assert!(
            monster.health < 500.0,
            "ram should damage a monster: {}",
            monster.health
        );
        assert!(
            monster.x > 120.0,
            "ram should launch the monster forward: {}",
            monster.x
        );
        assert!(world.events.iter().any(|event| matches!(
            event,
            SimEvent::Damage {
                target_id,
                attacker_id,
                weapon_index,
                ..
            } if target_id == "wild-test"
                && attacker_id == "attacker"
                && *weapon_index == VEHICLE_RAM_WEAPON_INDEX
        )));
    }

    #[test]
    fn ram_launch_distance_grows_with_impact_speed() {
        let launch_distance = |speed: f64| -> f64 {
            let mut world = make_fixture();
            world.players[0].x = 0.0;
            world.players[0].y = 0.0;
            world.players[0].gold = 100;
            world.monsters.clear();
            world.trees.clear();
            assert!(world.buy_shop_item("attacker", "buggy"));
            let vehicle_id = world.players[0].vehicle_id.clone().unwrap();
            let vi = world
                .vehicles
                .iter()
                .position(|vehicle| vehicle.id == vehicle_id)
                .unwrap();
            world.vehicles[vi].aim = 0.0;
            world.vehicles[vi].speed = speed;
            world.vehicles[vi].turn_rate = 0.0;
            world.vehicles[vi].ram_ready_at = 0.0;
            world.players[1].x = 55.0;
            world.players[1].y = 0.0;
            world.players[1].health = 10_000.0;
            world.players[1].max_health = 10_000.0;
            world.players[1].protected_until = 0.0;
            step_for(&mut world, 0.2);
            world.players[1].x - 55.0
        };
        let slow = launch_distance(150.0);
        let fast = launch_distance(VehicleKind::Buggy.max_forward_speed());
        assert!(slow > 60.0, "slow ram should still launch: {slow}");
        assert!(
            fast > slow + 80.0,
            "faster ram must launch farther: slow={slow}, fast={fast}"
        );
    }

    #[test]
    fn moving_vehicle_keeps_pushing_target_ahead() {
        let mut world = make_fixture();
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[0].gold = 100;
        world.monsters.clear();
        world.trees.clear();
        assert!(world.buy_shop_item("attacker", "buggy"));
        let vehicle_id = world.players[0].vehicle_id.clone().unwrap();
        let vi = world
            .vehicles
            .iter()
            .position(|vehicle| vehicle.id == vehicle_id)
            .unwrap();
        world.vehicles[vi].aim = 0.0;
        world.vehicles[vi].speed = 260.0;
        world.vehicles[vi].turn_rate = 0.0;
        world.vehicles[vi].ram_ready_at = 1.0e12;
        world.players[1].x = 45.0;
        world.players[1].y = 0.0;
        world.players[1].health = 10_000.0;
        world.players[1].max_health = 10_000.0;
        world.players[1].protected_until = 0.0;
        world.players[0].input = MoveInput {
            move_x: 1.0,
            ..Default::default()
        };
        step_for(&mut world, 0.4);
        let vehicle_x = world
            .vehicles
            .iter()
            .find(|vehicle| vehicle.id == vehicle_id)
            .unwrap()
            .x;
        let target = &world.players[1];
        assert!(
            target.x > vehicle_x + 50.0,
            "target must stay pinned ahead of bumper: vehicle={vehicle_x}, target={}",
            target.x
        );
        assert!(
            target.x > 150.0,
            "vehicle should carry target forward: {}",
            target.x
        );
        assert_eq!(target.health, 10_000.0);
    }

    #[test]
    fn drivers_can_attack_with_personal_weapons() {
        for kind in ["buggy", "horse", "heli"] {
            let mut world = make_fixture();
            world.players[0].x = 0.0;
            world.players[0].y = 0.0;
            world.players[0].gold = 100;
            assert!(world.buy_shop_item("attacker", kind), "{kind}");
            world.players[1].x = 400.0;
            world.players[1].y = 0.0;
            world.players[1].protected_until = 0.0;
            world.players[0].input = MoveInput {
                weapon_index: 2,
                aim: 0.0,
                attack: true,
                ..Default::default()
            };
            step_for(&mut world, 0.55);
            assert!(
                world.players[1].health < ARENA.max_health,
                "{kind} driver should be able to shoot"
            );
        }
    }
}
