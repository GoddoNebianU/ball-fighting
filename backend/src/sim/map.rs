/**
 * 每局随机地图：轴对齐矩形障碍物。
 *
 * 生成规则固定为“避开出生点、中心徽记和彼此”，这样客户端不需要地图种子，
 * 直接使用服务器广播的矩形列表即可。
 */
use super::config::{spawn_points, ARENA};
use super::geometry::{circle_rect_overlap, point_rect_distance};
use super::types::{GameMap, Obstacle};
use crate::rng::Rng;

const OBSTACLE_COUNT: usize = 16;
const ARENA_MARGIN: f64 = 70.0;
const OBSTACLE_GAP: f64 = 46.0;
const SPAWN_CLEARANCE: f64 = 135.0;
const CENTER_CLEARANCE: f64 = 230.0;
const MAX_ATTEMPTS: usize = 80;

fn rect_circle_clear(obstacle: &Obstacle, x: f64, y: f64, radius: f64) -> bool {
    point_rect_distance(
        x,
        y,
        obstacle.x,
        obstacle.y,
        obstacle.width / 2.0,
        obstacle.height / 2.0,
    ) >= radius
}

fn rects_overlap(a: &Obstacle, b: &Obstacle, gap: f64) -> bool {
    (a.x - b.x).abs() < (a.width + b.width) / 2.0 + gap
        && (a.y - b.y).abs() < (a.height + b.height) / 2.0 + gap
}

#[cfg(test)]
pub fn generate_map() -> GameMap {
    let mut rng = Rng::from_entropy();
    generate_map_with(&mut rng)
}

pub fn generate_map_with(rng: &mut Rng) -> GameMap {
    let mut obstacles: Vec<Obstacle> = Vec::with_capacity(OBSTACLE_COUNT);
    let pads = spawn_points();
    let half_w = ARENA.width / 2.0;
    let half_h = ARENA.height / 2.0;

    for _ in 0..OBSTACLE_COUNT {
        for _ in 0..MAX_ATTEMPTS {
            let wide = rng.random() < 0.5;
            let width = if wide {
                170.0 + rng.random() * 150.0
            } else {
                90.0 + rng.random() * 90.0
            };
            let height = if wide {
                80.0 + rng.random() * 110.0
            } else {
                140.0 + rng.random() * 110.0
            };
            let max_x = half_w - ARENA_MARGIN - width / 2.0;
            let max_y = half_h - ARENA_MARGIN - height / 2.0;
            let x = (rng.random() * 2.0 - 1.0) * max_x;
            let y = (rng.random() * 2.0 - 1.0) * max_y;
            let candidate = Obstacle {
                x,
                y,
                width,
                height,
            };

            if point_rect_distance(
                0.0,
                0.0,
                candidate.x,
                candidate.y,
                candidate.width / 2.0,
                candidate.height / 2.0,
            ) < CENTER_CLEARANCE
            {
                continue;
            }
            if pads
                .iter()
                .any(|pad| !rect_circle_clear(&candidate, pad.x, pad.y, SPAWN_CLEARANCE))
            {
                continue;
            }
            if obstacles
                .iter()
                .any(|other| rects_overlap(&candidate, other, OBSTACLE_GAP))
            {
                continue;
            }

            obstacles.push(candidate);
            break;
        }
    }

    GameMap {
        width: ARENA.width,
        height: ARENA.height,
        obstacles,
    }
}

/// 血包随机落点：不在墙里、不压住玩家、不与其他血包重叠。
pub fn random_pack_position(
    obstacles: &[Obstacle],
    players: &[(f64, f64)],
    packs: &[(f64, f64)],
    rng: &mut Rng,
) -> Option<(f64, f64)> {
    let margin = 90.0;
    for _ in 0..48 {
        let x = (rng.random() * 2.0 - 1.0) * (ARENA.width / 2.0 - margin);
        let y = (rng.random() * 2.0 - 1.0) * (ARENA.height / 2.0 - margin);
        if obstacles.iter().any(|obstacle| {
            circle_rect_overlap(
                x,
                y,
                ARENA.health_pack_radius + 14.0,
                obstacle.x,
                obstacle.y,
                obstacle.width / 2.0,
                obstacle.height / 2.0,
            )
        }) {
            continue;
        }
        if players
            .iter()
            .any(|(px, py)| super::geometry::distance(x, y, *px, *py) < 90.0)
        {
            continue;
        }
        if packs
            .iter()
            .any(|(px, py)| super::geometry::distance(x, y, *px, *py) < 80.0)
        {
            continue;
        }
        return Some((x, y));
    }
    None
}
