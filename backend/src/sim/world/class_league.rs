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
    }
    if bots.len() > 2 {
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
    if bots.len() > 2 {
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
    // Time to first death; censored fights are counted separately.
    lethal_ms: u64,
    deaths: u64,
    under_two: u64,
    grove_ticks: u64,
    grove_swings: u64,
    summons: u64,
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
        self.lethal_ms += b.lethal_ms;
        self.deaths += b.deaths;
        self.under_two += b.under_two;
        self.grove_ticks += b.grove_ticks;
        self.grove_swings += b.grove_swings;
        self.summons += b.summons;
    }
    fn score(self) -> f64 {
        (self.wins as f64 + 0.5 * self.draws as f64) / (self.wins + self.losses + self.draws) as f64
    }
    fn fitness(self) -> i64 {
        (self.wins as i64 - self.losses as i64) * (5. * ARENA.max_health) as i64 + self.hp_margin
    }
    fn reverse(self) -> Self {
        Self {
            wins: self.losses,
            losses: self.wins,
            draws: self.draws,
            margin: -self.margin,
            hp_margin: -self.hp_margin,
            ..self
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
        for _ in 0..18 * ARENA.tick_rate {
            w.step(STEP);
            for event in w.events.drain(..) {
                if let SimEvent::Melee {
                    player_id,
                    weapon_index,
                    ..
                } = event
                {
                    r.grove_swings += u64::from(player_id.starts_with("grove-"));
                    r.summons += u64::from(weapon_index == BLOOM);
                }
            }
            r.grove_ticks += w
                .monsters
                .iter()
                .filter(|m| m.kind == MonsterKind::Grove && m.health > 0.)
                .count() as u64;
            if w.players.iter().any(|p| p.is_dead) {
                r.lethal_ms += w.server_time.round() as u64;
                r.deaths += 1;
                r.under_two += u64::from(w.server_time < 2000.);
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
pub(super) fn batch<T: Send>(n: usize, job: impl Fn(usize) -> T + Sync) -> Vec<T> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    let available = std::thread::available_parallelism().map_or(1, usize::from);
    let threads = (count("AI_THREADS", available as u64) as usize)
        .min(available)
        .min(n);
    // Some bouts end on first contact, others hit the timeout. Pull work
    // on demand, and reduce by original job index for replayability.
    let next = AtomicUsize::new(0);
    let trial = TRIAL_DAMAGE.with(|v| v.get().cloned());
    std::thread::scope(|scope| {
        let next = &next;
        let trial = &trial;
        let job = &job;
        let tasks: Vec<_> = (0..threads)
            .map(|_| {
                scope.spawn(move || {
                    if let Some(values) = trial {
                        TRIAL_DAMAGE.with(|v| v.set(values.clone()).unwrap());
                    }
                    std::iter::from_fn(|| {
                        let j = next.fetch_add(1, Ordering::Relaxed);
                        (j < n).then_some(j)
                    })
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

fn trials(policies: &[Model], opponents: &Model, start: u64, seeds: u64) -> Vec<Results> {
    let n = policies.len() * N;
    let runs = batch(n * seeds as usize, |job| {
        let j = job / n;
        let class = job % N;
        let policy = policies[job % n / N][class];
        let tier = TIERS[j % 3];
        let mut r = Results::default();
        for enemy in 0..N {
            let gap = GAPS[(j / 3 + enemy + start as usize) % 3];
            r.merge(duel(
                Bot {
                    class,
                    policy,
                    tier,
                },
                bot(opponents, enemy, tier),
                start + j as u64,
                gap,
            ));
        }
        r
    });
    let mut totals = vec![Results::default(); n];
    for (i, r) in runs.into_iter().enumerate() {
        totals[i % n].merge(r);
    }
    totals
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
        let scores = trials(&pool, &elite, 1000 + generation * 1000, samples);
        for (i, best) in elite.iter_mut().enumerate() {
            let winner = (0..POP)
                .rev()
                .max_by_key(|j| scores[j * N + i].fitness())
                .unwrap();
            *best = pool[winner][i];
        }
        println!("completed generation {}", generation + 1);
    }
    // Compare both policies against the same frozen population on fresh seeds.
    let validation = trials(&[base, elite], &base, 2_000_000, 36);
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
    let scores = m.totals.map(|r| (100. * r.score()).round() as i32);
    println!("{} {scores:?}", m.label);
    m
}

fn balance(offset: u64, model: &Model, tests: u64, teams: u64, seconds: u64) -> Vec<Matrix> {
    let mut tables = Vec::new();
    for tier in TIERS {
        tables.push(matrix(format!("{tier:?}"), tests, |i, j, s| {
            let mut r = Results::default();
            for gap in GAPS {
                r.merge(duel(
                    bot(model, i, tier),
                    bot(model, j, tier),
                    3_000_000 + offset + s,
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
            4_000_000 + offset + s,
            seconds,
        )
    }));
    tables
}

// Rotate each class through every spawn for each seed. Rank by kills,
// breaking ties by fewer deaths, as in live free-for-all matches.
fn free_for_all(offset: u64, model: &Model, seeds: u64, seconds: u64) -> [Results; N] {
    let runs = batch(seeds as usize * N, |k| {
        let seed = k / N;
        let mut order: [usize; N] = std::array::from_fn(|i| i);
        let mut rng = Rng::new(6_000_000 + offset + seed as u64);
        for i in (1..N).rev() {
            order.swap(i, (rng.random() * (i + 1) as f64) as usize);
        }
        order.rotate_left(k % N);
        let mut w = setup(
            6_000_000 + offset + seed as u64,
            &order.map(|i| bot(model, i, TIERS[seed % 3])),
        );
        for _ in 0..seconds * ARENA.tick_rate as u64 {
            w.step(STEP);
            w.events.clear();
            if !w.is_playing() {
                break;
            }
        }
        let mut scores = [Results::default(); N];
        for (i, p) in w.players.iter().enumerate() {
            for q in &w.players {
                if q.id != p.id {
                    let diff = p.kills.cmp(&q.kills).then(q.deaths.cmp(&p.deaths));
                    scores[order[i]].add(diff as i64, 0);
                }
            }
        }
        scores
    });
    let mut totals = [Results::default(); N];
    for run in runs {
        for (total, score) in totals.iter_mut().zip(run) {
            total.merge(score);
        }
    }
    totals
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
    let before = balance(0, &base, tests, teams, seconds);
    let rounds = count("AI_GENERATIONS", 8);
    let samples = count("AI_TRAIN_SEEDS", 9);
    let candidate = evolve(base, rounds, samples);
    let head = head_to_head(&candidate, &base, teams, seconds);
    println!("mixed team candidate vs bundled {head:?}");
    let after = balance(0, &candidate, tests, teams, seconds);
    let report = serde_json::json!({
        "classes": CLASSES, "seeds": tests, "teamSeeds": teams, "seconds": seconds,
        "generations": rounds, "trainSeeds": samples, "before": before, "after": after,
        "ffa": free_for_all(0,&candidate, teams, seconds), "baseline": base, "candidate": candidate, "headToHead": head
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

#[path = "autobalance.rs"]
mod autobalance;

#[test]
fn mirrored_matches_cancel() {
    let a = bot(&LIVE, 1, AiDifficulty::Normal);
    let b = bot(&LIVE, 7, AiDifficulty::Hard);
    for r in [duel(a, a, 42, 240.), team([a, b], [a, b], 42, 8)] {
        assert_eq!(r, r.reverse());
        assert_eq!(r.wins + r.losses + r.draws, 2);
    }
}

#[test]
#[ignore = "bun run ai:bench"]
fn bench() {
    let samples = count("AI_TEST_SEEDS", 24);
    let start = std::time::Instant::now();
    let results = trials(&[*LIVE], &LIVE, 7_000_000, samples);
    let seconds = start.elapsed().as_secs_f64();
    let fights = 2 * N * N * samples as usize;
    println!(
        "{fights} duels in {seconds:.3}s, {:.0} duels/s",
        fights as f64 / seconds
    );
    println!("{}", serde_json::to_string(&results).unwrap());
}

#[test]
#[ignore = "bun run ai:evaluate"]
fn evaluate() {
    let tests = count("AI_TEST_SEEDS", 60);
    let teams = count("AI_TEAM_SEEDS", 48);
    let seconds = count("AI_BALANCE_SECONDS", 180).min(180);
    let offset = count("AI_EVAL_BLOCK", 5) * 100_000;
    let start = std::time::Instant::now();
    let tables = balance(offset, &LIVE, tests, teams, seconds);
    println!("Duels and teams: {:?}", start.elapsed());
    let start = std::time::Instant::now();
    let ffa = free_for_all(offset, &LIVE, teams, seconds);
    println!("FFA: {:?} {:?}", start.elapsed(), ffa.map(Results::score));
    let report = serde_json::json!({
        "classes": CLASSES, "seeds":tests,"teamSeeds":teams,"seconds":seconds,
        "tables":tables, "ffa":ffa, "model":*LIVE,"offset":offset
    });
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/class-evaluation.json");
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, serde_json::to_string_pretty(&report).unwrap()).unwrap();
}
