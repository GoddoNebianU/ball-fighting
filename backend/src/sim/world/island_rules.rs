use super::*;
use crate::sim::config::{spawn_points, SpawnPoint};
use crate::sim::map::layout;
const MONSTER_KINDS: [MonsterKind; 3] = [
    MonsterKind::StarSpawn,
    MonsterKind::DeepOne,
    MonsterKind::Shoggoth,
];

pub(super) fn pads(mode: GameMode, team: u8) -> [SpawnPoint; 10] {
    if mode == GameMode::Ffa {
        return spawn_points();
    }
    let side = if mode == GameMode::Team && team == 1 {
        -1.
    } else {
        1.
    };
    [
        (700, 0),
        (720, -640),
        (720, 640),
        (1200, -620),
        (1200, 620),
        (900, 0),
        (1200, 0),
        (580, 0),
        (970, -630),
        (970, 630),
    ]
    .map(|(x, y)| SpawnPoint {
        x: side * f64::from(x),
        y: side * f64::from(y),
    })
}
impl World {
    pub(super) fn start_island(&mut self) {
        self.defense = Defense::default();
        if self.mode != GameMode::Ffa {
            let mut slots = [0; 2];
            for p in &mut self.players {
                if self.mode == GameMode::Zombie {
                    p.team = 1;
                } else if p.team == 0 {
                    p.team = if slots[0] <= slots[1] { 1 } else { 2 };
                }
                let slot = &mut slots[p.team as usize - 1];
                let pad = pads(self.mode, p.team)[*slot];
                (p.x, p.y) = (pad.x, pad.y);
                *slot += 1;
            }
        }
        if self.mode == GameMode::Zombie {
            self.start_defense();
            return;
        }
        // Empty obstacle lists are used by isolated physics fixtures.
        if self.obstacles.is_empty() {
            return;
        }
        for side in [-1., 1.] {
            for (kind, x, y) in [
                (VehicleKind::Buggy, 1100., 150.),
                (VehicleKind::Tank, 1100., -150.),
                (VehicleKind::Horse, 645., 410.),
                (VehicleKind::Heli, 645., -410.),
            ] {
                self.spawn_vehicle(kind, side * x, side * y, 0., 1.);
            }
        }
        let plan = layout(self.mode);
        for (placed_monsters, (x, y)) in plan.monsters.into_iter().enumerate() {
            let kind = MONSTER_KINDS[placed_monsters % MONSTER_KINDS.len()];
            let (x, y) = (x.into(), y.into());
            self.monsters.push(Monster {
                id: format!("wild-{placed_monsters}"),
                kind,
                ranged: kind.ranged(),
                home: Point { x, y },
                x,
                y,
                health: kind.max_health(),
                max_health: kind.max_health(),
                ..Monster::default()
            });
        }
        for (placed_trees, (x, y)) in plan.trees.into_iter().enumerate() {
            let (x, y) = (x.into(), y.into());
            let kind = if placed_trees.is_multiple_of(2) {
                TreeKind::EyeTree
            } else {
                TreeKind::TentacleTree
            };
            let max_health = kind.max_health();
            self.trees.push(Tree {
                id: format!("tree-{placed_trees}"),
                kind,
                x,
                y,
                health: max_health,
                max_health,
                respawn_at: 0.0,
            });
        }
    }

    pub(crate) fn friendly(&self, attacker: &str, target: &SimPlayer) -> bool {
        target.team != 0
            && self
                .get_player(attacker)
                .is_some_and(|p| p.team == target.team)
    }

    fn team_win(&mut self, team: u8) {
        self.status = GameStatus::Finished;
        let name = ["平局", "红队", "蓝队"][team as usize].to_owned();
        let id = if team == 0 {
            String::new()
        } else {
            format!("team{team}")
        };
        self.winner_id = (team != 0).then(|| id.clone());
        self.winner_name = Some(name.clone());
        self.events.push(SimEvent::MatchOver {
            winner_id: id,
            winner_name: name,
        });
    }

    pub(super) fn check_teams(&mut self) {
        let timed_out = self.server_time >= self.match_duration_ms();
        if self.mode == GameMode::Team {
            let [a, b] = self.team_scores;
            if timed_out || a.max(b) >= ARENA.score_limit {
                self.team_win(if a == b {
                    0
                } else if a > b {
                    1
                } else {
                    2
                });
            }
            return;
        }
        self.tick_defense(timed_out);
    }
}
