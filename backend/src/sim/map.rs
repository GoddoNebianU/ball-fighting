//! Fixed island layouts. Coordinates are obstacle centres. The solid seaward
//! corners use the same rectangles as prediction, navigation and ray tests.
use super::config::ARENA;
use super::geometry::circle_rect_overlap;
use super::types::{GameMap, House, Obstacle};
mod glacier;
mod orchard;

pub(super) struct Layout {
    coast: [i32; 5],
    peaks: &'static [(i32, i32, i32, i32)],
    houses: &'static [(i32, i32)],
    pines: &'static [(i32, i32)],
    rocks: &'static [(i32, i32)],
    pub monsters: [(i32, i32); 20],
    pub trees: [(i32, i32); 14],
    packs: [(i32, i32); 8],
}

pub(super) fn layout(season: &str) -> &'static Layout {
    if season == "winter" {
        &glacier::MAP
    } else {
        &orchard::MAP
    }
}

const WALL_THICKNESS: f64 = 16.0;
const DOOR_HALF_WIDTH: f64 = 54.0;

#[derive(Clone, Copy)]
enum DoorSide {
    North,
    South,
    West,
    East,
}

fn house_door_clear(
    rect: (f64, f64, f64, f64),
    side: DoorSide,
    obstacles: &[Obstacle],
    house_rects: &[(f64, f64, f64, f64)],
    self_index: usize,
) -> bool {
    let (x, y, w, h) = rect;
    let (dx, dy) = match side {
        DoorSide::North => (0.0, -1.0),
        DoorSide::South => (0.0, 1.0),
        DoorSide::West => (-1.0, 0.0),
        DoorSide::East => (1.0, 0.0),
    };
    let half_extent = if matches!(side, DoorSide::North | DoorSide::South) {
        h / 2.0
    } else {
        w / 2.0
    };
    let probe_radius = 45.0;
    for offset in [42.0, half_extent + 55.0] {
        let px = x + dx * offset;
        let py = y + dy * offset;
        if px.abs() > ARENA.width / 2.0 - probe_radius
            || py.abs() > ARENA.height / 2.0 - probe_radius
        {
            return false;
        }
        if obstacles.iter().any(|o| {
            circle_rect_overlap(
                px,
                py,
                probe_radius,
                o.x,
                o.y,
                o.width / 2.0,
                o.height / 2.0,
            )
        }) {
            return false;
        }
        if house_rects
            .iter()
            .enumerate()
            .any(|(index, &(hx, hy, hw, hh))| {
                index != self_index
                    && circle_rect_overlap(px, py, probe_radius, hx, hy, hw / 2.0, hh / 2.0)
            })
        {
            return false;
        }
    }
    true
}

fn add_house_walls(obstacles: &mut Vec<Obstacle>, x: f64, y: f64, w: f64, h: f64, door: DoorSide) {
    let left = x - w / 2.0;
    let right = x + w / 2.0;
    let top = y - h / 2.0;
    let bottom = y + h / 2.0;
    let t = WALL_THICKNESS;
    let mut wall = |x1: f64, y1: f64, x2: f64, y2: f64| {
        if x2 - x1 > 0.5 && y2 - y1 > 0.5 {
            obstacles.push(Obstacle {
                kind: "wall",
                x: (x1 + x2) / 2.0,
                y: (y1 + y2) / 2.0,
                width: x2 - x1,
                height: y2 - y1,
            });
        }
    };
    let door_x = DOOR_HALF_WIDTH.min(w / 2.0 - t - 10.0).max(24.0);
    let door_y = DOOR_HALF_WIDTH.min(h / 2.0 - t).max(24.0);
    match door {
        DoorSide::North => {
            wall(left, top, x - door_x, top + t);
            wall(x + door_x, top, right, top + t);
        }
        _ => wall(left, top, right, top + t),
    }
    match door {
        DoorSide::South => {
            wall(left, bottom - t, x - door_x, bottom);
            wall(x + door_x, bottom - t, right, bottom);
        }
        _ => wall(left, bottom - t, right, bottom),
    }
    match door {
        DoorSide::West => {
            wall(left, top + t, left + t, y - door_y);
            wall(left, y + door_y, left + t, bottom - t);
        }
        _ => wall(left, top + t, left + t, bottom - t),
    }
    match door {
        DoorSide::East => {
            wall(right - t, top + t, right, y - door_y);
            wall(right - t, y + door_y, right, bottom - t);
        }
        _ => wall(right - t, top + t, right, bottom - t),
    }
}

#[cfg(test)]
pub fn generate_map() -> GameMap {
    island("summer")
}

pub fn island(season: &str) -> GameMap {
    let plan = layout(season);
    let winter = season == "winter";
    let mut obstacles = Vec::new();
    let mut house_specs: Vec<(f64, f64, f64, f64)> = Vec::new();
    let mut place = |kind, x: i32, y: i32, w: i32, h: i32| {
        obstacles.push(Obstacle {
            kind,
            x: x.into(),
            y: y.into(),
            width: w.into(),
            height: h.into(),
        });
    };
    // A stepped coastline cuts off each corner. Keep the east and west
    // approach lanes clear for team spawns and vehicle access.
    for a in [-1, 1] {
        for b in [-1, 1] {
            for (i, len) in plan.coast.into_iter().enumerate() {
                place(
                    "sea",
                    a * (1920 - len / 2),
                    b * (1150 - 100 * i as i32),
                    len,
                    100,
                );
            }
        }
    }
    for &(x, y, w, h) in plan.peaks {
        place("peak", x, y, w, h);
    }
    let (w, h, p, rw, rh) = if winter {
        (178., 130., 62, 105, 75)
    } else {
        (182., 136., 66, 106, 80)
    };
    for &(x, y) in plan.houses {
        house_specs.push((x.into(), y.into(), w, h));
    }
    // Glacier's two passes are rotationally symmetric.
    for &sign in if winter { &[-1, 1][..] } else { &[1][..] } {
        for &(x, y) in plan.pines {
            place("pine", sign * x, sign * y, p, p);
        }
        for &(x, y) in plan.rocks {
            place("rock", sign * x, sign * y, rw, rh);
        }
    }
    drop(place);
    let mut houses = Vec::new();
    let house_rects = house_specs.clone();
    for (index, (x, y, w, h)) in house_specs.into_iter().enumerate() {
        let preferred = if x.abs() > y.abs() {
            if x < 0.0 {
                DoorSide::East
            } else {
                DoorSide::West
            }
        } else if y < 0.0 {
            DoorSide::South
        } else {
            DoorSide::North
        };
        let alternatives = match preferred {
            DoorSide::North => [
                DoorSide::North,
                DoorSide::South,
                DoorSide::West,
                DoorSide::East,
            ],
            DoorSide::South => [
                DoorSide::South,
                DoorSide::North,
                DoorSide::East,
                DoorSide::West,
            ],
            DoorSide::West => [
                DoorSide::West,
                DoorSide::East,
                DoorSide::North,
                DoorSide::South,
            ],
            DoorSide::East => [
                DoorSide::East,
                DoorSide::West,
                DoorSide::South,
                DoorSide::North,
            ],
        };
        let door = alternatives
            .into_iter()
            .find(|&side| house_door_clear((x, y, w, h), side, &obstacles, &house_rects, index))
            .unwrap_or(preferred);
        add_house_walls(&mut obstacles, x, y, w, h, door);
        houses.push(House {
            id: format!("house-{index}"),
            x,
            y,
            width: w,
            height: h,
        });
    }
    GameMap {
        season: if winter { "winter" } else { "summer" }.into(),
        width: ARENA.width,
        height: ARENA.height,
        obstacles,
        houses,
    }
}

/// Rotate through authored supply stations, skipping occupied ones.
pub fn pack_position(
    season: &str,
    serial: u64,
    obstacles: &[Obstacle],
    players: &[(f64, f64)],
    packs: &[(f64, f64)],
) -> Option<(f64, f64)> {
    let stations = &layout(season).packs;
    for offset in 0..stations.len() {
        let (x, y) = stations[(serial as usize + offset) % stations.len()];
        let (x, y) = (x as f64, y as f64);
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::{config::spawn_points, geometry::point_rect_distance, nav::NavGrid};

    #[test]
    fn supply_rotation_skips_players_and_existing_packs() {
        for season in ["summer", "winter"] {
            let map = island(season);
            let stations = layout(season).packs.map(|(x, y)| (x as f64, y as f64));
            assert_eq!(
                pack_position(season, 8, &map.obstacles, &stations[..1], &stations[1..2]),
                Some(stations[2])
            );
            assert_eq!(
                pack_position(season, 0, &map.obstacles, &stations, &[]),
                None
            );
        }
    }

    #[test]
    fn islands_are_navigable() {
        for season in ["summer", "winter"] {
            let map = island(season);
            let nav = NavGrid::build(&map.obstacles);
            let mut markers = vec![
                (0., 0., 110.),
                (-400., -840., 110.),
                (0., 980., 45.),
                (0., -980., 45.),
            ];
            let shortcuts = if season == "winter" {
                [(890., 245.), (1045., -950.)]
            } else {
                [(835., -300.), (835., -200.)]
            };
            for side in [-1., 1.] {
                for (x, y) in shortcuts {
                    markers.push((side * x, side * y, 45.));
                }
                markers.push((side * 1300., 0., 75.));
                markers.push((side * 260., 0., 45.));
                for y in [-600., 600.] {
                    markers.push((side * 900., y, 45.));
                }
                for i in -2..=2 {
                    markers.push((side * 1580., i as f64 * 240., 50.));
                }
            }
            let plan = layout(season);
            let mut placed = Vec::new();
            for (points, radius) in [
                (&plan.monsters[..], 52.),
                (&plan.trees[..], 30.),
                (&plan.packs[..], 34.),
            ] {
                for &(x, y) in points {
                    let (x, y) = (x as f64, y as f64);
                    for &(px, py, r) in &placed {
                        assert!(super::super::geometry::distance(x, y, px, py) > r + radius);
                    }
                    placed.push((x, y, radius));
                    markers.push((x, y, radius));
                }
            }
            for &(x, y) in &plan.monsters {
                for p in spawn_points() {
                    assert!(super::super::geometry::distance(x.into(), y.into(), p.x, p.y) > 550.);
                }
            }
            for p in spawn_points() {
                markers.push((p.x, p.y, 135.));
            }
            for (x, y) in [
                (-1300., 0.),
                (1300., 0.),
                (-1300., -400.),
                (1300., -400.),
                (-1300., 400.),
                (1300., 400.),
            ] {
                markers.push((x, y, 60.));
            }
            for house in &map.houses {
                let path = nav.path((house.x, house.y), (0., 0.), &map.obstacles);
                assert!(
                    !path.is_empty(),
                    "{season} house {} is unreachable",
                    house.id
                );
                for o in &map.obstacles {
                    assert!(
                        point_rect_distance(
                            house.x,
                            house.y,
                            o.x,
                            o.y,
                            o.width / 2.,
                            o.height / 2.
                        ) >= 40.,
                        "{season} house {} interior blocked by {o:?}",
                        house.id
                    );
                }
            }
            for (x, y, r) in markers {
                for o in &map.obstacles {
                    assert!(
                        point_rect_distance(x, y, o.x, o.y, o.width / 2., o.height / 2.) >= r,
                        "{season} ({x},{y}) near {o:?}"
                    );
                }
                assert!(!nav.path((x, y), (0., 0.), &map.obstacles).is_empty());
            }
            for (i, a) in map.obstacles.iter().enumerate() {
                for b in map.obstacles.iter().skip(i + 1) {
                    assert!(
                        (a.x - b.x).abs() >= (a.width + b.width) / 2.
                            || (a.y - b.y).abs() >= (a.height + b.height) / 2.,
                        "{season} {a:?} overlaps {b:?}"
                    );
                }
            }
        }
    }
}
