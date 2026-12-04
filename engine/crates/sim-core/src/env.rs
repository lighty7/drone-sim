use glam::DVec3;

use crate::config::{AtmosphereConfig, GravityConfig, WindConfig};
use crate::expr::CompiledExpressions;
use crate::rng::SeededRng;

/// Evaluates gravitational acceleration magnitude (m/s^2) at altitude `alt_m`.
pub fn gravity_at(cfg: &GravityConfig, alt_m: f64) -> f64 {
    match cfg.model.as_str() {
        "altitude" => {
            let r = cfg.earth_radius.max(1.0);
            let denom = r + alt_m.max(-r + 1.0);
            cfg.g0 * (r / denom).powi(2)
        }
        _ => cfg.g0,
    }
}

/// Evaluates air density (kg/m^3) at altitude `alt_m`, honoring `expressions.rho_h` if set.
pub fn density_at(
    cfg: &AtmosphereConfig,
    grav: &GravityConfig,
    alt_m: f64,
    exprs: &mut CompiledExpressions,
) -> f64 {
    if exprs.has_rho_h() {
        if let Some(rho) = exprs.eval_rho_h(alt_m) {
            return rho.max(1e-6);
        }
    }

    match cfg.model.as_str() {
        "const" | "constant" => cfg.rho0.max(1e-6),
        "isa" => {
            let h = alt_m.max(0.0);
            let g0 = grav.g0;
            let r_gas = cfg.gas_constant.max(1.0);
            let lapse = cfg.lapse_rate.max(1e-6);
            let t0 = cfg.t0.max(1.0);
            let p0 = cfg.p0.max(1.0);

            if h <= 11_000.0 {
                let t_std = (t0 - lapse * h).max(1.0);
                let p = p0 * (t_std / t0).powf(g0 / (r_gas * lapse));
                let t_actual = (t_std + cfg.dt_isa).max(1.0);
                (p / (r_gas * t_actual)).max(1e-6)
            } else {
                let t_11 = (t0 - lapse * 11_000.0).max(1.0);
                let p_11 = p0 * (t_11 / t0).powf(g0 / (r_gas * lapse));
                let p = p_11 * (-g0 * (h - 11_000.0) / (r_gas * t_11)).exp();
                let t_actual = (t_11 + cfg.dt_isa).max(1.0);
                (p / (r_gas * t_actual)).max(1e-6)
            }
        }
        // Default: "exponential"
        _ => (cfg.rho0 * (-alt_m / cfg.scale_height.max(1.0)).exp()).max(1e-6),
    }
}

/// Stateful deterministic wind sampler supporting constant, power-law shear, and Dryden gusts.
#[derive(Debug, Clone)]
pub struct WindState {
    dryden_gust: DVec3,
    rng: SeededRng,
}

impl WindState {
    /// The gust RNG is seeded from `wind.gust_seed` mixed with the master `sim.seed`.
    pub fn new(cfg: &WindConfig, sim_seed: u64) -> Self {
        Self {
            dryden_gust: DVec3::ZERO,
            rng: SeededRng::new(cfg.gust_seed ^ sim_seed.rotate_left(32)),
        }
    }

    pub fn sample(
        &mut self,
        cfg: &WindConfig,
        pos_z: f64,
        terrain_z: f64,
        airspeed: f64,
        dt: f64,
    ) -> DVec3 {
        match cfg.model.as_str() {
            "shear" => {
                let h_agl = (pos_z - terrain_z).max(0.1);
                let h_ref = cfg.wind_ref_height.max(0.1);
                let speed = cfg.wind_ref_speed * (h_agl / h_ref).powf(cfg.shear_alpha);
                let rad = cfg.wind_dir_deg.to_radians();
                DVec3::new(speed * rad.cos(), speed * rad.sin(), 0.0)
            }
            "dryden" => {
                let v_conv = airspeed.max(2.0);
                self.dryden_gust.x =
                    step_dryden_axis(self.dryden_gust.x, cfg.sigma_u, cfg.len_u, v_conv, dt, &mut self.rng);
                self.dryden_gust.y =
                    step_dryden_axis(self.dryden_gust.y, cfg.sigma_v, cfg.len_v, v_conv, dt, &mut self.rng);
                self.dryden_gust.z =
                    step_dryden_axis(self.dryden_gust.z, cfg.sigma_w, cfg.len_w, v_conv, dt, &mut self.rng);
                DVec3::from_array(cfg.wind_vec) + self.dryden_gust
            }
            _ => DVec3::from_array(cfg.wind_vec),
        }
    }
}

fn step_dryden_axis(
    prev: f64,
    sigma: f64,
    length_scale: f64,
    airspeed: f64,
    dt: f64,
    rng: &mut SeededRng,
) -> f64 {
    let tau = length_scale.max(0.1) / airspeed.max(0.5);
    let alpha = (-dt / tau).exp();
    let gain = sigma * (1.0 - alpha * alpha).max(0.0).sqrt();
    alpha * prev + gain * rng.next_normal()
}
