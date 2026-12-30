use super::*;
impl World {
    #[allow(clippy::too_many_arguments)]
    pub(super) fn apply_damage(
        &mut self,
        attacker_id: &str,
        attacker_name: &str,
        target_index: usize,
        weapon: WeaponDef,
        damage: f64,
        dir_x: f64,
        dir_y: f64,
    ) {
        let target_id;
        let target_name;
        let target_x;
        let target_y;
        {
            let target = &self.players[target_index];
            if target.is_dead || !target.connected {
                return;
            }
            if target.protected_until > self.server_time || self.friendly(attacker_id, target) {
                return;
            }
            if !attacker_id.is_empty() && attacker_id == target.id {
                return;
            }
            target_id = target.id.clone();
            target_name = target.name.clone();
            target_x = target.x;
            target_y = target.y;
        }

        let attacker = self.get_player_index(attacker_id);
        if self.mode == GameMode::Team
            && attacker.is_some()
            && self.players[target_index].vehicle_id.is_none()
        {
            self.players[target_index].record_contributor(attacker_id, self.server_time);
        }
        let (damage, extra_push) = if let Some(i) = attacker {
            let t = &self.players[target_index];
            let (x, y, wounded) = (t.x, t.y, t.health <= t.max_health * 0.5);
            self.players[i].on_contact(self.server_time, x, y, wounded, damage)
        } else {
            (damage, 0.)
        };
        let blocked = self.players[target_index].vehicle_id.is_none()
            && self.players[target_index].input.block
            && weapon.name != "摔落";
        let target_vehicle = self.players[target_index].vehicle_kind;
        let target_vehicle_id = self.players[target_index].vehicle_id.clone();
        // Armor follows the chassis, independently of the turret and rider aim.
        let vehicle_damage = self
            .vehicle_index_for_player(target_index)
            .map_or(1., |vi| {
                let v = &self.vehicles[vi];
                let base = v.kind.spec().damage_taken;
                let dot =
                    (dir_x * v.aim.cos() + dir_y * v.aim.sin()) / dir_x.hypot(dir_y).max(1e-6);
                match v.kind {
                    VehicleKind::Tank if dot < -0.65 => 0.55,
                    VehicleKind::Tank if dot > 0.65 => 1.25,
                    VehicleKind::Buggy if dot > 0.65 => 1.3,
                    _ => base,
                }
            });
        let armor =
            if target_vehicle_id.is_none() && self.players[target_index].buff == Buff::Stoneskin {
                0.7
            } else {
                1.
            };
        let amount = (damage * armor * if blocked { 0.5 } else { 1.0 } * vehicle_damage)
            .round()
            .max(1.0);
        let amount = if target_vehicle_id.is_none() {
            self.share_hit(&target_id, amount)
        } else {
            amount
        };
        let mut push = (weapon.knockback + extra_push)
            * if blocked { 0.5 } else { 1.0 }
            * target_vehicle.map_or(1.0, |k| k.spec().knockback);
        let length = (dir_x * dir_x + dir_y * dir_y).sqrt().max(f64::EPSILON);

        {
            let target = &mut self.players[target_index];
            if target_vehicle_id.is_none() {
                let absorb = target.shield.min(amount as u8);
                target.shield -= absorb;
                let lost = amount - f64::from(absorb);
                target.health = (target.health - lost).max(0.0);
                if target.health > 0.
                    && weapon.name != "摔落"
                    && target.brace_hit(self.server_time, blocked)
                {
                    push = 0.;
                }
                if lost >= 30. || target.health <= 0. {
                    target.buff = Buff::None;
                    target.buff_until = 0.;
                }
            }
            target.hit_until = self.server_time + HIT_FLASH_MS;
            target.push_vx += (dir_x / length) * push;
            target.push_vy += (dir_y / length) * push;
        }

        #[cfg(test)]
        if (1..=6).contains(&weapon.index) && attacker_id != target_id {
            if let Some(i) = self.get_player_index(attacker_id) {
                if let Some(m) = &mut self.metrics {
                    m.contact(i, weapon.index, &self.players[target_index], amount);
                }
            }
        }
        self.events.push(SimEvent::Damage {
            target_id: target_id.clone(),
            attacker_id: attacker_id.to_string(),
            amount,
            weapon_index: weapon.index,
            x: target_x,
            y: target_y,
        });

        // Being hit is a perception cue: the bot remembers where the shot came
        // from even if the attacker is currently behind cover.
        if self.players[target_index].is_ai && !attacker_id.is_empty() {
            if let Some(attacker_index) = self.get_player_index(attacker_id) {
                let attacker_x = self.players[attacker_index].x;
                let attacker_y = self.players[attacker_index].y;
                let now = self.server_time;
                let ai = &mut self.players[target_index].ai;
                ai.last_seen_x = attacker_x;
                ai.last_seen_y = attacker_y;
                ai.last_seen_at = now;
                if ai.target_id.is_none()
                    || (ai.target_id.as_deref() != Some(attacker_id) && !ai.target_visible)
                {
                    ai.target_id = Some(attacker_id.to_string());
                    ai.target_visible = false;
                    ai.reaction_until = now + 180.0;
                }
            }
        }

        if let Some(vehicle_id) = target_vehicle_id {
            self.damage_vehicle(&vehicle_id, amount);
            return;
        }
        if self.players[target_index].health > 0.0 {
            return;
        }

        self.links
            .retain(|l| l.owner != target_id && l.target != target_id);
        self.strikes
            .retain(|s| s.owner != target_id || s.kind < FLAME);
        self.leave_vehicle(target_index);
        {
            let target = &mut self.players[target_index];
            target.is_dead = true;
            target.deaths += 1;
            target.flight = None;
            target.swing = None;
            target.seal = None;
            target.respawn_at = self.server_time + ARENA.respawn_ms;
            target.input = MoveInput {
                weapon_index: target.weapon_index,
                ..MoveInput::default()
            };
            target.attack_until = 0.0;
            target.reload_end_at = 0.0;
            target.next_attack_at = 0.0;
            target.vx = 0.0;
            target.vy = 0.0;
            target.push_vx = 0.0;
            target.push_vy = 0.0;
            target.state = PlayerAnimState::Idle;
        }

        let attacker_kills = self.settle_elimination(target_index, attacker);

        self.events.push(SimEvent::Death {
            player_id: target_id.clone(),
            killer_id: attacker_id.to_string(),
            killer_name: attacker_name.to_string(),
            victim_name: target_name.clone(),
            weapon_name: weapon.name.to_string(),
            x: target_x,
            y: target_y,
        });

        self.kill_feed.push(KillFeedEntry {
            killer_name: if attacker_name.is_empty() {
                "环境".to_string()
            } else {
                attacker_name.to_string()
            },
            victim_name: target_name,
            weapon_name: weapon.name.to_string(),
            at: self.server_time,
        });
        if self.kill_feed.len() > KILL_FEED_LIMIT {
            let excess = self.kill_feed.len() - KILL_FEED_LIMIT;
            self.kill_feed.drain(0..excess);
        }

        if self.mode == GameMode::Ffa
            && attacker_kills.is_some_and(|kills| kills >= ARENA.score_limit)
        {
            self.finish_match();
        }
    }
}
