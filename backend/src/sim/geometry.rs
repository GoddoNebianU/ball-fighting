use super::types::Obstacle;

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

/// 点到轴对齐矩形的最近距离（点在矩形内为 0）。
pub fn point_rect_distance(x: f64, y: f64, ox: f64, oy: f64, half_w: f64, half_h: f64) -> f64 {
    let dx = ((x - ox).abs() - half_w).max(0.0);
    let dy = ((y - oy).abs() - half_h).max(0.0);
    (dx * dx + dy * dy).sqrt()
}

pub fn circle_rect_overlap(
    x: f64,
    y: f64,
    radius: f64,
    ox: f64,
    oy: f64,
    half_w: f64,
    half_h: f64,
) -> bool {
    point_rect_distance(x, y, ox, oy, half_w, half_h) < radius
}

/// 线段与轴对齐矩形（可外扩 padding）的最近命中参数 t。
pub fn segment_rect_t(
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
    obstacle: &Obstacle,
    padding: f64,
) -> Option<f64> {
    let ox = obstacle.x;
    let oy = obstacle.y;
    let half_w = obstacle.width / 2.0;
    let half_h = obstacle.height / 2.0;
    let dx = x2 - x1;
    let dy = y2 - y1;
    let mut t_min: f64 = 0.0;
    let mut t_max: f64 = 1.0;

    let mut clip = |origin: f64, dir: f64, min: f64, max: f64| -> bool {
        if dir.abs() < 1e-9 {
            return origin >= min && origin <= max;
        }
        let mut near = (min - origin) / dir;
        let mut far = (max - origin) / dir;
        if near > far {
            std::mem::swap(&mut near, &mut far);
        }
        t_min = t_min.max(near);
        t_max = t_max.min(far);
        t_min <= t_max
    };

    let hw = half_w + padding;
    let hh = half_h + padding;
    if !clip(x1, dx, ox - hw, ox + hw) || !clip(y1, dy, oy - hh, oy + hh) {
        return None;
    }
    Some(t_min)
}
