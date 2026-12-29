use crate::sim::types::SimPlayer;
use crate::sim::weapons::CLASSES;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

/// Percent multipliers in the same order as weapons::skills. Difficulty
/// continues to control perception, latency, aim noise and motor skills.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
pub(crate) struct Policy {
    pub reach: u16,
    pub weights: [u16; 7],
}
pub(crate) type Model = [Policy; CLASSES.len()];
pub(crate) static LIVE: LazyLock<Model> = LazyLock::new(|| {
    serde_json::from_str(include_str!("policy.json")).expect("invalid bundled class policies")
});

impl SimPlayer {
    pub(crate) fn policy(&self) -> Policy {
        #[cfg(test)]
        if let Some(policy) = self.ai.policy {
            return policy;
        }
        LIVE[CLASSES.iter().position(|&k| k == self.skin).unwrap()]
    }
}
