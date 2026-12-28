use super::*;

fn complete_swing(w: &mut World) {
    let Some(s) = &w.players[0].swing else {
        panic!("expected physical swing")
    };
    w.server_time = s.start + s.weapon.duration_ms;
    w.advance_swing(0);
}
const STEP: f64 = 1.0 / 60.0;

fn make_fixture() -> World {
    let mut world = World::new(4);
    world.add_player(AddPlayerOptions {
        id: "attacker".to_string(),
        name: "Attacker".to_string(),
        color: 0xff0000,
        is_ai: false,
        is_host: Some(true),
        connected: Some(true),
        spawn_index: None,
    });
    world.add_player(AddPlayerOptions {
        id: "target".to_string(),
        name: "Target".to_string(),
        color: 0x00ff00,
        is_ai: false,
        is_host: None,
        connected: Some(true),
        spawn_index: None,
    });
    world.start_match();
    world.packs.clear();
    for player in &mut world.players {
        player.protected_until = 0.0;
    }
    world
}

#[test]
fn team_damage_and_score_and_loot() {
    let mut w = make_fixture();
    add_human(&mut w, "ally");
    w.mode = GameMode::Team;
    w.start_match();
    w.server_time = 2000.;
    w.players[1].gold = 27;
    w.players[0].gold = 3;
    for index in [2, 1] {
        w.apply_damage("attacker", "A", index, get_weapon(5), 250., 1., 0.);
    }
    assert!(!w.players[2].is_dead);
    assert_eq!(w.team_scores, [1, 0]);
    assert_eq!(w.players[0].gold, 26);
    assert_eq!(w.players[1].gold, 14);
    w.players[0].input.upgrade = true;
    w.interactions(0);
    assert_eq!(w.players[0].level, 0);
    w.players[0].input.upgrade = false;
    w.interactions(0);
    place_duel(&mut w);
    w.players[0].input.upgrade = true;
    w.interactions(0);
    w.interactions(0);
    assert_eq!((w.players[0].level, w.players[0].gold), (1, 16));
    w.team_scores = [ARENA.score_limit, 3];
    w.step(STEP);
    assert_eq!(w.winner_id.as_deref(), Some("team1"));
}

#[test]
fn vehicles_drop_on_exit_and_monsters_reward_once() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.start_match();
    let v = w.vehicles[0].clone();
    w.players[0].x = v.x;
    w.players[0].y = v.y;
    w.players[0].input.interact = true;
    w.step(STEP);
    w.step(STEP);
    assert!(w.players[0].driving);
    assert_eq!(w.vehicles[0].driver_id.as_deref(), Some("attacker"));
    w.players[0].input.interact = false;
    w.step(STEP);
    w.players[0].input.interact = true;
    w.step(STEP);
    assert!(!w.players[0].driving);
    assert!(w.vehicles[0].driver_id.is_none());
    let index = w
        .monsters
        .iter()
        .position(|m| !m.kind.ranged() && m.max_health <= 60.0)
        .expect("melee monster");
    let mkind = w.monsters[index].kind;
    let mx = w.monsters[index].x;
    let my = w.monsters[index].y;
    let monster_count = w.monsters.len();
    w.players[0].x = mx - 20.;
    w.players[0].y = my;
    w.server_time = 2000.;
    w.update_monsters(STEP);
    assert!(w.players[0].health < ARENA.max_health);
    for _ in 0..3 {
        w.begin_swing(0, get_weapon(5), w.players[0].aim);
        complete_swing(&mut w);
    }
    let drops = mkind.coin_drops();
    assert_eq!(w.get_snapshot().coins.len(), drops);
    w.collect_coins();
    assert!(w.coins.is_empty());
    assert_eq!(w.players[0].gold as usize, 10 + drops * 10);
    assert_eq!(w.get_snapshot().monsters.len(), monster_count - 1);
    assert_eq!(w.players[0].kills, 0);
}

#[test]
fn compact_map_population() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.start_match();
    assert_eq!(w.monsters.len(), 3, "monster count {}", w.monsters.len());
    for kind in [
        MonsterKind::StarSpawn,
        MonsterKind::DeepOne,
        MonsterKind::Shoggoth,
    ] {
        assert!(w.monsters.iter().any(|m| m.kind == kind), "{kind:?}");
    }
    assert_eq!(w.trees.len(), 4, "tree count {}", w.trees.len());
}

#[test]
fn vehicle_durability_reaches_zero_in_explosion() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.start_match();
    w.players[0].x = 0.0;
    w.players[0].y = 0.0;
    w.players[0].gold = 100;
    w.players[0].protected_until = 0.0;
    w.monsters.clear();
    assert!(w.buy_shop_item("attacker", "buggy"));
    let vehicle_id = w.players[0].vehicle_id.clone().unwrap();
    let vi = w
        .vehicles
        .iter()
        .position(|vehicle| vehicle.id == vehicle_id)
        .unwrap();
    let hp = w.players[0].health;
    let armor = w.vehicles[vi].health;
    w.apply_damage("target", "Target", 0, get_weapon(2), 15., 1., 0.);
    assert!(w.vehicles[vi].health < armor);
    assert_eq!(w.players[0].health, hp);
    w.vehicles[vi].health = 5.0;
    w.apply_damage("target", "Target", 0, get_weapon(2), 15.0, 1.0, 0.0);
    assert_eq!(w.players[0].health, hp);
    assert!(!w.players[0].driving);
    assert!(w.players[0].vehicle_id.is_none());
    assert!(w.vehicles.iter().all(|vehicle| vehicle.id != vehicle_id));
    assert!(w.events.iter().any(|event| matches!(
        event,
        SimEvent::VehicleDestroyed { vehicle_id: id, occupant_ids, .. }
            if id == &vehicle_id && occupant_ids.contains(&"attacker".to_string())
    )));
}

#[test]
fn houses_can_be_searched_once_for_gold() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.start_match();
    let house = w.houses[0].clone();
    w.players[0].x = house.x;
    w.players[0].y = house.y;
    w.players[0].gold = 0;
    w.players[0].input.interact = true;
    w.interactions(0);
    assert!(w.searched_houses.contains(&house.id));
    let gold = w.players[0].gold;
    assert!((10..=18).contains(&gold));
    assert_eq!(w.players[0].barrage + w.players[0].storm, 1);
    assert!(w.events.iter().any(|event| matches!(
        event,
        SimEvent::HouseSearched { gold: reward, .. } if *reward == gold
    )));
    w.players[0].input.interact = false;
    w.interactions(0);
    w.players[0].input.interact = true;
    w.interactions(0);
    assert_eq!(w.players[0].gold, gold);
}

#[test]
fn chopping_trees_drops_coins_and_respawns() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.start_match();
    let tree = w.trees[0].clone();
    // The map is seeded from entropy; isolate the tree mechanics from
    // random nearby cover, monsters and other trees in melee range.
    w.obstacles.clear();
    w.monsters.clear();
    w.trees.truncate(1);
    w.players[0].x = tree.x - 40.0;
    w.players[0].y = tree.y;
    w.players[0].aim = 0.0;
    let before = w.coins.len();
    for _ in 0..6 {
        w.begin_swing(0, get_weapon(5), w.players[0].aim);
        complete_swing(&mut w);
    }
    assert_eq!(w.coins.len(), before + 2);
    assert!(w.events.iter().any(|event| matches!(
        event,
        SimEvent::TreeChopped { player_id, .. } if player_id == "attacker"
    )));
    assert!(w.trees[0].health <= 0.0);
    w.server_time = w.trees[0].respawn_at + 1.0;
    w.update_trees();
    assert!(w.trees[0].health > 0.0);
}

#[test]
fn grenade_splash_respects_walls() {
    let mut w = make_fixture();
    add_human(&mut w, "behind");
    w.server_time = 2000.;
    place_duel(&mut w);
    w.players[2].x = 280.;
    w.players[2].y = 0.;
    w.obstacles = vec![Obstacle {
        kind: "wall",
        x: 240.,
        y: 0.,
        width: 10.,
        height: 100.,
    }];
    w.players[0].input.throw_range = 200.;
    w.throw_lob(0, get_weapon(6));
    step_for(&mut w, 1.0);
    assert_eq!(w.players[1].health, ARENA.max_health);
    step_for(&mut w, 0.12);
    assert!(w.players[1].health < ARENA.max_health);
    assert_eq!(w.players[2].health, ARENA.max_health);
    assert!(w
        .events
        .iter()
        .any(|e| matches!(e, SimEvent::StrikeLanded { kind: 0, .. })));
}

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
fn place_duel(world: &mut World) {
    world.players[0].x = 0.0;
    world.players[0].y = 0.0;
    world.players[1].x = 200.0;
    world.players[1].y = 0.0;
}

fn step_for(world: &mut World, seconds: f64) {
    let mut elapsed = 0.0;
    while elapsed < seconds {
        world.step(STEP);
        elapsed += STEP;
    }
}

fn fire_pistol(world: &mut World) {
    world.set_input(
        "attacker",
        1,
        &MoveInput {
            weapon_index: 2,
            aim: 0.0,
            attack: true,
            ..Default::default()
        },
    );
}

#[test]
fn ignores_stale_input_packets() {
    let mut world = make_fixture();
    assert!(world.set_input(
        "attacker",
        2,
        &MoveInput {
            move_x: 1.0,
            ..Default::default()
        }
    ));
    assert!(!world.set_input(
        "attacker",
        2,
        &MoveInput {
            move_x: -1.0,
            ..Default::default()
        }
    ));
    assert!(!world.set_input(
        "attacker",
        1,
        &MoveInput {
            move_x: -1.0,
            ..Default::default()
        }
    ));
    assert_eq!(world.players[0].input.move_x, 1.0);
    assert_eq!(world.players[0].last_processed_seq, 2);
}

#[test]
fn does_not_fire_without_attack_input() {
    let mut world = make_fixture();
    place_duel(&mut world);
    world.set_input(
        "attacker",
        1,
        &MoveInput {
            weapon_index: 3,
            ..Default::default()
        },
    );
    step_for(&mut world, 1.0);
    assert!(world.bullets.is_empty());
    assert_eq!(world.players[1].health, ARENA.max_health);
    assert_eq!(world.players[0].ammo[3], 30.0);
}

#[test]
fn reset_keeps_the_default_weapon() {
    let mut world = World::new(2);
    world.add_player(AddPlayerOptions {
        id: "p".to_string(),
        name: "P".to_string(),
        color: 0xffffff,
        is_ai: false,
        is_host: Some(true),
        connected: Some(true),
        spawn_index: None,
    });
    world.start_match();
    step_for(&mut world, 0.2);
    assert_eq!(world.players[0].weapon_index, DEFAULT_WEAPON_INDEX);
}

#[test]
fn ai_input_survives_the_human_input_timeout() {
    let mut world = World::new(2);
    world.add_player(AddPlayerOptions {
        id: "human".to_string(),
        name: "Human".to_string(),
        color: 0xffffff,
        is_ai: false,
        is_host: Some(true),
        connected: Some(true),
        spawn_index: None,
    });
    world.add_player(AddPlayerOptions {
        id: "bot".to_string(),
        name: "Bot".to_string(),
        color: 0xff0000,
        is_ai: true,
        is_host: None,
        connected: Some(true),
        spawn_index: None,
    });
    world.start_match();
    world.players[0].x = 0.0;
    world.players[0].y = 0.0;
    world.players[1].x = 200.0;
    world.players[1].y = 0.0;
    step_for(&mut world, 1.0);
    assert!(world.players[1].input.aim.abs() > 0.1);
}

fn add_bot(world: &mut World, id: &str, difficulty: AiDifficulty) -> usize {
    let index = world
        .add_player(AddPlayerOptions {
            id: id.to_string(),
            name: id.to_string(),
            color: 0xff0000,
            is_ai: true,
            is_host: None,
            connected: Some(true),
            spawn_index: None,
        })
        .expect("bot added");
    world.players[index].ai.difficulty = difficulty;
    index
}

fn add_human(world: &mut World, id: &str) -> usize {
    world
        .add_player(AddPlayerOptions {
            id: id.to_string(),
            name: id.to_string(),
            color: 0xffffff,
            is_ai: false,
            is_host: Some(true),
            connected: Some(true),
            spawn_index: None,
        })
        .expect("human added")
}

#[test]
fn ai_only_fires_within_its_sight_range() {
    let mut world = World::new(2);
    add_human(&mut world, "human");
    let bot = add_bot(&mut world, "bot", AiDifficulty::Easy);
    world.start_match();
    world.packs.clear();
    for player in &mut world.players {
        player.protected_until = 0.0;
        player.x = 0.0;
        player.y = 0.0;
    }

    // Easy bots see 380 units. 500 is inside sniper range but outside
    // perception, so they must not track or fire.
    world.players[0].x = 500.0;
    world.players[bot].input.weapon_index = 4;
    world.server_time = 1_000.0;
    world.update_ai(0.1);
    assert!(!world.players[bot].input.attack);
    assert!(world.players[bot].ai.target_id.is_none());

    // 120 units is inside perception; after the reaction window the bot
    // should take the shot.
    world.players[0].x = 120.0;
    world.server_time = 1_600.0;
    let mut fired = false;
    for _ in 0..12 {
        world.update_ai(0.05);
        fired |= world.players[bot].input.attack;
        world.server_time += 50.0;
    }
    assert!(fired);
}

#[test]
fn ai_holds_fire_on_a_protected_target() {
    let mut world = World::new(2);
    add_human(&mut world, "human");
    let bot = add_bot(&mut world, "bot", AiDifficulty::Normal);
    world.start_match();
    world.packs.clear();
    world.players[0].x = 300.0;
    world.players[0].y = 0.0;
    world.players[bot].x = 0.0;
    world.players[bot].y = 0.0;
    world.players[0].protected_until = 5_000.0;
    world.server_time = 1_000.0;
    for _ in 0..40 {
        world.update_ai(0.05);
        world.server_time += 50.0;
    }
    assert!(world.players[bot].ai.target_id.is_some());
    assert!(!world.players[bot].input.attack);
}

#[test]
fn ai_switches_off_an_empty_weapon() {
    let mut world = World::new(2);
    add_human(&mut world, "human");
    let bot = add_bot(&mut world, "bot", AiDifficulty::Normal);
    world.start_match();
    world.packs.clear();
    world.players[0].x = 200.0;
    world.players[0].y = 0.0;
    world.players[bot].x = 0.0;
    world.players[bot].y = 0.0;
    world.players[bot].ammo[1] = 0.0;
    world.players[bot].ammo[2] = 0.0;
    world.players[bot].ammo[4] = 0.0;
    world.players[bot].ammo[6] = 0.0;
    world.server_time = 1_000.0;
    world.update_ai(0.1);
    assert_eq!(world.players[bot].input.weapon_index, 3);
}

#[test]
fn ai_does_not_fire_through_walls() {
    let mut world = World::new(2);
    add_human(&mut world, "human");
    let bot = add_bot(&mut world, "bot", AiDifficulty::Normal);
    world.start_match();
    world.packs.clear();
    world.obstacles = vec![Obstacle {
        kind: "rock",
        x: 150.0,
        y: 0.0,
        width: 40.0,
        height: 300.0,
    }];
    world.nav = NavGrid::build(&world.obstacles);
    world.players[0].x = 300.0;
    world.players[0].y = 0.0;
    world.players[bot].x = 0.0;
    world.players[bot].y = 0.0;
    world.server_time = 1_000.0;
    for _ in 0..30 {
        world.update_ai(0.1);
        world.server_time += 100.0;
    }
    assert!(!world.players[bot].input.attack);
    assert!(world.players[bot].ai.target_id.is_none());
}

#[test]
fn ai_navigates_around_a_wall_to_a_health_pack() {
    let mut world = World::with_seed(2, 11);
    let bot = add_bot(&mut world, "bot", AiDifficulty::Normal);
    world.regenerate_map();
    world.obstacles = vec![Obstacle {
        kind: "rock",
        x: 0.0,
        y: 0.0,
        width: 60.0,
        height: 600.0,
    }];
    world.nav = NavGrid::build(&world.obstacles);
    world.start_match();
    world.packs.clear();
    world.players[bot].x = -300.0;
    world.players[bot].y = 0.0;
    world.players[bot].health = 100.0;
    world.packs.push(SimPack {
        id: "goal".to_string(),
        x: 300.0,
        y: 0.0,
        heal_amount: ARENA.health_pack_heal,
        expires_at: ARENA.match_duration_ms,
    });
    step_for(&mut world, 6.0);
    assert!(
        world.players[bot].x > 50.0,
        "bot did not get around the wall: ({}, {})",
        world.players[bot].x,
        world.players[bot].y
    );
}

#[test]
fn ai_dodges_a_collision_course_bullet() {
    let mut world = World::new(2);
    add_human(&mut world, "human");
    let bot = add_bot(&mut world, "bot", AiDifficulty::Hard);
    world.start_match();
    world.packs.clear();
    world.players[0].x = 800.0;
    world.players[0].y = 0.0;
    world.players[bot].x = 0.0;
    world.players[bot].y = 0.0;
    world.bullets.push(SimBullet {
        transformed: false,
        frozen: false,
        route: Vec::new(),
        acceleration: Default::default(),
        next_route_at: 0.,
        fired_at: 0.,
        travel: 0.,
        launch_roof: None,
        z: 0.,
        vz: 0.,
        id: "threat".to_string(),
        owner_id: "human".to_string(),
        weapon_index: 2,
        x: -200.0,
        y: 0.0,
        vx: 900.0,
        vy: 0.0,
        damage: 15.0,
        radius: 5.0,
        dies_at: 10_000.0,
    });
    let ai = &mut world.players[bot].ai;
    ai.dodge_threat_id = Some("threat".to_string());
    ai.dodge_react_at = 0.0;
    ai.dodge_will = true;
    ai.block_will = false;
    world.server_time = 1_000.0;
    world.update_ai(0.016);
    assert!(
        world.players[bot].input.move_y.abs() > 0.4,
        "bot did not dodge: {:?}",
        world.players[bot].input
    );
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
#[ignore = "AI tuning benchmark; run with --ignored --nocapture"]
fn ai_match_benchmark() {
    let difficulties = [
        AiDifficulty::Easy,
        AiDifficulty::Normal,
        AiDifficulty::Hard,
        AiDifficulty::Normal,
        AiDifficulty::Hard,
        AiDifficulty::Easy,
    ];
    let mut total_shots = 0usize;
    let mut total_hits = 0usize;
    let mut total_damage = 0.0;
    let mut total_packs = 0usize;
    let mut total_stuck = 0usize;
    let mut total_seconds = 0.0;

    for seed in 0..4u64 {
        let mut world = World::with_seed(difficulties.len(), 1_000 + seed);
        for (index, difficulty) in difficulties.iter().enumerate() {
            let id = format!("bot{index}");
            let bot = add_bot(&mut world, &id, *difficulty);
            world.players[bot].name = format!("Bot {index}");
        }
        world.regenerate_map();
        world.start_match();
        let mut steps = 0usize;
        let mut last_positions: Vec<(f64, f64)> = world
            .players
            .iter()
            .map(|player| (player.x, player.y))
            .collect();
        let mut shots = 0usize;
        let mut hits = 0usize;
        let mut damage = 0.0;
        let mut packs = 0usize;
        let mut stuck = 0usize;

        while world.status == GameStatus::Playing && steps < 180 * 60 {
            world.step(STEP);
            steps += 1;
            for event in world.drain_events() {
                match event {
                    SimEvent::Shot { .. } | SimEvent::Melee { .. } => shots += 1,
                    SimEvent::Damage { amount, .. } => {
                        hits += 1;
                        damage += amount;
                    }
                    SimEvent::PackPickup { .. } => packs += 1,
                    _ => {}
                }
            }
            if steps.is_multiple_of(60) {
                for (index, player) in world.players.iter().enumerate() {
                    if player.is_dead {
                        last_positions[index] = (player.x, player.y);
                        continue;
                    }
                    let (last_x, last_y) = last_positions[index];
                    if distance(last_x, last_y, player.x, player.y) < 5.0 {
                        stuck += 1;
                    }
                    last_positions[index] = (player.x, player.y);
                }
            }
        }

        let seconds = steps as f64 * STEP;
        total_shots += shots;
        total_hits += hits;
        total_damage += damage;
        total_packs += packs;
        total_stuck += stuck;
        total_seconds += seconds;
        println!(
            "seed {seed}: {seconds:.1}s shots={shots} hits={hits} damage={damage:.0} packs={packs} stuck-samples={stuck}"
        );
    }

    println!(
        "TOTAL: {:.1}s matches, shots={total_shots}, hits={total_hits}, hit-rate={:.0}%, damage={total_damage:.0}, packs={total_packs}, stuck-samples={total_stuck}",
        total_seconds,
        total_hits as f64 / total_shots.max(1) as f64 * 100.0
    );
    assert!(total_shots > 0, "AI never fired");
}

#[test]
fn input_timeout_keeps_the_selected_weapon() {
    let mut world = make_fixture();
    world.set_input(
        "attacker",
        1,
        &MoveInput {
            weapon_index: 3,
            ..Default::default()
        },
    );
    step_for(&mut world, 0.7);
    assert_eq!(world.players[0].weapon_index, 3);
    assert_eq!(world.players[0].input.weapon_index, 3);
}

#[test]
fn shotgun_fires_a_fan_for_one_shell() {
    let mut world = make_fixture();
    place_duel(&mut world);
    world.players[0].weapon_index = 1;
    world.players[0].input.attack = true;
    world.try_attack(0, get_weapon(1));
    world.try_attack(0, get_weapon(1));
    assert_eq!(world.players[0].ammo[1], 4.);
    assert_eq!(world.bullets.len(), 7);
    assert!(world.bullets.windows(2).all(|p| p[0].vy < p[1].vy));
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
    assert_eq!(world.players[1].health, ARENA.max_health - 18.0);
}

#[test]
fn projectile_hit_applies_weapon_damage() {
    let mut world = make_fixture();
    place_duel(&mut world);
    fire_pistol(&mut world);
    step_for(&mut world, 0.3);
    assert_eq!(world.players[1].health, ARENA.max_health - 18.0);
    assert!(world.bullets.is_empty());
}

#[test]
fn blocking_halves_projectile_damage() {
    let mut world = make_fixture();
    place_duel(&mut world);
    world.set_input(
        "target",
        1,
        &MoveInput {
            block: true,
            ..Default::default()
        },
    );
    fire_pistol(&mut world);
    step_for(&mut world, 0.3);
    assert_eq!(world.players[1].health, ARENA.max_health - 9.0);
}

#[test]
fn kill_credits_attacker_and_respawns_target() {
    let mut world = make_fixture();
    place_duel(&mut world);
    world.players[1].health = 10.0;
    fire_pistol(&mut world);
    step_for(&mut world, 0.3);

    assert!(world.players[1].is_dead);
    assert_eq!(world.players[0].kills, 1);
    assert_eq!(world.players[1].deaths, 1);
    assert_eq!(world.kill_feed.len(), 1);
    let events = world.drain_events();
    assert!(events.iter().any(|event| matches!(
        event,
        SimEvent::Death { player_id, .. } if player_id == "target"
    )));

    world.set_input(
        "attacker",
        2,
        &MoveInput {
            weapon_index: 2,
            ..Default::default()
        },
    );
    step_for(&mut world, ARENA.respawn_ms / 1000.0 + 0.2);
    let events = world.drain_events();
    assert!(!world.players[1].is_dead);
    assert_eq!(world.players[1].health, ARENA.max_health);
    assert!(events.iter().any(|event| matches!(
        event,
        SimEvent::Respawn { player_id, .. } if player_id == "target"
    )));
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
fn health_packs_heal_wounded_players_only() {
    let mut world = make_fixture();
    world.packs.clear();
    world.packs.push(SimPack {
        id: "wounded".to_string(),
        x: world.players[0].x,
        y: world.players[0].y,
        heal_amount: ARENA.health_pack_heal,
        expires_at: ARENA.match_duration_ms,
    });
    world.packs.push(SimPack {
        id: "full".to_string(),
        x: world.players[1].x,
        y: world.players[1].y,
        heal_amount: ARENA.health_pack_heal,
        expires_at: ARENA.match_duration_ms,
    });
    world.players[0].health = 50.0;
    world.step(STEP);
    assert_eq!(world.players[0].health, 50.0 + ARENA.health_pack_heal);
    assert!(world.packs.iter().all(|pack| pack.id != "wounded"));
    assert!(world.packs.iter().any(|pack| pack.id == "full"));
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
fn obstacles_stop_player_movement() {
    let mut world = make_fixture();
    place_duel(&mut world);
    world.players[1].x = 600.0;
    world.obstacles = vec![Obstacle {
        kind: "rock",
        x: 100.0,
        y: 0.0,
        width: 40.0,
        height: 300.0,
    }];
    world.set_input(
        "attacker",
        1,
        &MoveInput {
            move_x: 1.0,
            ..Default::default()
        },
    );
    step_for(&mut world, 1.0);
    assert!(world.players[0].x <= 80.0 - ARENA.player_radius + 0.01);
    assert!(world.players[0].x > 50.0);
}

#[test]
fn obstacles_block_bullets() {
    let mut world = make_fixture();
    place_duel(&mut world);
    world.players[1].x = 300.0;
    world.obstacles = vec![Obstacle {
        kind: "rock",
        x: 150.0,
        y: 0.0,
        width: 40.0,
        height: 200.0,
    }];
    fire_pistol(&mut world);
    world.step(STEP);
    world.players[0].input.attack = false;
    step_for(&mut world, 0.5);
    assert_eq!(world.players[1].health, ARENA.max_health);
    assert!(world.bullets.is_empty());
}

#[test]
fn generated_map_avoids_spawn_points() {
    let map = crate::sim::map::generate_map();
    assert!(!map.obstacles.is_empty());
    for pad in crate::sim::config::spawn_points() {
        for obstacle in &map.obstacles {
            let distance = crate::sim::geometry::point_rect_distance(
                pad.x,
                pad.y,
                obstacle.x,
                obstacle.y,
                obstacle.width / 2.0,
                obstacle.height / 2.0,
            );
            assert!(distance >= 135.0, "spawn pad blocked by obstacle");
        }
    }
    for (index, obstacle) in map.obstacles.iter().enumerate() {
        for other in map.obstacles.iter().skip(index + 1) {
            let overlap = (obstacle.x - other.x).abs() < (obstacle.width + other.width) / 2.0
                && (obstacle.y - other.y).abs() < (obstacle.height + other.height) / 2.0;
            assert!(!overlap, "obstacles overlap");
        }
    }
}

#[test]
fn start_match_keeps_the_generated_map() {
    let mut world = make_fixture();
    world.regenerate_map();
    let count = world.obstacles.len();
    world.start_match();
    assert_eq!(world.obstacles.len(), count);
    assert!(
        world.packs.len() >= ARENA.initial_health_packs.min(ARENA.max_health_packs),
        "packs: {}, obstacles: {}",
        world.packs.len(),
        world.obstacles.len()
    );
    for pack in &world.packs {
        assert!(world.obstacles.iter().all(|obstacle| {
            !crate::sim::geometry::circle_rect_overlap(
                pack.x,
                pack.y,
                ARENA.health_pack_radius,
                obstacle.x,
                obstacle.y,
                obstacle.width / 2.0,
                obstacle.height / 2.0,
            )
        }));
    }
}

#[test]
fn machine_gun_consumes_one_round_per_shot() {
    let mut world = make_fixture();
    place_duel(&mut world);
    world.set_input(
        "attacker",
        1,
        &MoveInput {
            weapon_index: 3,
            aim: 0.0,
            attack: true,
            ..Default::default()
        },
    );
    step_for(&mut world, 0.2);
    assert_eq!(world.players[0].ammo[3], 29.0);
}

#[test]
fn shop_sells_upgrades_shields_and_vehicles() {
    let mut world = make_fixture();
    world.regenerate_map();
    world.start_match();
    world.players[0].x = 0.0;
    world.players[0].y = 0.0;
    world.players[0].gold = 100;
    assert!(world.buy_shop_item("attacker", "damage"));
    assert_eq!((world.players[0].level, world.players[0].gold), (1, 90));
    assert!(world.buy_shop_item("attacker", "vitality"));
    assert_eq!(world.players[0].vitality_level, 1);
    assert_eq!(world.players[0].max_health, ARENA.max_health + 25.0);
    assert_eq!(world.players[0].health, ARENA.max_health + 25.0);
    world.players[0].health = 100.0;
    assert!(!world.buy_shop_item("attacker", "heal"));
    assert!(world.buy_shop_item("attacker", "shield"));
    assert_eq!(world.players[0].shield, 50);
    assert!(!world.buy_shop_item("attacker", "shield"));
    assert!(world.buy_shop_item("attacker", "tank"));
    assert!(world.players[0].driving);
    assert_eq!(world.players[0].vehicle_kind, Some(VehicleKind::Tank));
    assert_eq!(world.players[0].vehicle_seat, Some(VehicleSeat::Driver));
    assert!(!world.buy_shop_item("attacker", "heli"));
    world.players[0].x = 500.0;
    world.players[0].gold = 100;
    assert!(!world.buy_shop_item("attacker", "damage"));
}

#[test]
fn buggy_carries_two_players_and_promotes_the_passenger() {
    let mut world = make_fixture();
    world.regenerate_map();
    world.start_match();
    let buggy = &world.vehicles[0];
    world.players[0].x = buggy.x;
    world.players[0].y = buggy.y;
    world.players[1].x = buggy.x + 10.;
    world.players[1].y = buggy.y;
    world.handle_vehicle_interact(0);
    assert_eq!(world.vehicles[0].driver_id.as_deref(), Some("attacker"));
    world.handle_vehicle_interact(1);
    assert_eq!(world.vehicles[0].passenger_id.as_deref(), Some("target"));
    assert_eq!(world.players[1].vehicle_seat, Some(VehicleSeat::Passenger));
    world.players[0].input = MoveInput {
        move_x: 1.0,
        ..Default::default()
    };
    world.step(STEP);
    assert!(world.players[0].x > -1300.0, "driver should move the buggy");
    assert_eq!(world.players[0].x, world.players[1].x);
    assert_eq!(world.players[0].y, world.players[1].y);
    world.vehicles[0].speed = 180.0;
    world.vehicles[0].turn_rate = 0.4;
    world.handle_vehicle_interact(0);
    assert!(!world.players[0].driving);
    assert_eq!(world.players[1].vehicle_seat, Some(VehicleSeat::Driver));
    assert_eq!(world.vehicles[0].driver_id.as_deref(), Some("target"));
    assert_eq!(world.vehicles[0].speed, 180.0);
    assert_eq!(world.vehicles[0].turn_rate, 0.4);
    world.handle_vehicle_interact(1);
    assert!(!world.players[1].driving);
    assert_eq!(world.vehicles[0].speed, 0.0);
    assert_eq!(world.vehicles[0].turn_rate, 0.0);
}

#[test]
fn tank_fires_its_cannon_without_using_personal_ammo() {
    let mut world = make_fixture();
    world.regenerate_map();
    world.start_match();
    world.players[0].x = 0.0;
    world.players[0].y = 0.0;
    world.players[0].gold = 100;
    assert!(world.buy_shop_item("attacker", "tank"));
    let tank_id = world.players[0].vehicle_id.clone().unwrap();
    let tank_index = world
        .vehicles
        .iter()
        .position(|vehicle| vehicle.id == tank_id)
        .unwrap();
    world.vehicles[tank_index].aim = std::f64::consts::PI;
    world.players[1].x = 180.0;
    world.players[1].y = 0.0;
    world.players[1].protected_until = 0.0;
    let ammo = world.players[0].ammo[2];
    world.players[0].input = MoveInput {
        weapon_index: 2,
        aim: 0.0,
        attack: true,
        ..Default::default()
    };
    world.step(STEP);
    assert!(world
        .bullets
        .iter()
        .any(|bullet| bullet.owner_id == "attacker"
            && bullet.weapon_index == VEHICLE_WEAPON_INDEX
            && bullet.vx > 0.0));
    assert_eq!(world.players[0].ammo[2], ammo);
    step_for(&mut world, 0.4);
    assert!(world.players[1].health < ARENA.max_health);
}

#[test]
fn helicopter_flies_over_walls_and_must_land_to_refuel() {
    let mut world = make_fixture();
    world.regenerate_map();
    world.start_match();
    world.players[0].x = 0.0;
    world.players[0].y = 0.0;
    world.players[0].gold = 100;
    world.monsters.clear();
    world.trees.clear();
    world.obstacles = vec![Obstacle {
        kind: "rock",
        x: 100.0,
        y: 0.0,
        width: 40.0,
        height: 200.0,
    }];
    assert!(world.buy_shop_item("attacker", "heli"));
    world.players[0].input = MoveInput {
        move_x: 1.0,
        ..Default::default()
    };
    step_for(&mut world, 0.6);
    assert!(world.players[0].driving);
    assert!(
        world.players[0].x > 130.0,
        "helicopter should fly over the wall"
    );
    let vehicle_id = world.players[0].vehicle_id.clone().unwrap();
    let vi = world
        .vehicles
        .iter()
        .position(|vehicle| vehicle.id == vehicle_id)
        .unwrap();
    world.vehicles[vi].fuel = 0.01;
    step_for(&mut world, 0.2);
    assert!(!world.players[0].driving);
    assert!(world.events.iter().any(|event| matches!(
        event,
        SimEvent::VehicleOutOfFuel { player_id } if player_id == "attacker"
    )));
    world.players[0].input = MoveInput::default();
    world.handle_vehicle_interact(0);
    assert!(
        !world.players[0].driving,
        "empty helicopter must refuel before reuse"
    );
    step_for(&mut world, 4.1);
    world.handle_vehicle_interact(0);
    assert!(world.players[0].driving);
}

#[test]
fn moving_vehicles_ram_enemies() {
    let mut world = make_fixture();
    world.players[0].x = 0.0;
    world.players[0].y = 0.0;
    world.players[0].gold = 100;
    assert!(world.buy_shop_item("attacker", "buggy"));
    world.players[1].x = 140.0;
    world.players[1].y = 0.0;
    world.players[1].protected_until = 0.0;
    world.players[0].input = MoveInput {
        move_x: 1.0,
        aim: 0.0,
        ..Default::default()
    };
    step_for(&mut world, 0.7);
    assert!(world.players[1].health < ARENA.max_health);
    assert!(
        world.players[1].x > 140.0 + 80.0,
        "ram should launch the target away: x={}",
        world.players[1].x
    );
    assert!(
        world.players[1].y.abs() < 1.0,
        "ram direction should follow the away vector"
    );
    assert!(world.events.iter().any(|event| matches!(
        event,
        SimEvent::Damage {
            target_id,
            attacker_id,
            weapon_index,
            ..
        } if target_id == "target"
            && attacker_id == "attacker"
            && *weapon_index == VEHICLE_RAM_WEAPON_INDEX
    )));
}

#[test]
fn moving_vehicles_ram_and_launch_monsters() {
    let mut world = make_fixture();
    world.players[0].x = 0.0;
    world.players[0].y = 0.0;
    world.players[0].gold = 100;
    world.players[1].x = 1800.0;
    world.players[1].y = 1500.0;
    world.monsters.clear();
    world.monsters.push(Monster {
        id: "wild-test".to_string(),
        kind: MonsterKind::DeepOne,
        ranged: false,
        x: 58.0,
        y: 0.0,
        home: Point { x: 58.0, y: 0.0 },
        health: 500.0,
        max_health: 500.0,
        ..Monster::default()
    });
    assert!(world.buy_shop_item("attacker", "buggy"));
    let vehicle_id = world.players[0].vehicle_id.clone().unwrap();
    let vi = world
        .vehicles
        .iter()
        .position(|vehicle| vehicle.id == vehicle_id)
        .unwrap();
    world.vehicles[vi].aim = 0.0;
    world.vehicles[vi].speed = 200.0;
    world.vehicles[vi].turn_rate = 0.0;
    world.vehicles[vi].ram_ready_at = 0.0;
    world.players[0].input = MoveInput {
        move_x: 1.0,
        ..Default::default()
    };
    step_for(&mut world, 0.25);
    let monster = &world.monsters[0];
    assert!(
        monster.health < 500.0,
        "ram should damage a monster: {}",
        monster.health
    );
    assert!(
        monster.x > 120.0,
        "ram should launch the monster forward: {}",
        monster.x
    );
    assert!(world.events.iter().any(|event| matches!(
        event,
        SimEvent::Damage {
            target_id,
            attacker_id,
            weapon_index,
            ..
        } if target_id == "wild-test"
            && attacker_id == "attacker"
            && *weapon_index == VEHICLE_RAM_WEAPON_INDEX
    )));
}

#[test]
fn ram_launch_distance_grows_with_impact_speed() {
    let launch_distance = |speed: f64| -> f64 {
        let mut world = make_fixture();
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[0].gold = 100;
        world.monsters.clear();
        world.trees.clear();
        assert!(world.buy_shop_item("attacker", "buggy"));
        let vehicle_id = world.players[0].vehicle_id.clone().unwrap();
        let vi = world
            .vehicles
            .iter()
            .position(|vehicle| vehicle.id == vehicle_id)
            .unwrap();
        world.vehicles[vi].aim = 0.0;
        world.vehicles[vi].speed = speed;
        world.vehicles[vi].turn_rate = 0.0;
        world.vehicles[vi].ram_ready_at = 0.0;
        world.players[1].x = 55.0;
        world.players[1].y = 0.0;
        world.players[1].health = 10_000.0;
        world.players[1].max_health = 10_000.0;
        world.players[1].protected_until = 0.0;
        step_for(&mut world, 0.2);
        world.players[1].x - 55.0
    };
    let slow = launch_distance(150.0);
    let fast = launch_distance(VehicleKind::Buggy.max_forward_speed());
    assert!(slow > 60.0, "slow ram should still launch: {slow}");
    assert!(
        fast > slow + 80.0,
        "faster ram must launch farther: slow={slow}, fast={fast}"
    );
}

#[test]
fn moving_vehicle_keeps_pushing_target_ahead() {
    let mut world = make_fixture();
    world.players[0].x = 0.0;
    world.players[0].y = 0.0;
    world.players[0].gold = 100;
    world.monsters.clear();
    world.trees.clear();
    assert!(world.buy_shop_item("attacker", "buggy"));
    let vehicle_id = world.players[0].vehicle_id.clone().unwrap();
    let vi = world
        .vehicles
        .iter()
        .position(|vehicle| vehicle.id == vehicle_id)
        .unwrap();
    world.vehicles[vi].aim = 0.0;
    world.vehicles[vi].speed = 260.0;
    world.vehicles[vi].turn_rate = 0.0;
    world.vehicles[vi].ram_ready_at = 1.0e12;
    world.players[1].x = 45.0;
    world.players[1].y = 0.0;
    world.players[1].health = 10_000.0;
    world.players[1].max_health = 10_000.0;
    world.players[1].protected_until = 0.0;
    world.players[0].input = MoveInput {
        move_x: 1.0,
        ..Default::default()
    };
    step_for(&mut world, 0.4);
    let vehicle_x = world
        .vehicles
        .iter()
        .find(|vehicle| vehicle.id == vehicle_id)
        .unwrap()
        .x;
    let target = &world.players[1];
    assert!(
        target.x > vehicle_x + 50.0,
        "target must stay pinned ahead of bumper: vehicle={vehicle_x}, target={}",
        target.x
    );
    assert!(
        target.x > 150.0,
        "vehicle should carry target forward: {}",
        target.x
    );
    assert_eq!(target.health, 10_000.0);
}

#[test]
fn drivers_can_attack_with_personal_weapons() {
    for kind in ["buggy", "horse", "heli"] {
        let mut world = make_fixture();
        world.players[0].x = 0.0;
        world.players[0].y = 0.0;
        world.players[0].gold = 100;
        assert!(world.buy_shop_item("attacker", kind), "{kind}");
        world.players[1].x = 400.0;
        world.players[1].y = 0.0;
        world.players[1].protected_until = 0.0;
        world.players[0].input = MoveInput {
            weapon_index: 2,
            aim: 0.0,
            slope: -world.players[0].z / 400.,
            attack: true,
            ..Default::default()
        };
        step_for(&mut world, 0.85);
        assert!(
            world.players[1].health < ARENA.max_health,
            "{kind} driver should be able to shoot"
        );
    }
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
fn ramming_fells_trees_but_spares_rock_and_slow_contact() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.start_match();
    w.obstacles.clear();
    w.players[0].gold = 100;
    w.players[0].x = 0.;
    w.players[0].y = 0.;
    assert!(w.buy_shop_item("attacker", "buggy"));
    let vi = w.vehicle_index_for_player(0).unwrap();
    let v = &mut w.vehicles[vi];
    v.aim = 0.;
    v.speed = 30.;
    let x = v.x + v.kind.body_radius() + 22.;
    let y = v.y;
    w.trees.truncate(1);
    w.trees[0].x = x;
    w.trees[0].y = y;
    w.obstacles.push(Obstacle {
        kind: "pine",
        x,
        y,
        width: 40.,
        height: 40.,
    });
    w.ram_scenery(0, STEP);
    assert_eq!(w.obstacles.len(), 1);
    assert!(w.trees[0].health > 0.);
    w.vehicles[vi].speed = 240.;
    w.ram_scenery(0, STEP);
    assert!(w.map().obstacles.is_empty());
    assert_eq!(w.trees[0].health, 0.);
    assert!(w
        .events
        .iter()
        .any(|e| matches!(e, SimEvent::CoverDestroyed { kind: "pine", .. })));
    w.obstacles.push(Obstacle {
        kind: "rock",
        x,
        y,
        width: 40.,
        height: 40.,
    });
    w.ram_scenery(0, STEP);
    assert_eq!(w.obstacles.len(), 1);
}

#[test]
fn rocket_only_breaks_first_cover() {
    let mut w = make_fixture();
    w.players[0].x = 0.;
    w.players[0].y = 0.;
    w.players[0].aim = 0.;
    for x in [80., 130.] {
        w.obstacles.push(Obstacle {
            kind: "rock",
            x,
            y: 0.,
            width: 30.,
            height: 30.,
        });
    }
    w.spawn_bullet(0, get_weapon(6));
    w.update_bullets(0.25);
    assert_eq!(w.obstacles.len(), 1);
    assert_eq!(w.obstacles[0].x, 130.);
}

#[test]
fn lethal_vehicle_blast_spares_both_seats() {
    let mut w = make_fixture();
    w.players[0].gold = 100;
    w.players[0].x = 0.;
    w.players[0].y = 0.;
    assert!(w.buy_shop_item("attacker", "buggy"));
    let vi = w.vehicle_index_for_player(0).unwrap();
    w.assign_seat(1, vi, VehicleSeat::Passenger);
    w.vehicles[vi].health = 1.;
    let (x, y) = (w.vehicles[vi].x, w.vehicles[vi].y);
    w.add_player(AddPlayerOptions {
        id: "third".into(),
        name: "third".into(),
        color: 0,
        is_ai: false,
        is_host: None,
        connected: Some(true),
        spawn_index: None,
    });
    w.spawn_bullet(2, get_weapon(6));
    let b = w.bullets.pop().unwrap();
    let hp = [w.players[0].health, w.players[1].health];
    w.explode(&b, x, y);
    for (i, h) in hp.into_iter().enumerate() {
        assert_eq!(w.players[i].health, h);
        assert!(!w.players[i].driving);
    }
}

#[test]
fn three_stalls_and_one_elite_are_clear_on_both_islands() {
    let mut w = make_fixture();

    w.regenerate_map();
    w.start_match();
    let shops = w.get_snapshot().shops;
    assert_eq!(shops.len(), 3);
    for p in shops {
        assert!(
            w.obstacles.iter().all(|o| !circle_rect_overlap(
                p.x,
                p.y,
                62.,
                o.x,
                o.y,
                o.width / 2.,
                o.height / 2.
            )),
            "blocked stall {p:?}"
        );
        assert!(w.houses.iter().all(|o| !circle_rect_overlap(
            p.x,
            p.y,
            62.,
            o.x,
            o.y,
            o.width / 2.,
            o.height / 2.
        )));
        w.players[0].x = p.x;
        w.players[0].y = p.y;
        w.players[0].shield = 0;
        w.players[0].gold = 10;
        assert!(w.buy_shop_item("attacker", "shield"));
        assert_eq!(w.players[0].gold, 0);
    }
    let bosses: Vec<_> = w
        .monsters
        .iter()
        .filter(|m| m.kind == MonsterKind::Shoggoth)
        .collect();
    assert_eq!(bosses.len(), 1);
    let boss = bosses[0];
    assert!(boss.kind.radius() > ARENA.player_radius * 2.);
    assert!(w.obstacles.iter().all(|o| !circle_rect_overlap(
        boss.x,
        boss.y,
        boss.kind.radius(),
        o.x,
        o.y,
        o.width / 2.,
        o.height / 2.
    )));
}

#[test]
fn elite_warns_before_slam_and_drops_loot_once() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.start_match();
    w.monsters.retain(|m| m.kind == MonsterKind::Shoggoth);
    let m = &w.monsters[0];
    w.players[0].x = m.x - 150.;
    w.players[0].y = m.y;
    w.players[0].protected_until = 0.;
    w.update_monsters(STEP);
    assert_eq!(w.strikes.len(), 1);
    assert_eq!(w.strikes[0].kind, 3);
    w.resolve_strikes();
    assert_eq!(w.players[0].health, ARENA.max_health);
    w.server_time += 900.;
    w.resolve_strikes();
    assert_eq!(w.players[0].health, ARENA.max_health - 64.);
    for _ in 0..2 {
        w.hurt_monster(0, "attacker", 4, 600.);
    }
    assert_eq!(w.coins.len(), 6);
    assert_eq!((w.players[0].shield, w.players[0].barrage), (50, 1));
}

#[test]
fn shield_absorbs_first_and_damage_upgrade_costs_escalate() {
    let mut w = make_fixture();
    w.players[0].x = 0.;
    w.players[0].y = 0.;
    assert_eq!(w.players[0].gold, 10);
    assert!(w.buy_shop_item("attacker", "shield"));
    w.apply_damage("target", "Target", 0, get_weapon(2), 18., 1., 0.);
    assert_eq!(w.players[0].shield, 32);
    assert_eq!(w.players[0].health, ARENA.max_health);
    w.apply_damage("target", "Target", 0, get_weapon(2), 42., 1., 0.);
    assert_eq!(w.players[0].health, ARENA.max_health - 10.);
    w.players[0].gold = 60;
    for remaining in [50, 30, 0] {
        assert!(w.buy_shop_item("attacker", "damage"));
        assert_eq!(w.players[0].gold, remaining);
    }
    w.server_time = 19995.;
    w.step(STEP);
    assert_eq!(w.players[0].gold, 5);
}

#[test]
fn aimed_barrage_has_one_ammo_cost_five_delayed_hits_and_resets() {
    let mut w = make_fixture();
    w.players[0].x = 0.;
    w.players[0].y = 0.;
    w.players[0].gold = 35;
    assert!(w.buy_shop_item("attacker", "barrage"));
    assert!(w.buy_shop_item("attacker", "frenzy"));
    w.players[0].weapon_index = 6;
    w.players[0].input = MoveInput {
        attack: true,
        weapon_index: 6,
        throw_range: 310.,
        ..Default::default()
    };
    w.players[1].x = 310.;
    w.players[1].y = 0.;
    w.obstacles.push(Obstacle {
        kind: "rock",
        x: 120.,
        y: 0.,
        width: 40.,
        height: 40.,
    });
    w.try_attack(0, get_weapon(6));
    assert_eq!(w.strikes.len(), 5);
    assert_eq!(w.strikes[0].target.x, 310.);
    assert_eq!(
        (
            w.players[0].ammo[6],
            w.players[0].barrage,
            w.players[0].frenzy
        ),
        (1., 0, 7)
    );
    assert_eq!(w.players[0].next_attack_at, get_weapon(6).cooldown_ms * 0.6);
    assert_eq!(w.players[1].health, ARENA.max_health);
    w.server_time = 1200.;
    w.resolve_strikes();
    assert_eq!(w.strikes.len(), 4);
    assert_eq!(w.players[1].health, ARENA.max_health - 82.);
    w.start_match();
    assert!(w.strikes.is_empty());
    assert_eq!(w.players[0].frenzy, 0);
}

#[test]
fn storm_spends_only_on_block_press_with_nearby_target() {
    let mut w = make_fixture();
    w.players[0].x = 0.;
    w.players[0].y = 0.;
    w.players[0].storm = 2;
    w.players[1].x = 900.;
    w.players[1].y = 0.;
    w.players[0].input.block = true;
    w.interactions(0);
    assert_eq!(w.players[0].storm, 2);
    w.players[1].x = 200.;
    w.interactions(0);
    assert!(w.strikes.is_empty());
    w.players[0].input.block = false;
    w.interactions(0);
    w.players[0].input.block = true;
    w.interactions(0);
    assert_eq!(w.players[0].storm, 1);
    assert_eq!(w.strikes.len(), 1);
    w.players[1].x = 500.;
    w.server_time = 600.;
    w.resolve_strikes();
    assert_eq!(w.players[1].health, ARENA.max_health);
}

#[test]
fn ladder_round_trip_keeps_player_on_roof_and_out_of_loot() {
    let mut w = make_fixture();
    w.regenerate_map();
    for h in w.houses.clone() {
        let top = crate::sim::map::roof_height(&h);
        let p = &mut w.players[0];
        p.x = h.x + 85.;
        p.y = h.y + 135.;
        p.input.interact = true;
        w.interactions(0);
        assert!(w.step_ladder(0, 0.25));
        assert_eq!(w.get_snapshot().players[0].z, 45.);
        w.players[0].input.interact = false;
        w.interactions(0);
        assert!(w.step_ladder(0, 2.));
        assert_eq!(w.players[0].z, top);
        w.players[0].input.move_y = 1.;
        w.update_player(0, 0.2);
        assert_eq!(w.players[0].y, h.y + 59.);
        w.players[0].input.interact = true;
        w.interactions(0);
        assert!(w.step_ladder(0, 2.));
        assert_eq!((w.players[0].y, w.players[0].z), (h.y + 135., 0.));
        w.players[0].input = MoveInput::default();
        w.interactions(0);
    }
    assert!(w.searched_houses.is_empty());
}

#[test]
fn elevated_fire_needs_correct_pitch_and_cannot_hit_through_floors() {
    let mut w = make_fixture();
    w.players[0].x = 0.;
    w.players[0].y = 0.;
    w.players[0].z = 240.;
    w.players[1].x = 400.;
    w.players[1].y = 0.;
    for pitch in [0., -0.6] {
        w.players[0].input.slope = pitch;
        w.spawn_bullet(0, get_weapon(2));
        for _ in 0..56 {
            w.update_bullets(STEP);
        }
        assert_eq!(w.players[1].health < ARENA.max_health, pitch != 0.);
    }
    let hp = w.players[1].health;
    w.blast_at("attacker", 6, 80., 400., 0., 240.);
    assert_eq!(w.players[1].health, hp);
}

#[test]
fn trench_covers_a_player_from_level_fire() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.players[0].x = 525.;
    w.players[0].y = 130.;
    w.players[0].aim = std::f64::consts::FRAC_PI_2;
    w.players[1].x = 525.;
    w.players[1].y = 510.;
    w.update_player(1, STEP);
    assert_eq!(w.players[1].z, -32.);
    for slope in [0., -32. / 380.] {
        w.players[0].input.slope = slope;
        w.spawn_bullet(0, get_weapon(2));
        for _ in 0..60 {
            w.update_bullets(STEP);
        }
        assert_eq!(w.players[1].health < ARENA.max_health, slope < 0.);
    }
}

#[test]
fn roof_blocks_downward_fire_into_its_own_interior() {
    let mut w = make_fixture();
    w.regenerate_map();
    let h = &w.houses[0];
    w.players[0].x = h.x - 70.;
    w.players[0].y = h.y;
    w.players[0].z = h.roof_height;
    w.players[0].input.slope = -h.roof_height / 140.;
    w.players[1].x = h.x + 70.;
    w.players[1].y = h.y;
    w.spawn_bullet(0, get_weapon(4));
    for _ in 0..12 {
        w.update_bullets(STEP);
    }
    assert_eq!(w.players[1].health, ARENA.max_health);
    assert!(w.bullets.is_empty());
}

#[test]
fn damaged_bay_releases_rooftop_and_removes_only_its_walls() {
    let mut w = make_fixture();
    w.regenerate_map();
    let h = w.houses[2].clone();
    let (x, y) = (h.x + 85., h.y + 60.);
    let p = &mut w.players[0];
    p.x = x;
    p.y = y;
    p.z = h.roof_height;
    w.structural_hit(x, y, 82., true);
    assert!(w.houses[2].integrity[3] > 0 && w.houses[2].integrity[3] < 100);
    assert_eq!(w.players[0].z, h.roof_height);
    w.structural_hit(x, y, 82., true);
    let map = w.map();
    assert_eq!(map.houses[2].integrity[3], 0);
    assert!(w.players[0].flight.is_some());
    step_for(&mut w, 0.85);
    assert!(map.houses[2].integrity[..3].iter().all(|hp| *hp > 0));
    assert_eq!(w.players[0].z, 0.);
    assert!(!map.obstacles.iter().any(|o| o.kind == "wall"
        && o.x > h.x
        && o.x <= h.x + 140.
        && o.y > h.y
        && o.y <= h.y + 100.));
    assert!(w
        .events
        .iter()
        .any(|e| matches!(e,SimEvent::BuildingDamaged{house,section:3} if house.integrity[3]==0)));
    w.regenerate_map();
    assert_eq!(w.houses[2].integrity, [100; 4]);
}

#[test]
fn projectiles_keep_weapon_velocity_and_burst_spread_resets() {
    let mut w = make_fixture();
    w.players[0].aim = 0.;
    for (index, speed, cooldown) in [
        (1, 575., 900.),
        (2, 525., 360.),
        (3, 700., 105.),
        (4, 1300., 2350.),
        (7, 900., 2300.),
    ] {
        let weapon = get_weapon(index);
        assert_eq!(weapon.cooldown_ms, cooldown);
        w.spawn_bullet(0, weapon);
        assert_eq!(w.bullets.len(), if index == 1 { 7 } else { 1 });
        for (i, b) in w.bullets.drain(..).enumerate() {
            assert!((b.vx.hypot(b.vy) - speed).abs() < 1e-6);
            let angle = b.vy.atan2(b.vx).to_degrees();
            assert!(angle.abs() <= weapon.spread_deg);
            if index == 1 {
                let sector = (angle + 13.) * 7. / 26.;
                assert!((i as f64..=i as f64 + 1.).contains(&sector));
            }
        }
    }
    for _ in 0..8 {
        w.server_time += 105.;
        w.spawn_bullet(0, get_weapon(3));
    }
    assert_eq!(w.players[0].burst_count, 6);
    w.server_time += 250.;
    w.spawn_bullet(0, get_weapon(3));
    assert_eq!(w.players[0].burst_count, 1);
}

#[test]
fn all_mode_pads_are_clear_and_spaced() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.start_match();
    for mode in [GameMode::Ffa, GameMode::Team, GameMode::Zombie] {
        for team in [1, 2] {
            let pads = island_rules::pads(mode, team);
            for (i, p) in pads.iter().enumerate() {
                for o in &w.obstacles {
                    assert!(
                        super::super::geometry::point_rect_distance(
                            p.x,
                            p.y,
                            o.x,
                            o.y,
                            o.width / 2.,
                            o.height / 2.
                        ) >= 90.,
                        "{p:?} near {o:?}"
                    );
                }
                assert!(
                    w.vehicles
                        .iter()
                        .all(|v| distance(p.x, p.y, v.x, v.y) > 110.),
                    "{p:?} near vehicle"
                );
                assert!(
                    w.trees.iter().all(|v| distance(p.x, p.y, v.x, v.y) > 90.),
                    "{p:?} near tree"
                );
                assert!(
                    w.monsters
                        .iter()
                        .all(|v| distance(p.x, p.y, v.x, v.y) > 350.),
                    "{p:?} near monster"
                );
                for q in &pads[..i] {
                    assert!(
                        distance(p.x, p.y, q.x, q.y)
                            >= if mode == GameMode::Ffa { 460. } else { 120. }
                    );
                }
            }
        }
    }
}
#[test]
fn respawn_avoids_camped_pad() {
    for mode in [GameMode::Ffa, GameMode::Team] {
        let mut w = make_fixture();
        w.mode = mode;
        w.start_match();
        w.players[0].is_dead = true;
        w.players[1].x = w.players[0].x;
        w.players[1].y = w.players[0].y;
        w.respawn_player(0);
        let p = &w.players[0];
        assert!(distance(p.x, p.y, w.players[1].x, w.players[1].y) > 500.);
        if mode == GameMode::Team {
            assert!(p.x < 0.);
        }
    }
}
#[test]
fn rooftop_fire_clears_launch_building_and_hits_ground() {
    let mut w = make_fixture();
    w.regenerate_map();
    let h = w.houses[0].clone();
    let x = h.x + 360.;
    w.players[0].x = h.x;
    w.players[0].y = h.y;
    w.players[0].z = h.roof_height;
    w.players[1].x = x;
    w.players[1].y = h.y;
    w.players[0].input.slope = (elevation(x, h.y) - elevation(h.x, h.y) - h.roof_height) / 360.;
    assert!(w.shot_clear(&w.players[0], &w.players[1]));
    w.spawn_bullet(0, get_weapon(4));
    for _ in 0..17 {
        w.update_bullets(STEP);
    }
    assert!(w.players[1].health < ARENA.max_health);
}

#[test]
fn steep_rooftop_shot_checks_wild_targets_at_impact_height() {
    for tree in [false, true] {
        let mut w = make_fixture();
        w.regenerate_map();
        w.start_match();
        let h = &w.houses[0];
        let x = h.x + 194.;
        let y = h.y;
        let shooter = &mut w.players[0];
        (shooter.x, shooter.y, shooter.z) = (h.x, y, h.roof_height);
        shooter.input.slope = (elevation(x, y) - elevation(h.x, y) - h.roof_height) / 194.;
        if tree {
            (w.trees[0].x, w.trees[0].y) = (x, y);
        } else {
            (w.monsters[0].x, w.monsters[0].y) = (x, y);
        }
        w.spawn_bullet(0, get_weapon(4));
        for _ in 0..8 {
            w.update_bullets(STEP);
        }
        if tree {
            assert!(w.trees[0].health < w.trees[0].max_health);
        } else {
            assert!(w.monsters[0].health < w.monsters[0].max_health);
        }
    }
}

#[test]
fn sniper_damage_depends_on_travel_and_katana_boosts_stride() {
    for (x, damage) in [(180., 46.), (350., 72.)] {
        let mut w = make_fixture();
        place_duel(&mut w);
        w.players[1].x = x;
        w.players[0].aim = 0.;
        w.spawn_bullet(0, get_weapon(4));
        step_for(&mut w, 0.32);
        assert_eq!(w.players[1].health, ARENA.max_health - damage);
    }
    let mut w = make_fixture();
    place_duel(&mut w);
    w.players[0].input.weapon_index = 5;
    w.players[0].input.move_x = 1.;
    w.step(STEP);
    assert!((w.players[0].x - ARENA.player_speed * STEP * 1.15).abs() < 1e-6);
}

#[test]
fn staff_spells_use_one_pool_and_cannot_be_swapped_for_guns() {
    let mut w = make_fixture();
    w.players[0].set_skin(FIRE_MAGE);
    w.start_match();
    let bolt = crate::sim::weapons::FIRE_BOLT;
    for (id, request, expected) in [
        ("attacker", 5, FIREBALL),
        ("target", MAGIC_MISSILE, DEFAULT_WEAPON_INDEX),
    ] {
        w.set_input(
            id,
            1,
            &MoveInput {
                weapon_index: request,
                ..Default::default()
            },
        );
        assert_eq!(w.get_player(id).unwrap().input.weapon_index, expected);
    }
    w.players[0].input.attack = true;
    w.try_attack(0, get_weapon(FIREBALL));
    assert_eq!(w.get_snapshot().players[0].ammo, 65.);
    w.set_input(
        "attacker",
        2,
        &MoveInput {
            weapon_index: bolt,
            reload: true,
            ..Default::default()
        },
    );
    w.update_player(0, STEP);
    assert_eq!(w.get_snapshot().players[0].ammo, 65.);
    assert_eq!(w.players[0].reload_end_at, 0.);
    w.players[0].input.attack = true;
    assert_eq!(w.strikes[0].kind, 4);
    w.server_time = 1600.;
    w.try_attack(0, get_weapon(bolt));
    assert_eq!(w.bullets.len(), 1);
    assert_eq!(w.players[0].mana, 59.);
    w.players[0].mana = 5.;
    w.server_time = 2100.;
    w.try_attack(0, get_weapon(bolt));
    assert_eq!(w.bullets.len(), 1);
    w.update_magic(0, 0.1);
    w.try_attack(0, get_weapon(bolt));
    assert_eq!(w.players[0].mana, 0.);
    assert_eq!(w.bullets.len(), 2);
    w.players[0].input.attack = false;
    step_for(&mut w, 1.);
    assert!((w.players[0].mana - 10.).abs() < 0.2);
    w.update_magic(0, 12.);
    assert_eq!(w.players[0].mana, MAX_MANA);
    w.players[0].mana = 1.;
    w.respawn_player(0);
    assert_eq!(w.get_snapshot().players[0].ammo, MAX_MANA);
}

#[test]
fn missiles_launch_in_three_steps_and_route_around_cover() {
    for wall in [false, true] {
        let mut w = make_fixture();
        place_duel(&mut w);
        w.players[1].x = 265.;
        w.players[1].y = 95.;
        if wall {
            w.obstacles.push(Obstacle {
                kind: "wall",
                x: 130.,
                y: 0.,
                width: 30.,
                height: 400.,
            });
        }
        w.players[0].set_skin(FIRE_MAGE);
        w.players[0].weapon_index = MAGIC_MISSILE;
        w.players[0].input.weapon_index = MAGIC_MISSILE;
        w.players[0].input.attack = true;
        w.try_attack(0, get_weapon(MAGIC_MISSILE));
        w.players[0].input.attack = false;
        assert_eq!(w.bullets.len(), 1);
        assert_eq!(w.players[0].mana, 76.);
        w.step(STEP);
        assert!(w.bullets[0].vy > 0.);
        for tick in 2..=15 {
            w.step(STEP);
            let count = w
                .events
                .iter()
                .filter(|e| {
                    matches!(
                        e,
                        SimEvent::Shot {
                            weapon_index: MAGIC_MISSILE,
                            ..
                        }
                    )
                })
                .count();
            assert_eq!(
                count,
                if tick < 8 {
                    1
                } else if tick < 15 {
                    2
                } else {
                    3
                }
            );
        }
        assert!((w.players[0].mana - 78.5).abs() < 0.01);
        step_for(&mut w, 0.8);
        assert!(w.players[1].health < ARENA.max_health);
        assert!(w.bullets.is_empty());
    }
}

#[test]
fn lobbed_attacks_clear_cover_but_splash_stops_at_walls() {
    for (weapon, kind) in [(6, 0), (FIREBALL, 4)] {
        let mut w = make_fixture();
        add_human(&mut w, "shielded");
        w.server_time = 2000.;
        place_duel(&mut w);
        w.players[2].x = 100.;
        w.players[2].y = 0.;
        w.obstacles.push(Obstacle {
            kind: "wall",
            x: 135.,
            y: 0.,
            width: 24.,
            height: 400.,
        });
        if weapon == FIREBALL {
            w.players[0].set_skin(FIRE_MAGE);
        }
        w.players[0].weapon_index = weapon;
        w.players[0].input.attack = true;
        w.players[0].input.throw_range = 200.;
        w.try_attack(0, get_weapon(weapon));
        assert!(w.bullets.is_empty());
        assert_eq!(w.strikes.len(), 1);
        assert_eq!(w.strikes[0].kind, kind);
        assert_eq!(w.strikes[0].target.x, 200.);
        if weapon == FIREBALL {
            assert_eq!(w.strikes[0].due, 2400.);
        }
        w.server_time = w.strikes[0].due - 1.;
        w.resolve_strikes();
        assert_eq!(w.players[1].health, ARENA.max_health);
        w.server_time += 1.;
        w.resolve_strikes();
        assert_eq!(
            w.players[1].health,
            ARENA.max_health - get_weapon(weapon).damage
        );
        assert_eq!(w.players[2].health, ARENA.max_health);
        assert!(w
            .events
            .iter()
            .any(|e| matches!(e,SimEvent::Damage{weapon_index,..} if *weapon_index==weapon)));
    }
}

#[test]
fn mage_loot_and_restarts_respect_the_staff_loadout() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.players[0].set_skin(FIRE_MAGE);
    for mode in [GameMode::Ffa, GameMode::Team] {
        w.mode = mode;
        w.start_match();
        assert_eq!(w.players[0].weapon_index, FIREBALL);
        assert_eq!(w.players[0].missiles_left, 0);
        w.players[0].x = 0.;
        w.players[0].y = 0.;
        w.players[0].gold = 100;
        assert!(!w.buy_shop_item("attacker", "barrage"));
        w.players[0].mana = 7.;
        let elite = w
            .monsters
            .iter()
            .position(|m| m.kind == MonsterKind::Shoggoth)
            .unwrap();
        w.hurt_monster(elite, "attacker", FIREBALL, 1000.);
        assert_eq!(
            (w.players[0].shield, w.players[0].barrage, w.players[0].mana),
            (50, 0, MAX_MANA)
        );
        w.players[0].missiles_left = 2;
    }
}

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
    for wave in 1..=15 {
        w.server_time = w.defense.next_wave_at;
        w.step(STEP);
        assert_eq!(w.defense.wave, wave);
        assert_eq!(w.monsters.len(), 3);
        while w.defense.pending > 0 || !w.monsters.is_empty() {
            for i in 0..w.monsters.len() {
                w.hurt_monster(i, "attacker", 2, 1000.);
            }
            w.server_time += 1200.;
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
fn stacked_impulses_cannot_tunnel_through_thin_wall() {
    let wall = Obstacle {
        kind: "wall",
        x: 60.,
        y: 0.,
        width: 16.,
        height: 300.,
    };
    let dx = 5. * get_weapon(4).knockback * STEP;
    let radius = ARENA.player_radius;
    assert!(dx > wall.x + wall.width / 2. + radius);
    let (x, y) = resolve_obstacles(0., 0., dx, 30., radius, &[wall]);
    assert!(x > 0. && x <= 60. - 8. - radius);
    assert!((y - 30.).abs() < 1e-6);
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
    assert!(w.players[0].health < 100.);
}

#[test]
fn fleet_shop_checks_every_wire_code_price_and_seat() {
    let offers = [
        ("rigPlow", 25, false),
        ("rigRoller", 30, false),
        ("rigFork", 20, false),
        ("rigTow", 25, true),
        ("rigBrush", 20, false),
        ("rigHammer", 35, false),
        ("rigHopper", 20, false),
        ("rigDrifter", 15, false),
        ("rigJet", 25, false),
        ("rigRescue", 25, true),
        ("rigCable", 35, true),
        ("rigHover", 30, true),
        ("rigMortar", 35, false),
        ("rigBroadside", 30, true),
        ("rigRail", 40, false),
        ("rigFlame", 30, false),
        ("rigArc", 35, false),
        ("rigSaw", 25, false),
        ("rigShield", 35, true),
        ("rigNet", 20, false),
        ("rigWater", 25, false),
        ("rigMagnet", 30, false),
        ("rigBarrier", 25, false),
        ("rigHive", 40, false),
        ("rigMedic", 30, true),
        ("rigWeld", 25, false),
        ("rigSupply", 20, false),
        ("rigLure", 25, false),
        ("rigRadar", 20, false),
        ("rigSalvage", 15, false),
    ];
    for (code, (item, price, dual)) in offers.into_iter().enumerate() {
        let mut w = make_fixture();
        for p in &mut w.players {
            p.x = 0.;
            p.y = 0.;
        }
        if !matches!(
            item,
            "rigHammer" | "rigMortar" | "rigRail" | "rigFlame" | "rigSaw" | "rigShield"
        ) {
            w.players[0].gold = 100;
            assert!(!w.buy_shop_item("attacker", item));
            assert_eq!(w.players[0].gold, 100);
            continue;
        }
        w.players[0].gold = price - 1;
        assert!(!w.buy_shop_item("attacker", item));
        w.players[0].gold = price;
        assert!(w.buy_shop_item("attacker", item), "{item}");
        assert_eq!(w.players[0].gold, 0);
        let snapshot = w.get_snapshot();
        let equipment = snapshot.vehicles[0].equipment.as_ref().unwrap();
        assert_eq!(equipment.id as u8, code as u8 + 1);
        assert_eq!(serde_json::to_value(equipment).unwrap()["id"], item);
        assert_eq!(w.handle_vehicle_interact(1), dual, "{item}");
        w.players[0].input.attack = true;
        w.vehicles[0].speed = 205.;
        w.vehicles[0].equipment.distance = 200.;
        assert!(w.operate_rig(0, STEP));
        let ready = w.vehicles[0].equipment.ready;
        assert!(ready > 0., "{item}");
        w.leave_vehicle(0);
        assert_eq!(w.vehicles[0].equipment.ready, ready);
        if dual {
            assert_eq!(w.players[1].vehicle_seat, Some(VehicleSeat::Driver));
        }
        w.start_match();
        assert!(w.vehicles.iter().all(|v| v.equipment.rig == Rig::Stock));
    }
}

fn fleet_fixture(item: &str) -> World {
    let mut w = make_fixture();
    w.players[0].x = 0.;
    w.players[0].y = 0.;
    w.players[0].aim = 0.;
    w.players[0].gold = 100;
    w.players[1].x = 950.;
    w.players[1].y = 0.;
    // Exercise retired equipment directly without reopening its shop offer.
    assert!(w.buy_shop_item("attacker", "buggy"));
    w.vehicles[0].equipment.rig = match item {
        "rigFork" => Rig::Fork,
        "rigPlow" => Rig::Plow,
        "rigSalvage" => Rig::Salvage,
        "rigHover" => Rig::Hover,
        "rigHopper" => Rig::Hopper,
        _ => Rig::offer(item).unwrap().0,
    };
    w.players[0].input.attack = true;
    w.monsters = (0..3)
        .map(|i| Monster {
            id: format!("wild-{i}"),
            x: 65. + 100. * i as f64,
            health: 150.,
            max_health: 150.,
            kind: MonsterKind::Zombie,
            ..Default::default()
        })
        .collect();
    w
}

#[test]
fn fleet_rail_charge_pierces_with_falloff_and_stops_at_cover() {
    let mut w = fleet_fixture("rigRail");
    w.obstacles.push(Obstacle {
        kind: "wall",
        x: 210.,
        y: 0.,
        width: 12.,
        height: 100.,
    });
    w.operate_rig(0, STEP);
    assert_eq!(w.monsters[0].health, 150.);
    w.server_time = 700.;
    w.operate_rig(0, STEP);
    assert!(w.monsters[0].health < w.monsters[1].health);
    assert!(w.monsters[1].health < 150.);
    assert_eq!(w.monsters[2].health, 150.);
    assert!(w.players[0].push_vx < 0.);
}

#[test]
fn fleet_fork_carries_and_throws_while_plow_only_pushes() {
    let mut w = fleet_fixture("rigFork");
    w.operate_rig(0, STEP);
    assert_eq!(w.vehicles[0].equipment.cargo, 1);
    w.server_time = 550.;
    w.operate_rig(0, STEP);
    assert_eq!(w.monsters[0].x, 180.);
    assert!(w.monsters[1].health < 150.);
    let mut w = fleet_fixture("rigPlow");
    w.operate_rig(0, STEP);
    assert!(w.monsters[0].push_vy.abs() > 500.);
    assert_eq!(w.monsters[0].health, 150.);
}

#[test]
fn fleet_shield_requires_a_frontal_crossing_and_spends_capacity() {
    let mut w = fleet_fixture("rigShield");
    w.operate_rig(0, STEP);
    w.players[1].aim = std::f64::consts::PI;
    w.spawn_bullet(1, get_weapon(2));
    w.bullets[0].x = 65.;
    w.bullets[0].y = 0.;
    w.bullets[0].damage = 33.;
    assert!(!w.intercept(0, 61., 0.));
    assert!(w.intercept(0, 51., 0.));
    assert_eq!(w.vehicles[0].equipment.cargo, 187);
    w.bullets[0].x = 50.;
    assert!(!w.intercept(0, 70., 0.));
}

#[test]
fn fleet_economy_conserves_gold_when_unloading_or_destroyed() {
    let mut w = fleet_fixture("rigSalvage");
    for p in &mut w.players {
        p.team = 1;
        p.gold = 0;
        p.x = 0.;
    }
    w.coins = vec![Point::default(); 3];
    w.operate_rig(0, STEP);
    assert!(w.coins.is_empty());
    w.server_time = 510.;
    w.operate_rig(0, STEP);
    assert_eq!((w.players[0].gold, w.players[1].gold), (15, 15));
    w.vehicles[0].equipment.cargo = 2;
    let id = w.vehicles[0].id.clone();
    w.damage_vehicle(&id, 999.);
    assert_eq!(w.coins.len(), 2);
}

#[test]
fn hover_crosses_only_the_channel_and_exit_recovers_crew() {
    let mut w = fleet_fixture("rigHover");
    w.obstacles.push(Obstacle {
        kind: "sea",
        x: 0.,
        y: 490.,
        width: 560.,
        height: 620.,
    });
    w.vehicles[0].x = 350.;
    w.vehicles[0].y = 300.;
    w.operate_rig(0, STEP);
    w.server_time = 450.;
    w.tick_equipment();
    assert_eq!(w.players[0].x, 0.);
    w.leave_vehicle(0);
    assert!(w.players[0].x.abs() >= 310.);
    assert!(w.vehicles[0].equipment.transit.is_none());
}

#[test]
fn hopper_can_clear_a_rock_but_not_a_wall() {
    for (kind, expected) in [("rock", 180.), ("wall", 0.)] {
        let mut w = fleet_fixture("rigHopper");
        w.obstacles.push(Obstacle {
            kind,
            x: 90.,
            y: 0.,
            width: 28.,
            height: 80.,
        });
        w.operate_rig(0, STEP);
        w.server_time = 175.;
        w.tick_equipment();
        assert_eq!(w.players[0].z > 0., kind == "rock");
        w.server_time = 360.;
        w.tick_equipment();
        assert_eq!(w.players[0].x, expected);
        assert_eq!(w.players[0].z, 0.);
    }
}

#[test]
fn ninja_arsenal_is_exclusive_and_resets_on_respawn() {
    let mut w = make_fixture();
    let p = &mut w.players[0];
    p.set_skin(NINJA);
    assert_eq!(p.weapon_index, SHURIKEN);
    for id in 1..=14 {
        assert_eq!(p.can_equip(id), (12..=14).contains(&id));
    }
    p.input.attack = true;
    w.try_attack(0, get_weapon(2));
    assert!(w.bullets.is_empty());
    w.try_attack(0, get_weapon(SHURIKEN));
    assert_eq!(w.bullets.len(), 3);
    assert!(w.bullets[0].vy < w.bullets[1].vy && w.bullets[1].vy < w.bullets[2].vy);
    w.players[0].weapon_index = WHIRLWIND;
    w.start_match();
    assert_eq!(w.players[0].weapon_index, SHURIKEN);
    for skin in [1, 2, 3, 255] {
        w.players[0].set_skin(skin);
        assert_eq!(w.players[0].skin, 0);
        assert!(!w.players[0].can_equip(SHURIKEN));
    }
}
#[test]
fn ninja_thrust_advances_and_spin_hits_behind() {
    let mut w = make_fixture();
    let p = &mut w.players[0];
    p.set_skin(NINJA);
    p.x = 0.;
    p.y = 0.;
    p.aim = 0.;
    p.input.attack = true;
    p.weapon_index = SHADOW_THRUST;
    w.players[1].x = -65.;
    w.players[1].y = 0.;
    w.players[1].protected_until = 0.;
    w.try_attack(0, get_weapon(SHADOW_THRUST));
    complete_swing(&mut w);
    assert!(w.players[0].push_vx > 0.);
    assert_eq!(w.players[1].health, 100.);
    w.players[0].next_attack_at = 0.;
    w.players[0].weapon_index = WHIRLWIND;
    w.try_attack(0, get_weapon(WHIRLWIND));
    complete_swing(&mut w);
    assert_eq!(w.players[1].health, 56.);
    assert!(w.players[1].push_vx < 0.);
}

#[test]
fn ninja_thrust_respects_cover_for_hits_and_movement() {
    for blocked in [false, true] {
        let mut w = make_fixture();
        w.players[0].set_skin(NINJA);
        w.players[0].x = 0.;
        w.players[0].y = 0.;
        w.players[1].x = 135.;
        w.players[1].y = 0.;
        w.players[1].protected_until = 0.;
        if blocked {
            w.obstacles.push(Obstacle {
                kind: "wall",
                x: 80.,
                y: 0.,
                width: 16.,
                height: 160.,
            });
        }
        w.set_input(
            "attacker",
            1,
            &MoveInput {
                weapon_index: SHADOW_THRUST,
                aim: 0.,
                attack: true,
                ..Default::default()
            },
        );
        step_for(&mut w, 0.55);
        assert_eq!(w.players[1].health, if blocked { 100. } else { 42. });
        assert!(w.players[0].x > 0.);
        if blocked {
            assert!(w.players[0].x <= 72. - ARENA.player_radius + 0.01);
        }
    }
}

#[test]
fn respawn_choices_are_dead_only_and_never_queue_fire() {
    for skin in [
        0, FIRE_MAGE, NINJA, RANGER, BERSERKER, WARDEN, DRUID, TEMPEST,
    ] {
        let mut w = make_fixture();
        let old = if skin == 0 { NINJA } else { 0 };
        w.players[0].set_skin(old);
        let chosen = starting_weapon(skin);
        let request = MoveInput {
            respawn_skin: Some(skin),
            attack: true,
            weapon_index: 6,
            ..Default::default()
        };
        w.set_input("attacker", 1, &request);
        assert_eq!(w.players[0].skin, old);
        w.players[0].is_dead = true;
        w.players[0].respawn_at = 30.;
        w.set_input("attacker", 2, &request);
        w.set_input(
            "attacker",
            3,
            &MoveInput {
                respawn_skin: Some(3),
                ..request
            },
        );
        assert_eq!(w.get_snapshot().players[0].skin, skin);
        step_for(&mut w, 0.09);
        assert!(!w.players[0].is_dead);
        assert_eq!(w.players[0].weapon_index, chosen);
        assert!(!w.players[0].input.attack);
        assert!(w.players[0].protected_until > w.server_time);
    }
}

fn class_duel(skin: u8, weapon: i32) -> World {
    let mut w = make_fixture();
    place_duel(&mut w);
    let p = &mut w.players[0];
    p.set_skin(skin);
    p.aim = 0.;
    p.weapon_index = weapon;
    p.input.weapon_index = weapon;
    p.input.attack = true;
    w
}

#[test]
fn blade_guard_reflects_then_absorbs_but_back_and_magic_still_hurt() {
    for (id, front, late, expected) in [
        (2, true, false, 100.),
        (2, true, true, 100.),
        (2, false, false, 91.),
        (FIRE_BOLT, true, false, 89.),
    ] {
        let mut w = make_fixture();
        place_duel(&mut w);
        w.players[1].x = 105.;
        w.players[1].set_skin(NINJA);
        w.set_input(
            "target",
            1,
            &MoveInput {
                block: true,
                aim: if front { std::f64::consts::PI } else { 0. },
                weapon_index: SHADOW_THRUST,
                ..Default::default()
            },
        );
        w.step(STEP);
        if late {
            w.server_time += 250.;
        }
        w.spawn_bullet(0, get_weapon(id));
        for _ in 0..24 {
            w.update_bullets(STEP);
        }
        assert_eq!(w.players[1].health, expected);
        assert_eq!(
            w.players[0].health,
            if front && !late && id == 2 { 82. } else { 100. }
        );
    }
}
#[test]
fn spin_guards_rear_only_during_animation() {
    let mut w = make_fixture();
    place_duel(&mut w);
    let p = &mut w.players[1];
    p.set_skin(NINJA);
    p.input.attack = true;
    p.weapon_index = WHIRLWIND;
    p.aim = 0.;
    w.try_attack(1, get_weapon(WHIRLWIND));
    for (time, hp) in [(0., 100.), (400., 82.)] {
        w.server_time = time;
        w.spawn_bullet(0, get_weapon(2));
        for _ in 0..30 {
            w.update_bullets(STEP);
        }
        assert_eq!(w.players[1].health, hp);
    }
}
#[test]
fn ranger_distance_volley_and_escape() {
    assert_eq!(player_hit_damage(LONG_BOW, 35., 349.), 35.);
    assert_eq!(player_hit_damage(LONG_BOW, 35., 350.), 56.);
    let mut w = class_duel(RANGER, FAN_BOW);
    w.players[1].x = 480.;
    w.try_attack(0, get_weapon(FAN_BOW));
    assert_eq!(w.bullets.len(), 1);
    for _ in 0..60 {
        w.update_bullets(0.016);
        if w.bullets.len() > 1 {
            break;
        }
    }
    assert_eq!(w.bullets.len(), 5);
    let mut w = class_duel(RANGER, VAULT_BOW);
    w.try_attack(0, get_weapon(VAULT_BOW));
    assert!(w.players[0].push_vx < 0.);
}
#[test]
fn berserker_trades_life_for_area_damage() {
    let mut w = class_duel(BERSERKER, BLOOD_RITE);
    w.players[1].x = -110.;
    w.players[0].health = 50.;
    w.try_attack(0, get_weapon(BLOOD_RITE));
    complete_swing(&mut w);
    assert_eq!(w.players[0].health, 40.);
    assert_eq!(w.players[1].health, 26.);
}
#[test]
fn paladin_seal_needs_the_marked_target_and_a_hammer_hit() {
    let mut w = class_duel(WARDEN, SEAL);
    w.players[0].health = 40.;
    w.try_attack(0, get_weapon(SEAL));
    assert!(w.bullets.is_empty());
    assert_eq!(w.players[0].seal.as_ref().unwrap().0, "target");
    w.players[0].next_attack_at = 0.;
    w.players[0].weapon_index = MAUL;
    w.players[1].x = 90.;
    w.try_attack(0, get_weapon(MAUL));
    assert_eq!(w.players[0].health, 40.);
    complete_swing(&mut w);
    assert_eq!(w.players[0].health, 64.);
    assert_eq!(w.players[0].shield, 8);
    assert!(w.players[0].seal.is_none());
}
#[test]
fn support_checks_teams_cover_and_resource() {
    for (skin, id) in [(DRUID, BLOOM), (WARDEN, OATH)] {
        for (team, wall) in [(1, false), (1, true), (2, false)] {
            let mut w = class_duel(skin, id);
            w.players[0].team = 1;
            w.players[1].team = team;
            for p in &mut w.players {
                p.health = 45.;
            }
            if wall {
                w.obstacles.push(Obstacle {
                    kind: "wall",
                    x: 100.,
                    y: 0.,
                    width: 10.,
                    height: 150.,
                });
            }
            w.try_attack(0, get_weapon(id));
            let helped = team == 1 && !wall;
            assert_eq!(
                w.players[1].shield,
                if helped && id == OATH { 25 } else { 0 }
            );
            assert_eq!(
                w.players[1].health,
                if helped && id == BLOOM {
                    77.
                } else if team == 2 && id == OATH && !wall {
                    21.
                } else {
                    45.
                }
            );
            w.players[0].next_attack_at = 0.;
            w.try_attack(0, get_weapon(id));
            assert_eq!(w.players[0].mana, 100. - mana_cost(id).unwrap());
        }
    }
    let mut w = class_duel(DRUID, VINE);
    w.try_attack(0, get_weapon(VINE));
    complete_swing(&mut w);
    assert!(w.players[1].push_vx < 0.);
}
#[test]
fn stormcaller_marks_then_strikes() {
    for (id, count) in [(STORM_LINE, 3), (STORM_RING, 1)] {
        let mut w = class_duel(TEMPEST, id);
        w.try_attack(0, get_weapon(id));
        assert_eq!(w.strikes.len(), count);
        assert_eq!(w.players[1].health, 100.);
        w.server_time = 2300.;
        w.resolve_strikes();
        assert!(w.players[1].health < 100.);
        if id == STORM_RING {
            assert_eq!(w.strikes[0].kind, ICE);
            w.server_time += 4001.;
            w.resolve_strikes();
        }
        assert!(w.strikes.is_empty());
    }
}

#[test]
fn grove_is_mortal_follows_and_respects_teams() {
    let mut w = class_duel(DRUID, BLOOM);
    w.try_attack(0, get_weapon(BLOOM));
    w.players[0].input.attack = false;
    let snap = w.get_snapshot();
    assert_eq!(snap.monsters[0].owner_id.as_deref(), Some("attacker"));
    let start = snap.monsters[0].x;
    step_for(&mut w, 0.65);
    assert!(w.monsters[0].x > start);
    assert!(w.players[1].health < 100.);
    w.summon_grove(0);
    assert_eq!(w.monsters.len(), 1);
    w.players[1].team = 1;
    w.players[0].team = 1;
    w.hurt_monster(0, "target", 2, 100.);
    assert_eq!(w.monsters[0].health, 72.);
    w.players[1].team = 2;
    w.hurt_monster(0, "target", 2, 100.);
    w.update_monsters(STEP);
    assert!(w.monsters.is_empty());
    assert!(w.coins.is_empty());
    w.summon_grove(0);
    w.server_time += 12001.;
    w.update_monsters(STEP);
    assert!(w.monsters.is_empty());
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
fn missiles_cannot_pass_a_sealed_wall() {
    let mut w = class_duel(FIRE_MAGE, MAGIC_MISSILE);
    w.obstacles.push(Obstacle {
        kind: "wall",
        x: 105.,
        y: 0.,
        width: 20.,
        height: ARENA.height,
    });
    w.try_attack(0, get_weapon(MAGIC_MISSILE));
    w.players[0].input.attack = false;
    step_for(&mut w, 1.5);
    assert_eq!(w.players[1].health, 100.);
    assert!(w.bullets.is_empty());
}

#[test]
fn concentration_replaces_expires_and_breaks_on_health_loss() {
    let mut w = class_duel(0, 2);
    w.players[0].gold = 40;
    assert!(w.buy_shop_item("attacker", "bless"));
    assert!(!w.buy_shop_item("attacker", "bless"));
    w.try_attack(0, get_weapon(2));
    assert!((w.bullets[0].damage - 21.6).abs() < 0.001);
    assert!(w.buy_shop_item("attacker", "haste"));
    w.players[0].next_attack_at = 0.;
    w.try_attack(0, get_weapon(2));
    assert_eq!(w.bullets[1].damage, 18.);
    assert_eq!(
        w.players[0].next_attack_at,
        get_weapon(2).cooldown_ms * 0.75
    );
    assert!(w.buy_shop_item("attacker", "stoneskin"));
    w.apply_damage("target", "Target", 0, get_weapon(2), 40., 1., 0.);
    assert_eq!(w.players[0].health, 72.);
    assert_eq!(w.players[0].buff, Buff::Stoneskin);
    w.apply_damage("target", "Target", 0, get_weapon(2), 50., 1., 0.);
    assert_eq!(w.players[0].buff, Buff::None);
    assert!(w.buy_shop_item("attacker", "bless"));
    assert_eq!(w.players[0].gold, 0);
    w.server_time += 12000.;
    w.step(STEP);
    assert_eq!(w.players[0].buff, Buff::None);
}

#[test]
fn swing_checks_visible_edge_at_contact_only_and_stops_at_cover() {
    for (x, wall, expected) in [(154., false, 66.), (156., false, 100.), (100., true, 100.)] {
        let mut w = class_duel(0, 5);
        w.players[1].x = x;
        if wall {
            w.obstacles.push(Obstacle {
                kind: "wall",
                x: 65.,
                y: 0.,
                width: 12.,
                height: 220.,
            });
        }
        w.try_attack(0, get_weapon(5));
        assert_eq!(w.players[1].health, 100.);
        w.server_time = 150.;
        w.advance_swing(0);
        let pose = w.get_snapshot().players[0].swing.unwrap();
        assert!(pose.angle.abs() < 0.001);
        if wall {
            assert!(pose.reach < 60.);
        } else {
            assert_eq!(pose.reach, 130.);
        }
        assert_eq!(w.players[1].health, expected);
        complete_swing(&mut w);
        assert_eq!(w.players[1].health, expected);
        assert!(w.players[0].swing.is_none());
    }
}

#[test]
fn sphere_uses_terrain_and_vertical_distance_for_falloff() {
    let mut w = make_fixture();
    let p = &mut w.players[1];
    p.x = 1100.;
    p.y = 0.;
    p.z = 80.;
    // 100 horizontal and 120 vertical puts the target outside a 155 sphere.
    w.blast_at("attacker", 6, 80., 1200., 0., 0.);
    assert_eq!(w.players[1].health, 100.);
    w.blast_at("attacker", 6, 80., 1200., 0., 120.);
    assert_eq!(w.players[1].health, 72.);
}

#[test]
fn orbiting_wingmen_have_separate_muzzles_and_cover() {
    let mut w = class_duel(0, WINGMEN);
    w.try_attack(0, get_weapon(WINGMEN));
    assert_eq!(w.bullets.len(), 2);
    assert_eq!(w.bullets[0].x, -w.bullets[1].x);
    w.bullets.clear();
    w.players[0].next_attack_at = 0.;
    w.obstacles.push(Obstacle {
        kind: "wall",
        x: 40.,
        y: 0.,
        width: 10.,
        height: 90.,
    });
    w.try_attack(0, get_weapon(WINGMEN));
    assert_eq!(w.bullets.len(), 1);
    assert!(w.bullets[0].x < 0.);
}

#[test]
fn meteor_stays_on_warned_ground_and_can_be_dodged() {
    let mut w = class_duel(FIRE_MAGE, METEOR);
    w.try_attack(0, get_weapon(METEOR));
    assert_eq!(w.players[0].mana, 45.);
    assert_eq!(w.strikes[0].target.x, 200.);
    w.players[1].x = 500.;
    w.server_time = 1451.;
    w.resolve_strikes();
    assert_eq!(w.players[1].health, 100.);
    assert!(w.strikes.is_empty());
}

#[test]
fn bow_charge_releases_once_and_mines_wait_for_an_enemy() {
    let mut w = class_duel(RANGER, DRAW);
    w.try_attack(0, get_weapon(DRAW));
    assert_eq!(w.players[1].health, 100.);
    w.server_time = 800.;
    w.players[0].input.attack = false;
    w.try_attack(0, get_weapon(DRAW));
    assert!(w.players[1].health < 40.);
    let mut w = class_duel(RANGER, SNARE);
    w.try_attack(0, get_weapon(SNARE));
    w.server_time = 350.;
    w.resolve_strikes();
    assert_eq!(w.strikes.len(), 1);
    w.players[1].x = 560.;
    w.server_time = 1200.;
    w.resolve_strikes();
    assert_eq!(w.strikes.len(), 1);
    w.players[1].x = 235.;
    w.resolve_strikes();
    assert_eq!(w.players[1].health, 29.);
}

#[test]
fn shuriken_can_be_recalled_from_a_different_position() {
    let mut w = class_duel(NINJA, SHURIKEN);
    w.players[1].y = 500.;
    w.try_attack(0, get_weapon(SHURIKEN));
    for _ in 0..50 {
        w.server_time += STEP * 1000.;
        w.update_bullets(STEP);
    }
    assert_eq!(w.bullets.len(), 3);
    assert!(w.bullets.iter().all(|b| b.vx == 0.));
    w.players[0].y = 200.;
    w.try_attack(0, get_weapon(RECALL));
    assert!(w
        .bullets
        .iter()
        .all(|b| b.vx < 0. && b.vy > 0. && b.weapon_index == RECALL));
}

#[test]
fn discharge_detonates_own_field_during_cast_recovery() {
    let mut w = class_duel(TEMPEST, STORM_LINE);
    w.try_attack(0, get_weapon(STORM_LINE));
    w.server_time = 150.;
    assert!(w.players[0].next_attack_at > w.server_time);
    w.try_attack(0, get_weapon(DISCHARGE));
    w.resolve_strikes();
    assert!(w.strikes.is_empty());
    assert!(w.players[1].health < 100.);
}

#[test]
fn guardian_orders_use_the_companions_position_and_leech_repairs_it() {
    let mut w = class_duel(DRUID, BLOOM);
    w.try_attack(0, get_weapon(BLOOM));
    let m = w
        .monsters
        .iter()
        .position(|m| m.owner_id.is_some())
        .unwrap();
    w.monsters[m].x = 310.;
    w.monsters[m].health = 30.;
    w.players[0].next_attack_at = 0.;
    w.try_attack(0, get_weapon(COMMAND));
    assert_eq!(w.players[1].health, 50.);
    w.players[0].next_attack_at = 0.;
    w.try_attack(0, get_weapon(DRAIN));
    assert!(w.monsters[m].health > 30.);
}

#[test]
fn explosion_launches_then_lands_once_with_kill_credit() {
    let mut w = class_duel(0, 6);
    w.players[0].input.attack = false;
    w.players[1].health = 70.;
    w.blast_at("attacker", 6, 55., 200., 0., 0.);
    assert_eq!(w.players[1].health, 15.);
    step_for(&mut w, 0.48);
    assert!(w.players[1].z > 140. && !w.players[1].is_dead);
    step_for(&mut w, 0.85);
    assert!(w.players[1].is_dead);
    assert_eq!(w.players[0].kills, 1);
    assert!(w.players[1].flight.is_none());
}

#[test]
fn short_drops_and_approved_landings_do_not_damage() {
    let mut w = make_fixture();
    place_duel(&mut w);
    w.players[1].lift(75., "attacker");
    step_for(&mut w, 1.);
    assert_eq!(w.players[1].z, 0.);
    assert_eq!(w.players[1].health, 100.);
    w.players[1].z = 200.;
    w.players[1].lift(0., "");
    step_for(&mut w, 1.);
    assert_eq!(w.players[1].health, 74.);
    step_for(&mut w, 0.5);
    assert_eq!(w.players[1].health, 74.);
}

#[test]
fn homing_climbs_above_low_cover_and_obeys_jerk_limit() {
    let mut w = class_duel(FIRE_MAGE, MAGIC_MISSILE);
    w.players[1].x = 460.;
    w.obstacles.push(Obstacle {
        kind: "pine",
        x: 210.,
        y: 0.,
        width: 44.,
        height: 680.,
    });
    w.spawn_bullet(0, get_weapon(MAGIC_MISSILE));
    let mut top: f64 = 0.;
    for _ in 0..80 {
        let Some(b) = w.bullets.first() else {
            break;
        };
        let last = b.acceleration;
        w.server_time += STEP * 1000.;
        w.update_bullets(STEP);
        if let Some(b) = w.bullets.first() {
            top = top.max(b.z);
            assert!(b.acceleration.distance(last) <= super::magic::MAX_JERK * STEP + 0.01);
        }
    }
    assert!(top > 100., "peak {top}");
    assert_eq!(w.players[1].health, 85.);
}

#[test]
fn chain_emits_real_contact_segments_and_stops_at_walls() {
    let mut w = class_duel(TEMPEST, CHAIN);
    add_human(&mut w, "next");
    w.players[2].x = 200.;
    w.players[2].y = 140.;
    w.players[2].protected_until = 0.;
    w.try_attack(0, get_weapon(CHAIN));
    assert!(w.events.iter().any(|e|matches!(e,SimEvent::CastPath{weapon_index:CHAIN,from,to,hop:1} if from[0]==200.&&to[1]==140.)));
    w.players[0].next_attack_at = 0.;
    w.obstacles.push(Obstacle {
        kind: "wall",
        x: 200.,
        y: 70.,
        width: 100.,
        height: 10.,
    });
    w.events.clear();
    w.try_attack(0, get_weapon(CHAIN));
    assert!(!w
        .events
        .iter()
        .any(|e| matches!(e, SimEvent::CastPath { hop: 1, .. })));
}

#[test]
fn missed_lightning_ends_at_nearest_cover() {
    for k in [CHAIN, DISCHARGE] {
        let mut w = class_duel(TEMPEST, k);
        w.obstacles.push(Obstacle {
            kind: "wall",
            x: 110.,
            y: 0.,
            width: 20.,
            height: 200.,
        });
        w.try_attack(0, get_weapon(k));
        assert_eq!(w.players[1].health, 100.);
        assert!(w
            .events
            .iter()
            .any(|e| matches!(e,SimEvent::CastPath{to,..} if (to[0]-100.).abs()<0.01)));
    }
}

#[test]
fn field_holds_only_hostile_projectiles_then_releases_them() {
    let mut w = class_duel(TEMPEST, STORM_RING);
    w.players[0].input.throw_range = 130.;
    w.try_attack(0, get_weapon(STORM_RING));
    assert_eq!(w.strikes[0].target.x, 130.);
    w.spawn_bullet(1, get_weapon(2));
    w.spawn_bullet(0, get_weapon(SPARK));
    let start = w.bullets[0].x;
    w.update_bullets(STEP);
    assert_eq!(w.bullets[0].x, start);
    assert_eq!(w.get_snapshot().bullets[0].vx, 0.);
    assert!(!w.bullets[1].frozen);
    w.strikes.clear();
    w.update_bullets(STEP);
    assert!(w.bullets[0].x > start);
}

#[test]
fn vines_affect_both_sides_on_foot_and_fire_clears_them() {
    use crate::sim::movement::Surface;
    let mut w = class_duel(DRUID, COMMAND);
    w.summon_grove(0);
    w.try_attack(0, get_weapon(COMMAND));
    for p in &w.players {
        assert!(matches!(surface_at(&w.strikes, p, 0.), Surface::Vines));
    }
    w.players[1].z = 120.;
    assert!(matches!(
        surface_at(&w.strikes, &w.players[1], 0.),
        Surface::Normal
    ));
    assert!(matches!(
        surface_at(&w.strikes, &w.players[0], 4000.),
        Surface::Normal
    ));
    w.players[0].input.throw_range = 60.;
    w.throw_lob(0, get_weapon(FIREBALL));
    w.server_time = 900.;
    w.resolve_strikes();
    assert!(w.strikes.is_empty());
}

#[test]
fn touch_pierce_waits_after_full_charge_and_cancel_discards_power() {
    let mut w = class_duel(RANGER, DRAW);
    w.players[0].input.attack = false;
    w.players[0].input.touch_draw = Some(true);
    w.try_attack(0, get_weapon(DRAW));
    w.server_time = 1600.;
    w.try_attack(0, get_weapon(DRAW));
    assert_eq!(w.players[1].health, 100.);
    w.players[0].input.touch_draw = Some(false);
    w.try_attack(0, get_weapon(DRAW));
    assert!(w.players[0].draw_start.is_none());
    assert_eq!(w.players[1].health, 100.);
    w.players[0].input.attack = true;
    w.try_attack(0, get_weapon(DRAW));
    assert!(w.players[1].health > 50. && w.players[1].health < 100.);
}

#[test]
fn grove_scatters_once_and_an_enemy_can_claim_an_ember() {
    let mut w = class_duel(DRUID, THORN);
    w.summon_grove(0);
    w.spawn_bullet(0, get_weapon(THORN));
    w.bullets[0].x = w.monsters[0].x;
    w.update_bullets(STEP);
    assert_eq!(w.bullets.len(), 8);
    w.update_bullets(STEP);
    assert_eq!(w.bullets.len(), 8);

    let mut w = class_duel(FIRE_MAGE, FIRE_BOLT);
    w.players[1].set_skin(FIRE_MAGE);
    w.players[1].mana = 50.;
    w.spawn_bullet(0, get_weapon(FIRE_BOLT));
    for _ in 0..25 {
        w.update_bullets(STEP);
    }
    assert_eq!(w.players[1].mana, 68.);
    assert!(w.bullets.is_empty());
}

#[test]
fn spark_banks_once_while_axe_pulls_the_attacker() {
    for id in [SPARK, HURL_AXE] {
        let mut w = class_duel(if id == SPARK { TEMPEST } else { BERSERKER }, id);
        w.obstacles.push(Obstacle {
            kind: "wall",
            x: 130.,
            y: 0.,
            width: 16.,
            height: 150.,
        });
        w.spawn_bullet(0, get_weapon(id));
        for _ in 0..18 {
            w.update_bullets(STEP);
            if id == SPARK && w.bullets[0].vx < 0. {
                break;
            }
        }
        if id == SPARK {
            assert!(w.bullets[0].transformed && w.bullets[0].vx < 0.);
        } else {
            assert!(w.players[0].push_vx > 0.);
        }
    }
}
