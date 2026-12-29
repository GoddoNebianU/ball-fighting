//! Test-only 2v2 training on the server simulation.
use super::*;
use serde::{Deserialize, Serialize};

#[derive(Default, Clone, Copy, PartialEq, Debug)]
pub(crate) enum Action {
    #[default]
    Normal,
    Cover,
    Heal,
    Regroup,
    Switch,
}
const ACTIONS: [Action; 5] = [
    Action::Normal,
    Action::Cover,
    Action::Heal,
    Action::Regroup,
    Action::Switch,
];
type Genes = [f64; 4];
#[derive(Default, Clone, Copy)]
pub(crate) struct Tactic {
    pub genes: Option<Genes>,
    pub action: Action,
    pub lock: Option<i32>,
    pub guns_only: bool,
}

impl World {
    pub(crate) fn tactic(&self, i: usize) -> Tactic {
        match self.players[i].team {
            1 => self.tactics[0],
            2 => self.tactics[1],
            _ => Tactic::default(),
        }
    }
}

#[derive(Default, Clone, Copy, Serialize, Deserialize, Debug, PartialEq)]
struct Model {
    difficulty: AiDifficulty,
    genes: Option<Genes>,
    q: [[f64; 5]; 8],
}
impl Model {
    fn greedy(&self, state: usize) -> usize {
        let row = self.q[state];
        (1..ACTIONS.len()).fold(0, |best, i| if row[i] > row[best] { i } else { best })
    }
    fn learn(&mut self, s: usize, a: usize, reward: f64, next: Option<usize>) {
        let future = next.map_or(0., |n| self.q[n][self.greedy(n)]);
        self.q[s][a] += 0.15 * (reward + 0.9 * future - self.q[s][a]);
    }
}

fn scenario(seed: u64, models: [Model; 2]) -> World {
    let mut w = World::with_seed(4, seed);
    w.mode = GameMode::Team;
    w.regenerate_map();
    for i in 0..4 {
        let id = format!("bot{i}");
        let slot = w
            .add_player(AddPlayerOptions {
                id: id.clone(),
                name: id,
                color: 0,
                is_ai: true,
                is_host: None,
                connected: None,
                spawn_index: None,
            })
            .unwrap();
        let side = w.players[slot].team as usize - 1;
        w.players[slot].ai.difficulty = models[side].difficulty;
    }
    w.start_match();
    w
}

// Team observations use only ally status and existing target visibility.
fn state(w: &World, side: usize) -> usize {
    let mut allies = w.players.iter().filter(|p| p.team as usize == side + 1);
    let a = allies.next().unwrap();
    let b = allies.next().unwrap();
    let hurt = [a, b]
        .iter()
        .any(|p| !p.is_dead && p.health < 0.6 * p.max_health);
    let contact = [a, b].iter().any(|p| !p.is_dead && p.ai.target_visible);
    let split = !a.is_dead && !b.is_dead && distance(a.x, a.y, b.x, b.y) > 300.;
    hurt as usize + 2 * contact as usize + 4 * split as usize
}

// Count each lost life once, including while waiting for respawn.
fn value(w: &World) -> f64 {
    let mut margin = w.team_scores[0] as f64 - w.team_scores[1] as f64;
    for p in &w.players {
        let lost = p.deaths as f64
            + if p.is_dead {
                0.
            } else {
                1. - p.health / p.max_health
            };
        margin += if p.team == 1 {
            -0.25 * lost
        } else {
            0.25 * lost
        };
    }
    margin
}

const SECONDS: u32 = 24;
fn play(
    models: [Model; 2],
    seed: u64,
    mut training: Option<(&mut Model, &mut Rng, usize, f64)>,
) -> i64 {
    let mut w = scenario(seed, models);
    for second in 0..SECONDS {
        let mut decisions = [(0, 0); 2];
        for side in 0..2 {
            let s = state(&w, side);
            let mut a = models[side].greedy(s);
            if let Some((learner, rng, idx, epsilon)) = &mut training {
                if side == *idx {
                    a = if rng.random() < *epsilon {
                        (rng.random() * ACTIONS.len() as f64) as usize
                    } else {
                        learner.greedy(s)
                    };
                }
            }
            decisions[side] = (s, a);
            w.tactics[side] = Tactic {
                genes: models[side].genes,
                action: ACTIONS[a],
                lock: None,
                guns_only: true,
            };
        }
        let before = value(&w);
        for _ in 0..ARENA.tick_rate {
            w.step(1. / ARENA.tick_rate as f64);
            w.events.clear();
            if !w.is_playing() {
                break;
            }
        }
        let done = !w.is_playing() || second + 1 == SECONDS;
        if let Some((learner, _, side, _)) = &mut training {
            let (s, a) = decisions[*side];
            let sign = if *side == 0 { 1. } else { -1. };
            let bonus = if done {
                w.team_scores[0].cmp(&w.team_scores[1]) as i8 as f64
            } else {
                0.
            };
            learner.learn(
                s,
                a,
                sign * (value(&w) - before + bonus),
                (!done).then(|| state(&w, *side)),
            );
        }
        if done {
            break;
        }
    }
    i64::from(w.team_scores[0]) - i64::from(w.team_scores[1])
}

#[derive(Default, Debug, PartialEq)]
struct Report {
    wins: u32,
    draws: u32,
    losses: u32,
    margin: i64,
}
fn evaluate(a: Model, b: Model, start: u64, n: u64) -> Report {
    let mut r = Report::default();
    for first in (start..start + n).step_by(4) {
        let mut handles = Vec::new();
        for seed in first..(first + 4).min(start + n) {
            handles.push(std::thread::spawn(move || play([a, b], seed, None)));
            handles.push(std::thread::spawn(move || -play([b, a], seed, None)));
        }
        for handle in handles {
            let diff = handle.join().unwrap();
            match diff.cmp(&0) {
                std::cmp::Ordering::Greater => r.wins += 1,
                std::cmp::Ordering::Equal => r.draws += 1,
                std::cmp::Ordering::Less => r.losses += 1,
            }
            r.margin += diff;
        }
    }
    r
}

fn evolve(rng: &mut Rng, rounds: u64) -> Model {
    let base = Model::default();
    let mut elite = base;
    for generation in 0..rounds {
        let mut best = None;
        let mut winner = elite;
        for child in 0..5 {
            let mut candidate = elite;
            if child != 0 {
                let mut genes = elite.genes.unwrap_or([0.6, 1., 0.85, 0.6]);
                for (g, (min, max)) in
                    genes
                        .iter_mut()
                        .zip([(0., 1.), (0.5, 1.6), (0., 1.), (0., 1.)])
                {
                    *g = (*g + (rng.random() - 0.5) * 0.8).clamp(min, max);
                }
                candidate.genes = Some(genes);
            }
            let report = evaluate(candidate, base, 1 + generation * 4, 4);
            let fitness = (
                i64::from(report.wins) - i64::from(report.losses),
                report.margin,
            );
            if best.is_none_or(|v| fitness > v) {
                best = Some(fitness);
                winner = candidate;
            }
        }
        elite = winner;
        println!("generation {} {:?} {:?}", generation + 1, elite.genes, best);
    }
    elite
}

pub(super) fn count(key: &str, default: u64) -> u64 {
    let n = std::env::var(key).map_or(default, |v| v.parse().expect("expected integer"));
    assert!((1..=1000).contains(&n), "{key} must be 1..1000");
    n
}

#[test]
#[ignore = "run with bun run ai:train"]
fn train() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target/ai-model.json");
    let tests = count("AI_TEST_SEEDS", 20);
    if std::env::var_os("AI_EVAL_ONLY").is_some() {
        let model: Model =
            serde_json::from_slice(&std::fs::read(path).expect("run ai:train first")).unwrap();
        benchmark(model, tests);
        return;
    }
    let rounds = count("AI_GENERATIONS", 4);
    let episodes = count("AI_EPISODES", 80);

    let mut rng = Rng::new(2026);
    let base = Model::default();
    let evolved = evolve(&mut rng, rounds);
    let mut learner = evolved;
    let mut pool = vec![base, evolved];
    for episode in 0..episodes {
        let opponent = if episode % 2 == 0 {
            learner
        } else {
            pool[(rng.random() * pool.len() as f64) as usize]
        };
        let side = (episode / 2 % 2) as usize;
        let mut pair = [opponent; 2];
        pair[side] = learner;
        let epsilon = 0.45 - 0.4 * episode as f64 / episodes as f64;
        play(
            pair,
            10000 + episode,
            Some((&mut learner, &mut rng, side, epsilon)),
        );
        if (episode + 1) % 10 == 0 {
            pool.push(learner);
        }
    }

    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, serde_json::to_string_pretty(&learner).unwrap()).unwrap();
    println!(
        "{} {:?}",
        path.display(),
        (0..8)
            .map(|s| ACTIONS[learner.greedy(s)])
            .collect::<Vec<_>>()
    );
    benchmark(learner, tests);
}

fn benchmark(learner: Model, tests: u64) {
    let base = Model::default();
    let evolved = Model {
        genes: learner.genes,
        ..base
    };
    let easy = Model {
        difficulty: AiDifficulty::Easy,
        ..learner
    };
    let hard = Model {
        difficulty: AiDifficulty::Hard,
        ..learner
    };
    for (label, a, b) in [
        ("learned Easy vs baseline Normal", easy, base),
        ("learned Hard vs baseline Normal", hard, base),
        ("evolved vs baseline", evolved, base),
        ("learned vs baseline", learner, base),
        ("learned vs evolved", learner, evolved),
    ] {
        println!("{label} {:?}", evaluate(a, b, 100000, tests));
    }
}

#[test]
fn terminal_reward_and_bootstrap() {
    let mut m = Model::default();
    m.learn(1, 2, 2., None);
    m.learn(0, 3, 0., Some(1));
    assert_eq!(m.greedy(0), 3);
    assert!((m.q[0][3] - 0.0405).abs() < 1e-9);
    m.learn(0, 3, -1., None);
    assert_eq!(m.greedy(0), 0);
}

#[test]
fn teams_keep_difficulty_and_mirror_scores() {
    let easy = Model {
        difficulty: AiDifficulty::Easy,
        ..Default::default()
    };
    let hard = Model {
        difficulty: AiDifficulty::Hard,
        ..Default::default()
    };
    let w = scenario(20, [easy, hard]);
    assert!(!w.obstacles.is_empty());
    for p in &w.players {
        assert_eq!(
            p.ai.difficulty,
            if p.team == 1 {
                AiDifficulty::Easy
            } else {
                AiDifficulty::Hard
            }
        );
    }
    let report = evaluate(easy, easy, 12, 1);
    assert_eq!(report.wins, report.losses);
    assert_eq!(report.margin, 0);
    assert_eq!(report.wins + report.losses + report.draws, 2);
}

// Compare each fixed loadout to a team with unrestricted switching.
// Mirror games separately measure damage by weapon when both teams choose.
fn weapon_match(
    difficulty: AiDifficulty,
    seed: u64,
    side: usize,
    weapon: usize,
    seconds: u32,
) -> (i64, [metrics::Totals; 7]) {
    let mut w = scenario(
        seed,
        [Model {
            difficulty,
            ..Default::default()
        }; 2],
    );
    for t in &mut w.tactics {
        t.guns_only = true;
    }
    if weapon != 0 {
        w.tactics[side].lock = Some(weapon as i32);
        for p in &mut w.players {
            if p.team as usize == side + 1 {
                p.weapon_index = weapon as i32;
            }
        }
    }
    if weapon == 0 {
        w.metrics = Some(Default::default());
    }
    for _ in 0..seconds * ARENA.tick_rate {
        w.step(1. / ARENA.tick_rate as f64);
        if let Some(m) = &mut w.metrics {
            m.held(&w.players);
        }
        w.events.clear();
        if !w.is_playing() {
            break;
        }
    }
    (
        i64::from(w.team_scores[side]) - i64::from(w.team_scores[1 - side]),
        w.metrics.unwrap_or_default().totals,
    )
}

#[test]
#[ignore = "run with bun run ai:balance"]
fn balance() {
    let n = count("AI_TEST_SEEDS", 10);
    let seconds = count("AI_BALANCE_SECONDS", SECONDS.into())
        .min((ARENA.match_duration_ms / 1000.) as u64) as u32;
    for difficulty in [AiDifficulty::Easy, AiDifficulty::Normal, AiDifficulty::Hard] {
        println!("{difficulty:?} fixed vs free, {n} seeds, {seconds}s");
        let mut reports: [Report; 7] = Default::default();
        let mut damage = [metrics::Totals::default(); 7];
        for seed in 200000..200000 + n {
            let jobs: Vec<_> = (0..=6)
                .map(|weapon| {
                    std::thread::spawn(move || {
                        let first = weapon_match(difficulty, seed, 0, weapon, seconds);
                        let second = if weapon == 0 {
                            0
                        } else {
                            weapon_match(difficulty, seed, 1, weapon, seconds).0
                        };
                        (first, second)
                    })
                })
                .collect();
            for (i, job) in jobs.into_iter().enumerate() {
                let ((first, hits), second) = job.join().unwrap();
                if i == 0 {
                    for j in 1..=6 {
                        damage[j].merge(hits[j]);
                    }
                    continue;
                }
                let r = &mut reports[i];
                for diff in [first, second] {
                    match diff.cmp(&0) {
                        std::cmp::Ordering::Greater => r.wins += 1,
                        std::cmp::Ordering::Equal => r.draws += 1,
                        std::cmp::Ordering::Less => r.losses += 1,
                    }
                    r.margin += diff;
                }
            }
        }
        for i in 1..=6 {
            println!(
                "{} {:?} free {}",
                WEAPONS[i].name,
                reports[i],
                damage[i].summary()
            );
        }
    }
}
