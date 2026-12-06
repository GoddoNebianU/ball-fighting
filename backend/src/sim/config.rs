pub struct ArenaConfig {
    pub width: f64,
    pub height: f64,
    pub player_radius: f64,
    pub player_speed: f64,
    pub max_health: f64,
    pub max_players: usize,
    pub default_players: usize,
    pub tick_rate: u32,
    pub snapshot_rate: u32,
    pub respawn_ms: f64,
    pub spawn_protection_ms: f64,
    pub input_timeout_ms: f64,
    pub match_duration_ms: f64,
    pub score_limit: u32,
    pub health_pack_heal: f64,
    pub health_pack_spawn_ms: f64,
    pub health_pack_lifetime_ms: f64,
    pub max_health_packs: usize,
    pub initial_health_packs: usize,
    pub health_pack_radius: f64,
    pub bullet_radius: f64,
}

pub const ARENA: ArenaConfig = ArenaConfig {
    width: 1920.0,
    height: 1080.0,
    player_radius: 25.0,
    player_speed: 210.0,
    max_health: 200.0,
    max_players: 10,
    default_players: 6,
    tick_rate: 60,
    snapshot_rate: 30,
    respawn_ms: 3_000.0,
    spawn_protection_ms: 1_500.0,
    input_timeout_ms: 500.0,
    match_duration_ms: 180_000.0,
    score_limit: 15,
    health_pack_heal: 50.0,
    health_pack_spawn_ms: 6_000.0,
    health_pack_lifetime_ms: 15_000.0,
    max_health_packs: 8,
    initial_health_packs: 4,
    health_pack_radius: 20.0,
    bullet_radius: 5.0,
};

#[derive(Clone, Copy, Debug)]
pub struct SpawnPoint {
    pub x: f64,
    pub y: f64,
}

pub fn spawn_points() -> [SpawnPoint; 10] {
    let mut points = [SpawnPoint { x: 0.0, y: 0.0 }; 10];
    for (index, point) in points.iter_mut().enumerate() {
        let angle = -std::f64::consts::FRAC_PI_2
            + (index as f64 * std::f64::consts::TAU) / ARENA.max_players as f64;
        let radius = ARENA.width.min(ARENA.height) * 0.34;
        point.x = angle.cos() * radius;
        point.y = angle.sin() * radius;
    }
    points
}

pub fn get_spawn_point(index: usize) -> SpawnPoint {
    let points = spawn_points();
    let max = points.len();
    points[((index % max) + max) % max]
}
