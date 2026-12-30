use super::{objectives::Role, *};
use crate::sim::types::Module;

impl World {
    pub(super) fn shopping_list(&self, i: usize) -> Option<&'static str> {
        let p = &self.players[i];
        let gold = p.gold;
        if gold < 10 {
            return None;
        }
        let hurt = p.health < p.max_health * 0.5;
        if hurt && p.shield < 15 && p.shield_ready_at <= self.server_time {
            return Some("shield");
        }

        // Fit actual engagements rather than the nominal range of the selected class.
        let [close, mid, far] = p.ai.hit_ranges;
        let samples = close.saturating_add(mid).saturating_add(far);
        let offense = if samples < 4 {
            match get_weapon(p.weapon_index).range {
                r if r <= 160. => ("siphon", Module::Siphon),
                r if r >= 500. => ("siege", Module::Siege),
                _ => ("pursuit", Module::Pursuit),
            }
        } else if close > mid.max(far) {
            ("siphon", Module::Siphon)
        } else if far > mid {
            ("siege", Module::Siege)
        } else {
            ("pursuit", Module::Pursuit)
        };
        let support = matches!(self.role(i), Role::Guard | Role::Raid | Role::Loot);
        let defense = if p.team != 0 && support {
            "relay"
        } else if p.ai.blocks.saturating_mul(4) > p.ai.hits_taken {
            "guard"
        } else {
            "rescue"
        };
        if p.defense.rank == 0 && (support || hurt || p.offense.rank > 0) {
            return Some(defense);
        }
        if p.offense.rank == 0 {
            return Some(offense.0);
        }
        if samples >= 12 && self.server_time >= p.ai.refit_after && p.offense.module != offense.1 {
            return Some(offense.0);
        }
        if p.level == 0 {
            return Some("damage");
        }
        if p.vitality_level == 0 && gold >= 15 {
            return Some("vitality");
        }
        if gold >= 20 {
            if p.offense.rank < 2 {
                return Some(match p.offense.module {
                    Module::Siege => "siege",
                    Module::Siphon => "siphon",
                    _ => "pursuit",
                });
            }
            if p.defense.rank < 2 {
                return Some(match p.defense.module {
                    Module::Relay => "relay",
                    Module::Guard => "guard",
                    _ => "rescue",
                });
            }
            if p.level < 3 && gold >= 10 * (1 + u32::from(p.level)) {
                return Some("damage");
            }
            if p.storm == 0 && p.ai.target_visible {
                return Some("storm");
            }
        }
        if gold >= 15 && p.vitality_level < 2 {
            return Some("vitality");
        }
        if p.shield <= 18 && p.shield_ready_at <= self.server_time {
            return Some("shield");
        }
        if gold >= 15 && p.frenzy == 0 {
            return Some("frenzy");
        }
        if p.buff == crate::sim::types::Buff::None && p.ai.target_visible {
            return Some(if hurt { "stoneskin" } else { "haste" });
        }
        None
    }

    pub(super) fn shop_for_bot(&mut self, i: usize) {
        let p = &self.players[i];
        if p.gold < 10
            || self.houses.is_empty()
            || self.server_time < p.ai.shop_after
            || p.z > 0.
            || !(self.field_shop() || self.near_shop(p.x, p.y))
        {
            return;
        }
        let Some(item) = self.shopping_list(i) else {
            return;
        };
        let item = if self.role(i) == Role::Drive
            && p.vehicle_id.is_none()
            && self.near_shop(p.x, p.y)
            && p.gold >= 40
            && p.offense.rank > 0
            && p.ai.interaction_after <= self.server_time
            && !self
                .vehicles
                .iter()
                .any(|v| v.driver_id.is_none() && distance(p.x, p.y, v.x, v.y) < 400.)
        {
            "tank"
        } else {
            item
        };
        let before = p.offense.module;
        self.purchase(i, item);
        let p = &mut self.players[i];
        p.ai.shop_after = self.server_time + 700.;
        if item == "tank" {
            p.ai.leave_at = self.server_time + 18000.;
        }
        if before != p.offense.module {
            p.ai.refit_after = self.server_time + 25000.;
        }
    }
}
