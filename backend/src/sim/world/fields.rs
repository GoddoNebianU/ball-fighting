use super::*;
use crate::sim::movement::Surface;

// Wire kinds shared with shared/sim/fields.ts. Last field wins in overlapping areas.
pub(super) const FIELD_RADIUS: f64 = 155.;
pub(super) const ICE: u8 = 9;
pub(super) const VINES: u8 = 10;

pub(super) fn surface_at(strikes: &[Strike], p: &SimPlayer, now: f64) -> Surface {
    if p.z > 0. || p.vehicle_id.is_some() {
        return Surface::Normal;
    }
    for s in strikes.iter().rev() {
        if matches!(s.kind, ICE | VINES)
            && s.due > now
            && distance(s.target.x, s.target.y, p.x, p.y) <= FIELD_RADIUS
        {
            return if s.kind == ICE {
                Surface::Ice
            } else {
                Surface::Vines
            };
        }
    }
    Surface::Normal
}
impl World {
    pub(super) fn lay_ground(&mut self, owner: String, target: Point, kind: u8) {
        self.strikes.retain(|s| s.kind != kind || s.owner != owner);
        self.strikes.push(Strike {
            origin: target,
            target,
            owner,
            kind,
            start: self.server_time,
            due: self.server_time + 4000.,
            damage: 0.,
        });
    }
    pub(super) fn valid_field(&self, p: &SimPlayer, weapon: WeaponDef) -> bool {
        let range = weapon.range;
        let mine = weapon.index == SNARE;
        if mine && p.z != 0. {
            return false;
        }
        let (x, y) = (p.x + range * p.aim.cos(), p.y + range * p.aim.sin());
        x.abs() <= ARENA.width / 2.
            && y.abs() <= ARENA.height / 2.
            && self.path_clear(p.x, p.y, x, y, if mine { 4. } else { 0. })
            && !self.houses.iter().any(|h| h.contains(x, y))
    }
}
