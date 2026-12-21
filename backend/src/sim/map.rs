//! Fixed island layouts. Coordinates are obstacle centres. The solid seaward
//! corners use the same rectangles as prediction, navigation and ray tests.
use super::config::ARENA;
use super::geometry::circle_rect_overlap;
use super::types::{GameMap, House, Obstacle};
mod strait;
const WALL_THICKNESS: f64 = 16.;
const DOOR_HALF_WIDTH: f64 = 54.;
pub const MAP_ID: &str = "strait";
/// Road footprints as [center x, center y, width, depth], shared with both views.
pub fn roads() -> Vec<[f64; 4]> {
    let mut lanes = vec![];
    lanes.push([0., 0., 10800., 178.]);
    for sign in [-1., 1.] {
        lanes.push([0., sign * 2080., 3360., 178.]);
        lanes.push([sign * 1580., 0., 178., 5080.]);
        lanes.push([sign * 3870., sign * 415., 178., 4130.]);
        for y in [820., -820.] {
            lanes.push([sign * 4490., y, 1460., 178.]);
        }
        for y in [1320., -1440.] {
            lanes.push([sign * 2010., sign * y, 1040., 178.]);
        }
    }
    lanes
}
pub(super) struct Layout {
    houses: &'static [(i32, i32)],
    pines: &'static [(i32, i32)],
    rocks: &'static [(i32, i32)],
    pub monsters: [(i32, i32); 7],
    pub trees: [(i32, i32); 14],
    packs: [(i32, i32); 8],
}

pub(super) fn layout() -> &'static Layout {
    &strait::MAP
}

pub fn trench(x: f64, y: f64) -> bool {
    (x.abs() - 525.).abs() < 65. && (y.abs() - 1180.).abs() < 210.
}
pub fn roof_height(h: &House) -> f64 {
    h.roof_height
}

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
    let mut segment = |x1: f64, y1: f64, x2: f64, y2: f64| {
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
    let mut wall = |x1: f64, y1: f64, x2: f64, y2: f64| {
        if x1 < x && x2 > x {
            segment(x1, y1, x, y2);
            segment(x, y1, x2, y2);
        } else if y1 < y && y2 > y {
            segment(x1, y1, x2, y);
            segment(x1, y, x2, y2);
        } else {
            segment(x1, y1, x2, y2);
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
    island()
}

pub fn island() -> GameMap {
    let plan = layout();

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

    // Gaps in the channel are the only ground crossings.
    for sign in [-1, 1] {
        place("sea", 0, sign * 1040, 560, 1720);
        place("sea", 0, sign * 3050, 560, 1580);
        for side in [-1, 1] {
            for (i, len) in [1700, 1150, 690, 350].into_iter().enumerate() {
                place(
                    "sea",
                    sign * (6000 - len / 2),
                    side * (3690 - i as i32 * 300),
                    len,
                    300,
                );
            }
            for x in [445, 605] {
                place("sandbag", sign * x, side * 1180, 30, 420);
            }
        }
        place("volcano", sign * 3000, sign * 970, 860, 860);
        for (dy, w) in [(-400, 550), (-200, 920), (0, 1110), (200, 980), (400, 680)] {
            place("lake", sign * 2800, sign * (-2200 + dy), w, 200);
        }
        for &(x, y) in plan.houses {
            house_specs.push(((sign * x).into(), (sign * y).into(), 280., 200.));
        }
        for &(x, y) in plan.pines {
            place("pine", sign * x, sign * y, 58, 58);
        }
        for &(x, y) in plan.rocks {
            place("rock", sign * x, sign * y, 96, 72);
        }
        for (x, y) in [
            (2880, 1720),
            (2100, 2630),
            (3620, 2870),
            (4730, 1650),
            (5410, 1400),
            (3420, -860),
            (1830, -2730),
            (4500, -2590),
            (5250, -1510),
            (850, -3040),
            (2990, -420),
        ] {
            for (dx, dy) in [(0, 0), (95, 66), (-74, 135), (160, -88), (-145, -39)] {
                place("pine", sign * (x + dx), sign * (y + dy), 58, 58);
            }
            place("rock", sign * (x + 230), sign * (y + 120), 96, 72);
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
        let (style, roof_height) = match index % plan.houses.len() {
            0 | 4 | 12 | 22 | 25 => ("apartments", 300.),
            1 | 3 | 13 | 15 | 19 | 23 | 24 => ("apartments", 240.),
            5 | 14 | 27 => ("garage", 120.),
            6 | 16 | 20 | 28 | 31 => ("warehouse", 120.),
            7 | 10 | 21 => ("clinic", 180.),
            2 | 9 | 11 | 17 | 29 => ("market", 120.),
            _ => ("cottage", 90.),
        };
        houses.push(House {
            style,
            roof_height,
            integrity: [100; 4],
            id: format!("house-{index}"),
            x,
            y,
            width: w,
            height: h,
        });
    }
    GameMap {
        season: MAP_ID.into(),
        roads: roads(),
        width: ARENA.width,
        height: ARENA.height,
        obstacles,
        houses,
    }
}

/// Rotate through authored supply stations, skipping occupied ones.
pub fn pack_position(
    serial: u64,
    obstacles: &[Obstacle],
    players: &[(f64, f64)],
    packs: &[(f64, f64)],
) -> Option<(f64, f64)> {
    let stations = &layout().packs;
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
        let map = island();
        let stations = layout().packs.map(|(x, y)| (x as f64, y as f64));
        assert_eq!(
            pack_position(8, &map.obstacles, &stations[..1], &stations[1..2]),
            Some(stations[2])
        );
        assert_eq!(pack_position(0, &map.obstacles, &stations, &[]), None);
    }

    #[test]
    fn arterial_roads_and_crossings_are_clear() {
        let map = generate_map();
        let lane = |x: f64, y: f64, w: f64, h: f64| {
            for o in &map.obstacles {
                assert!(
                    (o.x - x).abs() >= (w + o.width) / 2. || (o.y - y).abs() >= (h + o.height) / 2.,
                    "road {x} {y} blocked by {o:?}"
                );
            }
        };
        for [x, y, w, h] in map.roads {
            lane(x, y, w, h);
        }
        for y in [-2600., -1000., 1000., 2600.] {
            assert!(map
                .obstacles
                .iter()
                .any(|o| o.kind == "sea" && o.x == 0. && (o.y - y).abs() < o.height / 2.));
        }
    }

    #[test]
    fn islands_are_navigable() {
        let map = island();
        let nav = NavGrid::build(&map.obstacles);
        let mut markers = vec![(0., 0., 110.), (-400., -840., 110.)];
        for y in [-2080., 0., 2080.] {
            for x in [-320., 0., 320.] {
                markers.push((x, y, 70.));
            }
        }
        for side in [-1., 1.] {
            for i in -2..=2 {
                markers.push((side * 1580., i as f64 * 240., 50.));
            }
        }
        for h in &map.houses {
            markers.push((h.x + 85., h.y + 135., 28.));
        }
        let plan = layout();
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
            assert!(!path.is_empty(), "house {} is unreachable", house.id);
            for o in &map.obstacles {
                assert!(
                    point_rect_distance(house.x, house.y, o.x, o.y, o.width / 2., o.height / 2.)
                        >= 40.,
                    "house {} interior blocked by {o:?}",
                    house.id
                );
            }
        }
        for (x, y, r) in markers {
            for o in &map.obstacles {
                assert!(
                    point_rect_distance(x, y, o.x, o.y, o.width / 2., o.height / 2.) >= r,
                    "({x},{y}) near {o:?}"
                );
            }
            assert!(!nav.path((x, y), (0., 0.), &map.obstacles).is_empty());
        }
        for (i, a) in map.obstacles.iter().enumerate() {
            for b in map.obstacles.iter().skip(i + 1) {
                assert!(
                    (a.x - b.x).abs() >= (a.width + b.width) / 2.
                        || (a.y - b.y).abs() >= (a.height + b.height) / 2.,
                    "{a:?} overlaps {b:?}"
                );
            }
        }
    }
}
