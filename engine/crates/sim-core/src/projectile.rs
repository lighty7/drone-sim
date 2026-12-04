//! Ballistic projectile (cannonball / trebuchet) simulation using the world/environment config.
//!
//! Dynamics (RK4): `a = g_vec - (0.5 * rho(z) * Cd * A * |v_rel| * v_rel) / m`, with
//! `v_rel = v - wind` (wind held constant over a step), `g = gravity_at(z)`, `rho = density_at(z)`.
//!
//! Trebuchet energy model (when `trebuchet.enabled`): the counterweight (mass M) falls through
//! `drop_height_m` (h); a fraction `efficiency` (eta) of its potential energy becomes kinetic
//! energy of the counterweight and projectile. The arm kinematics tie the speeds by the arm
//! ratio r = long arm / short arm: `v_projectile = r * v_counterweight`. Hence
//! `eta*M*g*h = 0.5*M*(v/r)^2 + 0.5*m*v^2`  =>
//! `v = sqrt(2*eta*M*g*h / (m + M/r^2))`, which is monotonic increasing in M.
use glam::DVec3;
use serde::{Deserialize, Serialize};

use crate::config::SimConfig;
use crate::env::{density_at, gravity_at, WindState};
use crate::expr::CompiledExpressions;
use crate::obstacles::ObstacleSet;
use crate::terrain::Terrain;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct TrebuchetConfig {
    pub enabled: bool,
    pub counterweight_kg: f64,
    pub drop_height_m: f64,
    pub efficiency: f64,
    pub arm_ratio: f64,
}

impl Default for TrebuchetConfig {
    fn default() -> Self {
        Self { enabled: false, counterweight_kg: 500.0, drop_height_m: 3.0, efficiency: 0.5, arm_ratio: 5.0 }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ProjectileConfig {
    pub mass_kg: f64,
    pub speed_mps: f64,
    pub elevation_deg: f64,
    /// Azimuth from +X toward +Y, degrees.
    pub azimuth_deg: f64,
    /// [x, y, height above terrain].
    pub origin: [f64; 3],
    pub drag_cd: f64,
    pub area_m2: f64,
    /// true: world gravity/atmosphere/wind; false: constant g0, rho0, no wind.
    pub use_environment: bool,
    pub dt: f64,
    pub max_time_s: f64,
    pub trebuchet: TrebuchetConfig,
}

impl Default for ProjectileConfig {
    fn default() -> Self {
        Self {
            mass_kg: 5.0,
            speed_mps: 40.0,
            elevation_deg: 45.0,
            azimuth_deg: 0.0,
            origin: [0.0, 0.0, 2.0],
            drag_cd: 0.47,
            area_m2: 0.0314,
            use_environment: true,
            dt: 0.005,
            max_time_s: 120.0,
            trebuchet: TrebuchetConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ProjectileSummary {
    pub range_m: f64,
    pub flight_time_s: f64,
    /// Maximum absolute Z (m) reached.
    pub max_height_m: f64,
    pub impact_speed_mps: f64,
    pub launch_speed_mps: f64,
    pub landing: [f64; 3],
}

#[derive(Debug, Clone, Serialize)]
pub struct ProjectileResult {
    pub summary: ProjectileSummary,
    /// "ground" | "obstacle" | "timeout"
    pub hit: String,
    /// [t, x, y, z] samples (about 50 Hz plus the impact point).
    pub points: Vec<[f64; 4]>,
}

/// Release speed from the trebuchet energy model (see module docs).
pub fn trebuchet_speed(p: &ProjectileConfig, g: f64) -> f64 {
    let t = &p.trebuchet;
    let r = t.arm_ratio.max(1e-6);
    let m_cw = t.counterweight_kg.max(0.0);
    let e = 2.0 * t.efficiency.clamp(0.0, 1.0) * m_cw * g * t.drop_height_m.max(0.0);
    (e / (p.mass_kg + m_cw / (r * r))).sqrt()
}

pub fn run_projectile(cfg: &SimConfig, p: &ProjectileConfig) -> Result<ProjectileResult, String> {
    cfg.validate()?;
    if p.mass_kg <= 0.0 || !p.mass_kg.is_finite() {
        return Err("mass_kg must be positive".to_string());
    }
    if p.dt <= 0.0 || !p.dt.is_finite() || p.max_time_s <= 0.0 || !p.max_time_s.is_finite() {
        return Err("dt and max_time_s must be positive and finite".to_string());
    }
    let mut exprs = CompiledExpressions::compile(&cfg.expressions)?;
    let terrain = Terrain::from_config(&cfg.world);
    let obstacles = ObstacleSet::new(&cfg.world, &terrain);
    let mut wind_state = WindState::new(&cfg.environment.wind, cfg.sim.seed);

    let z0 = terrain.height_at(p.origin[0], p.origin[1]) + p.origin[2];
    let g_launch = if p.use_environment { gravity_at(&cfg.environment.gravity, z0) } else { cfg.environment.gravity.g0 };
    let speed = if p.trebuchet.enabled { trebuchet_speed(p, g_launch) } else { p.speed_mps };
    let (el, az) = (p.elevation_deg.to_radians(), p.azimuth_deg.to_radians());
    let mut pos = DVec3::new(p.origin[0], p.origin[1], z0);
    let mut vel = DVec3::new(speed * el.cos() * az.cos(), speed * el.cos() * az.sin(), speed * el.sin());

    let rho0 = cfg.environment.atmosphere.rho0.max(0.0);
    let coef = 0.5 * p.drag_cd.max(0.0) * p.area_m2.max(0.0) / p.mass_kg;
    let mut accel = |pos: DVec3, vel: DVec3, wind: DVec3| -> DVec3 {
        let (g, rho) = if p.use_environment {
            (
                gravity_at(&cfg.environment.gravity, pos.z),
                density_at(&cfg.environment.atmosphere, &cfg.environment.gravity, pos.z, &mut exprs),
            )
        } else {
            (cfg.environment.gravity.g0, rho0)
        };
        let v_rel = vel - wind;
        DVec3::new(0.0, 0.0, -g) - v_rel * (coef * rho * v_rel.length())
    };

    let hit_at = |q: DVec3| -> Option<&'static str> {
        if q.z <= terrain.height_at(q.x, q.y) {
            Some("ground")
        } else if !obstacles.is_empty() && obstacles.hits(q.x, q.y, q.z, 0.0) > 0 {
            Some("obstacle")
        } else {
            None
        }
    };

    let dt = p.dt;
    let stride = ((0.02 / dt).round() as usize).max(1);
    let max_steps = (p.max_time_s / dt).ceil() as usize;
    let mut points = vec![[0.0, pos.x, pos.y, pos.z]];
    let mut max_z = pos.z;
    let mut t = 0.0;
    let mut hit = "timeout";
    for step in 1..=max_steps {
        let wind = if p.use_environment {
            let ground = terrain.height_at(pos.x, pos.y);
            wind_state.sample(&cfg.environment.wind, pos.z, ground, (vel).length(), dt)
        } else {
            DVec3::ZERO
        };
        let (p0, v0) = (pos, vel);
        let k1v = accel(p0, v0, wind);
        let k1p = v0;
        let k2v = accel(p0 + k1p * (0.5 * dt), v0 + k1v * (0.5 * dt), wind);
        let k2p = v0 + k1v * (0.5 * dt);
        let k3v = accel(p0 + k2p * (0.5 * dt), v0 + k2v * (0.5 * dt), wind);
        let k3p = v0 + k2v * (0.5 * dt);
        let k4v = accel(p0 + k3p * dt, v0 + k3v * dt, wind);
        let k4p = v0 + k3v * dt;
        let np = p0 + (k1p + 2.0 * k2p + 2.0 * k3p + k4p) * (dt / 6.0);
        let nv = v0 + (k1v + 2.0 * k2v + 2.0 * k3v + k4v) * (dt / 6.0);

        // Impact test with sub-sampling to avoid tunnelling through thin obstacles.
        let mut first_hit: Option<(f64, &'static str)> = None;
        for k in 1..=4 {
            let f = k as f64 / 4.0;
            if let Some(kind) = hit_at(p0.lerp(np, f)) {
                first_hit = Some((f, kind));
                break;
            }
        }
        if let Some((f_hi, kind)) = first_hit {
            let (mut lo, mut hi) = (f_hi - 0.25, f_hi);
            for _ in 0..30 {
                let mid = 0.5 * (lo + hi);
                if hit_at(p0.lerp(np, mid)).is_some() {
                    hi = mid;
                } else {
                    lo = mid;
                }
            }
            let ip = p0.lerp(np, hi);
            let iv = v0.lerp(nv, hi);
            t += dt * hi;
            pos = ip;
            vel = iv;
            max_z = max_z.max(pos.z);
            points.push([t, pos.x, pos.y, pos.z]);
            hit = kind;
            break;
        }
        pos = np;
        vel = nv;
        t = step as f64 * dt;
        max_z = max_z.max(pos.z);
        if step % stride == 0 {
            points.push([t, pos.x, pos.y, pos.z]);
        }
    }
    if hit == "timeout" {
        points.push([t, pos.x, pos.y, pos.z]);
    }

    let range = ((pos.x - p.origin[0]).powi(2) + (pos.y - p.origin[1]).powi(2)).sqrt();
    Ok(ProjectileResult {
        summary: ProjectileSummary {
            range_m: range,
            flight_time_s: t,
            max_height_m: max_z,
            impact_speed_mps: vel.length(),
            launch_speed_mps: speed,
            landing: [pos.x, pos.y, pos.z],
        },
        hit: hit.to_string(),
        points,
    })
}

/// JSON wrapper shared by the CLI and wasm: `{ok,error,summary,hit,points}`.
pub fn run_projectile_json(config_json: &str, projectile_json: &str) -> String {
    let res = serde_json::from_str::<SimConfig>(config_json)
        .map_err(|e| format!("Invalid config JSON: {e}"))
        .and_then(|c| {
            let p = serde_json::from_str::<ProjectileConfig>(projectile_json)
                .map_err(|e| format!("Invalid projectile JSON: {e}"))?;
            run_projectile(&c, &p)
        });
    let v = match res {
        Ok(r) => serde_json::json!({"ok": true, "error": null, "summary": r.summary, "hit": r.hit, "points": r.points}),
        Err(e) => serde_json::json!({"ok": false, "error": e, "summary": null, "hit": null, "points": []}),
    };
    v.to_string()
}
