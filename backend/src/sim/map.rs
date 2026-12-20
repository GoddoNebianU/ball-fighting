//! Fixed island layouts. Coordinates are obstacle centres. The solid seaward
//! corners use the same rectangles as prediction, navigation and ray tests.
use super::config::ARENA;
use super::geometry::circle_rect_overlap;
use super::types::{GameMap, Obstacle};
use crate::rng::Rng;

#[cfg(test)]
pub fn generate_map() -> GameMap {
    island("summer")
}

pub fn island(season: &str) -> GameMap {
    let winter = season == "winter";
    let mut obstacles = Vec::new();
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
            let lengths = if winter {
                [520, 410, 300, 250, 100]
            } else {
                [650, 470, 310, 180, 80]
            };
            for (i, len) in lengths.into_iter().enumerate() {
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
    if winter {
        // Glacier pass. A broken ridge runs north/south, with a wide
        // central crossing and two sheltered villages at opposite ends.
        for (x, y, w, h) in [
            (-890, -260, 310, 300),
            (-860, 245, 250, 310),
            (-360, 495, 210, 270),
            (360, -495, 210, 270),
            (860, -245, 250, 310),
            (890, 260, 310, 300),
            (1040, -925, 330, 220),
            (-1040, 925, 330, 220),
        ] {
            place("peak", x, y, w, h);
        }
        for (x, y) in [
            (-1080, -900),
            (-820, -990),
            (-170, -680),
            (-260, -1060),
            (1080, 900),
            (820, 990),
            (170, 680),
            (260, 1060),
            (-450, -220),
            (450, 220),
        ] {
            place("house", x, y, 178, 130);
        }
        for (x, y) in [
            (-1630, -680),
            (-1710, -575),
            (-1440, 660),
            (-1350, 775),
            (-1280, 920),
            (-1260, 210),
            (-1180, -190),
            (-560, -500),
            (-590, -370),
            (-95, 345),
            (-415, 165),
            (-65, -445),
            (-575, 1000),
            (-665, 1050),
            (-175, 875),
        ] {
            for a in [-1, 1] {
                place("pine", a * x, a * y, 62, 62);
            }
        }
        for (x, y) in [
            (-1390, -190),
            (-690, 540),
            (-80, 165),
            (-450, 885),
            (-1270, 660),
        ] {
            for a in [-1, 1] {
                place("rock", a * x, a * y, 105, 75);
            }
        }
    } else {
        // Orchard bay. Offset buildings shelter the switchbacks along
        // the central trail, with broader flanking routes by the beaches.
        for (x, y, w, h) in [
            (-1050, -920, 335, 240),
            (-865, 300, 320, 340),
            (960, 870, 310, 230),
            (885, -310, 310, 320),
            (-285, 550, 260, 210),
            (275, -550, 260, 210),
        ] {
            place("peak", x, y, w, h);
        }
        for (x, y) in [
            (-1350, -215),
            (-1000, -290),
            (-730, -355),
            (-490, 200),
            (-260, 210),
            (1300, 190),
            (1010, 295),
            (750, 360),
            (450, -190),
            (220, -180),
            (330, -938),
            (-65, -630),
            (-1060, 875),
            (0, 850),
        ] {
            place("house", x, y, 182, 136);
        }
        for (x, y) in [
            (-1710, -650),
            (-1520, -710),
            (-1430, -800),
            (-1330, -870),
            (-1490, 650),
            (-1380, 795),
            (-1240, 928),
            (-1140, 115),
            (-1250, 185),
            (-760, -140),
            (-645, -90),
            (-520, -465),
            (-420, -570),
            (-605, 445),
            (-510, 540),
            (-260, -365),
            (-345, -270),
            (-500, 1030),
            (-720, 1005),
        ] {
            place("pine", x, y, 66, 66);
        }
        for (x, y) in [
            (1720, 680),
            (1510, -670),
            (1420, -780),
            (1300, -850),
            (1155, -930),
            (1195, -120),
            (1320, -215),
            (680, 110),
            (560, 55),
            (400, 510),
            (480, 420),
            (290, 590),
            (155, 180),
            (270, 270),
            (745, -1015),
            (925, -800),
            (730, -570),
            (480, 1020),
            (1660, 580),
            (1430, 740),
        ] {
            place("pine", x, y, 66, 66);
        }
        for (x, y) in [
            (-900, 75),
            (915, 80),
            (-385, -1040),
            (655, 555),
            (-245, 805),
            (85, -325),
            (-1585, 810),
            (1320, 870),
        ] {
            place("rock", x, y, 106, 80);
        }
    }
    GameMap {
        season: if winter { "winter" } else { "summer" }.into(),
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::{config::spawn_points, geometry::point_rect_distance, nav::NavGrid};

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
            for side in [-1., 1.] {
                markers.push((side * 1300., 0., 75.));
                markers.push((side * 260., 0., 45.));
                for y in [-600., 600.] {
                    markers.push((side * 900., y, 45.));
                }
                for i in -2..=2 {
                    markers.push((side * 1580., i as f64 * 240., 50.));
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
