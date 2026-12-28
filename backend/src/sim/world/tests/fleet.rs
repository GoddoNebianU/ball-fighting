use super::*;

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
