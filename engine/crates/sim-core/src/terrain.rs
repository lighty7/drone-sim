use crate::config::{TerrainFeature, WorldConfig};

/// Deterministic seeded-noise heightmap terrain.
#[derive(Debug, Clone)]
pub struct Terrain {
    seed: u64,
    max_height_m: f64,
    frequency: f64,
    octaves: u32,
    features: Vec<TerrainFeature>,
}

impl Terrain {
    pub fn from_config(cfg: &WorldConfig) -> Self {
        Self {
            seed: cfg.terrain_seed,
            max_height_m: cfg.terrain_max_height_m,
            frequency: cfg.terrain_frequency,
            octaves: cfg.terrain_octaves.max(1),
            features: cfg.terrain.features.clone(),
        }
    }

    /// Evaluates terrain height Z (meters) at world (x, y).
    pub fn height_at(&self, x: f64, y: f64) -> f64 {
        let mut h = self.noise_height(x, y);
        for f in &self.features {
            let r = f.radius.max(1e-6);
            let d = ((x - f.x).powi(2) + (y - f.y).powi(2)).sqrt();
            if d >= r {
                continue;
            }
            let u = d / r;
            match f.kind.as_str() {
                "hill" => h += f.height * 0.5 * (1.0 + (std::f64::consts::PI * u).cos()),
                "pit" => h -= f.height.abs() * 0.5 * (1.0 + (std::f64::consts::PI * u).cos()),
                // Level pad at absolute height, full inside 0.6 r, smooth blend to the terrain at r.
                "flat" => {
                    let w = 1.0 - smoothstep(((u - 0.6) / 0.4).clamp(0.0, 1.0));
                    h += (f.height - h) * w;
                }
                _ => {}
            }
        }
        h
    }

    fn noise_height(&self, x: f64, y: f64) -> f64 {
        if self.max_height_m <= 0.0 || self.frequency <= 0.0 {
            return 0.0;
        }
        let mut amp = 1.0;
        let mut freq = self.frequency;
        let mut sum = 0.0;
        let mut norm = 0.0;

        for oct in 0..self.octaves {
            let n = value_noise_2d(
                x * freq,
                y * freq,
                self.seed.wrapping_add((oct as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)),
            );
            sum += n * amp;
            norm += amp;
            amp *= 0.5;
            freq *= 2.03;
        }

        if norm > 0.0 {
            (sum / norm) * self.max_height_m
        } else {
            0.0
        }
    }
}

fn hash_2d(ix: i64, iy: i64, seed: u64) -> f64 {
    let mut z = (ix as u64).wrapping_mul(0x517C_C1B7_2722_0A95)
        ^ (iy as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ seed;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^= z >> 31;
    ((z >> 11) as f64) * (1.0 / ((1u64 << 53) as f64))
}

fn smoothstep(t: f64) -> f64 {
    t * t * (3.0 - 2.0 * t)
}

fn value_noise_2d(x: f64, y: f64, seed: u64) -> f64 {
    let ix = x.floor() as i64;
    let iy = y.floor() as i64;
    let fx = smoothstep(x - ix as f64);
    let fy = smoothstep(y - iy as f64);

    let v00 = hash_2d(ix, iy, seed);
    let v10 = hash_2d(ix + 1, iy, seed);
    let v01 = hash_2d(ix, iy + 1, seed);
    let v11 = hash_2d(ix + 1, iy + 1, seed);

    let x0 = v00 + (v10 - v00) * fx;
    let x1 = v01 + (v11 - v01) * fx;
    x0 + (x1 - x0) * fy
}
