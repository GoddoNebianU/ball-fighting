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

mod abilities;
mod ai;
mod classes;
mod combat;
mod economy;
mod fleet;
mod match_rules;
mod terrain;
mod vehicles;
mod zombies;
