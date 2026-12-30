//! Coarse navigation grid for AI pathfinding.
//!
//! Obstacles are axis-aligned rectangles, so a 36-unit
//! grid plus A* is cheap and robust. Paths are string-pulled with the same
//! segment/rectangle test used by bullets, which keeps bots from hugging
//! corners.

use std::cmp::Reverse;
use std::collections::BinaryHeap;

use super::config::ARENA;
use super::geometry::{point_rect_distance, segment_rect_t};
use super::types::Obstacle;

const CELL_SIZE: f64 = 36.0;
const STRAIGHT_COST: u32 = 1_000;
const DIAGONAL_COST: u32 = 1_414;
const WALK_MARGIN: f64 = 3.0;

pub struct NavGrid {
    padding: f64,
    cell: f64,
    half_w: f64,
    half_h: f64,
    cols: usize,
    rows: usize,
    blocked: Vec<bool>,
}

impl NavGrid {
    pub fn empty() -> Self {
        Self::build(&[])
    }

    pub fn build(obstacles: &[Obstacle]) -> Self {
        Self::for_radius(obstacles, ARENA.player_radius)
    }

    pub(super) fn for_radius(obstacles: &[Obstacle], radius: f64) -> Self {
        let cell = CELL_SIZE;
        let half_w = ARENA.width / 2.0;
        let half_h = ARENA.height / 2.0;
        let cols = (ARENA.width / cell).ceil() as usize;
        let rows = (ARENA.height / cell).ceil() as usize;
        let mut blocked = vec![false; cols * rows];

        // Rasterize only the cells touched by each expanded footprint.
        let margin = radius + WALK_MARGIN;
        for o in obstacles {
            let span = |center: f64, half: f64, count: usize| {
                let lo = ((center - half - margin) / cell).floor() as usize;
                let hi = ((center + half + margin) / cell).ceil() as usize;
                lo..hi.min(count)
            };
            for row in span(o.y + half_h, o.height / 2., rows) {
                for col in span(o.x + half_w, o.width / 2., cols) {
                    let x = -half_w + (col as f64 + 0.5) * cell;
                    let y = -half_h + (row as f64 + 0.5) * cell;
                    if point_rect_distance(x, y, o.x, o.y, o.width / 2., o.height / 2.) < margin {
                        blocked[row * cols + col] = true;
                    }
                }
            }
        }
        Self {
            padding: (radius - 1.).max(1.),
            cell,
            half_w,
            half_h,
            cols,
            rows,
            blocked,
        }
    }

    pub fn is_walkable(&self, x: f64, y: f64) -> bool {
        self.cell_of(x, y).is_some_and(|index| !self.blocked[index])
    }

    pub fn path(
        &self,
        start: (f64, f64),
        goal: (f64, f64),
        obstacles: &[Obstacle],
    ) -> Vec<(f64, f64)> {
        if !self.in_bounds(start.0, start.1) || !self.in_bounds(goal.0, goal.1) {
            return Vec::new();
        }

        let walk_padding = self.padding;
        if line_clear(start, goal, obstacles, walk_padding) {
            return vec![goal];
        }

        let Some(start_cell) = self
            .cell_of(start.0, start.1)
            .and_then(|index| self.nearest_walkable(index, 4))
        else {
            return Vec::new();
        };
        let Some(goal_cell) = self
            .cell_of(goal.0, goal.1)
            .and_then(|index| self.nearest_walkable(index, 6))
        else {
            return Vec::new();
        };

        let Some(cells) = self.astar(start_cell, goal_cell) else {
            return Vec::new();
        };

        let mut raw = Vec::with_capacity(cells.len() + 2);
        raw.push(start);
        for index in cells {
            let (x, y) = self.center(index);
            let last = raw[raw.len() - 1];
            if super::geometry::distance(last.0, last.1, x, y) > 2.0 {
                raw.push((x, y));
            }
        }
        if raw
            .last()
            .is_some_and(|last| super::geometry::distance(last.0, last.1, goal.0, goal.1) > 2.0)
        {
            raw.push(goal);
        }

        // String-pull: from each anchor pick the farthest later waypoint that
        // is directly walkable.
        let mut out: Vec<(f64, f64)> = Vec::with_capacity(raw.len());
        let mut anchor = 0usize;
        while anchor < raw.len() {
            let mut next = raw.len() - 1;
            while next > anchor + 1 && !line_clear(raw[anchor], raw[next], obstacles, walk_padding)
            {
                next -= 1;
            }
            if next == anchor {
                break;
            }
            out.push(raw[next]);
            anchor = next;
        }
        out
    }

    fn astar(&self, start: usize, goal: usize) -> Option<Vec<usize>> {
        let count = self.blocked.len();
        let mut cost = vec![u32::MAX; count];
        let mut came = vec![usize::MAX; count];
        let mut heap: BinaryHeap<(Reverse<u32>, usize)> = BinaryHeap::new();

        cost[start] = 0;
        heap.push((Reverse(self.heuristic(start, goal)), start));

        while let Some((Reverse(estimate), current)) = heap.pop() {
            if current == goal {
                let mut path = vec![goal];
                let mut node = goal;
                while came[node] != usize::MAX {
                    node = came[node];
                    path.push(node);
                }
                path.reverse();
                return Some(path);
            }
            if estimate > cost[current].saturating_add(self.heuristic(current, goal)) {
                continue;
            }

            let col = current % self.cols;
            let row = current / self.cols;
            for (dx, dy) in [
                (-1i32, 0i32),
                (1, 0),
                (0, -1),
                (0, 1),
                (-1, -1),
                (-1, 1),
                (1, -1),
                (1, 1),
            ] {
                let nc = col as i32 + dx;
                let nr = row as i32 + dy;
                if nc < 0 || nr < 0 || nc >= self.cols as i32 || nr >= self.rows as i32 {
                    continue;
                }
                let next = nr as usize * self.cols + nc as usize;
                if self.blocked[next] {
                    continue;
                }
                if dx != 0 && dy != 0 {
                    let side_a = row * self.cols + nc as usize;
                    let side_b = nr as usize * self.cols + col;
                    if self.blocked[side_a] || self.blocked[side_b] {
                        continue;
                    }
                }

                let step = if dx != 0 && dy != 0 {
                    DIAGONAL_COST
                } else {
                    STRAIGHT_COST
                };
                let next_cost = cost[current].saturating_add(step);
                if next_cost < cost[next] {
                    cost[next] = next_cost;
                    came[next] = current;
                    heap.push((
                        Reverse(next_cost.saturating_add(self.heuristic(next, goal))),
                        next,
                    ));
                }
            }
        }

        None
    }

    fn heuristic(&self, from: usize, to: usize) -> u32 {
        let fx = (from % self.cols).abs_diff(to % self.cols) as u32;
        let fy = (from / self.cols).abs_diff(to / self.cols) as u32;
        let min = fx.min(fy);
        let max = fx.max(fy);
        max * STRAIGHT_COST + min * (DIAGONAL_COST - STRAIGHT_COST)
    }

    fn nearest_walkable(&self, index: usize, max_ring: usize) -> Option<usize> {
        if !self.blocked[index] {
            return Some(index);
        }
        let col = index % self.cols;
        let row = index / self.cols;
        for ring in 1..=max_ring {
            let mut best: Option<(usize, i64)> = None;
            for dy in -(ring as i32)..=ring as i32 {
                for dx in -(ring as i32)..=ring as i32 {
                    if dx.abs() != ring as i32 && dy.abs() != ring as i32 {
                        continue;
                    }
                    let nc = col as i32 + dx;
                    let nr = row as i32 + dy;
                    if nc < 0 || nr < 0 || nc >= self.cols as i32 || nr >= self.rows as i32 {
                        continue;
                    }
                    let candidate = nr as usize * self.cols + nc as usize;
                    if self.blocked[candidate] {
                        continue;
                    }
                    let score = (dx * dx + dy * dy) as i64;
                    if best.is_none_or(|(_, best_score)| score < best_score) {
                        best = Some((candidate, score));
                    }
                }
            }
            if let Some((candidate, _)) = best {
                return Some(candidate);
            }
        }
        None
    }

    fn in_bounds(&self, x: f64, y: f64) -> bool {
        x >= -self.half_w && x <= self.half_w && y >= -self.half_h && y <= self.half_h
    }

    fn cell_of(&self, x: f64, y: f64) -> Option<usize> {
        if !self.in_bounds(x, y) {
            return None;
        }
        let col = (((x + self.half_w) / self.cell).floor() as isize)
            .clamp(0, self.cols as isize - 1) as usize;
        let row = (((y + self.half_h) / self.cell).floor() as isize)
            .clamp(0, self.rows as isize - 1) as usize;
        Some(row * self.cols + col)
    }

    fn center(&self, index: usize) -> (f64, f64) {
        let col = index % self.cols;
        let row = index / self.cols;
        (
            -self.half_w + (col as f64 + 0.5) * self.cell,
            -self.half_h + (row as f64 + 0.5) * self.cell,
        )
    }
}

fn line_clear(a: (f64, f64), b: (f64, f64), obstacles: &[Obstacle], padding: f64) -> bool {
    !obstacles
        .iter()
        .any(|obstacle| segment_rect_t(a.0, a.1, b.0, b.1, obstacle, padding).is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_goes_around_a_wall() {
        let obstacles = vec![Obstacle {
            kind: "rock",
            x: 0.0,
            y: 0.0,
            width: 60.0,
            height: 600.0,
        }];
        let nav = NavGrid::build(&obstacles);
        let path = nav.path((-300.0, 0.0), (300.0, 0.0), &obstacles);
        assert!(!path.is_empty(), "no path around a wall");
        let last = path.last().unwrap();
        assert!(super::super::geometry::distance(last.0, last.1, 300.0, 0.0) < 2.0);
        for pair in path.windows(2) {
            assert!(
                line_clear(pair[0], pair[1], &obstacles, ARENA.player_radius - 1.0),
                "path segment clips the wall: {:?} -> {:?}",
                pair[0],
                pair[1]
            );
        }
    }

    #[test]
    fn direct_paths_are_short() {
        let nav = NavGrid::build(&[]);
        let path = nav.path((-500.0, -200.0), (500.0, 200.0), &[]);
        assert_eq!(path, vec![(500.0, 200.0)]);
    }
}
