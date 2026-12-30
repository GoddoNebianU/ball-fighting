use super::*;
use crate::sim::{
    map::layout,
    types::{BattlefieldState, DropKind, DropSite, Gate},
};

impl BattlefieldState {
    pub fn new(mode: GameMode) -> Self {
        let gates = layout(mode)
            .lifts
            .iter()
            .map(|&y| {
                let width = layout(mode).crossings.iter().find(|c| c.0 == y).unwrap().1;
                Gate {
                    barrier: Obstacle {
                        kind: "lift",
                        x: 0.,
                        y: y.into(),
                        width: 72.,
                        height: width.into(),
                    },
                    open_until: 0.,
                }
            })
            .collect();
        let coils = if mode == GameMode::Zombie {
            layout(mode)
                .crossings
                .iter()
                .map(|&(y, _)| crate::sim::types::Coil {
                    x: 130.,
                    y: y.into(),
                    ready: true,
                })
                .collect()
        } else {
            vec![]
        };
        Self {
            gates,
            drop: None,
            coils,
        }
    }
}

impl World {
    fn announce(&mut self, reason: &'static str) {
        self.events.push(SimEvent::FieldChanged {
            state: self.field.clone(),
            reason,
        });
    }
    pub(super) fn repair_coil(&mut self, index: usize) -> bool {
        let p = &self.players[index];
        if self.defense.next_wave_at == 0. || p.z > 0. || p.vehicle_id.is_some() {
            return false;
        }
        let Some(c) = self
            .field
            .coils
            .iter_mut()
            .find(|c| !c.ready && distance(p.x, p.y, c.x, c.y) < 84.)
        else {
            return false;
        };
        c.ready = true;
        self.award(index, "repair", 5);
        self.relay(index);
        self.announce("repair");
        true
    }

    pub(super) fn lower_bridge(&mut self, index: usize) -> bool {
        let p = &self.players[index];
        if p.z > 0. || p.vehicle_id.is_some() || p.flight.is_some() {
            return false;
        }
        let Some(g) = self
            .field
            .gates
            .iter_mut()
            .find(|g| g.open_until == 0. && distance(p.x.abs(), p.y, 146., g.barrier.y) <= 65.)
        else {
            return false;
        };
        g.open_until = self.server_time + 12000.;
        self.obstacles
            .retain(|o| o.kind != "lift" || o.y != g.barrier.y);
        self.refresh_navigation();
        self.announce("open");
        true
    }

    pub(super) fn update_objectives(&mut self) {
        if self.houses.is_empty() {
            return;
        }
        let now = self.server_time;
        let mut fired = false;
        for c in &mut self.field.coils {
            let near = |m: &Monster, r| {
                m.health > 0. && m.kind == MonsterKind::Zombie && distance(m.x, m.y, c.x, c.y) < r
            };
            if c.ready && self.monsters.iter().any(|m| near(m, 94.)) {
                for m in self.monsters.iter_mut().filter(|m| near(m, 230.)) {
                    m.disabled_until = m.disabled_until.max(now + 2600.);
                }
                c.ready = false;
                fired = true;
            }
        }
        if fired {
            self.announce("pulse");
        }
        let mut closed = false;
        for g in &mut self.field.gates {
            if g.open_until == 0. || now < g.open_until {
                continue;
            }
            let o = &g.barrier;
            let blocked = |x: f64, y: f64, r: f64| {
                circle_rect_overlap(x, y, r + 4., o.x, o.y, o.width / 2., o.height / 2.)
            };
            // Leave the bridge lowered until every ground occupant can clear it.
            if self
                .players
                .iter()
                .any(|p| !p.is_dead && blocked(p.x, p.y, ARENA.player_radius))
                || self.vehicles.iter().any(|v| {
                    v.kind
                        .hull(v.x, v.y, v.aim)
                        .iter()
                        .any(|&(x, y)| blocked(x, y, v.kind.spec().body_radius))
                })
                || self
                    .monsters
                    .iter()
                    .any(|m| m.health > 0. && blocked(m.x, m.y, m.kind.radius()))
            {
                continue;
            }
            g.open_until = 0.;
            self.obstacles.push(o.clone());
            closed = true;
        }
        if closed {
            self.refresh_navigation();
            self.announce("close");
        }

        self.update_drop();
    }

    fn update_drop(&mut self) {
        let now = self.server_time;
        let Some(site) = self.field.drop else {
            if now < self.next_drop_at {
                return;
            }
            let sites = layout(self.mode).drops;
            let (x, y) = sites[self.drop_index % sites.len()];
            self.drop_index += 1;
            let kind = match self.mode {
                GameMode::Ffa if self.drop_index.is_multiple_of(2) => DropKind::Guarded,
                GameMode::Team if self.drop_index.is_multiple_of(2) => DropKind::Arsenal,
                _ => DropKind::Supplies,
            };
            self.field.drop = Some(DropSite {
                kind,
                x: x.into(),
                y: y.into(),
                lands_at: now + 5000.,
                expires_at: now + 19000.,
            });
            self.next_drop_at = now + 27000.;
            self.announce("incoming");
            return;
        };
        if now < site.lands_at {
            return;
        }
        if now >= site.expires_at {
            self.finish_drop("expire");
            return;
        }
        if site.kind == DropKind::Guarded {
            match self.monsters.iter().find(|m| m.id == "wild-guard") {
                None => {
                    let kind = MonsterKind::ElderThing;
                    self.monsters.push(Monster {
                        id: "wild-guard".into(),
                        kind,
                        ranged: kind.ranged(),
                        x: site.x,
                        y: site.y,
                        home: Point {
                            x: site.x,
                            y: site.y,
                        },
                        health: kind.max_health(),
                        max_health: kind.max_health(),
                        next_attack: now + 700.,
                        ..Default::default()
                    });
                    return;
                }
                Some(m) if m.health > 0. => return,
                _ => {}
            }
        }
        let winner = self
            .players
            .iter_mut()
            .enumerate()
            .filter(|(_, p)| p.connected && !p.is_dead && p.z <= 0. && p.vehicle_id.is_none())
            .map(|(i, p)| (distance(p.x, p.y, site.x, site.y), i, p))
            .filter(|(d, _, _)| *d <= 48.)
            .min_by(|a, b| a.0.total_cmp(&b.0));
        let Some((_, index, p)) = winner else {
            return;
        };
        if site.kind == DropKind::Arsenal {
            if p.skin == 0 {
                p.barrage = (p.barrage + 1).min(3);
            } else {
                p.storm = (p.storm + 1).min(3);
            }
        } else {
            p.shield = (p.shield.saturating_add(32)).min(50).max(p.shield);
            p.health = (p.health + 35.).min(p.max_health);
            if self.mode == GameMode::Zombie && self.defense.health > 0 {
                self.defense.health = (self.defense.health + 10).min(100);
            }
        }
        self.award(index, "claim", 5);
        self.relay(index);
        self.finish_drop("claim");
    }

    fn finish_drop(&mut self, reason: &'static str) {
        self.monsters.retain(|m| m.id != "wild-guard");
        self.field.drop = None;
        self.announce(reason);
    }
}
