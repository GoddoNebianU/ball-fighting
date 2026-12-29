//! A bounded feedback controller for offline damage tuning. Never mutate live
//! matches or optimize individual counters. Change a kit as a whole, then
//! test it against the same opponents on a fresh block of seeds.
use super::*;

fn evaluate(damage: Vec<f64>, offset: u64, seeds: u64, seconds: u64) -> ([f64; N], f64) {
    std::thread::spawn(move || {
        TRIAL_DAMAGE.with(|v| v.set(damage).unwrap());
        let tables = balance(offset, &LIVE, seeds, seeds, seconds);
        let ffa = free_for_all(offset, &LIVE, seeds, seconds);
        let mut loss = 0.;
        let rates = std::array::from_fn(|i| {
            let duel = tables[..3].iter().map(|m| m.totals[i].score()).sum::<f64>() / 3.;
            // An all-draw population would otherwise look perfectly balanced.
            for table in &tables[..3] {
                let r = table.totals[i];
                let total = (r.wins + r.losses + r.draws) as f64;
                let timeout = 1. - r.deaths as f64 / total;
                let burst = r.under_two as f64 / total;
                loss += ((timeout - 0.3).max(0.).powi(2) + (burst - 0.1).max(0.).powi(2)) / 3.;
            }
            let team = tables[3].totals[i].score();
            let modes = [(duel, 0.35), (team, 0.4), (ffa[i].score(), 0.25)];
            let mut rate = 0.;
            for (value, weight) in modes {
                rate += weight * value;
                loss += weight * (value - 0.5).powi(2);
            }
            for m in &tables {
                for (j, pair) in m.pairs[i].iter().enumerate() {
                    if i != j {
                        loss +=
                            ((pair.score() - 0.5).abs() - 0.25).max(0.).powi(2) / (4 * N) as f64;
                    }
                }
            }
            rate
        });
        (rates, loss)
    })
    .join()
    .unwrap()
}

// A lower mode loss may still concentrate the remaining disadvantage in
// a single class. Keep the worst overall deviation from growing.
fn worst_gap(rates: &[f64; N]) -> f64 {
    rates.iter().map(|r| (r - 0.5).abs()).fold(0., f64::max)
}

fn improves(before: &[f64; N], old: f64, after: &[f64; N], new: f64) -> bool {
    new < old && worst_gap(after) <= worst_gap(before)
}

#[test]
fn reject_lower_loss_at_the_expense_of_an_outlier() {
    let before = [0.45; N];
    let mut after = [0.5; N];
    assert!(improves(&before, 0.2, &after, 0.1));
    after[0] = 0.4;
    assert!(!improves(&before, 0.2, &after, 0.1));
    after[0] = 0.6;
    assert!(!improves(&before, 0.2, &after, 0.1));
}

#[test]
#[ignore = "bun run ai:autobalance"]
fn tune() {
    let seeds = count("AI_TUNE_SEEDS", 8);
    let rounds = count("AI_TUNE_ROUNDS", 6);
    let seconds = count("AI_BALANCE_SECONDS", 60).min(180);
    let original: Vec<_> = WEAPONS.iter().map(|w| w.damage).collect();
    let mut candidate = original.clone();
    let mut scale = [1_f64; N];
    let mut best = original.clone();
    let mut best_loss = f64::INFINITY;
    for round in 0..=rounds {
        let (rates, loss) = evaluate(candidate.clone(), 100_000, seeds, seconds);
        println!("tune {round}: {rates:.3?}, loss {loss:.4}");
        if loss < best_loss {
            best_loss = loss;
            best.clone_from(&candidate);
        }
        for (i, &class) in CLASSES.iter().enumerate() {
            scale[i] = (scale[i] + (0.5 - rates[i]).clamp(-0.06, 0.06)).clamp(0.75, 1.25);
            for &id in skills(class) {
                let k = id as usize;
                // Keep base damage below a one-shot even after repeated passes.
                let cap = (ARENA.max_health * 2. / 3.).max(original[k]);
                candidate[k] = (original[k] * scale[i]).round().min(cap);
            }
        }
    }
    let validate = |values| evaluate(values, 200_000, seeds * 2, 180);
    let (before, old) = validate(original);
    let (after, new) = validate(best.clone());
    println!("validation {before:.3?} -> {after:.3?}, loss {old:.4} -> {new:.4}");
    let accepted = improves(&before, old, &after, new);
    println!(
        "worst class deviation {:.3} -> {:.3}, accepted={accepted}",
        worst_gap(&before),
        worst_gap(&after)
    );
    let mut catalog: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("../../../../shared/sim/weaponCatalog.json")).unwrap();
    if accepted {
        for (row, value) in catalog.iter_mut().zip(best) {
            row["damage"] = (value as u64).into();
        }
    }
    let report = serde_json::json!({"before":before,"after":after,"loss":[old,new],"accepted":accepted,"catalog":catalog});
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("target");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("autobalance.json"),
        serde_json::to_string_pretty(&report).unwrap(),
    )
    .unwrap();
}
