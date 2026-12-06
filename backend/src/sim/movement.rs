use super::config::ARENA;
use super::geometry::circle_rect_overlap;
use super::types::{MoveInput, Obstacle};

#[derive(Clone, Copy, Debug, Default)]
pub struct MovementOptions {
    pub speed: Option<f64>,
    pub blocking: bool,
    pub radius: Option<f64>,
}

pub fn normalize_move_input(move_x: f64, move_y: f64) -> (f64, f64) {
    let mut x = if move_x.is_finite() { move_x } else { 0.0 };
    let mut y = if move_y.is_finite() { move_y } else { 0.0 };
    x = x.clamp(-1.0, 1.0);
    y = y.clamp(-1.0, 1.0);

    let length = (x * x + y * y).sqrt();
    if length > 1.0 {
        x /= length;
        y /= length;
    }
    (x, y)
}

pub fn clamp_to_arena(x: f64, y: f64, radius: f64) -> (f64, f64) {
    let half_w = ARENA.width / 2.0 - radius;
    let half_h = ARENA.height / 2.0 - radius;
    (x.clamp(-half_w, half_w), y.clamp(-half_h, half_h))
}

pub fn collides_obstacles(x: f64, y: f64, radius: f64, obstacles: &[Obstacle]) -> bool {
    obstacles.iter().any(|obstacle| {
        circle_rect_overlap(
            x,
            y,
            radius,
            obstacle.x,
            obstacle.y,
            obstacle.width / 2.0,
            obstacle.height / 2.0,
        )
    })
}

/// 位移后分轴回退：撞墙时沿另一轴滑行。
pub fn resolve_obstacles(
    x: f64,
    y: f64,
    dx: f64,
    dy: f64,
    radius: f64,
    obstacles: &[Obstacle],
) -> (f64, f64) {
    let mut next_x = x + dx;
    if collides_obstacles(next_x, y, radius, obstacles) {
        next_x = x;
    }
    let mut next_y = y + dy;
    if collides_obstacles(next_x, next_y, radius, obstacles) {
        next_y = y;
    }
    clamp_to_arena(next_x, next_y, radius)
}

pub fn step_movement(
    x: f64,
    y: f64,
    input: &MoveInput,
    delta_seconds: f64,
    options: MovementOptions,
    obstacles: &[Obstacle],
) -> (f64, f64) {
    let speed =
        options.speed.unwrap_or(ARENA.player_speed) * if options.blocking { 0.5 } else { 1.0 };
    let radius = options.radius.unwrap_or(ARENA.player_radius);
    let (dir_x, dir_y) = normalize_move_input(input.move_x, input.move_y);
    let dt = delta_seconds.clamp(0.0, 0.1);
    resolve_obstacles(
        x,
        y,
        dir_x * speed * dt,
        dir_y * speed * dt,
        radius,
        obstacles,
    )
}
