//! Elevation above sea level. Mirrored in shared/sim/terrain.ts.
fn fade(t: f64) -> f64 {
    let u = t.clamp(0., 1.);
    1. - u * u * (3. - 2. * u)
}
pub fn elevation(x: f64, y: f64) -> f64 {
    let x = x.abs();
    40. * fade((800. - x) / 245.) * fade((x - 1100.) / 95.) * fade((y.abs() - 430.) / 290.)
}
pub fn stride(x: f64, y: f64, dx: f64, dy: f64) -> f64 {
    let rise = elevation(x + dx * 12., y + dy * 12.) - elevation(x, y);
    (1. - rise / 19.).clamp(0.38, 1.12)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hills_are_rotationally_paired_and_uphill_is_slower() {
        assert_eq!(elevation(900., 340.), 40.);
        assert_eq!(elevation(-900., -340.), 40.);
        assert!(stride(660., 0., 1., 0.) < stride(660., 0., -1., 0.));
        for y in [-760., 0., 760.] {
            assert_eq!(elevation(278., y), 0.);
        }
    }
}
