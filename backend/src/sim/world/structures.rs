use super::*;

impl House {
    fn section(&self, x: f64, y: f64) -> usize {
        usize::from(x >= self.x) + 2 * usize::from(y >= self.y)
    }
    pub(crate) fn supports(&self, x: f64, y: f64) -> bool {
        self.integrity[self.section(x, y)] > 0
    }
    pub(super) fn contains(&self, x: f64, y: f64) -> bool {
        (self.x - x).abs() <= self.width / 2. && (self.y - y).abs() <= self.height / 2.
    }
}
impl World {
    // Explosions spread stress into adjacent bays. Direct fire only chips the struck section.
    pub(super) fn structural_hit(&mut self, x: f64, y: f64, damage: f64, blast: bool) {
        let mut rebuild = false;
        for h in &mut self.houses {
            if (x - h.x).abs() > h.width / 2. + 100. || (y - h.y).abs() > h.height / 2. + 100. {
                continue;
            }
            let section = h.section(x, y);
            for i in 0..4 {
                if h.integrity[i] == 0 || (!blast && i != section) {
                    continue;
                }
                let cx = h.x + if i % 2 == 0 { -70. } else { 70. };
                let cy = h.y + if i < 2 { -50. } else { 50. };
                let d = crate::sim::geometry::point_rect_distance(x, y, cx, cy, 70., 50.);
                let power = if blast {
                    damage * (1. - d / 100.).max(0.) * if section == i { 0.92 } else { 0.55 }
                } else if d <= 8. {
                    (damage * 0.18).max(1.)
                } else {
                    0.
                };
                let loss = power.round() as u8;
                if loss == 0 {
                    continue;
                }
                h.integrity[i] = h.integrity[i].saturating_sub(loss);
                if h.integrity[i] == 0 {
                    rebuild = true;
                    self.obstacles.retain(|o| {
                        o.kind != "wall" || !h.contains(o.x, o.y) || h.section(o.x, o.y) != i
                    });
                    for p in &mut self.players {
                        if p.vehicle_kind.is_some() {
                            continue;
                        }
                        let climbing = p.climb != 0
                            && (p.x - h.x - 85.).abs() < 2.
                            && (p.y - h.y - 135.).abs() < 2.;
                        if p.flight.is_none()
                            && ((i == 3 && climbing)
                                || (p.z > 0. && h.contains(p.x, p.y) && !h.supports(p.x, p.y)))
                        {
                            p.lift(0., "");
                        }
                    }
                }
                self.events.push(SimEvent::BuildingDamaged {
                    house: h.clone(),
                    section: i,
                });
            }
        }
        if rebuild {
            self.refresh_navigation();
        }
    }
}
