//! Mission path planning around obstacles: "over" (altitude raise) and "around" (grid A*).
use std::cmp::Reverse;
use std::collections::BinaryHeap;

use crate::config::SimConfig;
use crate::obstacles::{footprint_dist, ObstacleSet};
use crate::terrain::Terrain;

/// A cruise plan point: horizontal position and absolute Z target.
#[derive(Debug, Clone, Copy)]
pub struct PlanPt {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

const CELL_M: f64 = 5.0;
const DRONE_MARGIN_M: f64 = 1.0;

/// Builds the cruise plan. Without obstacles (or with avoidance "none") this is exactly the
/// v1 behavior: one point per waypoint at terrain(wp) + wp.alt_agl.
pub fn build_plan(cfg: &SimConfig, terrain: &Terrain, obs: &ObstacleSet, takeoff_z: f64) -> Result<Vec<PlanPt>, String> {
    let m = &cfg.mission;
    let mut plan = Vec::new();
    let mut prev = PlanPt { x: m.start_xy[0], y: m.start_xy[1], z: takeoff_z };
    let clearance = m.clearance_m.max(0.0);
    for wp in &m.waypoints {
        let base_z = terrain.height_at(wp[0], wp[1]) + wp[2];
        let target = PlanPt { x: wp[0], y: wp[1], z: base_z };
        if obs.is_empty() {
            plan.push(target);
            prev = target;
            continue;
        }
        match m.avoidance.as_str() {
            "over" => prev = over_leg(obs, prev, target, clearance, &mut plan),
            "around" => {
                // Climb in place first so obstacles below cruise altitude are not clipped on a
                // climbing diagonal (the grid only treats obstacles reaching cruise Z as blockers).
                if target.z > prev.z + 2.0 {
                    prev = PlanPt { z: target.z, ..prev };
                    plan.push(prev);
                }
                let inflate = clearance + DRONE_MARGIN_M + 0.5 * m.waypoint_radius_m.max(0.5);
                match astar_leg(cfg, obs, &prev, &target, inflate) {
                    Some(pts) => {
                        plan.extend(pts);
                        prev = target;
                    }
                    // No horizontal route at cruise altitude (e.g. start/goal enclosed by a
                    // dense forest): fall back to flying over this leg.
                    None => prev = over_leg(obs, prev, target, clearance, &mut plan),
                }
            }
            _ => {
                plan.push(target);
                prev = target;
            }
        }
    }
    Ok(plan)
}

/// "over" leg: raise the leg's Z to clear every obstacle whose footprint is within
/// `clearance` (+ margin) of the leg, climbing in place first; returns the leg end point.
fn over_leg(obs: &ObstacleSet, prev: PlanPt, target: PlanPt, clearance: f64, plan: &mut Vec<PlanPt>) -> PlanPt {
    let mut z = target.z;
    for i in 0..obs.items.len() {
        if segment_min_dist(&obs.items[i], &prev, &target) <= clearance + DRONE_MARGIN_M {
            z = z.max(obs.top(i) + clearance);
        }
    }
    if z > prev.z + 2.0 {
        // Climb in place first so the drone is above the obstacles before moving.
        plan.push(PlanPt { x: prev.x, y: prev.y, z });
    }
    let t = PlanPt { x: target.x, y: target.y, z };
    plan.push(t);
    t
}

fn segment_min_dist(o: &crate::config::Obstacle, a: &PlanPt, b: &PlanPt) -> f64 {
    let len = ((b.x - a.x).powi(2) + (b.y - a.y).powi(2)).sqrt();
    let n = (len / 1.0).ceil().max(1.0) as usize;
    let mut best = f64::MAX;
    for i in 0..=n {
        let t = i as f64 / n as f64;
        best = best.min(footprint_dist(o, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
    }
    best
}

fn astar_leg(cfg: &SimConfig, obs: &ObstacleSet, from: &PlanPt, to: &PlanPt, inflate: f64) -> Option<Vec<PlanPt>> {
    let z = to.z;
    let clearance = cfg.mission.clearance_m.max(0.0);
    // Obstacles that reach the cruise altitude (minus vertical clearance) block the grid.
    let blockers: Vec<usize> = (0..obs.items.len()).filter(|&i| obs.top(i) + clearance > z).collect();
    let blocked_pt = |x: f64, y: f64| blockers.iter().any(|&i| footprint_dist(&obs.items[i], x, y) < inflate);
    if blockers.is_empty() || {
        let los = |a: (f64, f64), b: (f64, f64)| line_of_sight(&blockers, obs, a, b, inflate);
        los((from.x, from.y), (to.x, to.y))
    } {
        return Some(vec![*to]);
    }

    let half = 0.5 * cfg.world.size_m;
    let n = (cfg.world.size_m / CELL_M).ceil() as usize + 1;
    let pos = |i: usize| -half + i as f64 * CELL_M;
    let idx_of = |v: f64| (((v + half) / CELL_M).round().max(0.0) as usize).min(n - 1);
    let (sx, sy) = (idx_of(from.x), idx_of(from.y));
    let (gx, gy) = (idx_of(to.x), idx_of(to.y));

    let mut blocked = vec![false; n * n];
    for iy in 0..n {
        for ix in 0..n {
            blocked[iy * n + ix] = blocked_pt(pos(ix), pos(iy));
        }
    }
    blocked[sy * n + sx] = false;
    blocked[gy * n + gx] = false;

    let heur = |x: usize, y: usize| -> u64 {
        let dx = (x as i64 - gx as i64).unsigned_abs();
        let dy = (y as i64 - gy as i64).unsigned_abs();
        let (mn, mx) = (dx.min(dy), dx.max(dy));
        mn * 1414 + (mx - mn) * 1000
    };
    let mut g = vec![u64::MAX; n * n];
    let mut parent = vec![usize::MAX; n * n];
    let mut heap = BinaryHeap::new();
    g[sy * n + sx] = 0;
    heap.push((Reverse(heur(sx, sy)), sy * n + sx));
    let mut found = false;
    while let Some((_, cur)) = heap.pop() {
        let (cx, cy) = (cur % n, cur / n);
        if cx == gx && cy == gy {
            found = true;
            break;
        }
        for dy in -1i64..=1 {
            for dx in -1i64..=1 {
                if dx == 0 && dy == 0 {
                    continue;
                }
                let (nx, ny) = (cx as i64 + dx, cy as i64 + dy);
                if nx < 0 || ny < 0 || nx >= n as i64 || ny >= n as i64 {
                    continue;
                }
                let (nx, ny) = (nx as usize, ny as usize);
                if blocked[ny * n + nx] {
                    continue;
                }
                if dx != 0 && dy != 0 && (blocked[cy * n + nx] || blocked[ny * n + cx]) {
                    continue;
                }
                let step = if dx != 0 && dy != 0 { 1414 } else { 1000 };
                let ng = g[cur] + step;
                if ng < g[ny * n + nx] {
                    g[ny * n + nx] = ng;
                    parent[ny * n + nx] = cur;
                    heap.push((Reverse(ng + heur(nx, ny)), ny * n + nx));
                }
            }
        }
    }
    if !found {
        return None;
    }
    let mut cells = vec![gy * n + gx];
    while *cells.last().unwrap() != sy * n + sx {
        cells.push(parent[*cells.last().unwrap()]);
    }
    cells.reverse();
    let mut pts: Vec<(f64, f64)> = cells.iter().map(|&c| (pos(c % n), pos(c / n))).collect();
    pts[0] = (from.x, from.y);
    let last = pts.len() - 1;
    pts[last] = (to.x, to.y);

    // Greedy line-of-sight smoothing.
    let mut out = Vec::new();
    let mut i = 0;
    while i < last {
        let mut j = last;
        while j > i + 1 && !line_of_sight(&blockers, obs, pts[i], pts[j], inflate) {
            j -= 1;
        }
        out.push(PlanPt { x: pts[j].0, y: pts[j].1, z });
        i = j;
    }
    Some(out)
}

fn line_of_sight(blockers: &[usize], obs: &ObstacleSet, a: (f64, f64), b: (f64, f64), inflate: f64) -> bool {
    let len = ((b.0 - a.0).powi(2) + (b.1 - a.1).powi(2)).sqrt();
    let n = len.ceil().max(1.0) as usize;
    (0..=n).all(|k| {
        let t = k as f64 / n as f64;
        let (x, y) = (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
        blockers.iter().all(|&i| footprint_dist(&obs.items[i], x, y) >= inflate - 1e-6)
    })
}
