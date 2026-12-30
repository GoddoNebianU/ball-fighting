use super::*;

#[test]
fn fleet_shop_checks_every_wire_code_price_and_seat() {
    let offers = [
        ("rigHammer", 35, false),
        ("rigMortar", 35, false),
        ("rigRail", 40, false),
        ("rigFlame", 30, false),
        ("rigSaw", 25, false),
        ("rigShield", 35, true),
    ];
    for (code, (item, price, dual)) in offers.into_iter().enumerate() {
        let mut w = make_fixture();
        for p in &mut w.players {
            p.x = 0.;
            p.y = 0.;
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
        assert!(w.operate_rig(0));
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
    w.operate_rig(0);
    assert_eq!(w.monsters[0].health, 150.);
    w.server_time = 700.;
    w.operate_rig(0);
    assert!(w.monsters[0].health < w.monsters[1].health);
    assert!(w.monsters[1].health < 150.);
    assert_eq!(w.monsters[2].health, 150.);
    assert!(w.players[0].push_vx < 0.);
}

#[test]
fn fleet_shield_requires_a_frontal_crossing_and_spends_capacity() {
    let mut w = fleet_fixture("rigShield");
    w.operate_rig(0);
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
