use super::*;
use crate::sim::types::{MonsterKind::*, WildMove::*, CAMPS};
use std::f64::consts::PI;

fn encounter(kind: MonsterKind) -> World {
    let mut w = make_fixture();
    w.players[0].x = 145.;
    w.players[0].y = 0.;
    w.players[0].aim = PI;
    w.players[1].x = 1200.;
    w.players[1].y = 0.;
    w.monsters = vec![Monster {
        id: "wild-0".into(),
        kind,
        ranged: kind.ranged(),
        health: kind.max_health(),
        max_health: kind.max_health(),
        ..Default::default()
    }];
    w
}

fn tick(w: &mut World, frames: usize) {
    for _ in 0..frames {
        w.server_time += STEP * 1000.;
        w.update_monsters(STEP);
        w.update_bullets(STEP);
    }
}

fn wall(x: f64) -> Obstacle {
    Obstacle {
        x,
        y: 0.,
        width: 10.,
        height: 160.,
        kind: "wall",
    }
}

#[test]
fn every_attack_has_a_readable_counter_after_a_human_reaction_delay() {
    for kind in CAMPS.into_iter().flatten().copied() {
        for avoid in [false, true] {
            let mut w = encounter(kind);
            tick(&mut w, 1);
            let warning = w.get_snapshot().monsters[0].cast.unwrap();
            assert!(warning.due - warning.start >= 500.);
            for frame in 0..180 {
                let p = &mut w.players[0];
                if avoid && frame >= 12 {
                    let step = ARENA.player_speed * STEP;
                    match kind {
                        Pallmoth | Splitjaw | Dredger | Hydra | Puffcap => p.y += step,
                        Knell if p.x > 80. => p.x -= step,
                        Bonecrab | Lamprey => p.x += step,
                        Lantern => p.aim = 0.,
                        _ => {}
                    }
                }
                if !avoid && kind == Widow && frame > 42 {
                    p.x -= ARENA.player_speed * STEP;
                }
                tick(&mut w, 1);
                if w.monsters[0].cast.is_some_and(|c| c.kind == Exposed) && w.bullets.is_empty() {
                    break;
                }
            }
            let damage = ARENA.max_health - w.players[0].health;
            if avoid {
                assert_eq!(damage, 0., "{kind:?}");
            } else {
                assert!((6. ..=42.).contains(&damage), "{kind:?} dealt {damage}");
            }
        }
    }
}

#[test]
fn rotates_all_camps_without_duplicate_loot_or_stale_intent() {
    for mode in [GameMode::Team, GameMode::Ffa] {
        let mut w = make_fixture();
        w.mode = mode;
        w.regenerate_map();
        w.start_match();
        let first = w.monsters.iter().map(|m| m.kind).collect::<Vec<_>>();
        for (i, camp) in CAMPS.iter().enumerate() {
            let mut seen = Vec::new();
            for _ in 0..camp.len() {
                let m = &w.monsters[i];
                let k = m.kind;
                assert!(!seen.contains(&k));
                seen.push(k);
                assert!(w.obstacles.iter().all(|o| !circle_rect_overlap(
                    m.x,
                    m.y,
                    k.radius(),
                    o.x,
                    o.y,
                    o.width / 2.,
                    o.height / 2.
                )));
                let coins = w.coins.len();
                w.hurt_monster(i, "attacker", 1, 5000.);
                w.hurt_monster(i, "attacker", 1, 5000.);
                assert_eq!(w.coins.len() - coins, k.coin_drops());
                assert!(w
                    .get_snapshot()
                    .strikes
                    .iter()
                    .any(|s| s.kind == if k.elite() { 23 } else { 22 }));
                w.server_time += k.respawn_ms();
                w.update_monsters(STEP);
                let fresh = &w.monsters[i];
                assert!(fresh.cast.is_none());
                assert_eq!(fresh.health, fresh.kind.max_health());
                assert_eq!(fresh.ranged, fresh.kind.ranged());
            }
            assert_eq!(first[i], w.monsters[i].kind);
        }
        assert_eq!(w.players[0].kills, 0);
        w.start_match();
        assert!(w.get_snapshot().strikes.is_empty());
        assert_eq!(first, w.monsters.iter().map(|m| m.kind).collect::<Vec<_>>());
    }
}

#[test]
fn damage_bias_requires_sight_and_never_tracks_through_cover() {
    let mut w = encounter(Splitjaw);
    w.players[1].x = -216.;
    w.monsters[0].next_attack = 3000.;
    w.hurt_monster(0, "target", 1, 10.);
    tick(&mut w, 1);
    assert_eq!(w.monsters[0].mind.as_ref().unwrap().focus, "target");
    w.obstacles.push(wall(-100.));
    w.players[0].protected_until = 4000.;
    w.players[1].x = -310.;
    tick(&mut w, 12);
    assert_eq!(w.monsters[0].mind.as_ref().unwrap().seen.x, -216.);
    tick(&mut w, 180);
    assert!(w.monsters[0].mind.as_ref().unwrap().focus.is_empty());
    assert!(w.monsters[0].health > 98.);
    assert!(w.monsters[0].cast.is_none());
}

#[test]
fn grounded_attacks_do_not_hit_roofs_spawn_protection_or_through_walls() {
    for &kind in CAMPS.into_iter().flatten() {
        let mut w = encounter(kind);
        w.obstacles.push(wall(75.));
        tick(&mut w, 30);
        assert!(w.monsters[0].cast.is_none());
        w.obstacles.clear();
        w.players[0].z = 120.;
        tick(&mut w, 30);
        assert!(w.monsters[0].cast.is_none());
        w.players[0].protected_until = 5000.;
        w.players[0].z = 0.;
        tick(&mut w, 30);
        assert!(w.monsters[0].cast.is_none());
    }
}

#[test]
fn charge_stops_at_cover_and_exposes_the_attacker() {
    let mut w = encounter(Splitjaw);
    tick(&mut w, 1);
    w.obstacles.push(wall(98.));
    tick(&mut w, 62);
    assert_eq!(w.players[0].health, ARENA.max_health);
    assert!(w.monsters[0].x <= 55.);
    let cast = w.monsters[0].cast.unwrap();
    assert_eq!(cast.kind, Exposed);
    assert_eq!(cast.due - cast.start, 1250.);
    w.hurt_monster(0, "attacker", 2, 20.);
    assert_eq!(w.monsters[0].health, 108. - 27.);
}

#[test]
fn hook_pulls_only_first_contact_and_drain_breaks_on_cover() {
    let mut w = encounter(Dredger);
    tick(&mut w, 1);
    w.players[1].x = 90.;
    tick(&mut w, 44);
    assert!(w.players[1].push_vx < -1000.);
    assert_eq!(w.players[0].health, ARENA.max_health);
    let mut w = encounter(Lamprey);
    w.monsters[0].health = 70.;
    tick(&mut w, 55);
    assert_eq!(w.monsters[0].health, 76.);
    w.obstacles.push(wall(70.));
    tick(&mut w, 30);
    assert_eq!(w.monsters[0].cast.unwrap().kind, Exposed);
    assert_eq!(w.monsters[0].health, 76.);
}

#[test]
fn stun_interrupts_windup_and_a_fan_cannot_shotgun_one_victim() {
    let mut w = encounter(Pallmoth);
    w.players[0].x = 47.;
    tick(&mut w, 1);
    w.monsters[0].disabled_until = 1000.;
    tick(&mut w, 45);
    assert!(w.monsters[0].cast.is_none());
    assert!(w.bullets.is_empty());
    tick(&mut w, 65);
    assert_eq!(w.players[0].health, ARENA.max_health - 18.);
}

#[test]
fn armor_only_blocks_front_and_knell_reverses_safe_zone_at_half_health() {
    let mut w = encounter(Bonecrab);
    tick(&mut w, 1);
    w.hurt_monster(0, "attacker", 2, 20.);
    assert_eq!(w.monsters[0].health, 118. - 7.);
    w.players[0].x = -145.;
    w.hurt_monster(0, "attacker", 2, 20.);
    assert_eq!(w.monsters[0].health, 118. - 27.);
    let mut w = encounter(Knell);
    w.monsters[0].health = 270.;
    w.players[0].x = 85.;
    tick(&mut w, 66);
    assert_eq!(w.players[0].health, ARENA.max_health);
    assert_eq!(w.monsters[0].cast.unwrap().kind, Echo);
    tick(&mut w, 54);
    assert_eq!(w.players[0].health, ARENA.max_health - 42.);
}

#[test]
#[ignore = "full seeded camp balance survey"]
fn camp_survey() {
    for mode in [GameMode::Ffa, GameMode::Team] {
        let mut deaths = 0;
        let mut wild = 0;
        let mut elites = 0;
        let mut clears = 0;
        let mut hits = 0;
        let mut stats = std::collections::BTreeMap::<_, [u32; 3]>::new();
        for seed in 0..32 {
            let mut w = World::with_seed(6, seed * 37);
            w.mode = mode;
            w.regenerate_map();
            for i in 0..6 {
                add_bot(&mut w, &format!("p{i}"), AiDifficulty::Normal);
                w.players[i].set_skin([0, 4, 5, 6, 7, 8, 9, 10][(i + seed as usize) % 8]);
            }
            w.start_match();
            while w.is_playing() {
                w.step(STEP);
                for event in w.events.drain(..) {
                    match event {
                        SimEvent::Death { killer_id, .. } => {
                            deaths += 1;
                            wild += i32::from(killer_id.starts_with("wild-"));
                        }
                        SimEvent::Damage { attacker_id, .. }
                            if attacker_id.starts_with("wild-") =>
                        {
                            hits += 1;
                            if let Some(m) = w.monsters.iter().find(|m| m.id == attacker_id) {
                                stats.entry(m.kind.name()).or_default()[1] += 1;
                            }
                        }
                        SimEvent::EliteSlain { .. } => elites += 1,
                        _ => {}
                    }
                }
                for m in w.monsters.iter().filter(|m| m.id.starts_with("wild-")) {
                    let counts = stats.entry(m.kind.name()).or_default();
                    if m.cast.is_some_and(|c| {
                        c.start == w.server_time
                            && matches!(
                                c.kind,
                                Volley
                                    | Charge
                                    | Weave
                                    | Gaze
                                    | Siphon
                                    | Hook
                                    | Cleave
                                    | Sow
                                    | Toll
                                    | Maul
                            )
                    }) {
                        counts[0] += 1;
                    }
                    if m.health <= 0.
                        && (m.respawn_at - w.server_time - m.kind.respawn_ms()).abs() < 0.01
                    {
                        clears += 1;
                        counts[2] += 1;
                    }
                }
            }
        }
        for (kind, [casts, contacts, kills]) in stats {
            println!("{kind}: {casts} windups, {contacts} hits, {kills} clears");
        }
        println!("{mode:?} 32 games: {hits} camp hits, {wild}/{deaths} deaths by wilds, {clears} camps cleared including {elites} bosses");
    }
}

#[test]
fn side_rewards_respect_caps_and_do_not_grant_guard_loot_twice() {
    for (kind, guard, shield, hp) in [
        (Widow, false, 50, 170.),
        (Lamprey, false, 43, 180.),
        (Dredger, true, 43, 170.),
    ] {
        let mut w = encounter(kind);
        if guard {
            w.monsters[0].id = "wild-guard".into();
        }
        w.players[0].health = 170.;
        w.players[0].shield = 43;
        w.hurt_monster(0, "attacker", 1, 500.);
        assert_eq!((w.players[0].shield, w.players[0].health), (shield, hp));
        if guard {
            assert!(w.get_snapshot().strikes.is_empty());
            w.server_time = 15000.;
            w.update_monsters(STEP);
            assert!(w.get_snapshot().monsters.is_empty());
        }
    }
}
