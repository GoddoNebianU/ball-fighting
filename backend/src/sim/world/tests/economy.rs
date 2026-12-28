use super::*;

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
