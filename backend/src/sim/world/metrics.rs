//! Offline only. One trigger pull can produce many pellets or blast targets.
use super::*;
use std::collections::HashMap;

#[derive(Default, Clone, Copy, Debug)]
pub(super) struct Totals {
    ticks: u64,
    attacks: u64,
    hits: u64,
    kills: u64,
    damage: f64,
    distance: f64,
    contacts: u64,
}
impl Totals {
    pub(super) fn merge(&mut self, b: Self) {
        self.ticks += b.ticks;
        self.attacks += b.attacks;
        self.hits += b.hits;
        self.kills += b.kills;
        self.damage += b.damage;
        self.distance += b.distance;
        self.contacts += b.contacts;
    }
    pub(super) fn summary(self) -> String {
        let seconds = self.ticks as f64 / ARENA.tick_rate as f64;
        let ratio = |n: f64, d: f64| {
            if d > 0. {
                format!("{:.2}", n / d)
            } else {
                "-".into()
            }
        };
        format!("held={seconds:.1}s attacks={} hits={} hit%={} kills={} kills/100={} meanRange={} damage={:.0} DPS={}",
            self.attacks,self.hits,ratio(100.*self.hits as f64,self.attacks as f64),self.kills,
            ratio(100.*self.kills as f64,self.attacks as f64),ratio(self.distance,self.contacts as f64),self.damage,ratio(self.damage,seconds))
    }
}

#[derive(Default)]
pub(super) struct Metrics {
    pub totals: [Totals; 7],
    // Each player can fire at most once per simulation tick.
    shots: HashMap<(usize, u64), (f64, f64, bool)>,
    pub fired_at: Option<f64>,
}

impl Metrics {
    pub fn fire(&mut self, i: usize, p: &SimPlayer, weapon: i32, now: f64) {
        if (1..=6).contains(&weapon) {
            self.totals[weapon as usize].attacks += 1;
            self.shots.insert((i, now.to_bits()), (p.x, p.y, false));
            self.fired_at = Some(now);
        }
    }
    pub fn held(&mut self, players: &[SimPlayer]) {
        for p in players
            .iter()
            .filter(|p| !p.is_dead && (1..=6).contains(&p.weapon_index))
        {
            self.totals[p.weapon_index as usize].ticks += 1;
        }
    }
    pub fn contact(&mut self, shooter: usize, weapon: i32, target: &SimPlayer, amount: f64) {
        let Some(time) = self.fired_at else { return };
        let Some((x, y, hit)) = self.shots.get_mut(&(shooter, time.to_bits())) else {
            return;
        };
        let Some(t) = self.totals.get_mut(weapon as usize) else {
            return;
        };
        t.hits += u64::from(!*hit);
        *hit = true;
        t.contacts += 1;
        t.distance += distance(*x, *y, target.x, target.y);
        t.damage += amount;
        t.kills += u64::from(target.health <= 0.);
    }
}

#[test]
fn one_attack_can_hit_twice_and_kill_twice() {
    let mut w = World::with_seed(3, 7);
    for i in 0..3 {
        w.add_player(AddPlayerOptions {
            id: i.to_string(),
            name: i.to_string(),
            color: 0,
            is_ai: false,
            is_host: None,
            connected: None,
            spawn_index: None,
        })
        .unwrap();
    }
    w.start_match();
    w.metrics = Some(Default::default());
    for (i, p) in w.players.iter_mut().enumerate() {
        p.x = if i == 0 { 0. } else { 100. };
        p.y = 0.;
        p.health = 25.;
        p.protected_until = 0.;
    }
    w.players[0].aim = 0.;
    w.players[0].weapon_index = 5;
    w.players[0].input.attack = true;
    w.try_attack(0, get_weapon(5));
    w.server_time += 300.;
    w.advance_swing(0);
    let t = w.metrics.unwrap().totals[5];
    assert_eq!((t.attacks, t.hits, t.kills, t.contacts), (1, 1, 2, 2));
    assert_eq!(t.distance, 200.);
}
