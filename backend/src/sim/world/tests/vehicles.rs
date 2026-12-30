use super::*;

#[test]
fn vehicles_drop_on_exit_and_monsters_reward_once() {
    let mut w = make_fixture();
    w.camp_seed = 0;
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
        .position(|m| m.kind == MonsterKind::Splitjaw)
        .expect("melee monster");
    let mkind = w.monsters[index].kind;
    let mx = w.monsters[index].x;
    let my = w.monsters[index].y;
    let monster_count = w.monsters.len();
    w.players[0].x = mx - 20.;
    w.players[0].y = my;
    w.server_time = 2000.;
    w.update_monsters(STEP);
    assert_eq!(w.players[0].health, ARENA.max_health);
    w.server_time += 650.;
    w.update_monsters(STEP);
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
        kind: MonsterKind::Splitjaw,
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

fn buggy_collision_fixture(speed: f64) -> (World, usize) {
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
    (world, vi)
}

#[test]
fn ram_launch_distance_grows_with_impact_speed() {
    let launch_distance = |speed: f64| -> f64 {
        let (mut world, vi) = buggy_collision_fixture(speed);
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
    let fast = launch_distance(VehicleKind::Buggy.spec().max_forward_speed);
    assert!(slow > 60.0, "slow ram should still launch: {slow}");
    assert!(
        fast > slow + 80.0,
        "faster ram must launch farther: slow={slow}, fast={fast}"
    );
}

#[test]
fn moving_vehicle_keeps_pushing_target_ahead() {
    let (mut world, vi) = buggy_collision_fixture(260.0);
    let vehicle_id = world.vehicles[vi].id.clone();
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
    let x = v.x + v.kind.spec().body_radius + 22.;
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
fn public_fleet_replaces_lost_chassis_but_never_duplicates_or_spawns_on_people() {
    let mut w = make_fixture();
    w.regenerate_map();
    w.start_match();
    assert_eq!(w.vehicles.len(), 2);
    let v = w.vehicles[0].clone();
    w.assign_seat(0, 0, VehicleSeat::Driver);
    w.vehicles[0].x = 0.;
    w.server_time = 45000.;
    w.restock_depots();
    assert_eq!(w.vehicles.len(), 2);
    w.damage_vehicle(&v.id, 1000.);
    w.server_time += 24999.;
    w.restock_depots();
    assert_eq!(w.vehicles.len(), 1);
    w.players[0].x = v.x;
    w.players[0].y = v.y;
    w.server_time += 1.;
    w.restock_depots();
    assert_eq!(w.vehicles.len(), 1);
    w.players[0].x = 0.;
    w.restock_depots();
    assert_eq!(w.vehicles.len(), 2);
    assert_ne!(w.vehicles[1].id, v.id);
    assert_eq!((w.vehicles[1].x, w.vehicles[1].y), (v.x, v.y));
    w.mode = GameMode::Zombie;
    w.start_match();
    assert!(w.vehicles.is_empty());
    w.defense.wave = 4;
    w.restock_depots();
    assert_eq!(w.vehicles.len(), 1);
    assert!(w.vehicles[0].x > 0.);
}

#[test]
fn abandoned_vehicles_remain_stealable_then_clear_when_unobserved() {
    let (mut w, vi) = buggy_collision_fixture(0.);
    w.leave_vehicle(0);
    w.server_time = 31000.;
    w.restock_depots();
    assert_eq!(w.vehicles.len(), 1);
    assert!(w.handle_vehicle_interact(0));
    assert_eq!(w.vehicle_index_for_player(0), Some(vi));
    w.leave_vehicle(0);
    w.players[0].x = 300.;
    w.server_time += 29999.;
    w.restock_depots();
    assert_eq!(w.vehicles.len(), 1);
    w.server_time += 1.;
    w.restock_depots();
    assert!(w.vehicles.is_empty());
}

#[test]
fn refit_respects_seats_damage_and_chassis_cooldown() {
    let (mut w, vi) = buggy_collision_fixture(140.);
    let id = w.vehicles[vi].id.clone();
    w.vehicles[vi].health = 100.;
    w.vehicles[vi].ram_ready_at = 700.;
    w.assign_seat(1, vi, VehicleSeat::Passenger);
    w.players[1].gold = 100;
    assert!(!w.buy_shop_item("target", "fit:rigShield"));
    assert!(!w.buy_shop_item("attacker", "fit:rigRail"));
    assert!(!w.buy_shop_item("attacker", "fit:tank"));
    assert!(w.buy_shop_item("attacker", "fit:rigShield"));
    assert_eq!(w.players[0].gold, 60);
    assert_eq!(w.vehicles.len(), 1);
    let v = &w.vehicles[vi];
    assert_eq!(v.id, id);
    assert_eq!((v.health, v.max_health, v.ram_ready_at), (150., 300., 700.));
    assert_eq!(v.passenger_id.as_deref(), Some("target"));
    assert!(!w.buy_shop_item("attacker", "fit:rigShield"));
    w.set_connected("attacker", false);
    assert_eq!(w.players[1].vehicle_seat, Some(VehicleSeat::Driver));
    w.set_connected("attacker", true);
    assert!(!w.buy_shop_item("attacker", "tank"));
    assert!(!w.buy_shop_item("attacker", "fit:rigSaw"));
    assert_eq!(w.players[0].gold, 60);
    w.server_time = 24000.;
    w.vehicles[vi].x = 200.;
    assert!(w.buy_shop_item("attacker", "tank"));
}

#[test]
fn repair_is_interrupted_by_fire_and_damage_and_stops_at_sixty_percent() {
    let (mut w, vi) = buggy_collision_fixture(0.);
    w.vehicles[vi].health = 65.;
    w.server_time = 2900.;
    w.players[0].input.attack = true;
    w.tick_vehicles(0.1);
    w.players[0].input.attack = false;
    w.server_time = 4000.;
    w.tick_vehicles(0.1);
    assert_eq!(w.vehicles[vi].health, 65.);
    let id = w.vehicles[vi].id.clone();
    w.damage_vehicle(&id, 5.);
    w.server_time = 6999.;
    w.tick_vehicles(0.1);
    assert_eq!(w.vehicles[vi].health, 60.);
    for _ in 0..25 {
        w.server_time += 100.;
        w.tick_vehicles(0.1);
    }
    assert_eq!(w.vehicles[vi].health, 120.);
}

#[test]
fn rams_scale_with_speed_and_incidence_and_respect_altitude_and_cover() {
    let hit = |speed: f64, offset: f64, z: f64, wall: bool| {
        let (mut w, _) = buggy_collision_fixture(speed);
        let p = &mut w.players[1];
        p.x = speed.signum() * 30.;
        p.y = offset;
        p.z = z;
        if wall {
            w.obstacles.push(Obstacle {
                kind: "wall",
                x: 20.,
                y: 0.,
                width: 5.,
                height: 100.,
            });
        }
        w.update_vehicle_rams();
        let p = &w.players[1];
        (p.max_health - p.health, p.push_vx, p.y)
    };
    let slow = hit(130., 0., 0., false);
    let fast = hit(480., 0., 0., false);
    let graze = hit(480., 46., 0., false);
    assert!(fast.0 > slow.0 && fast.0 > graze.0 && graze.0 > 0.);
    assert!(graze.2 >= 46.);
    assert!(hit(-175., 0., 0., false).1 < 0.);
    assert_eq!(hit(480., 0., 10., false).0, 0.);
    assert_eq!(hit(480., 0., 0., true).0, 0.);
    let (mut w, vi) = buggy_collision_fixture(400.);
    w.vehicles[vi].kind = VehicleKind::Heli;
    w.players[1].x = 35.;
    w.players[1].y = 0.;
    w.update_vehicle_rams();
    assert_eq!(w.players[1].x, 35.);
    assert_eq!(w.players[1].health, ARENA.max_health);
}

#[test]
fn opposing_vehicles_trade_one_impact_each_and_heavier_hull_yields_less() {
    let (mut w, b) = buggy_collision_fixture(390.);
    let t = w.spawn_vehicle(VehicleKind::Tank, 92., 0., std::f64::consts::PI, 1.);
    w.assign_seat(1, t, VehicleSeat::Driver);
    w.vehicles[t].speed = 210.;
    w.update_vehicle_rams();
    assert!(w.vehicles[b].x < 0. && w.vehicles[t].x > 92.);
    assert!(w.vehicles[b].x.abs() > w.vehicles[t].x - 92.);
    for (i, v) in w.vehicles.iter().enumerate() {
        assert!(v.health < v.max_health && v.ram_ready_at > 0.);
        assert_eq!(w.players[i].x, v.x);
    }
    let hp = w.vehicles[b].health;
    w.update_vehicle_rams();
    assert_eq!(w.vehicles[b].health, hp);
}

#[test]
fn projectile_clips_rotating_hull_not_the_turret_and_rear_armor_is_weaker() {
    let shoot = |heading: f64, y: f64| {
        let mut w = make_fixture();
        place_duel(&mut w);
        let vi = w.spawn_vehicle(VehicleKind::Tank, 200., 0., heading, 1.);
        w.assign_seat(1, vi, VehicleSeat::Driver);
        w.players[1].aim = std::f64::consts::FRAC_PI_2;
        w.players[0].aim = 0.;
        w.spawn_bullet(0, get_weapon(2));
        let b = &mut w.bullets[0];
        b.x = 105.;
        b.y = y;
        b.z = 0.;
        b.vx = 1400.;
        b.vy = 0.;
        b.vz = 0.;
        b.radius = 3.;
        w.update_bullets(0.1);
        w.vehicles[vi].max_health - w.vehicles[vi].health
    };
    let rear = shoot(0., 37.);
    let front = shoot(std::f64::consts::PI, 37.);
    assert!(rear > front && front > 0.);
    assert_eq!(shoot(0., 49.), 0.);
    assert!(shoot(std::f64::consts::FRAC_PI_2, 49.) > 0.);
}

#[test]
fn brake_steers_in_place_and_does_not_consume_storm() {
    let (mut w, vi) = buggy_collision_fixture(120.);
    w.players[0].storm = 1;
    w.players[0].input = MoveInput {
        move_x: 1.,
        move_y: 1.,
        block: true,
        ..Default::default()
    };
    w.players[1].x = 200.;
    w.step(0.1);
    assert_eq!(w.vehicles[vi].speed, 0.);
    assert!(w.vehicles[vi].aim > 0.1);
    assert_eq!(w.players[0].storm, 1);
}

#[test]
fn refit_grace_requires_recent_stall_entry_by_the_same_driver() {
    for (elapsed, reset, expected) in [
        (200., false, true),
        (251., false, false),
        (200., true, false),
    ] {
        let (mut w, vi) = buggy_collision_fixture(490.);
        w.service_vehicles(0.016);
        w.server_time += elapsed;
        w.players[0].x = 145.;
        w.vehicles[vi].x = 145.;
        if reset {
            w.assign_seat(0, vi, VehicleSeat::Driver);
        }
        assert!(!w.buy_shop_item("attacker", "damage"));
        assert_eq!(w.buy_shop_item("attacker", "fit:rigSaw"), expected);
        assert_eq!(w.players[0].gold, if expected { 70 } else { 80 });
    }
}

#[test]
fn helicopter_can_pick_up_a_passenger_after_takeoff_only_while_hovering() {
    let mut w = make_fixture();
    let vi = w.spawn_vehicle(VehicleKind::Heli, 0., 0., 0., 0.7);
    w.enter_vehicle(0, vi, VehicleSeat::Driver);
    w.players[1].x = 10.;
    w.players[1].y = 0.;
    w.vehicles[vi].speed = 120.;
    assert!(!w.handle_vehicle_interact(1));
    w.vehicles[vi].speed = 0.;
    assert!(w.handle_vehicle_interact(1));
    assert_eq!(w.players[1].vehicle_seat, Some(VehicleSeat::Passenger));
    assert_eq!(w.players[1].vehicle_fuel, 0.7);
    w.leave_vehicle(0);
    assert_eq!(w.players[1].vehicle_seat, Some(VehicleSeat::Driver));
    assert_eq!(w.vehicles[vi].fuel, 0.7);
}
