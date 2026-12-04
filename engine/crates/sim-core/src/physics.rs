use std::f64::consts::PI;

use glam::{DQuat, DVec3};

use crate::config::{BatteryConfig, SimConfig};
use crate::env::{density_at, gravity_at};
use crate::expr::CompiledExpressions;
use crate::terrain::Terrain;

/// Full rigid-body, motor, and battery state of the quadcopter.
#[derive(Debug, Clone)]
pub struct SimState {
    pub t: f64,
    pub pos: DVec3,
    pub vel: DVec3,
    pub quat: DQuat,
    pub omega_body: DVec3,
    pub motor_omega: [f64; 4],
    pub energy_used_wh: f64,
}

impl SimState {
    pub fn at_ground(x: f64, y: f64, ground_z: f64, omega_init: f64) -> Self {
        Self {
            t: 0.0,
            pos: DVec3::new(x, y, ground_z),
            vel: DVec3::ZERO,
            quat: DQuat::IDENTITY,
            omega_body: DVec3::ZERO,
            motor_omega: [omega_init; 4],
            energy_used_wh: 0.0,
        }
    }
}

/// Instantaneous physical observables for telemetry and logging.
#[derive(Debug, Clone, Copy)]
pub struct StepOutputs {
    pub thrust_n: f64,
    pub power_w: f64,
    pub battery_wh: f64,
    pub battery_pct: f64,
    pub battery_voltage: f64,
    pub wind: DVec3,
    pub rho: f64,
    pub g: f64,
}

#[derive(Debug, Clone, Copy)]
struct StateDeriv {
    d_pos: DVec3,
    d_vel: DVec3,
    d_quat: DQuat,
    d_omega_body: DVec3,
    d_motor_omega: [f64; 4],
}

/// Evaluates forces, torques, power, and battery state at `state`.
pub fn evaluate_outputs(
    state: &SimState,
    wind: DVec3,
    terrain_z: f64,
    cfg: &SimConfig,
    exprs: &mut CompiledExpressions,
) -> StepOutputs {
    let g = gravity_at(&cfg.environment.gravity, state.pos.z);
    let rho = density_at(
        &cfg.environment.atmosphere,
        &cfg.environment.gravity,
        state.pos.z,
        exprs,
    );
    let v_rel = state.vel - wind;
    let (rotor_thrusts, _rotor_torques) =
        compute_rotors(state, v_rel, rho, terrain_z, cfg, exprs);
    let thrust_n: f64 = rotor_thrusts.iter().sum();
    let power_w = compute_power(&rotor_thrusts, thrust_n, rho, cfg, exprs);
    let (battery_wh, battery_pct, battery_voltage, _) =
        battery_status(&cfg.drone.battery, state.energy_used_wh, power_w);

    StepOutputs {
        thrust_n,
        power_w,
        battery_wh,
        battery_pct,
        battery_voltage,
        wind,
        rho,
        g,
    }
}

/// Advances the physics state by `dt` using either semi-implicit Euler or RK4,
/// then applies terrain collision and battery discharge integration.
pub fn step_physics(
    state: &mut SimState,
    motor_cmd: [f64; 4],
    wind: DVec3,
    terrain: &Terrain,
    cfg: &SimConfig,
    exprs: &mut CompiledExpressions,
    dt: f64,
) -> StepOutputs {
    let terrain_z = terrain.height_at(state.pos.x, state.pos.y);
    let pre_outputs = evaluate_outputs(state, wind, terrain_z, cfg, exprs);
    let battery_v = pre_outputs.battery_voltage;

    match cfg.sim.integrator.as_str() {
        "rk4" => {
            let k1 = compute_derivatives(state, motor_cmd, wind, terrain_z, battery_v, cfg, exprs);

            let s2 = add_scaled_state(state, &k1, 0.5 * dt, cfg);
            let tz2 = terrain.height_at(s2.pos.x, s2.pos.y);
            let k2 = compute_derivatives(&s2, motor_cmd, wind, tz2, battery_v, cfg, exprs);

            let s3 = add_scaled_state(state, &k2, 0.5 * dt, cfg);
            let tz3 = terrain.height_at(s3.pos.x, s3.pos.y);
            let k3 = compute_derivatives(&s3, motor_cmd, wind, tz3, battery_v, cfg, exprs);

            let s4 = add_scaled_state(state, &k3, dt, cfg);
            let tz4 = terrain.height_at(s4.pos.x, s4.pos.y);
            let k4 = compute_derivatives(&s4, motor_cmd, wind, tz4, battery_v, cfg, exprs);

            let w6 = dt / 6.0;
            state.pos += w6 * (k1.d_pos + 2.0 * k2.d_pos + 2.0 * k3.d_pos + k4.d_pos);
            state.vel += w6 * (k1.d_vel + 2.0 * k2.d_vel + 2.0 * k3.d_vel + k4.d_vel);
            state.omega_body +=
                w6 * (k1.d_omega_body + 2.0 * k2.d_omega_body + 2.0 * k3.d_omega_body + k4.d_omega_body);
            let dq_sum = DQuat::from_xyzw(
                k1.d_quat.x + 2.0 * k2.d_quat.x + 2.0 * k3.d_quat.x + k4.d_quat.x,
                k1.d_quat.y + 2.0 * k2.d_quat.y + 2.0 * k3.d_quat.y + k4.d_quat.y,
                k1.d_quat.z + 2.0 * k2.d_quat.z + 2.0 * k3.d_quat.z + k4.d_quat.z,
                k1.d_quat.w + 2.0 * k2.d_quat.w + 2.0 * k3.d_quat.w + k4.d_quat.w,
            );
            state.quat = quat_add_scaled(state.quat, dq_sum, w6).normalize();
            for i in 0..4 {
                state.motor_omega[i] = (state.motor_omega[i]
                    + w6 * (k1.d_motor_omega[i]
                        + 2.0 * k2.d_motor_omega[i]
                        + 2.0 * k3.d_motor_omega[i]
                        + k4.d_motor_omega[i]))
                    .clamp(0.0, cfg.drone.rotor.omega_max);
            }
        }
        // Default: "semi_implicit_euler"
        _ => {
            let k = compute_derivatives(state, motor_cmd, wind, terrain_z, battery_v, cfg, exprs);
            state.vel += k.d_vel * dt;
            state.omega_body += k.d_omega_body * dt;
            for i in 0..4 {
                state.motor_omega[i] = (state.motor_omega[i] + k.d_motor_omega[i] * dt)
                    .clamp(0.0, cfg.drone.rotor.omega_max);
            }
            state.pos += state.vel * dt;
            let dq = (state.quat
                * DQuat::from_xyzw(
                    state.omega_body.x,
                    state.omega_body.y,
                    state.omega_body.z,
                    0.0,
                ))
                * 0.5;
            state.quat = quat_add_scaled(state.quat, dq, dt).normalize();
        }
    }

    state.t += dt;

    // Ground collision with terrain heightmap
    let post_terrain_z = terrain.height_at(state.pos.x, state.pos.y);
    if state.pos.z < post_terrain_z {
        state.pos.z = post_terrain_z;
        if state.vel.z < 0.0 {
            state.vel.z = -state.vel.z * cfg.world.restitution.clamp(0.0, 1.0);
        }
        let damp = (1.0 - cfg.world.ground_friction * dt * 10.0).clamp(0.0, 1.0);
        state.vel.x *= damp;
        state.vel.y *= damp;
        state.omega_body *= damp;
    }

    let post_outputs = evaluate_outputs(state, wind, post_terrain_z, cfg, exprs);
    // Energy drawn from the cells = load power + internal resistance loss (r_int model).
    let (_, _, _, p_loss) =
        battery_status(&cfg.drone.battery, state.energy_used_wh, post_outputs.power_w);
    state.energy_used_wh += (post_outputs.power_w + p_loss) * (dt / 3600.0);

    let (battery_wh, battery_pct, battery_voltage, _) =
        battery_status(&cfg.drone.battery, state.energy_used_wh, post_outputs.power_w);

    StepOutputs {
        battery_wh,
        battery_pct,
        battery_voltage,
        ..post_outputs
    }
}

fn add_scaled_state(base: &SimState, k: &StateDeriv, s: f64, cfg: &SimConfig) -> SimState {
    let mut motor_omega = [0.0; 4];
    #[allow(clippy::needless_range_loop)]
    for i in 0..4 {
        motor_omega[i] = (base.motor_omega[i] + k.d_motor_omega[i] * s)
            .clamp(0.0, cfg.drone.rotor.omega_max);
    }
    SimState {
        t: base.t + s,
        pos: base.pos + k.d_pos * s,
        vel: base.vel + k.d_vel * s,
        quat: quat_add_scaled(base.quat, k.d_quat, s).normalize(),
        omega_body: base.omega_body + k.d_omega_body * s,
        motor_omega,
        energy_used_wh: base.energy_used_wh,
    }
}

fn quat_add_scaled(q: DQuat, dq: DQuat, s: f64) -> DQuat {
    DQuat::from_xyzw(
        q.x + dq.x * s,
        q.y + dq.y * s,
        q.z + dq.z * s,
        q.w + dq.w * s,
    )
}

fn compute_derivatives(
    state: &SimState,
    motor_cmd: [f64; 4],
    wind: DVec3,
    terrain_z: f64,
    battery_v: f64,
    cfg: &SimConfig,
    exprs: &mut CompiledExpressions,
) -> StateDeriv {
    let g = gravity_at(&cfg.environment.gravity, state.pos.z);
    let rho = density_at(
        &cfg.environment.atmosphere,
        &cfg.environment.gravity,
        state.pos.z,
        exprs,
    );

    let total_mass = (cfg.drone.mass + cfg.drone.payload.payload_mass).max(1e-3);
    let v_rel = state.vel - wind;

    // Rotor thrusts & reaction torques
    let (rotor_thrusts, rotor_torques) =
        compute_rotors(state, v_rel, rho, terrain_z, cfg, exprs);
    let total_thrust: f64 = rotor_thrusts.iter().sum();

    // Thrust in world frame (body +Z)
    let f_thrust_world = state.quat * DVec3::new(0.0, 0.0, total_thrust);

    // Aerodynamic drag
    let f_drag_world = compute_drag(state.quat, v_rel, rho, cfg, exprs);

    // Gravity (Z-up)
    let f_grav_world = DVec3::new(0.0, 0.0, -total_mass * g);

    let d_vel = (f_thrust_world + f_drag_world + f_grav_world) / total_mass;
    let d_pos = state.vel;

    // X-config motor positions:
    // 0: FR (+d, -d), 1: RL (-d, +d), 2: FL (+d, +d), 3: RR (-d, -d)
    let d = cfg.drone.arm_length / std::f64::consts::SQRT_2;
    let t = rotor_thrusts;
    let tau_x = d * (-t[0] + t[1] + t[2] - t[3]);
    let tau_y = d * (-t[0] + t[1] - t[2] + t[3]);
    let spin = cfg.drone.rotor.spin_dir;
    let tau_z = -spin[0] * rotor_torques[0]
        - spin[1] * rotor_torques[1]
        - spin[2] * rotor_torques[2]
        - spin[3] * rotor_torques[3];
    let tau_body = DVec3::new(tau_x, tau_y, tau_z);

    let inertia = DVec3::from_array(cfg.drone.inertia_diag).max(DVec3::splat(1e-6));
    let iw = inertia * state.omega_body;
    let d_omega_body = (tau_body - state.omega_body.cross(iw)) / inertia;

    let d_quat = (state.quat
        * DQuat::from_xyzw(
            state.omega_body.x,
            state.omega_body.y,
            state.omega_body.z,
            0.0,
        ))
        * 0.5;

    let d_motor_omega = compute_motor_derivs(
        state.motor_omega,
        motor_cmd,
        rotor_torques,
        battery_v,
        cfg,
    );

    StateDeriv {
        d_pos,
        d_vel,
        d_quat,
        d_omega_body,
        d_motor_omega,
    }
}

fn compute_rotors(
    state: &SimState,
    v_rel: DVec3,
    rho: f64,
    terrain_z: f64,
    cfg: &SimConfig,
    exprs: &mut CompiledExpressions,
) -> ([f64; 4], [f64; 4]) {
    // k_t / k_q are calibrated at `rotor.rho_ref`, independent of the atmosphere model.
    let rho_ref = cfg.drone.rotor.rho_ref.max(1e-6);
    let rho_ratio = (rho / rho_ref).max(0.0);

    // Cheeseman-Bennett ground effect
    let ge_factor = if cfg.drone.ground_effect.enabled {
        let r = cfg.drone.ground_effect.ge_rotor_radius.max(1e-3);
        let z_agl = (state.pos.z - terrain_z).max(0.01);
        if z_agl < 4.0 * r {
            let ratio_sq = (r / (4.0 * z_agl)).powi(2).min(0.95);
            (1.0 / (1.0 - ratio_sq)).clamp(1.0, cfg.drone.ground_effect.ge_max_ratio.max(1.0))
        } else {
            1.0
        }
    } else {
        1.0
    };

    let v_axial = (state.quat.conjugate() * v_rel).z.max(0.0);
    let mut thrusts = [0.0; 4];
    let mut torques = [0.0; 4];

    for i in 0..4 {
        let w = state.motor_omega[i].max(0.0);
        // Expression override; a failed/non-finite evaluation falls back to the model.
        let t_expr = if exprs.has_thrust_w() { exprs.eval_thrust_w(w) } else { None };
        let t_base = if let Some(t) = t_expr {
            t.max(0.0)
        } else {
            let mut t_i = cfg.drone.rotor.k_t * rho_ratio * w * w;
            if cfg.drone.rotor.use_advance_ratio && w > 1.0 {
                let n = w / (2.0 * PI);
                let d_prop = cfg.drone.rotor.prop_diameter.max(1e-3);
                let j = v_axial / (n * d_prop);
                let scale = (1.0 - j / cfg.drone.rotor.j_zero_thrust.max(1e-3)).clamp(0.0, 1.2);
                t_i *= scale;
            }
            t_i
        };
        thrusts[i] = t_base * ge_factor;
        torques[i] = cfg.drone.rotor.k_q * rho_ratio * w * w;
    }

    (thrusts, torques)
}

fn compute_drag(
    quat: DQuat,
    v_rel: DVec3,
    rho: f64,
    cfg: &SimConfig,
    exprs: &mut CompiledExpressions,
) -> DVec3 {
    let speed = v_rel.length();
    if speed < 1e-12 {
        return DVec3::ZERO;
    }

    let drag_expr = if exprs.has_drag_v() { exprs.eval_drag_v(speed) } else { None };
    let mut f_drag = if let Some(f_mag) = drag_expr {
        -v_rel.normalize_or_zero() * f_mag
    } else {
        let v_body = quat.conjugate() * v_rel;
        let cd_a = cfg.drone.cd_a_body;
        let v_body_len = v_body.length();
        let f_body = DVec3::new(
            -0.5 * rho * cd_a[0] * v_body_len * v_body.x - cfg.drone.drag_lin * v_body.x,
            -0.5 * rho * cd_a[1] * v_body_len * v_body.y - cfg.drone.drag_lin * v_body.y,
            -0.5 * rho * cd_a[2] * v_body_len * v_body.z - cfg.drone.drag_lin * v_body.z,
        );
        quat * f_body
    };

    if cfg.drone.payload.payload_mass > 0.0 && cfg.drone.payload.payload_area > 0.0 {
        f_drag += -0.5
            * rho
            * cfg.drone.payload.payload_cd
            * cfg.drone.payload.payload_area
            * speed
            * v_rel;
    }

    f_drag
}

fn compute_motor_derivs(
    motor_omega: [f64; 4],
    motor_cmd: [f64; 4],
    rotor_torques: [f64; 4],
    battery_v: f64,
    cfg: &SimConfig,
) -> [f64; 4] {
    let mut d_w = [0.0; 4];
    match cfg.drone.motor.model.as_str() {
        "electrical" => {
            let kv_rad = (cfg.drone.motor.motor_kv_rpm_per_v * 2.0 * PI / 60.0).max(1e-3);
            let r = cfg.drone.motor.motor_r.max(1e-4);
            let j_r = cfg.drone.motor.rotor_inertia.max(1e-7);
            let b = cfg.drone.motor.motor_b;
            let i0 = cfg.drone.motor.motor_i0;

            for i in 0..4 {
                let w = motor_omega[i];
                let w_cmd = motor_cmd[i];
                let q_load = rotor_torques[i] + b * w;
                let v_cmd = (w_cmd / kv_rad + (q_load * kv_rad + i0) * r).clamp(0.0, battery_v);
                let back_emf = w / kv_rad;
                let i_m = ((v_cmd - back_emf) / r).max(0.0);
                let tau_m = (i_m - i0).max(0.0) / kv_rad;
                d_w[i] = (tau_m - q_load) / j_r;
            }
        }
        // Default: "lag"
        _ => {
            let tau = cfg.drone.motor.motor_tau.max(1e-4);
            for i in 0..4 {
                d_w[i] = (motor_cmd[i] - motor_omega[i]) / tau;
            }
        }
    }
    d_w
}

fn compute_power(
    rotor_thrusts: &[f64; 4],
    total_thrust: f64,
    rho: f64,
    cfg: &SimConfig,
    exprs: &mut CompiledExpressions,
) -> f64 {
    let p_expr = if exprs.has_power_t_rho() {
        exprs.eval_power_t_rho(total_thrust, rho)
    } else {
        None
    };
    let p_rotors = if let Some(p) = p_expr {
        p.max(0.0)
    } else {
        let denom = (2.0 * rho * cfg.drone.power.rotor_disk_area.max(1e-5))
            .max(1e-6)
            .sqrt()
            * cfg.drone.power.figure_of_merit.max(0.05)
            * cfg.drone.power.drive_eff.max(0.05);
        rotor_thrusts
            .iter()
            .map(|&t| t.max(0.0).powf(1.5) / denom)
            .sum()
    };

    p_rotors + cfg.drone.power.avionics_w.max(0.0)
}

/// Returns (remaining Wh, SOC %, terminal voltage, internal I^2*R loss in W).
pub fn battery_status(
    cfg: &BatteryConfig,
    energy_used_wh: f64,
    power_w: f64,
) -> (f64, f64, f64, f64) {
    let cap = cfg.capacity_wh.max(1e-6);
    let rem_wh = (cap - energy_used_wh).max(0.0);
    let soc = (rem_wh / cap).clamp(0.0, 1.0);
    let pct = soc * 100.0;
    let v_ocv = interp_ocv(&cfg.ocv_curve, soc) * cfg.cells_series.max(1) as f64;
    match cfg.model.as_str() {
        "r_int" | "sag" => {
            // Solve P = V_term * I with V_term = V_ocv - I*R (smaller root), fall back
            // to the max-power point when the load exceeds what the pack can deliver.
            let r = cfg.r_int.max(0.0);
            let p = power_w.max(0.0);
            let i_bat = if r > 0.0 {
                let disc = v_ocv * v_ocv - 4.0 * r * p;
                if disc >= 0.0 {
                    (v_ocv - disc.sqrt()) / (2.0 * r)
                } else {
                    v_ocv / (2.0 * r)
                }
            } else {
                p / v_ocv.max(1e-6)
            };
            let v_term = (v_ocv - i_bat * r).max(0.0);
            (rem_wh, pct, v_term, i_bat * i_bat * r)
        }
        _ => (rem_wh, pct, v_ocv, 0.0),
    }
}

fn interp_ocv(curve: &[[f64; 2]], soc: f64) -> f64 {
    if curve.is_empty() {
        return 3.7;
    }
    if soc <= curve[0][0] {
        return curve[0][1];
    }
    for win in curve.windows(2) {
        let a = win[0];
        let b = win[1];
        if soc <= b[0] {
            let span = (b[0] - a[0]).max(1e-9);
            let frac = (soc - a[0]) / span;
            return a[1] + (b[1] - a[1]) * frac;
        }
    }
    curve[curve.len() - 1][1]
}
