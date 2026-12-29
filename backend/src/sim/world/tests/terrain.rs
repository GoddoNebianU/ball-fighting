use super::*;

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
            assert!(!overlap, "{obstacle:?} overlaps {other:?}");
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
fn all_mode_pads_are_clear_and_spaced() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.start_match();
    for mode in [GameMode::Ffa, GameMode::Team, GameMode::Zombie] {
        w.mode = mode;
        w.regenerate_map();
        w.start_match();
        for team in [1, 2] {
            let pads = island_rules::pads(mode, team);
            for (i, p) in pads.iter().enumerate() {
                for o in &w.obstacles {
                    assert!(
                        crate::sim::geometry::point_rect_distance(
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
        assert_eq!(
            w.players[1].health,
            ARENA.max_health
                - if blocked {
                    0.
                } else {
                    get_weapon(SHADOW_THRUST).damage
                }
        );
        assert!(w.players[0].x > 0.);
        if blocked {
            assert!(w.players[0].x <= 72. - ARENA.player_radius + 0.01);
        }
    }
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
                    93.
                } else if team == 2 && id == OATH && !wall {
                    45. - get_weapon(OATH).damage
                } else {
                    45.
                }
            );
            w.players[0].next_attack_at = 0.;
            w.try_attack(0, get_weapon(id));
            assert_eq!(
                w.players[0].mana,
                MAX_MANA - get_weapon(id).mana_cost.unwrap()
            );
        }
    }
    let mut w = class_duel(DRUID, VINE);
    w.try_attack(0, get_weapon(VINE));
    complete_swing(&mut w);
    assert!(w.players[1].push_vx < 0.);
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
    assert_eq!(w.players[1].health, ARENA.max_health);
    assert!(w.bullets.is_empty());
}

#[test]
fn swing_checks_visible_edge_at_contact_only_and_stops_at_cover() {
    for (x, wall, expected) in [
        (154., false, ARENA.max_health - get_weapon(5).damage),
        (156., false, ARENA.max_health),
        (100., true, ARENA.max_health),
    ] {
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
        assert_eq!(w.players[1].health, ARENA.max_health);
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
fn discharge_detonates_own_field_during_cast_recovery() {
    let mut w = class_duel(TEMPEST, STORM_LINE);
    w.try_attack(0, get_weapon(STORM_LINE));
    w.server_time = ARM_MS - 1.;
    w.try_attack(0, get_weapon(DISCHARGE));
    assert!(w.strikes.iter().all(|s| s.due > w.server_time));
    w.server_time = ARM_MS;
    assert!(w.players[0].next_attack_at > w.server_time);
    w.try_attack(0, get_weapon(DISCHARGE));
    w.resolve_strikes();
    assert!(w.strikes.is_empty());
    assert!(w.players[1].health < ARENA.max_health);
}

#[test]
fn short_drops_and_approved_landings_do_not_damage() {
    let mut w = make_fixture();
    place_duel(&mut w);
    w.players[1].lift(75., "attacker");
    step_for(&mut w, 1.);
    assert_eq!(w.players[1].z, 0.);
    assert_eq!(w.players[1].health, ARENA.max_health);
    w.players[1].z = 200.;
    w.players[1].lift(0., "");
    step_for(&mut w, 1.);
    assert_eq!(w.players[1].health, ARENA.max_health - 26.);
    step_for(&mut w, 0.5);
    assert_eq!(w.players[1].health, ARENA.max_health - 26.);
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
            assert!(b.acceleration.distance(last) <= super::super::magic::MAX_JERK * STEP + 0.01);
        }
    }
    assert!(top > 100., "peak {top}");
    assert_eq!(
        w.players[1].health,
        ARENA.max_health - get_weapon(MAGIC_MISSILE).damage
    );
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
        assert_eq!(w.players[1].health, ARENA.max_health);
        assert!(w
            .events
            .iter()
            .any(|e| matches!(e,SimEvent::CastPath{to,..} if (to[0]-100.).abs()<0.01)));
    }
}

#[test]
fn lift_waits_for_clearance_and_rebuilds_routes_on_both_edges() {
    let mut w = make_fixture();
    w.mode = GameMode::Team;
    w.regenerate_map();
    w.start_match();
    let y = w.field.gates[0].barrier.y;
    assert!(!w.nav.is_walkable(0., y));
    w.players[0].x = -146.;
    w.players[0].y = y;
    w.players[0].input.interact = true;
    w.interactions(0);
    assert!(w.nav.is_walkable(0., y));
    assert!(w.path_clear(-260., y, 260., y, 25.));
    let synced = w.map();
    assert_eq!(synced.state.gates[0].open_until, 12000.);
    assert!(!synced
        .obstacles
        .iter()
        .any(|o| o.kind == "lift" && o.y == y));
    w.server_time = 12001.;
    w.players[0].x = 0.;
    w.update_objectives();
    assert!(w.nav.is_walkable(0., y));
    w.players[0].x = 150.;
    w.vehicles[0].x = 0.;
    w.vehicles[0].y = y;
    w.update_objectives();
    assert!(w.nav.is_walkable(0., y));
    w.vehicles[0].x = 200.;
    w.update_objectives();
    assert!(!w.nav.is_walkable(0., y));
    assert_eq!(w.field.gates[0].open_until, 0.);
    assert!(w.events.iter().any(|e| matches!(
        e,
        SimEvent::FieldChanged {
            reason: "close",
            ..
        }
    )));
    w.players[0].x = 146.;
    assert!(w.lower_bridge(0));
    w.start_match();
    assert_eq!(w.field.gates[0].open_until, 0.);
    assert!(!w.nav.is_walkable(0., y));
    assert!(w.field.drop.is_none());
}

#[test]
fn zipline_has_a_landing_and_loses_support_when_an_anchor_collapses() {
    for collapse in [false, true] {
        let mut w = make_fixture();
        w.regenerate_map();
        let high = &w.houses[0];
        let (a, b, z) = high.cable(&w.houses).unwrap();
        let p = &mut w.players[0];
        (p.x, p.y, p.z) = (a.x, a.y, high.roof_height);
        p.input.interact = true;
        w.interactions(0);
        assert!(w.step_ladder(0, 0.6));
        assert!(w.players[0].y.abs() < 40.);
        if collapse {
            w.structural_hit(b.x, b.y, 180., true);
            assert!(w.houses[0].cable(&w.houses).is_none());
        }
        assert!(w.step_ladder(0, 0.8));
        let p = &w.players[0];
        assert_eq!(p.climb, 0);
        if collapse {
            assert!(p.flight.is_some());
        } else {
            assert_eq!((p.x, p.y, p.z), (b.x, b.y, z));
        }
    }
}

#[test]
fn wild_guard_and_closest_player_resolve_one_drop() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.drop_index = 1;
    w.server_time = 8000.;
    w.update_objectives();
    let site = w.field.drop.unwrap();
    for (i, p) in w.players.iter_mut().enumerate() {
        p.x = site.x + if i == 0 { 22. } else { 7. };
        p.y = site.y;
    }
    w.server_time = site.lands_at - 1.;
    w.update_objectives();
    assert!(w.monsters.is_empty());
    w.server_time = site.lands_at;
    w.update_objectives();
    w.update_objectives();
    assert_eq!(w.monsters.len(), 1);
    assert_eq!(w.players[1].shield, 0);
    w.hurt_monster(0, "attacker", 1, 500.);
    w.update_objectives();
    assert!(w.monsters.is_empty());
    assert_eq!(w.players[0].shield, 0);
    assert_eq!(w.players[1].shield, 32);
    assert!(w.map().state.drop.is_none());
    w.server_time = w.next_drop_at;
    w.update_objectives();
    w.server_time = w.field.drop.unwrap().expires_at;
    w.update_objectives();
    assert!(w.field.drop.is_none());
}

#[test]
fn brush_breaks_target_lock_but_not_physical_fire() {
    let mut w = make_fixture();
    place_duel(&mut w);
    w.players[1].x = 340.;
    w.obstacles.push(Obstacle {
        kind: "pine",
        x: 340.,
        y: 77.,
        width: 58.,
        height: 58.,
    });
    assert!(w.concealed(&w.players[0], &w.players[1]));
    assert!(w.shot_clear(&w.players[0], &w.players[1]));
    w.players[1].state = PlayerAnimState::Attack;
    assert!(!w.concealed(&w.players[0], &w.players[1]));
    w.players[1].state = PlayerAnimState::Walk;
    w.destroy_cover(0);
    assert!(!w.concealed(&w.players[0], &w.players[1]));
    w.obstacles.push(Obstacle {
        kind: "sea",
        x: 180.,
        y: 0.,
        width: 120.,
        height: 300.,
    });
    assert!(!w.path_clear(0., 0., 340., 0., 20.));
    assert!(w.clear_ground_fire((0., 0.), (340., 0.)));
}

#[test]
fn every_building_has_two_walkable_entrances_and_drops_are_accessible() {
    for mode in [GameMode::Ffa, GameMode::Team, GameMode::Zombie] {
        let mut w = make_fixture();
        w.mode = mode;
        w.regenerate_map();
        for h in &w.houses {
            let ends = [
                (h.width / 2. + 32., 0.),
                (-h.width / 2. - 32., 0.),
                (0., h.height / 2. + 32.),
                (0., -h.height / 2. - 32.),
            ];
            let open = ends
                .iter()
                .filter(|(dx, dy)| w.path_clear(h.x, h.y, h.x + dx, h.y + dy, ARENA.player_radius))
                .count();
            assert_eq!(open, 2, "{mode:?} {}", h.id);
        }
        for &(x, y) in crate::sim::map::layout(mode).drops {
            assert!(w.nav.is_walkable(x.into(), y.into()), "{mode:?} {x} {y}");
        }
    }
}
