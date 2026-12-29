//! The island layout uses obstacle centres for prediction, navigation and ray tests.
use super::config::ARENA;
use super::geometry::circle_rect_overlap;
use super::types::{BattlefieldState, GameMap, GameMode, House, Obstacle};
mod strait;
const WALL_THICKNESS: f64 = 16.;
const DOOR_HALF_WIDTH: f64 = 54.;
pub struct Layout {
    pub id: &'static str,
    pub crossings: &'static [(i32, i32)],
    pub lifts: &'static [i32],
    pub spine: i32,
    pub drops: &'static [(i32, i32)],
    cover: &'static [(&'static str, i32, i32, i32, i32)],
    houses: &'static [(i32, i32)],
    pines: &'static [(i32, i32)],
    rocks: &'static [(i32, i32)],
    pub monsters: [(i32, i32); 3],
    pub trees: [(i32, i32); 4],
    packs: [(i32, i32); 8],
}

pub fn layout(mode: GameMode) -> &'static Layout {
    match mode {
        GameMode::Ffa => &strait::DELTA,
        GameMode::Team => &strait::STRAIT,
        GameMode::Zombie => &strait::BASTION,
    }
}

impl Layout {
    pub fn roads(&self) -> Vec<[f64; 4]> {
        let edge = self.crossings.last().unwrap().0 as f64;
        let mut roads = vec![[0., 0., ARENA.width, 178.]];
        for side in [-1., 1.] {
            roads.push([0., side * edge, 2898., 178.]);
            roads.push([side * 1360., 0., 178., edge * 2.]);
        }
        roads
    }
    pub fn decks(&self) -> Vec<[i32; 4]> {
        let mut decks = vec![];
        for (index, &(y, width)) in self.crossings.iter().enumerate() {
            decks.push([0, y, 560, width]);
            if index > 0 && self.spine > 0 {
                let (prev, w) = self.crossings[index - 1];
                let a = prev + w / 2;
                let b = y - width / 2;
                decks.push([0, (a + b) / 2, self.spine, b - a]);
            }
        }
        decks
    }
}

pub fn trench(x: f64, y: f64) -> bool {
    (x.abs() - 525.).abs() < 65. && (y.abs() - 510.).abs() < 210.
}
pub fn roof_height(h: &House) -> f64 {
    h.roof_height
}

#[derive(Clone, Copy, PartialEq)]
enum DoorSide {
    North,
    South,
    West,
    East,
}

fn add_house_walls(
    obstacles: &mut Vec<Obstacle>,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    doors: &[DoorSide],
) {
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
    if doors.contains(&DoorSide::North) {
        wall(left, top, x - door_x, top + t);
        wall(x + door_x, top, right, top + t);
    } else {
        wall(left, top, right, top + t);
    }
    if doors.contains(&DoorSide::South) {
        wall(left, bottom - t, x - door_x, bottom);
        wall(x + door_x, bottom - t, right, bottom);
    } else {
        wall(left, bottom - t, right, bottom);
    }
    if doors.contains(&DoorSide::West) {
        wall(left, top + t, left + t, y - door_y);
        wall(left, y + door_y, left + t, bottom - t);
    } else {
        wall(left, top + t, left + t, bottom - t);
    }
    if doors.contains(&DoorSide::East) {
        wall(right - t, top + t, right, y - door_y);
        wall(right - t, y + door_y, right, bottom - t);
    } else {
        wall(right - t, top + t, right, bottom - t);
    }
}

#[cfg(test)]
pub fn generate_map() -> GameMap {
    island(GameMode::Ffa)
}

pub fn island(mode: GameMode) -> GameMap {
    let plan = layout(mode);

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

    // Derive water and decking from one ordered list so the two never diverge.
    let mut top = -(ARENA.height as i32) / 2;
    for &(y, width) in plan
        .crossings
        .iter()
        .chain([(ARENA.height as i32 / 2, 0)].iter())
    {
        let bottom = y - width / 2;
        if plan.spine == 0 || top == -(ARENA.height as i32) / 2 || width == 0 {
            place("sea", 0, (top + bottom) / 2, 560, bottom - top);
        } else {
            for side in [-1, 1] {
                place(
                    "sea",
                    side * (560 + plan.spine) / 4,
                    (top + bottom) / 2,
                    (560 - plan.spine) / 2,
                    bottom - top,
                );
            }
        }
        top = y + width / 2;
    }
    let state = BattlefieldState::new(mode);
    for g in &state.gates {
        let o = &g.barrier;
        place(
            o.kind,
            o.x as i32,
            o.y as i32,
            o.width as i32,
            o.height as i32,
        );
    }
    for sign in [-1, 1] {
        for &(kind, x, y, w, h) in plan.cover {
            place(kind, sign * x, sign * y, w, h);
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
    }
    drop(place);
    let mut houses = Vec::new();
    for (index, (x, y, w, h)) in house_specs.into_iter().enumerate() {
        let door = if x < 0. {
            DoorSide::East
        } else {
            DoorSide::West
        };
        let second = if index % 2 == 0 {
            if x < 0. {
                DoorSide::West
            } else {
                DoorSide::East
            }
        } else if y > 0. {
            DoorSide::North
        } else {
            DoorSide::South
        };
        add_house_walls(&mut obstacles, x, y, w, h, &[door, second]);
        let (style, roof_height) = match index % plan.houses.len() {
            0 => ("apartments", 240.),
            _ => ("warehouse", 120.),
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
        season: plan.id.into(),
        roads: plan.roads(),
        decks: plan.decks(),
        state,
        width: ARENA.width,
        height: ARENA.height,
        obstacles,
        houses,
    }
}

/// Rotate through authored supply stations, skipping occupied ones.
pub fn pack_position(
    mode: GameMode,
    serial: u64,
    obstacles: &[Obstacle],
    players: &[(f64, f64)],
    packs: &[(f64, f64)],
) -> Option<(f64, f64)> {
    let stations = &layout(mode).packs;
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
        let map = island(GameMode::Ffa);
        let stations = layout(GameMode::Ffa)
            .packs
            .map(|(x, y)| (x as f64, y as f64));
        assert_eq!(
            pack_position(
                GameMode::Ffa,
                8,
                &map.obstacles,
                &stations[..1],
                &stations[1..2]
            ),
            Some(stations[2])
        );
        assert_eq!(
            pack_position(GameMode::Ffa, 0, &map.obstacles, &stations, &[]),
            None
        );
    }

    #[test]
    fn crossings_match_navigation() {
        for mode in [GameMode::Ffa, GameMode::Team, GameMode::Zombie] {
            let map = island(mode);
            for &(y, span) in layout(mode).crossings {
                let lift = layout(mode).lifts.contains(&y);
                let clear = map.obstacles.iter().all(|o| {
                    super::super::geometry::segment_rect_t(
                        -300.,
                        y as f64,
                        300.,
                        y as f64,
                        o,
                        if span < 200 { 25. } else { 42. },
                    )
                    .is_none()
                });
                assert_eq!(clear, !lift, "{mode:?} {y}");
            }
        }
    }

    #[test]
    fn islands_are_navigable() {
        for mode in [GameMode::Ffa, GameMode::Team, GameMode::Zombie] {
            let map = island(mode);
            let nav = NavGrid::build(&map.obstacles);
            let mut markers = vec![(0., 0., 110.), (540., 0., 110.)];
            for &(y, span) in layout(mode).crossings {
                if layout(mode).lifts.contains(&y) {
                    continue;
                }
                let y = y as f64;
                for x in [-320., 0., 320.] {
                    markers.push((x, y, if span < 200 { 32. } else { 70. }));
                }
            }
            for side in [-1., 1.] {
                for i in -2..=2 {
                    markers.push((side * 585., i as f64 * 240., 50.));
                }
            }
            for h in &map.houses {
                markers.push((h.x + 85., h.y + 135., 28.));
            }
            let plan = layout(mode);
            let mut placed = Vec::new();
            let stations = [
                (&plan.monsters[..], 52.),
                (&plan.trees[..], 30.),
                (&plan.packs[..], 34.),
            ];
            for &(points, radius) in &stations[if mode == GameMode::Zombie { 2 } else { 0 }..] {
                for &(x, y) in points {
                    let (x, y) = (x as f64, y as f64);
                    for &(px, py, r) in &placed {
                        assert!(super::super::geometry::distance(x, y, px, py) > r + radius);
                    }
                    placed.push((x, y, radius));
                    markers.push((x, y, radius));
                }
            }
            for &(x, y) in plan.drops {
                markers.push((x as f64, y as f64, 40.));
            }
            if mode != GameMode::Zombie {
                for &(x, y) in &plan.monsters {
                    for p in spawn_points() {
                        assert!(
                            super::super::geometry::distance(x.into(), y.into(), p.x, p.y) > 465.
                        );
                    }
                }
                for p in spawn_points() {
                    markers.push((p.x, p.y, 135.));
                }
                for side in [-1., 1.] {
                    for (x, y) in [(1100., 150.), (1100., -150.), (645., 410.), (645., -410.)] {
                        markers.push((side * x, side * y, 50.));
                    }
                }
            }
            for house in &map.houses {
                let path = nav.path((house.x, house.y), (0., 0.), &map.obstacles);
                assert!(!path.is_empty(), "house {} is unreachable", house.id);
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
}
