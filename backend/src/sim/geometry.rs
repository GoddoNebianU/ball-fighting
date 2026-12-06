pub fn distance_sq(ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
    let dx = ax - bx;
    let dy = ay - by;
    dx * dx + dy * dy
}

pub fn distance(ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
    distance_sq(ax, ay, bx, by).sqrt()
}

pub fn normalize_angle(angle: f64) -> f64 {
    let mut a = angle;
    while a > std::f64::consts::PI {
        a -= std::f64::consts::TAU;
    }
    while a < -std::f64::consts::PI {
        a += std::f64::consts::TAU;
    }
    a
}

pub fn angle_difference(a: f64, b: f64) -> f64 {
    normalize_angle(a - b).abs()
}

pub fn segment_circle_hit(
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
    cx: f64,
    cy: f64,
    radius: f64,
) -> bool {
    let dx = x2 - x1;
    let dy = y2 - y1;
    let length_sq = dx * dx + dy * dy;

    let mut t = 0.0;
    if length_sq > 0.0 {
        t = ((cx - x1) * dx + (cy - y1) * dy) / length_sq;
        t = t.clamp(0.0, 1.0);
    }

    let px = x1 + t * dx;
    let py = y1 + t * dy;
    distance_sq(px, py, cx, cy) <= radius * radius
}
