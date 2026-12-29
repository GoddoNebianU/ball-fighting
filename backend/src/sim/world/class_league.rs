//! Reproducible offline class tournaments using the same controllers as rooms.
use super::*;
use crate::sim::ai::policy::{Model, Policy, LIVE};
use serde::Serialize;
use std::path::Path;
use training::count;

const TIERS: [AiDifficulty; 3] = [AiDifficulty::Easy, AiDifficulty::Normal, AiDifficulty::Hard];
const N: usize = CLASSES.len();
const GAPS: [f64; 3] = [100., 240., 370.];
const STEP: f64 = 1. / ARENA.tick_rate as f64;

#[derive(Clone, Copy)]
struct Bot {
    class: usize,
    policy: Policy,
    tier: AiDifficulty,
}

fn bot(model: &Model, class: usize, tier: AiDifficulty) -> Bot {
    Bot {
        class,
        policy: model[class],
        tier,
    }
}

fn setup(seed: u64, bots: &[Bot]) -> World {
    let mut w = World::with_seed(bots.len(), seed);
    if bots.len() == 4 {
        w.mode = GameMode::Team;
        w.regenerate_map();
    }
    for (i, b) in bots.iter().enumerate() {
        let id = format!("bot{i}");
        w.add_player(AddPlayerOptions {
            id: id.clone(),
            name: id,
            color: 0,
            is_ai: true,
            is_host: None,
            connected: None,
            spawn_index: None,
        })
        .unwrap();
        let p = &mut w.players[i];
        p.set_skin(CLASSES[b.class]);
        p.ai.difficulty = b.tier;
    }
    if bots.len() == 4 {
        w.start_match();
    } else {
        w.status = GameStatus::Playing;
        w.next_pack_at = f64::INFINITY;
    }
    for (p, b) in w.players.iter_mut().zip(bots) {
        p.ai.policy = Some(b.policy);
    }
    w
}

#[derive(Default, Debug, Clone, Copy, PartialEq, Serialize)]
struct Results {
    wins: u64,
    draws: u64,
    losses: u64,
    margin: i64,
    hp_margin: i64,
}

impl Results {
    fn add(&mut self, diff: i64, hp: i64) {
        self.wins += u64::from(diff > 0);
        self.draws += u64::from(diff == 0);
        self.losses += u64::from(diff < 0);
        self.margin += diff;
        self.hp_margin += hp;
    }
    fn merge(&mut self, b: Self) {
        self.wins += b.wins;
        self.draws += b.draws;
        self.losses += b.losses;
        self.margin += b.margin;
        self.hp_margin += b.hp_margin;
    }
    fn fitness(self) -> i64 {
        (self.wins as i64 - self.losses as i64) * 500 + self.hp_margin
    }
    fn reverse(self) -> Self {
        Self {
            wins: self.losses,
            losses: self.wins,
            draws: self.draws,
            margin: -self.margin,
            hp_margin: -self.hp_margin,
        }
    }
}

fn duel(a: Bot, b: Bot, seed: u64, gap: f64) -> Results {
    let mut r = Results::default();
    for (pair, sign) in [([a, b], 1), ([b, a], -1)] {
        let mut w = setup(seed, &pair);
        for (i, p) in w.players.iter_mut().enumerate() {
            p.x = (i as f64 - 0.5) * gap;
            p.y = 0.;
            p.protected_until = 0.;
        }
        for _ in 0..12 * ARENA.tick_rate {
            w.step(STEP);
            w.events.clear();
            if w.players.iter().any(|p| p.is_dead) {
                break;
            }
        }
        let [l, rhs] = &w.players[..] else {
            unreachable!()
        };
        r.add(
            sign * (i64::from(rhs.is_dead) - i64::from(l.is_dead)),
            sign * (l.health.max(0.) - rhs.health.max(0.)).round() as i64,
        );
    }
    r
}

// Same partner class and tier on both teams. Reverse both duos together.
fn team(a: [Bot; 2], b: [Bot; 2], seed: u64, seconds: u64) -> Results {
    let mut results = Results::default();
    for (left, right, sign) in [(a, b, 1), (b, a, -1)] {
        let mut w = setup(seed, &[left[0], right[0], left[1], right[1]]);
        for _ in 0..=seconds * u64::from(ARENA.tick_rate) {
            w.step(STEP);
            w.events.clear();
            if !w.is_playing() {
                break;
            }
        }
        results.add(
            sign * (i64::from(w.team_scores[0]) - i64::from(w.team_scores[1])),
            0,
        );
    }
    results
}

// Bounded workers, with the result order independent of scheduling.
fn batch<T: Send>(n: usize, job: impl Fn(usize) -> T + Sync) -> Vec<T> {
    let threads = std::thread::available_parallelism()
        .map_or(1, usize::from)
        .min(16)
        .min(n);
    std::thread::scope(|scope| {
        let job = &job;
        let tasks: Vec<_> = (0..threads)
            .map(|i| {
                scope.spawn(move || {
                    (i..n)
                        .step_by(threads)
                        .map(|j| (j, job(j)))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        let mut ordered: Vec<_> = tasks
            .into_iter()
            .flat_map(|task| task.join().unwrap())
            .collect();
        ordered.sort_unstable_by_key(|x| x.0);
        ordered.into_iter().map(|x| x.1).collect()
    })
}

fn trial(policy: Policy, class: usize, opponents: &Model, start: u64, seeds: u64) -> Results {
    let mut r = Results::default();
    for j in 0..seeds {
        let tier = TIERS[j as usize % 3];
        for enemy in 0..N {
            let gap = GAPS[(j as usize / 3 + enemy + start as usize) % 3];
            r.merge(duel(
                Bot {
                    class,
                    policy,
                    tier,
                },
                bot(opponents, enemy, tier),
                start + j,
                gap,
            ));
        }
    }
    r
}

fn evolve(base: Model, generations: u64, samples: u64) -> Model {
    let mut rng = Rng::new(20261229);
    let mut elite = base;
    const POP: usize = 6;
    for generation in 0..generations {
        let mut pool = [elite; POP];
        for child in &mut pool[1..] {
            for (i, p) in child.iter_mut().enumerate() {
                let mut mutate = |v: &mut u16| {
                    *v = (*v as i32 + (rng.random() * 91.) as i32 - 45).clamp(35, 190) as u16
                };
                mutate(&mut p.reach);
                for v in &mut p.weights[..skills(CLASSES[i]).len()] {
                    mutate(v);
                }
            }
        }
        let scores = batch(N * POP, |job| {
            let i = job / POP;
            trial(
                pool[job % POP][i],
                i,
                &elite,
                1000 + generation * 1000,
                samples,
            )
        });
        for (i, best) in elite.iter_mut().enumerate() {
            let winner = (0..POP)
                .rev()
                .max_by_key(|j| scores[i * POP + j].fitness())
                .unwrap();
            *best = pool[winner][i];
        }
        println!("completed generation {}", generation + 1);
    }
    // Compare both policies against the same frozen population on fresh seeds.
    let validation = batch(2 * N, |j| {
        trial(
            if j < N { base[j] } else { elite[j - N] },
            j % N,
            &base,
            2_000_000,
            36,
        )
    });
    for i in 0..N {
        let (old, new) = (validation[i], validation[N + i]);
        if new.wins as i64 - new.losses as i64 <= old.wins as i64 - old.losses as i64 {
            elite[i] = base[i];
        }
        println!(
            "validation {} {old:?} -> {new:?}, retained candidate={}",
            CLASSES[i],
            elite[i] != base[i]
        );
    }
    elite
}

#[derive(Serialize)]
struct Matrix {
    label: String,
    totals: [Results; N],
    pairs: [[Results; N]; N],
}
fn matrix(label: String, seeds: u64, play: impl Fn(usize, usize, u64) -> Results + Sync) -> Matrix {
    let pairs: Vec<_> = (0..N)
        .flat_map(|i| (i + 1..N).map(move |j| (i, j)))
        .collect();
    let mut m = Matrix {
        label,
        totals: Default::default(),
        pairs: Default::default(),
    };
    let results = batch(pairs.len() * seeds as usize, |k| {
        let (i, j) = pairs[k % pairs.len()];
        (i, j, play(i, j, (k / pairs.len()) as u64))
    });
    for (i, j, r) in results {
        m.pairs[i][j].merge(r);
        m.pairs[j][i].merge(r.reverse());
        m.totals[i].merge(r);
        m.totals[j].merge(r.reverse());
    }
    println!("{} {:?}", m.label, m.totals);
    m
}

fn balance(model: &Model, tests: u64, teams: u64, seconds: u64) -> Vec<Matrix> {
    let mut tables = Vec::new();
    for tier in TIERS {
        tables.push(matrix(format!("{tier:?}"), tests, |i, j, s| {
            let mut r = Results::default();
            for gap in GAPS {
                r.merge(duel(
                    bot(model, i, tier),
                    bot(model, j, tier),
                    3_000_000 + s,
                    gap,
                ));
            }
            r
        }));
    }
    tables.push(matrix("mixed 2v2".into(), teams, |i, j, s| {
        let tier = TIERS[s as usize % 3];
        let partner = bot(model, s as usize % N, TIERS[(s as usize + 1) % 3]);
        team(
            [bot(model, i, tier), partner],
            [bot(model, j, tier), partner],
            4_000_000 + s,
            seconds,
        )
    }));
    tables
}

fn head_to_head(candidate: &Model, base: &Model, seeds: u64, seconds: u64) -> Results {
    let runs = batch(seeds as usize * N, |k| {
        let i = k % N;
        let j = k / N;
        let partner = (i + j) % N;
        let pair = |m: &Model| [bot(m, i, TIERS[j % 3]), bot(m, partner, TIERS[(j + 1) % 3])];
        team(pair(candidate), pair(base), 5_000_000 + k as u64, seconds)
    });
    let mut r = Results::default();
    for run in runs {
        r.merge(run);
    }
    r
}

#[test]
#[ignore = "bun run ai:cycle"]
fn cycle() {
    let tests = count("AI_TEST_SEEDS", 60);
    let teams = count("AI_TEAM_SEEDS", 24);
    let seconds = count("AI_BALANCE_SECONDS", 180).min(180);
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let out = dir.join("target");
    std::fs::create_dir_all(&out).unwrap();
    let base = if std::env::var("AI_FRESH").as_deref() == Ok("1") {
        [Policy {
            reach: 100,
            weights: [100; 7],
        }; N]
    } else {
        *LIVE
    };
    let before = balance(&base, tests, teams, seconds);
    let rounds = count("AI_GENERATIONS", 8);
    let samples = count("AI_TRAIN_SEEDS", 9);
    let candidate = evolve(base, rounds, samples);
    let head = head_to_head(&candidate, &base, teams, seconds);
    println!("mixed team candidate vs bundled {head:?}");
    let after = balance(&candidate, tests, teams, seconds);
    let report = serde_json::json!({
        "classes": CLASSES, "seeds": tests, "teamSeeds": teams, "seconds": seconds,
        "generations": rounds, "trainSeeds": samples, "before": before, "after": after,
        "baseline": base, "candidate": candidate, "headToHead": head
    });
    std::fs::write(
        out.join("class-balance.json"),
        serde_json::to_string_pretty(&report).unwrap(),
    )
    .unwrap();
    if std::env::var("AI_PROMOTE").as_deref() == Ok("1")
        && base == *LIVE
        && head.wins > head.losses
        && head.margin > 0
    {
        let path = dir.join("src/sim/ai/policy.json");
        let tmp = path.with_extension("json.tmp");
        std::fs::write(
            &tmp,
            serde_json::to_string_pretty(&candidate).unwrap() + "\n",
        )
        .unwrap();
        std::fs::rename(tmp, path).unwrap();
        println!("promoted class policies");
    }
}

#[test]
fn mirrored_matches_cancel() {
    let a = bot(&LIVE, 1, AiDifficulty::Normal);
    let b = bot(&LIVE, 7, AiDifficulty::Hard);
    for r in [duel(a, a, 42, 240.), team([a, b], [a, b], 42, 8)] {
        assert_eq!(r, r.reverse());
        assert_eq!(r.wins + r.losses + r.draws, 2);
    }
}
