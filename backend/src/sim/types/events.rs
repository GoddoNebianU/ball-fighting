use super::{House, VehicleKind};
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SimEvent {
    #[serde(rename_all = "camelCase")]
    Trade {
        player_id: String,
        item: String,
        cost: u32,
    },
    #[serde(rename_all = "camelCase")]
    Reward {
        player_id: String,
        reason: &'static str,
        gold: u32,
    },
    FieldChanged {
        state: super::BattlefieldState,
        reason: &'static str,
    },
    #[serde(rename_all = "camelCase")]
    CastPath {
        weapon_index: i32,
        from: [f64; 3],
        to: [f64; 3],
        hop: u8,
    },
    #[serde(rename_all = "camelCase")]
    Damage {
        target_id: String,
        attacker_id: String,
        amount: f64,
        weapon_index: i32,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    Death {
        player_id: String,
        killer_id: String,
        killer_name: String,
        victim_name: String,
        weapon_name: String,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    Respawn {
        player_id: String,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    Shot {
        player_id: String,
        weapon_index: i32,
        x: f64,
        y: f64,
        aim: f64,
    },
    #[serde(rename_all = "camelCase")]
    Melee {
        player_id: String,
        weapon_index: i32,
        x: f64,
        y: f64,
        aim: f64,
    },
    #[serde(rename_all = "camelCase")]
    Deflect {
        player_id: String,
        reflected: bool,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    Impact {
        weapon_index: i32,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    PackSpawn {
        pack_id: String,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    PackPickup {
        pack_id: String,
        player_id: String,
        amount: f64,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    VehicleOutOfFuel {
        player_id: String,
    },
    #[serde(rename_all = "camelCase")]
    VehicleDestroyed {
        vehicle_id: String,
        kind: VehicleKind,
        x: f64,
        y: f64,
        occupant_ids: Vec<String>,
        player_name: String,
    },
    #[serde(rename_all = "camelCase")]
    HouseSearched {
        player_id: String,
        player_name: String,
        house_id: String,
        reward: &'static str,
        gold: u32,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    BuildingDamaged {
        house: House,
        section: usize,
    },
    CoverDestroyed {
        kind: &'static str,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    StrikeLanded {
        kind: u8,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    EliteSlain {
        mage: bool,
        lightning: bool,
        player_name: String,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    TreeChopped {
        player_id: String,
        player_name: String,
        x: f64,
        y: f64,
    },
    #[serde(rename_all = "camelCase")]
    MatchOver {
        winner_id: String,
        winner_name: String,
    },
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sim::types::{Buff, PlayerAnimState, PlayerSnapshot};

    #[test]
    fn sim_events_use_camel_case_fields() {
        let event = SimEvent::Damage {
            target_id: "p1".to_string(),
            attacker_id: "p2".to_string(),
            amount: 15.0,
            weapon_index: 2,
            x: 1.0,
            y: 2.0,
        };
        let value = serde_json::to_value(event).unwrap();
        assert_eq!(value["type"], "damage");
        assert!(value.get("targetId").is_some());
        assert!(value.get("target_id").is_none());
    }

    #[test]
    fn snapshots_use_the_client_isai_key() {
        let player = PlayerSnapshot {
            reload_end_at: 0.,
            swing: None,
            seal: None,
            z: 0.,
            id: "p1".to_string(),
            name: "A".to_string(),
            color: 0xffffff,
            is_ai: true,
            connected: true,
            is_host: false,
            x: 0.0,
            y: 0.0,
            aim: 0.0,
            health: 200.0,
            max_health: 200.0,
            weapon_index: 2,
            ammo: -1.0,
            reloading: false,
            protected_until: 0.0,
            is_dead: false,
            respawn_at: 0.0,
            kills: 0,
            deaths: 0,
            team: 0,
            level: 0,
            gold: 0,
            driving: false,
            skin: 0,
            state: PlayerAnimState::Idle,
            last_processed_seq: -1,
            shield: 0,
            frenzy: 0,
            barrage: 0,
            storm: 0,
            buff: Buff::None,
            buff_until: 0.,
            offense: Default::default(),
            defense: Default::default(),
            bounty: 0,
            shield_ready_at: 0.,
            vehicle_ready_at: 0.,
            vitality_level: 0,
            vehicle_kind: None,
            vehicle_seat: None,
            vehicle_fuel: 0.0,
        };
        let value = serde_json::to_value(player).unwrap();
        assert_eq!(value["isAI"], true);
        assert!(value.get("isAi").is_none());
        assert_eq!(value["lastProcessedSeq"], -1);
    }
}
