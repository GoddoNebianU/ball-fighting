use super::*;

fn wall(w: &mut World, x: f64) {
    w.obstacles.push(Obstacle {
        kind: "wall",
        x,
        y: 0.,
        width: 10.,
        height: 500.,
    });
}

#[test]
fn wall_hits_once_per_pulse_and_burnout_chains_only_in_sight() {
    let mut w = class_duel(FIRE_MAGE, FIRE_WALL);
    w.players[0].input.throw_range = 200.;
    w.players[1].y = 44.;
    w.try_attack(0, get_weapon(FIRE_WALL));
    assert_eq!(w.strikes.len(), 5);
    assert_eq!(w.players[0].mana, 60.);
    for n in 1..=4 {
        w.server_time = f64::from(n) * 500.;
        w.tick_effects(w.server_time - 20.);
    }
    assert_eq!(w.players[1].health, 76.);
    assert!(w.get_snapshot().strikes.iter().any(|s| s.kind == BURN + 2));
    for (id, x) in [("near", 285.), ("behind", 340.)] {
        let j = add_human(&mut w, id);
        w.players[j].x = x;
        w.players[j].y = 44.;
        w.players[j].protected_until = 0.;
        w.attach("attacker", id.to_string(), BURN);
    }
    wall(&mut w, 315.);
    w.try_attack(0, get_weapon(BURNOUT));
    assert_eq!(w.players[0].mana, 45.);
    assert_eq!(w.players[2].health, 52.);
    assert_eq!(w.players[3].health, 100.);
    assert_eq!(w.links.len(), 1);
}

#[test]
fn holding_missiles_sweeps_with_current_aim_then_stops() {
    let mut w = class_duel(FIRE_MAGE, MAGIC_MISSILE);
    w.try_attack(0, get_weapon(MAGIC_MISSILE));
    w.server_time = 351.;
    w.players[0].aim = 1.5;
    w.try_attack(0, get_weapon(MAGIC_MISSILE));
    assert_eq!(w.players[1].health, 100.);
    w.server_time += 201.;
    w.players[0].aim = 0.;
    w.try_attack(0, get_weapon(MAGIC_MISSILE));
    assert_eq!(w.players[1].health, 91.);
    w.players[0].input.attack = false;
    w.server_time += 201.;
    w.try_attack(0, get_weapon(MAGIC_MISSILE));
    assert_eq!(w.players[0].mana, 66.);
    assert!(w.players[0].channel.is_none());
}

#[test]
fn charged_axe_extends_and_leap_hits_on_landing() {
    for blocked in [true, false] {
        let mut w = class_duel(BERSERKER, HEW);
        if blocked {
            wall(&mut w, 100.);
        }
        w.try_attack(0, get_weapon(HEW));
        w.server_time = 800.;
        w.players[0].input.attack = false;
        w.try_attack(0, get_weapon(HEW));
        complete_swing(&mut w);
        assert_eq!(w.players[1].health, if blocked { 100. } else { 26. });
    }
    let mut w = class_duel(BERSERKER, EXECUTE);
    w.players[1].health = 30.;
    w.try_attack(0, get_weapon(EXECUTE));
    w.players[0].input.attack = false;
    step_for(&mut w, 0.3);
    assert!(w.players[0].z > 35.);
    assert_eq!(w.players[1].health, 30.);
    step_for(&mut w, 0.65);
    assert!(w.players[1].is_dead);
    assert!(w.players[0].next_attack_at <= w.server_time);
}

#[test]
fn blood_channel_charges_only_for_completed_inputs() {
    let mut w = class_duel(BERSERKER, BLOOD_RITE);
    w.try_attack(0, get_weapon(BLOOD_RITE));
    complete_swing(&mut w);
    w.server_time = 421.;
    w.try_attack(0, get_weapon(BLOOD_RITE));
    assert_eq!(w.players[0].health, 80.);
    complete_swing(&mut w);
    w.players[0].input.attack = false;
    w.server_time = 842.;
    w.try_attack(0, get_weapon(BLOOD_RITE));
    assert!(w.players[0].channel.is_none());
    assert_eq!(w.players[0].health, 80.);
}

#[test]
fn reciprocal_oaths_redirect_once_then_break_on_cover() {
    let mut w = class_duel(WARDEN, OATH);
    w.players[1].set_skin(WARDEN);
    for p in &mut w.players {
        p.team = 1;
    }
    w.link_ally(0);
    w.link_ally(1);
    assert_eq!(w.links.len(), 2);
    w.apply_damage("foe", "F", 1, get_weapon(2), 50., 1., 0.);
    assert_eq!((w.players[0].health, w.players[1].health), (80., 70.));
    wall(&mut w, 100.);
    w.tick_effects(0.);
    assert!(w.links.is_empty());
}

#[test]
fn intercept_spends_once_even_if_touch_is_cancelled() {
    for release in [true, false] {
        let mut w = class_duel(WARDEN, AEGIS);
        w.players[1].aim = std::f64::consts::PI;
        w.spawn_bullet(1, get_weapon(2));
        w.players[0].input.touch_draw = Some(true);
        w.try_attack(0, get_weapon(AEGIS));
        assert!(w.bullets.is_empty());
        w.players[0].input.touch_draw = Some(false);
        w.players[0].input.attack = release;
        w.try_attack(0, get_weapon(AEGIS));
        assert_eq!(w.players[0].mana, 80.);
        assert_eq!(w.players[0].shield, if release { 6 } else { 0 });
        assert_eq!(w.players[0].swing.is_some(), release);
    }
}

#[test]
fn stomp_grows_seeds_and_dispatches_guardian_after_impact() {
    let mut w = class_duel(DRUID, COMMAND);
    w.summon_grove(0);
    w.patch("attacker", SEED, Point { x: 215., y: 0. });
    w.players[0].input.throw_range = 380.;
    w.try_attack(0, get_weapon(COMMAND));
    assert_eq!(w.players[1].health, 32.);
    assert_eq!(w.strikes.iter().filter(|s| s.kind == VINES).count(), 2);
    assert!(!w.strikes.iter().any(|s| s.kind == SEED));
    let start = w.monsters[0].x;
    w.step_grove(0, STEP);
    assert!(w.monsters[0].x > start);
}

#[test]
fn nodes_relay_around_a_corner_and_discharge_only_for_owner() {
    let mut w = class_duel(TEMPEST, CHAIN);
    w.players[1].y = 315.;
    for q in [Point { x: 160., y: 0. }, Point { x: 160., y: 160. }] {
        w.patch("attacker", NODE, q);
    }
    w.patch("target", NODE, Point { x: 50., y: 0. });
    assert_eq!(w.storm_points(0, 540.)[1].y, 160.);
    w.try_attack(0, get_weapon(CHAIN));
    assert_eq!(w.players[1].health, 62.);
    w.server_time = 130.;
    w.try_attack(0, get_weapon(DISCHARGE));
    assert_eq!(w.strikes.iter().filter(|s| s.kind == NODE).count(), 1);
    assert_eq!(
        w.strikes
            .iter()
            .filter(|s| s.kind == 5 && s.due == 130.)
            .count(),
        2
    );
}

#[test]
fn blocking_on_axe_contact_pulls_the_target_instead() {
    let mut w = class_duel(BERSERKER, HURL_AXE);
    w.try_attack(0, get_weapon(HURL_AXE));
    w.players[0].input.block = true;
    for _ in 0..30 {
        w.update_bullets(STEP);
    }
    assert_eq!(w.players[0].push_vx, 0.);
    assert!(w.players[1].push_vx < 0.);
}

#[test]
fn flame_spread_and_ground_effects_are_bounded() {
    let mut w = class_duel(FIRE_MAGE, METEOR);
    let center = Point { x: 200., y: 0. };
    w.ignite_area("attacker", center, false);
    w.ignite_area("attacker", center, true);
    assert_eq!(w.strikes.len(), 9);
    for i in 1..=20 {
        w.patch(
            "attacker",
            FLAME,
            Point {
                x: 0.,
                y: f64::from(i) * 35.,
            },
        );
    }
    assert_eq!(w.strikes.len(), 12);
    w.server_time = 3501.;
    w.resolve_strikes();
    assert!(w.strikes.is_empty());
    assert_eq!(w.players[1].health, 100.);
}

#[test]
fn leech_accelerates_near_guardian_and_ends_on_death() {
    let mut w = class_duel(DRUID, DRAIN);
    w.summon_grove(0);
    w.try_attack(0, get_weapon(DRAIN));
    w.server_time = 501.;
    w.tick_effects(490.);
    let health = w.players[1].health;
    w.server_time = 752.;
    w.tick_effects(740.);
    assert_eq!(w.players[1].health, health - 4.);
    w.apply_damage("target", "T", 0, get_weapon(2), 200., 0., 0.);
    assert!(w.links.is_empty());
}

#[test]
fn charge_cancel_after_timeout_never_releases_a_swing() {
    let mut w = class_duel(BERSERKER, HEW);
    w.players[0].input.touch_draw = Some(true);
    w.players[0].input.attack = false;
    w.try_attack(0, get_weapon(HEW));
    assert!(w.players[0].draw_start.is_some());
    w.server_time = 600.;
    w.step(STEP);
    assert!(w.players[0].draw_start.is_none());
    assert!(w.players[0].swing.is_none());
}
