use super::config::ARENA;
use super::geometry::{circle_rect_overlap, normalize_angle};
use super::types::{MoveInput, Obstacle, VehicleKind};

#[derive(Clone, Copy, Debug, Default)]
pub enum Surface {
    #[default]
    Normal,
    Ice,
    Vines,
}
#[derive(Clone, Copy, Debug, Default)]
pub struct MovementOptions {
    pub speed: Option<f64>,
    pub surface: Surface,
    pub velocity: (f64, f64),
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
    // A stacked impulse must not jump across thin walls in a single tick.
    let steps = (dx.abs().max(dy.abs()) / radius.max(1.)).ceil().max(1.) as usize;
    let (mut px, mut py) = (x, y);
    for _ in 0..steps {
        let nx = px + dx / steps as f64;
        if !collides_obstacles(nx, py, radius, obstacles) {
            px = nx;
        }
        let ny = py + dy / steps as f64;
        if !collides_obstacles(px, ny, radius, obstacles) {
            py = ny;
        }
    }
    clamp_to_arena(px, py, radius)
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
    let speed = if input.weapon_index == 5 {
        speed * 1.15
    } else {
        speed
    };
    let radius = options.radius.unwrap_or(ARENA.player_radius);
    let (dir_x, dir_y) = normalize_move_input(input.move_x, input.move_y);
    let speed = if obstacles.is_empty() {
        speed
    } else {
        speed * super::terrain::stride(x, y, dir_x, dir_y)
    };
    let dt = delta_seconds.clamp(0.0, 0.1);
    let velocity = |prev: f64, dir: f64| match options.surface {
        Surface::Normal => dir * speed,
        Surface::Vines => dir * speed * 0.35,
        Surface::Ice => {
            let keep = (-2.4 * dt).exp();
            prev.clamp(-350., 350.) * keep + dir * speed * (1. - keep)
        }
    };
    resolve_obstacles(
        x,
        y,
        velocity(options.velocity.0, dir_x) * dt,
        velocity(options.velocity.1, dir_y) * dt,
        radius,
        obstacles,
    )
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct VehicleMotionState {
    pub x: f64,
    pub y: f64,
    pub heading: f64,
    pub speed: f64,
    pub turn_rate: f64,
}

fn clamp_axis(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(-1.0, 1.0)
    } else {
        0.0
    }
}

pub fn clear_hull(kind: VehicleKind, x: f64, y: f64, heading: f64, obstacles: &[Obstacle]) -> bool {
    let r = kind.spec().body_radius;
    kind.hull(x, y, heading).into_iter().all(|(px, py)| {
        px.abs() + r <= ARENA.width / 2.
            && py.abs() + r <= ARENA.height / 2.
            && !collides_obstacles(px, py, r, obstacles)
    })
}

// Axis sliding with short substeps also covers impulses and car-to-car separation.
pub fn move_hull(
    kind: VehicleKind,
    (mut x, mut y): (f64, f64),
    heading: f64,
    (dx, dy): (f64, f64),
    obstacles: &[Obstacle],
) -> (f64, f64) {
    let r = kind.spec().body_radius;
    if kind.spec().flying {
        return clamp_to_arena(x + dx, y + dy, r);
    }
    let steps = (dx.abs().max(dy.abs()) / r).ceil().max(1.) as usize;
    for _ in 0..steps {
        let nx = x + dx / steps as f64;
        let ny = y + dy / steps as f64;
        if clear_hull(kind, nx, ny, heading, obstacles) {
            x = nx;
        }
        if clear_hull(kind, x, ny, heading, obstacles) {
            y = ny;
        }
    }
    (x, y)
}

/// Same world-space steering and chassis tests as shared/sim/movement.ts.
#[allow(clippy::too_many_arguments)]
pub fn step_vehicle_motion(
    x: f64,
    y: f64,
    heading: f64,
    speed: f64,
    turn_rate: f64,
    input: &MoveInput,
    delta_seconds: f64,
    kind: VehicleKind,
    speed_limit: f64,
    obstacles: &[Obstacle],
) -> VehicleMotionState {
    let spec = kind.spec();
    let dt = if delta_seconds.is_finite() {
        delta_seconds.clamp(0.0, 0.1)
    } else {
        0.0
    };
    let start_x = if x.is_finite() { x } else { 0.0 };
    let start_y = if y.is_finite() { y } else { 0.0 };
    let mut current_speed = if speed.is_finite() { speed } else { 0.0 };
    let mut current_turn_rate = if turn_rate.is_finite() {
        turn_rate
    } else {
        0.0
    };
    let mut current_heading = normalize_angle(if heading.is_finite() { heading } else { 0.0 });
    // The stick is a desired world movement vector, not raw throttle/steer.
    // Project it onto the chassis forward/right axes; reverse steering is
    // handled by the speed sign below.
    let raw_x = clamp_axis(input.move_x);
    let raw_y = clamp_axis(input.move_y);
    let raw_magnitude = raw_x.hypot(raw_y);
    let stick_magnitude = raw_magnitude.min(1.0);
    let mut throttle = 0.0;
    let mut steer = 0.0;
    if raw_magnitude >= 0.05 {
        let dir_x = raw_x / raw_magnitude;
        let dir_y = raw_y / raw_magnitude;
        let forward_x = current_heading.cos();
        let forward_y = current_heading.sin();
        throttle = (dir_x * forward_x + dir_y * forward_y) * stick_magnitude;
        steer = (-dir_x * forward_y + dir_y * forward_x) * stick_magnitude;
    }

    if input.block {
        throttle = 0.;
    }
    if throttle > 0.0 {
        if current_speed < 0.0 {
            current_speed = (current_speed + spec.brake_decel * throttle * dt).min(0.0);
        } else {
            current_speed =
                (current_speed + spec.forward_accel * throttle * dt).min(spec.max_forward_speed);
        }
    } else if throttle < 0.0 {
        if current_speed > 0.0 {
            current_speed = (current_speed + spec.brake_decel * throttle * dt).max(0.0);
        } else {
            current_speed =
                (current_speed + spec.reverse_accel * throttle * dt).max(-spec.max_reverse_speed);
        }
    } else {
        let decel = if input.block {
            spec.brake_decel * 1.4
        } else {
            spec.coast_decel
        } * dt;
        if current_speed > 0.0 {
            current_speed = (current_speed - decel).max(0.0);
        } else if current_speed < 0.0 {
            current_speed = (current_speed + decel).min(0.0);
        }
    }
    current_speed = current_speed.clamp(-spec.max_reverse_speed, spec.max_forward_speed);

    current_speed = current_speed.clamp(-speed_limit, speed_limit);
    let speed_ratio = if spec.min_turn_speed > 0.0 {
        (current_speed.abs() / spec.min_turn_speed).min(1.0)
    } else {
        1.0
    };
    let steer_factor = if input.block {
        1.
    } else {
        spec.min_steer_factor + (1.0 - spec.min_steer_factor) * speed_ratio
    };
    let direction_sign = if current_speed < 0.0 { -1.0 } else { 1.0 };
    let target_turn_rate = steer * spec.max_turn_rate * steer_factor * direction_sign;
    let turn_step = spec.turn_accel * dt;
    if current_turn_rate < target_turn_rate {
        current_turn_rate = (current_turn_rate + turn_step).min(target_turn_rate);
    } else {
        current_turn_rate = (current_turn_rate - turn_step).max(target_turn_rate);
    }
    current_turn_rate = current_turn_rate.clamp(-spec.max_turn_rate, spec.max_turn_rate);
    let turned = normalize_angle(current_heading + current_turn_rate * dt);
    if spec.flying || clear_hull(kind, start_x, start_y, turned, obstacles) {
        current_heading = turned;
    } else {
        current_turn_rate = 0.;
    }
    let dx = current_heading.cos() * current_speed * dt;
    let dy = current_heading.sin() * current_speed * dt;
    let (resolved_x, resolved_y) = move_hull(
        kind,
        (start_x, start_y),
        current_heading,
        (dx, dy),
        obstacles,
    );
    let intended = (dx * dx + dy * dy).sqrt();
    let actual = {
        let ax = resolved_x - start_x;
        let ay = resolved_y - start_y;
        (ax * ax + ay * ay).sqrt()
    };
    if intended > 1e-9 && actual < intended {
        current_speed *= actual / intended;
    }

    VehicleMotionState {
        x: resolved_x,
        y: resolved_y,
        heading: current_heading,
        speed: current_speed,
        turn_rate: current_turn_rate,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drive_input(move_x: f64, move_y: f64) -> MoveInput {
        MoveInput {
            move_x,
            move_y,
            ..MoveInput::default()
        }
    }

    fn tangent_right(state: &VehicleMotionState) -> MoveInput {
        let angle = state.heading + std::f64::consts::FRAC_PI_2;
        drive_input(angle.cos(), angle.sin())
    }

    #[test]
    fn vehicle_accelerates_along_heading() {
        let mut state = VehicleMotionState::default();
        for _ in 0..60 {
            state = step_vehicle_motion(
                state.x,
                state.y,
                state.heading,
                state.speed,
                state.turn_rate,
                &drive_input(1.0, 0.0),
                1.0 / 60.0,
                VehicleKind::Buggy,
                f64::INFINITY,
                &[],
            );
        }
        assert!(
            state.speed > 300.0 && state.speed <= VehicleKind::Buggy.spec().max_forward_speed,
            "speed {}",
            state.speed
        );
        assert!(state.x > 100.0);
        assert!(state.y.abs() < 1e-9);
    }

    #[test]
    fn vehicle_does_not_strafe_sideways() {
        let mut state = VehicleMotionState {
            heading: std::f64::consts::FRAC_PI_2,
            ..VehicleMotionState::default()
        };
        for _ in 0..30 {
            state = step_vehicle_motion(
                state.x,
                state.y,
                state.heading,
                state.speed,
                state.turn_rate,
                &drive_input(0.0, 1.0),
                1.0 / 60.0,
                VehicleKind::Horse,
                f64::INFINITY,
                &[],
            );
        }
        assert!(state.y > 30.0);
        assert!(state.x < 10.0, "steering must not strafe: x={}", state.x);
    }

    #[test]
    fn joystick_direction_decomposes_into_throttle_and_steering() {
        let state = step_vehicle_motion(
            0.0,
            0.0,
            0.0,
            0.0,
            0.0,
            &drive_input(1.0, -1.0),
            0.1,
            VehicleKind::Horse,
            f64::INFINITY,
            &[],
        );
        assert!(state.speed > 0.0);
        assert!(state.heading < 0.0);
        assert!(state.x > 0.0);
    }

    #[test]
    fn vehicle_yaw_uses_angular_acceleration() {
        let first = step_vehicle_motion(
            0.0,
            0.0,
            0.0,
            0.0,
            0.0,
            &drive_input(0.0, 1.0),
            1.0 / 60.0,
            VehicleKind::Heli,
            f64::INFINITY,
            &[],
        );
        assert!(
            first.turn_rate > 0.0 && first.turn_rate < VehicleKind::Heli.spec().max_turn_rate,
            "first-frame turn rate {}",
            first.turn_rate
        );
        let mut state = first;
        for _ in 0..120 {
            state = step_vehicle_motion(
                state.x,
                state.y,
                state.heading,
                state.speed,
                state.turn_rate,
                &tangent_right(&state),
                1.0 / 60.0,
                VehicleKind::Heli,
                f64::INFINITY,
                &[],
            );
        }
        assert!(
            (state.turn_rate - VehicleKind::Heli.spec().max_turn_rate).abs() < 1e-6,
            "turn rate should converge: {}",
            state.turn_rate
        );
        assert!(
            state.heading.abs() > 1.0,
            "heli should yaw in place: {}",
            state.heading
        );
        assert!(state.x.abs() < 1e-9 && state.y.abs() < 1e-9);
    }

    #[test]
    fn reverse_steering_is_inverted() {
        let state = step_vehicle_motion(
            0.0,
            0.0,
            0.0,
            -150.0,
            0.0,
            &drive_input(0.0, 1.0),
            0.1,
            VehicleKind::Buggy,
            f64::INFINITY,
            &[],
        );
        assert!(state.turn_rate < 0.0, "reverse steer: {}", state.turn_rate);
    }

    #[test]
    fn collision_slows_vehicle_and_heli_flies_over_obstacles() {
        let wall = Obstacle {
            kind: "wall",
            x: 100.0,
            y: 0.0,
            width: 40.0,
            height: 300.0,
        };
        let mut state = VehicleMotionState {
            speed: 300.0,
            ..VehicleMotionState::default()
        };
        for _ in 0..20 {
            state = step_vehicle_motion(
                state.x,
                state.y,
                state.heading,
                state.speed,
                state.turn_rate,
                &drive_input(1.0, 0.0),
                1.0 / 60.0,
                VehicleKind::Buggy,
                f64::INFINITY,
                std::slice::from_ref(&wall),
            );
        }
        assert!(state.x <= 100.0 - 20.0 - VehicleKind::Buggy.spec().body_radius + 1e-6);
        assert!(
            state.speed < 50.0,
            "wall should slow buggy: {}",
            state.speed
        );

        let heli = step_vehicle_motion(
            0.0,
            0.0,
            0.0,
            300.0,
            0.0,
            &drive_input(1.0, 0.0),
            0.1,
            VehicleKind::Heli,
            f64::INFINITY,
            &[wall],
        );
        assert!(heli.x > 30.0, "heli should fly over wall: {}", heli.x);
    }
}
