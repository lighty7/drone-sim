use glam::{DMat3, DQuat, DVec3};

use crate::config::SimConfig;
use crate::physics::SimState;

/// Cascaded PID flight controller (position -> velocity -> attitude -> rate -> X-mixer).
#[derive(Debug, Clone)]
pub struct CascadedController {
    pos_int: DVec3,
    vel_int: DVec3,
    prev_vel: DVec3,
    rate_int: DVec3,
    prev_rate_err: DVec3,
    initialized: bool,
}

impl CascadedController {
    pub fn new() -> Self {
        Self {
            pos_int: DVec3::ZERO,
            vel_int: DVec3::ZERO,
            prev_vel: DVec3::ZERO,
            rate_int: DVec3::ZERO,
            prev_rate_err: DVec3::ZERO,
            initialized: false,
        }
    }

    pub fn reset_integrals(&mut self) {
        self.pos_int = DVec3::ZERO;
        self.vel_int = DVec3::ZERO;
        self.rate_int = DVec3::ZERO;
    }

    /// Computes motor speed commands `[w1, w2, w3, w4]` (rad/s).
    #[allow(clippy::too_many_arguments)]
    pub fn compute(
        &mut self,
        state: &SimState,
        pos_target: DVec3,
        vel_ff: DVec3,
        yaw_target_rad: f64,
        g: f64,
        rho: f64,
        cfg: &SimConfig,
        dt: f64,
    ) -> [f64; 4] {
        let ctrl = &cfg.controller;
        let inv_dt = 1.0 / dt.max(1e-6);

        if !self.initialized {
            self.prev_vel = state.vel;
            self.initialized = true;
        }

        // 1. Position PID -> target velocity
        let pos_err = pos_target - state.pos;
        let pos_kp = DVec3::from_array(ctrl.pos_kp);
        let pos_ki = DVec3::from_array(ctrl.pos_ki);
        let pos_kd = DVec3::from_array(ctrl.pos_kd);

        let mut vel_sp =
            pos_kp * pos_err + pos_ki * self.pos_int + pos_kd * (-state.vel) + vel_ff;

        let horiz_speed = (vel_sp.x * vel_sp.x + vel_sp.y * vel_sp.y).sqrt();
        if horiz_speed > ctrl.max_horiz_speed.max(0.1) {
            let scale = ctrl.max_horiz_speed / horiz_speed;
            vel_sp.x *= scale;
            vel_sp.y *= scale;
        } else {
            self.pos_int.x = (self.pos_int.x + pos_err.x * dt).clamp(-5.0, 5.0);
            self.pos_int.y = (self.pos_int.y + pos_err.y * dt).clamp(-5.0, 5.0);
        }
        let raw_vz = vel_sp.z;
        vel_sp.z = raw_vz.clamp(-ctrl.max_descent_speed.abs(), ctrl.max_ascent_speed.abs());
        if (raw_vz - vel_sp.z).abs() < 1e-6 {
            self.pos_int.z = (self.pos_int.z + pos_err.z * dt).clamp(-5.0, 5.0);
        }

        // 2. Velocity PID -> desired world acceleration
        let vel_err = vel_sp - state.vel;
        self.vel_int = (self.vel_int + vel_err * dt).clamp(DVec3::splat(-4.0), DVec3::splat(4.0));
        let vel_deriv = (state.vel - self.prev_vel) * inv_dt;
        self.prev_vel = state.vel;

        let vel_kp = DVec3::from_array(ctrl.vel_kp);
        let vel_ki = DVec3::from_array(ctrl.vel_ki);
        let vel_kd = DVec3::from_array(ctrl.vel_kd);

        let acc_des = vel_kp * vel_err + vel_ki * self.vel_int - vel_kd * vel_deriv;

        // Desired specific force (world frame, compensating gravity)
        let mut f_des = acc_des + DVec3::new(0.0, 0.0, g);
        f_des.z = f_des.z.max(0.15 * g);

        let max_tilt_rad = ctrl.max_tilt_deg.clamp(1.0, 60.0).to_radians();
        let f_h = (f_des.x * f_des.x + f_des.y * f_des.y).sqrt();
        let max_h = f_des.z * max_tilt_rad.tan();
        if f_h > max_h && f_h > 1e-9 {
            let scale = max_h / f_h;
            f_des.x *= scale;
            f_des.y *= scale;
        }

        let total_mass = (cfg.drone.mass + cfg.drone.payload.payload_mass).max(1e-3);
        let b3_cur = state.quat * DVec3::Z;
        let thrust_des = (total_mass * f_des.dot(b3_cur)).max(0.0);

        // 3. Geometric attitude setpoint from desired thrust vector + yaw
        let b3_des = f_des.normalize();
        let c1 = DVec3::new(yaw_target_rad.cos(), yaw_target_rad.sin(), 0.0);
        let mut b2_des = b3_des.cross(c1);
        if b2_des.length_squared() < 1e-8 {
            b2_des = DVec3::Y;
        } else {
            b2_des = b2_des.normalize();
        }
        let b1_des = b2_des.cross(b3_des).normalize();
        let q_des = DQuat::from_mat3(&DMat3::from_cols(b1_des, b2_des, b3_des)).normalize();

        // Quaternion error in body frame
        let mut q_err = state.quat.conjugate() * q_des;
        if q_err.w < 0.0 {
            q_err = DQuat::from_xyzw(-q_err.x, -q_err.y, -q_err.z, -q_err.w);
        }
        let att_err = 2.0 * DVec3::new(q_err.x, q_err.y, q_err.z);
        let omega_sp = DVec3::from_array(ctrl.att_kp) * att_err;

        // 4. Body rate PID -> desired torque
        let rate_err = omega_sp - state.omega_body;
        self.rate_int =
            (self.rate_int + rate_err * dt).clamp(DVec3::splat(-0.5), DVec3::splat(0.5));
        let d_rate_err = (rate_err - self.prev_rate_err) * inv_dt;
        self.prev_rate_err = rate_err;

        let inertia = DVec3::from_array(cfg.drone.inertia_diag);
        let coriolis = state.omega_body.cross(inertia * state.omega_body);
        let tau_des = DVec3::from_array(ctrl.rate_kp) * rate_err
            + DVec3::from_array(ctrl.rate_ki) * self.rate_int
            + DVec3::from_array(ctrl.rate_kd) * d_rate_err
            + coriolis;

        mix_x_quad(thrust_des, tau_des, rho, cfg)
    }
}

impl Default for CascadedController {
    fn default() -> Self {
        Self::new()
    }
}

/// Mixes total thrust and body torques into 4 rotor angular velocity commands (rad/s).
pub fn mix_x_quad(thrust_des: f64, tau_des: DVec3, rho: f64, cfg: &SimConfig) -> [f64; 4] {
    let d = (cfg.drone.arm_length / std::f64::consts::SQRT_2).max(1e-4);
    let kt = cfg.drone.rotor.k_t.max(1e-12);
    let kq = cfg.drone.rotor.k_q.max(1e-12);
    let kq_over_kt = kq / kt;

    let base = 0.25 * thrust_des;
    let r = tau_des.x / (4.0 * d);
    let p = tau_des.y / (4.0 * d);
    let y = tau_des.z / (4.0 * kq_over_kt);

    // Yaw reaction torque of rotor i is -spin_i * Q_i (see physics::compute_derivatives).
    let spin = cfg.drone.rotor.spin_dir;
    let t_cmd = [
        base - r - p - spin[0] * y,
        base + r + p - spin[1] * y,
        base + r - p - spin[2] * y,
        base - r + p - spin[3] * y,
    ];

    let rho_ratio = (rho / cfg.drone.rotor.rho_ref.max(1e-6)).max(0.05);
    let eff_kt = (kt * rho_ratio).max(1e-12);
    let w_min = cfg.drone.rotor.omega_min;
    let w_max = cfg.drone.rotor.omega_max;

    let mut w_cmd = [0.0; 4];
    for i in 0..4 {
        w_cmd[i] = (t_cmd[i].max(0.0) / eff_kt).sqrt().clamp(w_min, w_max);
    }
    w_cmd
}
