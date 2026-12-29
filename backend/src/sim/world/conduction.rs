use super::*;
impl World {
    pub(super) fn nodes(&self, actor: usize) -> Vec<Point> {
        self.strikes
            .iter()
            .filter(|s| {
                s.owner == self.players[actor].id && s.kind == NODE && s.due > self.server_time
            })
            .map(|s| s.target)
            .collect()
    }

    // Select the first post along the cast, then the nearest unvisited
    // visible post. A break in the network leaves the line going straight.
    pub(super) fn storm_points(&self, actor: usize, range: f64) -> [Point; 3] {
        let p = &self.players[actor];
        let mut nodes = self.nodes(actor);
        let mut from = Point { x: p.x, y: p.y };
        let mut angle = p.aim;
        let mut linked = false;
        std::array::from_fn(|_| {
            let next = nodes
                .iter()
                .enumerate()
                .filter(|(_, q)| {
                    distance(from.x, from.y, q.x, q.y) <= range / 3. + 65.
                        && (linked
                            || angle_difference(angle, (q.y - from.y).atan2(q.x - from.x)) < 0.4)
                        && self.path_clear(from.x, from.y, q.x, q.y, 0.)
                })
                .min_by_key(|(_, q)| distance(from.x, from.y, q.x, q.y) as u32)
                .map(|(j, _)| j);
            if let Some(j) = next {
                let q = nodes.swap_remove(j);
                angle = (q.y - from.y).atan2(q.x - from.x);
                from = q;
                linked = true;
            } else {
                from.x += range / 3. * angle.cos();
                from.y += range / 3. * angle.sin();
                linked = false;
            }
            from
        })
    }
}
