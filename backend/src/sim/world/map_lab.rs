// Offline instrumentation only. No clocks or counters in the room hot path.
use super::*;
use serde::Serialize;
const COLS: usize = 16;
const ROWS: usize = 11;
fn cell(x: f64, y: f64) -> usize {
    let col = (((x / ARENA.width + 0.5) * COLS as f64) as usize).min(COLS - 1);
    let row = (((y / ARENA.height + 0.5) * ROWS as f64) as usize).min(ROWS - 1);
    row * COLS + col
}
#[derive(Default, Serialize)]
struct Cell {
    presence: u64,
    hits: u64,
    deaths: u64,
    range: f64,
    driving: u64,
    roof: u64,
    roof_hits: u64,
    grove: u64,
    swings: u64,
}
#[derive(Serialize)]
struct Round {
    seed: u64,
    seconds: f64,
    first_contact: Option<f64>,
    spawn_hits: Vec<u32>,
    crossings: Vec<u32>,
    lives: u32,
    actions: std::collections::BTreeMap<String, u32>,
    winners: Option<String>,
    wallets: Vec<u32>,
    trades: Vec<(u32, usize, String, u32)>,
    triggers: std::collections::BTreeMap<String, u32>,
    actors: Vec<(String, u8, u8, u32, u32)>,
    wave: u8,
    base: u8,
    breaks: Vec<(f64, f64, f64, [u32; 2])>,
    cells: Vec<Cell>,
}
fn bot_match(mode: GameMode, seed: u64, n: usize, pick: impl Fn(&mut World, usize)) -> World {
    let mut w = World::with_seed(n, seed);
    w.mode = mode;
    w.regenerate_map();
    for i in 0..n {
        let id = format!("p{i}");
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
        pick(&mut w, i);
    }
    w.start_match();
    w
}

fn observe(mode: GameMode, seed: u64, n: usize) -> Round {
    let mut w = bot_match(mode, seed, n, |w, i| {
        w.players[i]
            .set_skin(CLASSES[(i + seed as usize / 8 + 3 * (seed as usize % 8)) % CLASSES.len()]);
    });
    let lanes = crate::sim::map::layout(mode).crossings;
    let mut result = Round {
        seed,
        seconds: 0.,
        first_contact: None,
        spawn_hits: vec![],
        lives: n as u32,
        crossings: vec![0; lanes.len()],
        actions: Default::default(),
        winners: None,
        wallets: vec![],
        trades: vec![],
        triggers: Default::default(),
        actors: vec![],
        wave: 0,
        base: 0,
        breaks: vec![],
        cells: (0..COLS * ROWS).map(|_| Cell::default()).collect(),
    };
    let mut spawn = vec![Some(0.); n];
    let mut rides = vec![None; n];
    let mut bank = vec![0.; n];
    let mut timers = vec![[0.; 2]; n];
    while w.is_playing() {
        w.step(1. / ARENA.tick_rate as f64);
        let now = w.server_time;
        for (i, p) in w.players.iter().enumerate() {
            for (j, socket) in [p.offense, p.defense].iter().enumerate() {
                if socket.ready_at > timers[i][j] {
                    timers[i][j] = socket.ready_at;
                    *result
                        .triggers
                        .entry(format!("{:?}", socket.module))
                        .or_default() += 1;
                }
            }
            if rides[i] != p.vehicle_id {
                rides[i] = p.vehicle_id.clone();
                if let Some(v) = w.vehicles.iter().find(|v| Some(&v.id) == rides[i].as_ref()) {
                    *result
                        .actions
                        .entry(format!("board.{:?}.{:?}", v.kind, v.equipment.rig))
                        .or_default() += 1;
                }
            }
            if p.is_dead {
                bank[i] = 0.;
                continue;
            }
            if p.x.abs() > 280. {
                if bank[i] * p.x < 0. {
                    let lane = lanes
                        .iter()
                        .enumerate()
                        .min_by_key(|(_, c)| (p.y - c.0 as f64).abs() as i32)
                        .unwrap()
                        .0;
                    result.crossings[lane] += 1;
                }
                bank[i] = p.x.signum();
            }
            if w.tick.is_multiple_of(12) {
                let c = &mut result.cells[cell(p.x, p.y)];
                c.presence += 1;
                c.driving += u64::from(p.driving);
                c.roof += u64::from(
                    p.z > 0. && p.climb == 0 && p.flight.is_none() && p.vehicle_id.is_none(),
                );
            }
        }
        if w.tick.is_multiple_of(12) {
            for m in &w.monsters {
                if m.kind == MonsterKind::Grove {
                    result.cells[cell(m.x, m.y)].grove += 1;
                }
            }
        }
        for e in &w.events {
            let action = match e {
                SimEvent::Trade {
                    player_id,
                    item,
                    cost,
                } => {
                    if item.starts_with("rig")
                        && Rig::offer(item).is_some_and(|(_, price)| *cost < price)
                    {
                        *result.actions.entry("refit".into()).or_default() += 1;
                    }
                    result.trades.push((
                        now as u32,
                        w.get_player_index(player_id).unwrap(),
                        item.clone(),
                        *cost,
                    ));
                    continue;
                }
                SimEvent::Reward {
                    reason: "assist", ..
                } => "assist",
                SimEvent::Reward {
                    reason: "shutdown", ..
                } => "shutdown",
                SimEvent::Damage {
                    target_id,
                    attacker_id,
                    x,
                    y,
                    ..
                } => {
                    let victim = w.get_player_index(target_id);
                    if victim.is_none()
                        && (mode != GameMode::Zombie || !target_id.starts_with("zombie-"))
                    {
                        continue;
                    }
                    if let Some(t) = victim.and_then(|i| spawn[i].take()) {
                        result.spawn_hits.push((now - t) as u32);
                    }
                    if let Some(p) = w.get_player(attacker_id) {
                        if p.driving {
                            *result.actions.entry("mountedHit".into()).or_default() += 1;
                        }
                        result.first_contact.get_or_insert(now / 1000.);
                        let c = &mut result.cells[cell(*x, *y)];
                        c.hits += 1;
                        c.range += distance(p.x, p.y, *x, *y);
                        if p.z > 0. && p.vehicle_id.is_none() && p.flight.is_none() {
                            result.cells[cell(p.x, p.y)].roof_hits += 1;
                        }
                    }
                    continue;
                }
                SimEvent::VehicleDestroyed { .. } => "wreck",
                SimEvent::Respawn { player_id, .. } => {
                    result.lives += 1;
                    spawn[w.get_player_index(player_id).unwrap()] = Some(now);
                    continue;
                }
                SimEvent::Death { x, y, .. } => {
                    result.cells[cell(*x, *y)].deaths += 1;
                    continue;
                }
                SimEvent::Melee { player_id, .. } if player_id.starts_with("grove-") => {
                    if let Some(m) = w.monsters.iter().find(|m| m.id == *player_id) {
                        result.cells[cell(m.x, m.y)].swings += 1;
                    }
                    "swing"
                }
                SimEvent::CoverDestroyed { x, y, .. } => {
                    result.breaks.push((now, *x, *y, w.team_scores));
                    "break"
                }
                SimEvent::BuildingDamaged { house, section } if house.integrity[*section] == 0 => {
                    result.breaks.push((now, house.x, house.y, w.team_scores));
                    "collapse"
                }
                SimEvent::FieldChanged { reason, .. } => reason,
                SimEvent::HouseSearched { .. } => "loot",
                _ => continue,
            };
            *result.actions.entry(action.to_string()).or_default() += 1;
        }
        w.events.clear();
    }
    result.seconds = w.server_time / 1000.;
    result.winners = w.winner_id.clone();
    result.wave = w.defense.wave;
    result.base = w.defense.health;
    result.wallets = w.players.iter().map(|p| p.gold).collect();
    result.actors = w
        .players
        .iter()
        .enumerate()
        .map(|(i, p)| {
            (
                format!("{:?}", w.role(i)),
                p.skin,
                p.team,
                p.kills,
                p.deaths,
            )
        })
        .collect();
    result
}

#[test]
#[ignore = "bun run ai:maps"]
fn survey() {
    let count = training::count("AI_MAP_SEEDS", 16) as usize;
    let reports = [
        (GameMode::Ffa, 8),
        (GameMode::Team, 6),
        (GameMode::Zombie, 4),
    ]
    .map(|(mode, n)| {
        let rounds = class_league::batch(count, |i| observe(mode, 1 + i as u64, n));
        let map = crate::sim::map::island(mode);
        serde_json::json!({"map":map,"rounds":rounds,"cols":COLS,"rows":ROWS})
    });
    let target = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target/map-survey.json");
    std::fs::write(target, serde_json::to_vec(&reports).unwrap()).unwrap();
}

#[test]
#[ignore = "bun run ai:survival"]
fn survival() {
    let count = training::count("AI_MAP_SEEDS", 32) as usize;
    for n in 2..=ARENA.max_players {
        let rounds = class_league::batch(count, |i| {
            let mut w = bot_match(GameMode::Zombie, 1 + i as u64, n, World::roll_bot_class);
            while w.is_playing() {
                w.step(1. / ARENA.tick_rate as f64);
                w.events.clear();
            }
            (w.winner_id, w.server_time / 1000., w.defense)
        });
        let mut losses = std::collections::BTreeMap::new();
        let mut wins = 0;
        let mut time = 0.;
        let mut base = 0;
        let mut timeouts = 0;
        for (winner, seconds, defense) in rounds {
            if winner.as_deref() == Some("survivors") {
                wins += 1;
                time += seconds;
                base += u32::from(defense.health);
            } else {
                *losses.entry(defense.wave).or_insert(0) += 1;
                timeouts += usize::from(defense.health > 0);
            }
        }
        let divisor = wins.max(1) as f64;
        println!("{n} players: {wins}/{count} survived, mean {:.1}s and {:.1} base HP on wins, {timeouts} timeouts, losses by wave {losses:?}", time / divisor, base as f64 / divisor);
    }
}
