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

    fn vehicle_order(&self, i: usize) -> Option<String> {
        use crate::sim::types::{Rig, VehicleKind};
        let p = &self.players[i];
        if !self.near_shop(p.x, p.y) || self.server_time < p.ai.interaction_after {
            return None;
        }
        let driving = p.vehicle_id.is_some();
        let role = self.role(i);
        let crew = if driving {
            let v = self
                .vehicles
                .iter()
                .find(|v| v.driver_id.as_ref() == Some(&p.id))?;
            if v.kind != VehicleKind::Buggy
                || v.equipment.rig != Rig::Stock
                || v.health < v.max_health * 0.4
            {
                return None;
            }
            v.passenger_id.is_some()
        } else {
            if p.vehicle_ready_at > self.server_time
                || p.offense.rank == 0
                || p.defense.rank == 0
                || !matches!(role, Role::Drive | Role::Guard | Role::Raid | Role::Flank)
                || (role != Role::Drive && p.level == 0)
                || (p.health < p.max_health * 0.4 && p.shield == 0)
            {
                return None;
            }
            false
        };
        // Use transport for a long crossing, but keep gold for a combat rig
        // when already engaged or when a public ride is within reach.
        if !driving
            && self.mode != crate::sim::types::GameMode::Zombie
            && matches!(role, Role::Raid | Role::Flank)
            && !p.ai.target_visible
            && p.x.abs() > 280.
            && !self
                .vehicles
                .iter()
                .any(|v| v.driver_id.is_none() && distance(p.x, p.y, v.x, v.y) < 300.)
        {
            let destination = (-p.x.signum() * 335., p.ai.route_y);
            let obstructed =
                !self.path_clear(p.x, p.y, destination.0, destination.1, ARENA.player_radius);
            if obstructed && p.gold >= VehicleKind::Heli.spec().price {
                return Some("heli".into());
            }
            if p.gold >= VehicleKind::Buggy.spec().price {
                return Some("buggy".into());
            }
            if p.gold >= VehicleKind::Horse.spec().price {
                return Some("horse".into());
            }
        }
        let budget = p.gold + if driving { 15 } else { 0 };
        // On defense, reserve the post for the next siege if this role wants
        // artillery. Spending the first 25 every break crowds out all other rigs.
        if self.mode == crate::sim::types::GameMode::Zombie
            && !driving
            && budget < 35
            && role != Role::Flank
        {
            return None;
        }
        if budget < 25 || (crew && budget < 35) {
            return None;
        }
        let [close, mid, far] = p.ai.hit_ranges;
        let ride = if crew {
            "rigShield"
        } else if budget >= 40 && role == Role::Drive && !driving {
            "tank"
        } else if budget >= 40 && far >= mid.max(close) {
            "rigRail"
        } else if budget >= 35
            && role == Role::Guard
            && p.team != 0
            && self.players.iter().any(|q| {
                q.id != p.id
                    && q.team == p.team
                    && !q.is_dead
                    && distance(p.x, p.y, q.x, q.y) < 300.
            })
        {
            "rigShield"
        } else if budget >= 35 && close > mid.max(far) {
            "rigHammer"
        } else if budget >= 35 && mid >= close && role != Role::Flank {
            "rigMortar"
        } else if budget >= 30 && close >= far {
            "rigFlame"
        } else {
            "rigSaw"
        };
        Some(if driving {
            format!("fit:{ride}")
        } else {
            ride.to_owned()
        })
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
        let ride = self.vehicle_order(i);
        let Some(item) = ride.as_deref().or_else(|| self.shopping_list(i)) else {
            return;
        };
        let before = p.offense.module;
        let bought = self.purchase(i, item);
        let p = &mut self.players[i];
        p.ai.shop_after = self.server_time + 700.;
        if bought && ride.is_some() {
            p.ai.unstuck_until = 0.;
            p.ai.stuck_since = self.server_time;
            p.ai.leave_at = self.server_time + 24000.;
        }
        if before != p.offense.module {
            p.ai.refit_after = self.server_time + 25000.;
        }
    }
}
