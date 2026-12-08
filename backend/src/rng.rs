use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static STATE: AtomicU64 = AtomicU64::new(0);

/// Seeded xorshift generator used by the authoritative simulation.
///
/// Every `World` owns one instance so a match can be replayed from its seed
/// (map, health packs and AI decisions included).
#[derive(Clone, Copy, Debug)]
pub struct Rng {
    state: u64,
}

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self {
            state: if seed == 0 {
                0x9e37_79b9_7f4a_7c15
            } else {
                seed
            },
        }
    }

    pub fn from_entropy() -> Self {
        Self::new(next_u64())
    }

    pub fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.state = x;
        x.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }

    /// 0.0..1.0
    pub fn random(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 / (1u64 << 53) as f64
    }
}

impl Default for Rng {
    fn default() -> Self {
        Self::new(0x9e37_79b9_7f4a_7c15)
    }
}

fn next_u64() -> u64 {
    let mut current = STATE.load(Ordering::Relaxed);
    if current == 0 {
        let seed = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0x9e37_79b9_7f4a_7c15)
            | 1;
        // Store the seed before advancing; otherwise the CAS below compares a
        // non-zero expected value with the zero state and the generator locks
        // at zero forever.
        let _ = STATE.compare_exchange(0, seed, Ordering::Relaxed, Ordering::Relaxed);
        current = STATE.load(Ordering::Relaxed);
    }
    loop {
        let mut x = current;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        let next = x;
        match STATE.compare_exchange_weak(current, next, Ordering::Relaxed, Ordering::Relaxed) {
            Ok(_) => return next.wrapping_mul(0x2545_f491_4f6c_dd1d),
            Err(actual) => current = actual,
        }
    }
}

pub fn random_u32(max_exclusive: u32) -> u32 {
    if max_exclusive == 0 {
        return 0;
    }
    (next_u64() % max_exclusive as u64) as u32
}

pub fn uuid() -> String {
    uuid::Uuid::new_v4().to_string()
}
