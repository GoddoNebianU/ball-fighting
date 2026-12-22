//! Offline paired experiments. Controllers submit ordinary player inputs.
use super::*;
use crate::sim::weapons::grenade_flight_ms;

#[derive(Clone, Copy, Debug)]
enum Policy {
    Rush,
    Kite,
    Strafe,
}
const POLICIES: [Policy; 3] = [Policy::Rush, Policy::Kite, Policy::Strafe];
const DISTANCES: [f64; 3] = [100., 350., 750.];

impl Policy {
    fn input(self, me: &SimPlayer, enemy: &SimPlayer, tick: u64) -> MoveInput {
        let weapon = get_weapon(me.weapon_index);
        let (x, y) = (enemy.x - me.x, enemy.y - me.y);
        let d = x.hypot(y);
        let angle = y.atan2(x);
        let flight = match weapon.index {
            6 => grenade_flight_ms(d) / 1000.,
            _ if weapon.projectile_speed > 0. => d / weapon.projectile_speed,
            _ => 0.,
        };
        let (tx, ty) = (x + enemy.vx * flight, y + enemy.vy * flight);
        let gap = d - weapon.preferred_range;
        let (forward, side) = match self {
            Self::Rush => (1., 0.),
            Self::Kite => ((gap / 25.).clamp(-1., 1.), 0.),
            Self::Strafe if d > weapon.range => (1., 0.),
            Self::Strafe => (
                (gap / 60.).clamp(-1., 1.),
                if tick % 90 < 45 { 1. } else { -1. },
            ),
        };
        let (s, c) = angle.sin_cos();
        MoveInput {
            move_x: forward * c - side * s,
            move_y: forward * s + side * c,
            aim: ty.atan2(tx),
            attack: d <= weapon.range + ARENA.player_radius,
            weapon_index: weapon.index,
            throw_range: tx.hypot(ty),
            ..Default::default()
        }
    }
}

#[derive(Clone, Copy)]
struct Fighter(Policy, usize);

#[derive(Clone, Copy, Debug, PartialEq)]
enum Outcome {
    Win(usize),
    DoubleKo,
    Timeout,
}

fn duel(pair: [Fighter; 2], seed: u64, distance: f64) -> Outcome {
    let mut world = World::with_seed(2, seed);
    // Skip island generation and supplies. Stop before any respawn.
    world.status = GameStatus::Playing;
    world.next_pack_at = f64::INFINITY;
    let ids = ["left", "right"];
    for (i, id) in ids.iter().enumerate() {
        world
            .add_player(AddPlayerOptions {
                id: id.to_string(),
                name: id.to_string(),
                color: 0,
                is_ai: false,
                is_host: None,
                connected: None,
                spawn_index: None,
            })
            .unwrap();
        let p = &mut world.players[i];
        p.x = (i as f64 - 0.5) * distance;
        p.y = 0.;
        p.protected_until = 0.;
        p.weapon_index = pair[i].1 as i32;
    }
    for seq in 1..=15 * ARENA.tick_rate {
        for i in 0..2 {
            let input = pair[i]
                .0
                .input(&world.players[i], &world.players[1 - i], world.tick);
            assert!(world.set_input(ids[i], seq.into(), &input));
        }
        world.step(1. / ARENA.tick_rate as f64);
        world.events.clear();
        match (world.players[0].is_dead, world.players[1].is_dead) {
            (true, true) => return Outcome::DoubleKo,
            (true, false) => return Outcome::Win(1),
            (false, true) => return Outcome::Win(0),
            _ => {}
        }
    }
    Outcome::Timeout
}

#[derive(Default, Clone, Copy)]
struct Record {
    wins: u64,
    losses: u64,
    draws: u64,
    timeouts: u64,
}
impl Record {
    fn add(&mut self, result: Outcome, slot: usize) {
        match result {
            Outcome::Win(i) if i == slot => self.wins += 1,
            Outcome::Win(_) => self.losses += 1,
            Outcome::Timeout => self.timeouts += 1,
            Outcome::DoubleKo => self.draws += 1,
        }
    }
    fn score(self) -> f64 {
        100. * (self.wins as f64 + 0.5 * (self.draws + self.timeouts) as f64)
            / (self.wins + self.losses + self.draws + self.timeouts) as f64
    }
}

fn compare(names: &[&str], controls: usize, fighter: impl Fn(usize, usize) -> Fighter, seeds: u64) {
    let mut totals = vec![[Record::default(); 4]; names.len()];
    for a in 0..names.len() {
        for b in a + 1..names.len() {
            let mut head = Record::default();
            for control in 0..controls {
                let mut pair = [fighter(a, control), fighter(b, control)];
                for (k, d) in DISTANCES.into_iter().enumerate() {
                    for seed in 1..=seeds {
                        for slot in 0..2 {
                            let result = duel(pair, seed, d);
                            head.add(result, slot);
                            for j in [k, 3] {
                                totals[a][j].add(result, slot);
                                totals[b][j].add(result, 1 - slot);
                            }
                            pair.swap(0, 1);
                        }
                    }
                }
            }
            println!("{} vs {}  {:.1}%", names[a], names[b], head.score());
        }
    }
    println!("排名  得分率  胜/负/双杀/超时  分距离得分率 {DISTANCES:?}");
    let mut order: Vec<_> = (0..names.len()).collect();
    order.sort_by(|&a, &b| totals[b][3].score().total_cmp(&totals[a][3].score()));
    for i in order {
        let [near, mid, far, r] = totals[i];
        println!(
            "{}  {:.1}%  {}/{}/{}/{}  {:.1}% {:.1}% {:.1}%",
            names[i],
            r.score(),
            r.wins,
            r.losses,
            r.draws,
            r.timeouts,
            near.score(),
            mid.score(),
            far.score()
        );
    }
}

#[test]
#[ignore = "run with bun run ai:arena"]
fn league() {
    let seeds = std::env::var("ARENA_SEEDS")
        .unwrap_or_else(|_| "10".into())
        .parse::<u64>()
        .unwrap();
    assert!((1..=10000).contains(&seeds));
    println!("种子 1..={seeds}，同武器策略赛");
    let labels = POLICIES.map(|p| format!("{p:?}"));
    compare(
        &labels.each_ref().map(String::as_str),
        PLAYER_WEAPON_COUNT,
        |i, w| Fighter(POLICIES[i], w + 1),
        seeds,
    );
    println!("同策略武器赛");
    let weapons: Vec<_> = WEAPONS[1..=PLAYER_WEAPON_COUNT]
        .iter()
        .map(|w| w.name)
        .collect();
    compare(
        &weapons,
        POLICIES.len(),
        |w, i| Fighter(POLICIES[i], w + 1),
        seeds,
    );
}

#[test]
fn seeded_duel_replays_and_deals_damage() {
    let pair = [Fighter(Policy::Rush, 1), Fighter(Policy::Kite, 2)];
    let result = duel(pair, 42, 350.);
    assert_ne!(result, Outcome::Timeout);
    assert_eq!(result, duel(pair, 42, 350.));
}
