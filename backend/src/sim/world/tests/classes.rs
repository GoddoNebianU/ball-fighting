use super::*;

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
fn sniper_damage_depends_on_travel_and_katana_boosts_stride() {
    for (x, damage) in [(180., 46.), (350., get_weapon(4).damage)] {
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
    assert_eq!(w.players[1].health, ARENA.max_health);
    w.players[0].next_attack_at = 0.;
    w.players[0].weapon_index = WHIRLWIND;
    w.try_attack(0, get_weapon(WHIRLWIND));
    complete_swing(&mut w);
    assert_eq!(
        w.players[1].health,
        ARENA.max_health - get_weapon(WHIRLWIND).damage
    );
    assert!(w.players[1].push_vx < 0.);
}

#[test]
fn blade_guard_reflects_then_absorbs_but_back_and_magic_still_hurt() {
    for (id, front, late, expected) in [
        (2, true, false, ARENA.max_health),
        (2, true, true, ARENA.max_health),
        (
            2,
            false,
            false,
            ARENA.max_health - (get_weapon(2).damage * 0.5).round(),
        ),
        (
            FIRE_BOLT,
            true,
            false,
            ARENA.max_health - (get_weapon(FIRE_BOLT).damage * 0.5).round(),
        ),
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
            if front && !late && id == 2 {
                ARENA.max_health - get_weapon(2).damage
            } else {
                ARENA.max_health
            }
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
    for (time, hp) in [
        (0., ARENA.max_health),
        (400., ARENA.max_health - get_weapon(2).damage),
    ] {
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
    w.players[0].health = ARENA.max_health / 2.;
    w.try_attack(0, get_weapon(BLOOD_RITE));
    complete_swing(&mut w);
    assert_eq!(w.players[0].health, ARENA.max_health / 2. - 10.);
    assert_eq!(
        w.players[1].health,
        ARENA.max_health - (get_weapon(BLOOD_RITE).damage * 1.3).round()
    );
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
fn stormcaller_marks_then_strikes() {
    for (id, count) in [(STORM_LINE, 3), (STORM_RING, 1)] {
        let mut w = class_duel(TEMPEST, id);
        w.try_attack(0, get_weapon(id));
        assert_eq!(w.strikes.len(), count);
        assert_eq!(w.players[1].health, ARENA.max_health);
        w.server_time = 2300.;
        w.resolve_strikes();
        assert!(w.players[1].health < ARENA.max_health);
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
    assert!(w.players[1].health < ARENA.max_health);
    w.summon_grove(0);
    assert_eq!(w.monsters.len(), 1);
    w.players[1].team = 1;
    w.players[0].team = 1;
    w.hurt_monster(0, "target", 2, MonsterKind::Grove.max_health());
    assert_eq!(w.monsters[0].health, MonsterKind::Grove.max_health());
    w.players[1].team = 2;
    w.hurt_monster(0, "target", 2, MonsterKind::Grove.max_health());
    w.update_monsters(STEP);
    assert!(w.monsters.is_empty());
    assert!(w.coins.is_empty());
    w.summon_grove(0);
    w.server_time += 12001.;
    w.update_monsters(STEP);
    assert!(w.monsters.is_empty());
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
    assert_eq!(
        w.players[1].health,
        ARENA.max_health - get_weapon(COMMAND).damage
    );
    w.players[0].next_attack_at = 0.;
    w.try_attack(0, get_weapon(DRAIN));
    assert!(w.monsters[m].health > 30.);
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
