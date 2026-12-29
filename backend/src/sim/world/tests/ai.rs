use super::*;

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
    // Both the loaded machine gun and the ammo-free wingmen can reach.
    assert!(matches!(world.players[bot].input.weapon_index, 3 | WINGMEN));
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
    world.players[bot].health = 60.0;
    world.packs.push(SimPack {
        id: "goal".to_string(),
        x: 300.0,
        y: 0.0,
        heal_amount: ARENA.health_pack_heal,
        expires_at: ARENA.match_duration_ms,
    });
    step_for(&mut world, 6.0);
    assert!(
        world.players[bot].health > 60. && !world.packs.iter().any(|p| p.id == "goal"),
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
        burst_hits: None,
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
fn all_bot_classes_attack_with_legal_inputs_and_keep_their_class() {
    for skin in CLASSES {
        let mut world = World::with_seed(2, 42);
        let i = add_bot(&mut world, "bot", AiDifficulty::Normal);
        add_human(&mut world, "enemy");
        world.players[i].set_skin(skin);
        world.start_match();
        place_duel(&mut world);
        world.packs.clear();
        for p in &mut world.players {
            p.protected_until = 0.;
        }
        let mut fired = false;
        for _ in 0..180 {
            world.step(STEP);
            let bot = &world.players[i];
            assert!(bot.can_equip(bot.input.weapon_index), "class {skin}");
            assert!(bot.mana >= 0.);
            fired |= bot.next_attack_at > world.server_time + SWITCH_LOCK_MS;
        }
        assert!(fired, "class {skin}");
        world.respawn_player(i);
        assert_eq!(world.players[i].skin, skin);
    }
}

#[test]
fn class_bots_use_their_own_skills_against_zombies() {
    for skin in CLASSES {
        let mut w = World::with_seed(2, 100);
        w.mode = GameMode::Zombie;
        let i = add_bot(&mut w, "bot", AiDifficulty::Normal);
        w.players[i].set_skin(skin);
        w.regenerate_map();
        w.start_match();
        let mut attacked = false;
        for _ in 0..18 * ARENA.tick_rate {
            w.step(STEP);
            let bot = &w.players[i];
            assert!(bot.can_equip(bot.input.weapon_index));
            attacked |= bot.next_attack_at > w.server_time + SWITCH_LOCK_MS;
        }
        assert!(attacked, "class {skin}");
    }
}

#[test]
fn support_can_heal_between_fights_without_wasting_a_live_guardian() {
    let mut w = class_duel(DRUID, THORN);
    w.players[0].is_ai = true;
    for p in &mut w.players {
        p.team = 1;
    }
    w.update_ai(STEP);
    assert!(!w.players[0].input.attack);
    w.players[1].health = 60.;
    w.update_ai(STEP);
    assert!(w.players[0].ai.target_id.is_none());
    assert!(w.players[0].input.attack);
    assert_eq!(w.players[0].input.weapon_index, BLOOM);
    w.summon_grove(0);
    w.update_ai(STEP);
    assert!(!w.players[0].input.attack);
}
