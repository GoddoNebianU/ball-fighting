use super::*;

#[test]
fn zombie_waves_and_restart() {
    let mut w = make_fixture();
    w.mode = GameMode::Zombie;
    w.regenerate_map();
    w.start_match();
    assert_eq!(w.defense.health, 100);
    assert!(!w.near_shop(0., 0.));
    for p in w.get_snapshot().shops {
        assert!(w.near_shop(p.x, p.y));
    }
    assert!(w.monsters.is_empty());
    assert_eq!(w.defense.waves, 20);
    assert_eq!(w.match_duration_ms(), 600_000.);
    for wave in 1..=w.defense.waves {
        w.server_time = w.defense.next_wave_at;
        w.step(STEP);
        assert_eq!(w.defense.wave, wave);
        assert_eq!(w.monsters.len(), 3);
        while w.defense.pending > 0 || !w.monsters.is_empty() {
            for i in 0..w.monsters.len() {
                w.hurt_monster(i, "attacker", 2, 1000.);
            }
            w.server_time = w.next_spawn_at;
            w.step(STEP);
        }
    }
    assert_eq!(w.winner_id.as_deref(), Some("survivors"));
    w.start_match();
    assert_eq!(w.defense.wave, 0);
    assert!(w.monsters.is_empty());
    step_for(&mut w, 40.);
    assert_eq!(w.defense.health, 0);
    assert_eq!(w.winner_id.as_deref(), Some("zombies"));
}

#[test]
fn zombie_timeout_loses() {
    let mut w = make_fixture();
    w.mode = GameMode::Zombie;
    w.start_match();
    w.server_time = w.match_duration_ms();
    w.step(STEP);
    assert_eq!(w.winner_id.as_deref(), Some("zombies"));
}

#[test]
fn zombie_bot_defends_bridge_and_survivors_respawn() {
    let mut w = World::with_seed(2, 99);
    w.mode = GameMode::Zombie;
    add_human(&mut w, "survivor");
    add_bot(&mut w, "bot", AiDifficulty::Normal);
    w.regenerate_map();
    w.start_match();
    w.players[0].is_dead = true;
    w.players[0].respawn_at = 3000.;
    step_for(&mut w, 18.);
    assert!(!w.players[0].is_dead);
    assert!(w.players[1].kills > 0, "{:?}", w.players[1]);
}

#[test]
fn zombie_recovers_lane_after_grenade_push() {
    let mut w = make_fixture();
    w.mode = GameMode::Zombie;
    w.regenerate_map();
    w.start_match();
    w.server_time = 4000.;
    w.step(STEP);
    let mut m = w.monsters.pop().unwrap();
    m.x = -520.;
    let (x, y) = (m.x, m.y);
    w.monsters = vec![m];
    w.blast_at("attacker", 6, 20., x, y - 45., 0.);
    assert!(w.monsters[0].push_vy > 800.);
    for _ in 0..20 {
        w.update_monsters(STEP);
    }
    assert!(w.monsters[0].y > 150.);
    for _ in 0..1000 {
        w.update_monsters(STEP);
    }
    assert_eq!(w.defense.health, 90);
}

#[test]
fn zombie_specialists_attack_at_range_and_do_not_hit_their_own_line() {
    let mut w = make_fixture();
    w.mode = GameMode::Zombie;
    w.defense.base.x = 550.;
    w.defense.health = 100;
    w.monsters.clear();
    w.obstacles.clear();
    w.players[0].x = 150.;
    w.players[0].y = 0.;
    w.players[1].is_dead = true;
    for role in ["chef", "bloater"] {
        w.monsters.push(Monster {
            id: format!("zombie-6-1-{role}"),
            kind: MonsterKind::Zombie,
            ranged: role == "bloater",
            health: 80.,
            max_health: 80.,
            ..Monster::default()
        });
    }
    w.update_monsters(STEP);
    assert_eq!(w.strikes.len(), 1);
    assert_eq!(w.bullets.len(), 1);
    assert!(w.monster_hit(0, 8., 0.).is_none());
    w.hurt_monster(0, "attacker", 2, 100.);
    assert!(w.strikes.is_empty());
    step_for(&mut w, 0.5);
    assert!(w.players[0].health < ARENA.max_health);
}

#[test]
fn grove_does_not_hold_a_zombie_wave_open() {
    let mut w = make_fixture();
    w.mode = GameMode::Zombie;
    w.start_match();
    w.players[0].set_skin(DRUID);
    w.monsters.clear();
    w.summon_grove(0);
    w.defense.pending = 0;
    w.defense.next_wave_at = 0.;
    w.tick_defense(false);
    assert!(w.defense.next_wave_at > 0.);
}

#[test]
fn defenders_recharge_only_between_waves_and_all_three_routes_reach_base() {
    let mut w = World::with_seed(2, 7);
    w.mode = GameMode::Zombie;
    w.regenerate_map();
    w.start_match();
    w.defense.wave = 4;
    w.server_time = w.defense.next_wave_at;
    w.tick_defense(false);
    assert!(w.monsters[0].y < -500. && w.monsters[2].y > 500.);
    w.defense.pending = 0;
    for _ in 0..26 * 60 {
        w.update_monsters(STEP);
        w.update_objectives();
        w.server_time += STEP * 1000.;
    }
    assert!(w.field.coils.iter().all(|c| !c.ready));
    assert_eq!(w.defense.health, 70);
    add_human(&mut w, "tech");
    w.players[0].x = w.field.coils[0].x;
    w.players[0].y = w.field.coils[0].y;
    assert!(!w.repair_coil(0));
    w.tick_defense(false);
    assert!(w.repair_coil(0));
    assert!(!w.repair_coil(0));
}

#[test]
fn late_waves_switch_flanks_then_rush_all_bridges() {
    let mut w = World::with_seed(4, 8);
    w.mode = GameMode::Zombie;
    for i in 0..4 {
        add_human(&mut w, &format!("p{i}"));
    }
    w.regenerate_map();
    w.start_match();
    w.defense.wave = 15;
    for wave in 16..=20 {
        w.server_time = w.defense.next_wave_at;
        loop {
            let radar = w.radar_contacts();
            w.tick_defense(false);
            assert_eq!(w.defense.wave, wave);
            let trio = w.monsters.last_chunk::<3>().unwrap();
            if radar == 222 {
                assert!(trio.iter().all(|m| m.id.ends_with("-runner")));
            }
            if w.defense.pending == 0 {
                break;
            }
            w.server_time = w.next_spawn_at;
        }
        let mut trios = w.monsters.as_chunks::<3>().0.iter();
        if matches!(wave, 16 | 18) {
            assert!(trios
                .clone()
                .any(|t| t.iter().filter(|m| m.y < -500.).count() == 2));
            assert!(trios.any(|t| t.iter().filter(|m| m.y > 500.).count() == 2));
        } else {
            assert!(trios.all(|t| t.iter().any(|m| m.y < -500.)
                && t.iter().any(|m| m.y == 0.)
                && t.iter().any(|m| m.y > 500.)));
            if wave == 20 {
                let lanes = w
                    .monsters
                    .iter()
                    .filter(|m| m.id.ends_with("-brute"))
                    .map(|m| m.y as i32)
                    .collect::<std::collections::HashSet<_>>();
                assert_eq!(lanes.len(), 3);
            } else {
                assert!(w.monsters.windows(6).any(|pack| {
                    pack[..3].iter().all(|m| m.id.ends_with("-cop"))
                        && pack[3..].iter().all(|m| m.id.ends_with("-runner"))
                }));
            }
        }
        w.monsters.clear();
        w.tick_defense(false);
    }
    assert_eq!(w.radar_contacts(), 0);
}
