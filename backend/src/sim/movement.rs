use super::config::ARENA;
use super::types::MoveInput;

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

pub fn step_movement(
    x: f64,
    y: f64,
    input: &MoveInput,
    delta_seconds: f64,
    options: MovementOptions,
) -> (f64, f64) {
    let speed =
        options.speed.unwrap_or(ARENA.player_speed) * if options.blocking { 0.5 } else { 1.0 };
    let radius = options.radius.unwrap_or(ARENA.player_radius);
    let (dir_x, dir_y) = normalize_move_input(input.move_x, input.move_y);
    let dt = delta_seconds.clamp(0.0, 0.1);
    clamp_to_arena(x + dir_x * speed * dt, y + dir_y * speed * dt, radius)
}
