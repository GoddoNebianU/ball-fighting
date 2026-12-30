use super::*;

const ASSIST_WINDOW: f64 = 6000.;

impl SimPlayer {
    pub(super) fn bounty(&self) -> u8 {
        self.streak.saturating_sub(1).min(3) * 4
    }

    pub(super) fn firepower(&self) -> f64 {
        1. + 0.08 * f64::from(self.level)
    }

    pub(super) fn record_contributor(&mut self, id: &str, now: f64) {
        self.contributors
            .retain(|(key, t)| key != id && now - t <= ASSIST_WINDOW);
        self.contributors.push((id.to_owned(), now));
    }

    fn add_shield(&mut self, amount: u8) {
        self.shield = (self.shield + amount).min(50);
    }

    // A shotgun volley, damage field or summon can only trigger once per window.
    pub(super) fn on_contact(
        &mut self,
        now: f64,
        x: f64,
        y: f64,
        wounded: bool,
        damage: f64,
    ) -> (f64, f64) {
        if self.is_ai && !self.is_dead && self.vehicle_id.is_none() {
            let d = distance(self.x, self.y, x, y);
            let band = usize::from(d > 160.) + usize::from(d >= 320.);
            self.ai.hit_ranges[band] = self.ai.hit_ranges[band].saturating_add(1);
        }
        if self.is_dead
            || !self.connected
            || self.vehicle_id.is_some()
            || self.offense.ready_at > now
            || damage <= 0.
        {
            return (damage, 0.);
        }
        let rank = self.offense.rank;
        match self.offense.module {
            Module::Siphon if self.shield < 50 && distance(self.x, self.y, x, y) <= 160. => {
                self.add_shield(2 + 6 * rank);
                self.offense.ready_at = now + 3500.;
            }
            Module::Siege if distance(self.x, self.y, x, y) >= 320. => {
                self.offense.ready_at = now + 3500.;
                return (damage + f64::from(2 + 6 * rank), 450.);
            }
            Module::Pursuit if wounded && self.frenzy == 0 => {
                self.frenzy = 1 + rank;
                self.offense.ready_at = now + 10000.;
            }
            _ => {}
        }
        (damage, 0.)
    }

    pub(super) fn brace_hit(&mut self, now: f64, blocked: bool) -> bool {
        if self.is_ai {
            self.ai.blocks = self.ai.blocks.saturating_add(u16::from(blocked));
            self.ai.hits_taken = self.ai.hits_taken.saturating_add(1);
        }
        if self.defense.ready_at > now {
            return false;
        }
        let rank = self.defense.rank;
        match self.defense.module {
            Module::Guard if blocked => {
                self.frenzy = (self.frenzy + rank).min(8);
                self.defense.ready_at = now + 6000.;
                return true;
            }
            Module::Rescue if self.shield < 50 && self.health <= self.max_health * 0.35 => {
                self.add_shield(10 + 14 * rank);
                self.defense.ready_at = now + 20000.;
            }
            _ => {}
        }
        false
    }
}

impl World {
    pub(super) fn award(&mut self, i: usize, reason: &'static str, gold: u32) {
        self.players[i].gold += gold;
        self.events.push(SimEvent::Reward {
            player_id: self.players[i].id.clone(),
            reason,
            gold,
        });
    }

    pub(super) fn settle_elimination(
        &mut self,
        victim: usize,
        killer: Option<usize>,
    ) -> Option<u32> {
        let target = &mut self.players[victim];
        let bounty = target.bounty();
        target.streak = 0;
        let contributors = std::mem::take(&mut target.contributors);
        let i = killer?;
        let attacker = &mut self.players[i];
        attacker.kills += 1;
        if !attacker.is_dead {
            attacker.streak = attacker.streak.saturating_add(1);
        }
        let team = attacker.team;
        if team > 0 {
            self.team_scores[team as usize - 1] += 1;
        }
        self.award(
            i,
            if bounty > 0 { "shutdown" } else { "kill" },
            8 + u32::from(bounty),
        );
        self.relay(i);
        if self.mode == GameMode::Team {
            for (id, at) in contributors {
                if self.server_time - at > ASSIST_WINDOW {
                    continue;
                }
                if let Some(j) = self.get_player_index(&id) {
                    if j != i && self.players[j].team == team && self.players[j].connected {
                        self.award(j, "assist", 4);
                    }
                }
            }
        }
        Some(self.players[i].kills)
    }

    pub(super) fn relay(&mut self, i: usize) {
        let p = &self.players[i];
        if p.defense.module != Module::Relay
            || p.defense.ready_at > self.server_time
            || p.is_dead
            || !p.connected
        {
            return;
        }
        let ally = self
            .players
            .iter()
            .enumerate()
            .filter(|(j, a)| {
                *j != i
                    && p.team != 0
                    && a.team == p.team
                    && !a.is_dead
                    && a.connected
                    && a.shield < 50
                    && distance(p.x, p.y, a.x, a.y) <= 360.
            })
            .min_by_key(|(_, a)| distance(p.x, p.y, a.x, a.y) as u32)
            .map(|(j, _)| j);
        if ally.is_none() && p.shield >= 50 {
            return;
        }
        let amount = 6 + 8 * p.defense.rank;
        self.players[i].defense.ready_at = self.server_time + 8000.;
        self.players[i].add_shield(amount);
        if let Some(j) = ally {
            self.players[j].add_shield(amount);
        }
    }
}
