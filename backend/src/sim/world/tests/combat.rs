use super::*;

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
fn projectile_hit_applies_weapon_damage() {
    let mut world = make_fixture();
    place_duel(&mut world);
    fire_pistol(&mut world);
    step_for(&mut world, 0.3);
    assert_eq!(
        world.players[1].health,
        ARENA.max_health - get_weapon(2).damage
    );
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
    assert_eq!(
        world.players[1].health,
        ARENA.max_health - (get_weapon(2).damage * 0.5).round()
    );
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
    assert_eq!(w.players[1].health, ARENA.max_health - get_weapon(6).damage);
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

#[test]
fn sphere_uses_terrain_and_vertical_distance_for_falloff() {
    let mut w = make_fixture();
    let p = &mut w.players[1];
    p.x = 1100.;
    p.y = 0.;
    p.z = 80.;
    // 100 horizontal and 120 vertical puts the target outside a 155 sphere.
    w.blast_at("attacker", 6, 80., 1200., 0., 0.);
    assert_eq!(w.players[1].health, ARENA.max_health);
    w.blast_at("attacker", 6, 80., 1200., 0., 120.);
    assert_eq!(w.players[1].health, ARENA.max_health - 28.);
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
    assert_eq!(w.players[1].health, ARENA.max_health);
    assert_eq!(w.strikes.len(), 1);
    assert_eq!(w.strikes[0].kind, FLAME);
    assert_eq!(w.strikes[0].target.x, 200.);
    w.server_time += 3500.;
    w.resolve_strikes();
    assert!(w.strikes.is_empty());
}

#[test]
fn bow_charge_releases_once_and_mines_wait_for_an_enemy() {
    let mut w = class_duel(RANGER, DRAW);
    w.try_attack(0, get_weapon(DRAW));
    assert_eq!(w.players[1].health, ARENA.max_health);
    w.server_time = 800.;
    w.players[0].input.attack = false;
    w.try_attack(0, get_weapon(DRAW));
    assert_eq!(
        w.players[1].health,
        ARENA.max_health - (get_weapon(DRAW).damage * 2.88).round()
    );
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
    assert_eq!(
        w.players[1].health,
        ARENA.max_health - get_weapon(SNARE).damage
    );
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
fn touch_pierce_waits_after_full_charge_and_cancel_discards_power() {
    let mut w = class_duel(RANGER, DRAW);
    w.players[0].input.attack = false;
    w.players[0].input.touch_draw = Some(true);
    w.try_attack(0, get_weapon(DRAW));
    w.server_time = 1600.;
    w.try_attack(0, get_weapon(DRAW));
    assert_eq!(w.players[1].health, ARENA.max_health);
    w.players[0].input.touch_draw = Some(false);
    w.try_attack(0, get_weapon(DRAW));
    assert!(w.players[0].draw_start.is_none());
    assert_eq!(w.players[1].health, ARENA.max_health);
    w.players[0].input.attack = true;
    w.try_attack(0, get_weapon(DRAW));
    assert!(w.players[1].health > ARENA.max_health - 50. && w.players[1].health < ARENA.max_health);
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
