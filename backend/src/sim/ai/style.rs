//! A stable play style changes tactics independently of motor skill.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Style {
    Assault,
    Marksman,
    Brawler,
    Support,
    Skirmisher,
}

impl Style {
    pub fn for_slot(offset: usize, slot: usize) -> Self {
        [
            Self::Assault,
            Self::Marksman,
            Self::Brawler,
            Self::Support,
            Self::Skirmisher,
        ][(offset + slot % 5) % 5]
    }
    pub fn reach(self) -> f64 {
        match self {
            Self::Assault => 0.8,
            Self::Marksman => 1.35,
            Self::Brawler => 0.57,
            Self::Support => 1.05,
            Self::Skirmisher => 0.93,
        }
    }
    pub fn preference(self, weapon: i32) -> f64 {
        match (self, weapon) {
            (Self::Assault, 1 | 3) | (Self::Marksman, 4) | (Self::Skirmisher, 2) => 1.4,
            (Self::Brawler, 5) | (Self::Support, 3) => 1.8,
            (Self::Brawler, 1) | (Self::Support, 6) => 1.25,
            _ => 1.,
        }
    }
}
