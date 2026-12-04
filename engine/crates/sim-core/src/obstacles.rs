use crate::config::{Obstacle, WorldConfig};
use crate::rng::SeededRng;
use crate::terrain::Terrain;

/// Explicit obstacles plus the deterministic seeded forest (trees), in that order.
pub fn effective_obstacles(world: &WorldConfig) -> Vec<Obstacle> {
    let mut out = world.obstacles.clone();
    let f = &world.forest;
    if f.enabled {
        let mut rng = SeededRng::new(f.seed);
        for _ in 0..f.count {
            let x = f.center_x + (rng.next_f64() - 0.5) * f.extent;
            let y = f.center_y + (rng.next_f64() - 0.5) * f.extent;
            let h = f.min_height + rng.next_f64() * (f.max_height - f.min_height).max(0.0);
            let r = f.radius_min + rng.next_f64() * (f.radius_max - f.radius_min).max(0.0);
            out.push(Obstacle { kind: "tree".to_string(), x, y, radius: r, height: h, half_x: 0.0, half_y: 0.0 });
        }
    }
    out
}

/// Obstacle with its base elevation (terrain Z at its center) resolved.
#[derive(Debug, Clone)]
pub struct ObstacleSet {
    pub items: Vec<Obstacle>,
    base: Vec<f64>,
}

impl ObstacleSet {
    pub fn new(world: &WorldConfig, terrain: &Terrain) -> Self {
        let items = effective_obstacles(world);
        let base = items.iter().map(|o| terrain.height_at(o.x, o.y)).collect();
        Self { items, base }
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    /// Absolute Z of the top of obstacle `i`.
    pub fn top(&self, i: usize) -> f64 {
        self.base[i] + self.items[i].height
    }

    /// Number of obstacles whose volume (footprint inflated by `margin`) contains the point.
    pub fn hits(&self, x: f64, y: f64, z: f64, margin: f64) -> usize {
        (0..self.items.len())
            .filter(|&i| z <= self.top(i) && z >= self.base[i] - 1.0 && footprint_dist(&self.items[i], x, y) <= margin)
            .count()
    }
}

/// Horizontal distance from (x, y) to the obstacle footprint (0 inside).
pub fn footprint_dist(o: &Obstacle, x: f64, y: f64) -> f64 {
    match o.kind.as_str() {
        "building" | "box" => {
            let dx = ((x - o.x).abs() - o.half_x.abs()).max(0.0);
            let dy = ((y - o.y).abs() - o.half_y.abs()).max(0.0);
            (dx * dx + dy * dy).sqrt()
        }
        _ => (((x - o.x).powi(2) + (y - o.y).powi(2)).sqrt() - o.radius.abs()).max(0.0),
    }
}
