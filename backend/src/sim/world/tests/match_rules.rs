use super::*;

#[test]
fn takeover_keeps_survivor_team() {
    let mut w = World::with_seed(2, 11);
    add_human(&mut w, "a");
    add_bot(&mut w, "b", AiDifficulty::Hard);
    w.mode = GameMode::Zombie;
    w.regenerate_map();
    w.start_match();
    w.transfer_slot("b", "human".into(), "Player".into(), 0, None)
        .unwrap();
    assert!(w.players.iter().all(|p| p.team == 1));
}
#[test]
fn seeded_worlds_are_deterministic() {
    fn build(seed: u64) -> World {
        let mut world = World::with_seed(4, seed);
        add_bot(&mut world, "a", AiDifficulty::Easy);
        add_bot(&mut world, "b", AiDifficulty::Normal);
        add_bot(&mut world, "c", AiDifficulty::Hard);
        world.regenerate_map();
        world.start_match();
        step_for(&mut world, 2.0);
        world
    }

    let a = build(99);
    let b = build(99);
    assert_eq!(a.players.len(), b.players.len());
    for (left, right) in a.players.iter().zip(b.players.iter()) {
        assert!((left.x - right.x).abs() < 1e-9);
        assert!((left.y - right.y).abs() < 1e-9);
        assert!((left.aim - right.aim).abs() < 1e-9);
        assert_eq!(left.kills, right.kills);
        assert_eq!(left.weapon_index, right.weapon_index);
    }
    assert_eq!(a.packs.len(), b.packs.len());
    assert_eq!(a.bullets.len(), b.bullets.len());
}

#[test]
fn spawn_protection_blocks_damage() {
    let mut world = make_fixture();
    place_duel(&mut world);
    world.players[1].protected_until = world.server_time + ARENA.spawn_protection_ms;
    fire_pistol(&mut world);
    step_for(&mut world, 0.3);
    assert_eq!(world.players[1].health, ARENA.max_health);

    world.players[1].protected_until = 0.0;
    world.set_input(
        "attacker",
        2,
        &MoveInput {
            weapon_index: 2,
            aim: 0.0,
            attack: true,
            ..Default::default()
        },
    );
    world.players[0].next_attack_at = 0.0;
    step_for(&mut world, 0.35);
    assert_eq!(
        world.players[1].health,
        ARENA.max_health - get_weapon(2).damage
    );
}

#[test]
fn score_limit_finishes_match_immediately() {
    let mut world = make_fixture();
    place_duel(&mut world);
    world.players[0].kills = ARENA.score_limit - 1;
    world.players[1].health = 1.0;
    fire_pistol(&mut world);
    step_for(&mut world, 0.3);
    assert_eq!(world.status, GameStatus::Finished);
    assert_eq!(world.winner_id.as_deref(), Some("attacker"));
}

#[test]
fn duration_finishes_match() {
    let mut world = make_fixture();
    world.server_time = ARENA.match_duration_ms - 1.0;
    world.step(0.05);
    assert_eq!(world.status, GameStatus::Finished);
}

#[test]
fn equal_scores_are_a_draw() {
    let mut world = make_fixture();
    world.players[0].kills = 4;
    world.players[0].deaths = 2;
    world.players[1].kills = 4;
    world.players[1].deaths = 2;
    world.server_time = ARENA.match_duration_ms - 1.0;
    world.step(0.05);
    assert_eq!(world.status, GameStatus::Finished);
    assert!(world.winner_id.is_none());
    assert_eq!(world.winner_name.as_deref(), Some("平局"));
}

#[test]
fn start_match_resets_scores_health_and_ammo() {
    let mut world = make_fixture();
    world.players[0].kills = 5;
    world.players[1].deaths = 3;
    world.players[0].health = 1.0;
    world.players[0].ammo[3] = 0.0;
    world.start_match();
    assert_eq!(world.players[0].kills, 0);
    assert_eq!(world.players[1].deaths, 0);
    assert_eq!(world.players[0].health, ARENA.max_health);
    assert_eq!(world.players[0].ammo[3], 30.0);
}

#[test]
fn round_reset_clears_occupants_and_upgrades_but_keeps_roster() {
    let mut world = make_fixture();
    world.regenerate_map();
    for waiting in [true, false] {
        world.start_match();
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[0].gold = 60;
        assert!(world.buy_shop_item("attacker", "vitality"));
        assert!(world.buy_shop_item("attacker", "tank"));
        world.team_scores = [2, 1];
        if waiting {
            world.reset_to_waiting();
            assert!(world.vehicles.is_empty());
            assert!(world.packs.is_empty());
        } else {
            world.start_match();
            assert!(world.vehicles.iter().all(|v| v.driver_id.is_none()));
            assert_eq!(world.packs.len(), ARENA.initial_health_packs);
        }
        let p = world.get_player("attacker").unwrap();
        assert_eq!(world.team_scores, [0, 0]);
        assert_eq!(p.gold, if waiting { 0 } else { 10 });
        assert_eq!(p.max_health, ARENA.max_health);
        assert!(!p.driving && p.vehicle_id.is_none() && p.vehicle_seat.is_none());
        assert_eq!(p.vehicle_fuel, 0.0);
    }
}

#[test]
fn concentration_replaces_expires_and_breaks_on_health_loss() {
    let mut w = class_duel(0, 2);
    w.players[0].gold = 40;
    assert!(w.buy_shop_item("attacker", "bless"));
    assert!(!w.buy_shop_item("attacker", "bless"));
    w.try_attack(0, get_weapon(2));
    assert!((w.bullets[0].damage - get_weapon(2).damage * 1.2).abs() < 0.001);
    assert!(w.buy_shop_item("attacker", "haste"));
    w.players[0].next_attack_at = 0.;
    w.try_attack(0, get_weapon(2));
    assert_eq!(w.bullets[1].damage, get_weapon(2).damage);
    assert_eq!(
        w.players[0].next_attack_at,
        get_weapon(2).cooldown_ms * 0.75
    );
    assert!(w.buy_shop_item("attacker", "stoneskin"));
    w.apply_damage("target", "Target", 0, get_weapon(2), 40., 1., 0.);
    assert_eq!(w.players[0].health, ARENA.max_health - 28.);
    assert_eq!(w.players[0].buff, Buff::Stoneskin);
    w.apply_damage("target", "Target", 0, get_weapon(2), 50., 1., 0.);
    assert_eq!(w.players[0].buff, Buff::None);
    assert!(w.buy_shop_item("attacker", "bless"));
    assert_eq!(w.players[0].gold, 0);
    w.server_time += 12000.;
    w.step(STEP);
    assert_eq!(w.players[0].buff, Buff::None);
}
