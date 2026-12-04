use serde::{Deserialize, Serialize};

/// Complete simulation configuration matching the engine-web JSON contract.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct SimConfig {
    pub world: WorldConfig,
    pub environment: EnvironmentConfig,
    pub drone: DroneConfig,
    pub controller: ControllerConfig,
    pub mission: MissionConfig,
    pub sim: SimSettings,
    pub expressions: ExpressionsConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct WorldConfig {
    pub size_m: f64,
    pub terrain_seed: u64,
    pub terrain_max_height_m: f64,
    pub terrain_frequency: f64,
    pub terrain_octaves: u32,
    pub restitution: f64,
    pub ground_friction: f64,
}

impl Default for WorldConfig {
    fn default() -> Self {
        Self {
            size_m: 1000.0,
            terrain_seed: 42,
            terrain_max_height_m: 15.0,
            terrain_frequency: 0.004,
            terrain_octaves: 4,
            restitution: 0.0,
            ground_friction: 0.85,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct EnvironmentConfig {
    pub gravity: GravityConfig,
    pub atmosphere: AtmosphereConfig,
    pub wind: WindConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct GravityConfig {
    /// "const" | "altitude"
    pub model: String,
    pub g0: f64,
    pub earth_radius: f64,
}

impl Default for GravityConfig {
    fn default() -> Self {
        Self {
            model: "const".to_string(),
            g0: 9.80665,
            earth_radius: 6_371_000.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AtmosphereConfig {
    /// "const" | "exponential" | "isa"
    pub model: String,
    pub rho0: f64,
    pub scale_height: f64,
    pub t0: f64,
    pub p0: f64,
    pub lapse_rate: f64,
    pub gas_constant: f64,
    pub dt_isa: f64,
}

impl Default for AtmosphereConfig {
    fn default() -> Self {
        Self {
            model: "exponential".to_string(),
            rho0: 1.225,
            scale_height: 8500.0,
            t0: 288.15,
            p0: 101_325.0,
            lapse_rate: 0.0065,
            gas_constant: 287.053,
            dt_isa: 0.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct WindConfig {
    /// "const" | "shear" | "dryden"
    pub model: String,
    pub wind_vec: [f64; 3],
    pub wind_ref_speed: f64,
    pub wind_ref_height: f64,
    pub shear_alpha: f64,
    pub wind_dir_deg: f64,
    pub sigma_u: f64,
    pub sigma_v: f64,
    pub sigma_w: f64,
    pub len_u: f64,
    pub len_v: f64,
    pub len_w: f64,
    pub gust_seed: u64,
}

impl Default for WindConfig {
    fn default() -> Self {
        Self {
            model: "const".to_string(),
            wind_vec: [2.0, 0.5, 0.0],
            wind_ref_speed: 3.0,
            wind_ref_height: 10.0,
            shear_alpha: 0.143,
            wind_dir_deg: 0.0,
            sigma_u: 1.0,
            sigma_v: 1.0,
            sigma_w: 0.5,
            len_u: 200.0,
            len_v: 200.0,
            len_w: 50.0,
            gust_seed: 1337,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct DroneConfig {
    pub mass: f64,
    pub inertia_diag: [f64; 3],
    pub arm_length: f64,
    pub cd_a_body: [f64; 3],
    pub drag_lin: f64,
    pub rotor: RotorConfig,
    pub motor: MotorConfig,
    pub power: PowerConfig,
    pub battery: BatteryConfig,
    pub ground_effect: GroundEffectConfig,
    pub payload: PayloadConfig,
}

impl Default for DroneConfig {
    fn default() -> Self {
        Self {
            mass: 2.0,
            inertia_diag: [0.012, 0.012, 0.022],
            arm_length: 0.23,
            cd_a_body: [0.04, 0.04, 0.07],
            drag_lin: 0.0,
            rotor: RotorConfig::default(),
            motor: MotorConfig::default(),
            power: PowerConfig::default(),
            battery: BatteryConfig::default(),
            ground_effect: GroundEffectConfig::default(),
            payload: PayloadConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct RotorConfig {
    pub k_t: f64,
    pub k_q: f64,
    /// Spin direction per motor (+1 CCW, -1 CW) in X config [FR, RL, FL, RR]
    pub spin_dir: [f64; 4],
    pub omega_min: f64,
    pub omega_max: f64,
    pub prop_diameter: f64,
    pub j_zero_thrust: f64,
    pub use_advance_ratio: bool,
    /// Air density (kg/m^3) at which k_t / k_q were measured; thrust and torque scale with rho/rho_ref.
    pub rho_ref: f64,
}

impl Default for RotorConfig {
    fn default() -> Self {
        Self {
            k_t: 1.42e-5,
            k_q: 1.8e-7,
            spin_dir: [1.0, 1.0, -1.0, -1.0],
            omega_min: 100.0,
            omega_max: 900.0,
            prop_diameter: 0.254,
            j_zero_thrust: 0.7,
            use_advance_ratio: false,
            rho_ref: 1.225,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct MotorConfig {
    /// "lag" | "electrical"
    pub model: String,
    pub motor_tau: f64,
    pub motor_kv_rpm_per_v: f64,
    pub motor_r: f64,
    pub motor_i0: f64,
    pub rotor_inertia: f64,
    pub motor_b: f64,
}

impl Default for MotorConfig {
    fn default() -> Self {
        Self {
            model: "lag".to_string(),
            motor_tau: 0.03,
            motor_kv_rpm_per_v: 920.0,
            motor_r: 0.10,
            motor_i0: 0.5,
            rotor_inertia: 3.5e-5,
            motor_b: 1e-5,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct PowerConfig {
    pub rotor_disk_area: f64,
    pub figure_of_merit: f64,
    pub drive_eff: f64,
    pub avionics_w: f64,
}

impl Default for PowerConfig {
    fn default() -> Self {
        Self {
            rotor_disk_area: 0.0507,
            figure_of_merit: 0.65,
            drive_eff: 0.80,
            avionics_w: 10.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct BatteryConfig {
    /// "wh" | "r_int"
    pub model: String,
    pub capacity_wh: f64,
    pub soc_reserve: f64,
    pub cells_series: u32,
    pub r_int: f64,
    pub v_cell_cutoff: f64,
    /// Piecewise LiPo OCV curve: [soc (0..1), cell_voltage]
    pub ocv_curve: Vec<[f64; 2]>,
}

impl Default for BatteryConfig {
    fn default() -> Self {
        Self {
            model: "wh".to_string(),
            capacity_wh: 88.8,
            soc_reserve: 0.15,
            cells_series: 4,
            r_int: 0.03,
            v_cell_cutoff: 3.3,
            ocv_curve: vec![
                [0.0, 3.30],
                [0.1, 3.65],
                [0.2, 3.73],
                [0.5, 3.84],
                [0.8, 4.02],
                [1.0, 4.20],
            ],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct GroundEffectConfig {
    pub enabled: bool,
    pub ge_rotor_radius: f64,
    pub ge_max_ratio: f64,
}

impl Default for GroundEffectConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            ge_rotor_radius: 0.127,
            ge_max_ratio: 1.5,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct PayloadConfig {
    pub payload_mass: f64,
    pub payload_cd: f64,
    pub payload_area: f64,
}

impl Default for PayloadConfig {
    fn default() -> Self {
        Self {
            payload_mass: 0.0,
            payload_cd: 0.47,
            payload_area: 0.01,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ControllerConfig {
    pub pos_kp: [f64; 3],
    pub pos_ki: [f64; 3],
    pub pos_kd: [f64; 3],
    pub max_horiz_speed: f64,
    pub max_ascent_speed: f64,
    pub max_descent_speed: f64,
    pub vel_kp: [f64; 3],
    pub vel_ki: [f64; 3],
    pub vel_kd: [f64; 3],
    pub max_tilt_deg: f64,
    pub att_kp: [f64; 3],
    pub rate_kp: [f64; 3],
    pub rate_ki: [f64; 3],
    pub rate_kd: [f64; 3],
}

impl Default for ControllerConfig {
    fn default() -> Self {
        Self {
            pos_kp: [1.2, 1.2, 2.0],
            pos_ki: [0.02, 0.02, 0.05],
            pos_kd: [0.05, 0.05, 0.1],
            max_horiz_speed: 12.0,
            max_ascent_speed: 4.0,
            max_descent_speed: 2.0,
            vel_kp: [2.5, 2.5, 5.0],
            vel_ki: [0.2, 0.2, 0.5],
            vel_kd: [0.02, 0.02, 0.05],
            max_tilt_deg: 30.0,
            att_kp: [6.0, 6.0, 3.0],
            rate_kp: [0.18, 0.18, 0.12],
            rate_ki: [0.02, 0.02, 0.01],
            rate_kd: [0.002, 0.002, 0.001],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct MissionConfig {
    pub start_xy: [f64; 2],
    pub takeoff_alt_agl: f64,
    /// Waypoints in [x, y, alt_agl]
    pub waypoints: Vec<[f64; 3]>,
    pub waypoint_radius_m: f64,
    pub hover_time_s: f64,
    pub landing_speed_mps: f64,
    pub yaw_deg: f64,
}

impl Default for MissionConfig {
    fn default() -> Self {
        Self {
            start_xy: [0.0, 0.0],
            takeoff_alt_agl: 20.0,
            waypoints: vec![[400.0, 300.0, 20.0]],
            waypoint_radius_m: 3.0,
            hover_time_s: 2.0,
            landing_speed_mps: 1.2,
            yaw_deg: 0.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct SimSettings {
    pub dt: f64,
    pub max_duration_s: f64,
    /// "semi_implicit_euler" | "rk4"
    pub integrator: String,
    pub telemetry_hz: f64,
    pub seed: u64,
}

impl Default for SimSettings {
    fn default() -> Self {
        Self {
            dt: 0.002,
            max_duration_s: 180.0,
            integrator: "semi_implicit_euler".to_string(),
            telemetry_hz: 50.0,
            seed: 42,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct ExpressionsConfig {
    pub rho_h: String,
    pub thrust_w: String,
    pub drag_v: String,
    pub power_t_rho: String,
}

/// Valid values for every model selector string: (json path, accepted values).
/// The first value of each list is the canonical name; the rest are aliases.
pub const MODEL_SELECTORS: &[(&str, &[&str])] = &[
    ("environment.gravity.model", &["const", "constant", "altitude"]),
    ("environment.atmosphere.model", &["const", "constant", "exponential", "isa"]),
    ("environment.wind.model", &["const", "constant", "shear", "dryden"]),
    ("drone.motor.model", &["lag", "electrical"]),
    ("drone.battery.model", &["wh", "r_int", "sag"]),
    ("sim.integrator", &["semi_implicit_euler", "rk4"]),
];

impl SimConfig {
    fn selector_value(&self, path: &str) -> &str {
        match path {
            "environment.gravity.model" => &self.environment.gravity.model,
            "environment.atmosphere.model" => &self.environment.atmosphere.model,
            "environment.wind.model" => &self.environment.wind.model,
            "drone.motor.model" => &self.drone.motor.model,
            "drone.battery.model" => &self.drone.battery.model,
            "sim.integrator" => &self.sim.integrator,
            _ => "",
        }
    }

    /// Rejects unknown model selector strings (instead of silently using a default model).
    pub fn validate(&self) -> Result<(), String> {
        for (path, options) in MODEL_SELECTORS {
            let v = self.selector_value(path);
            if !options.contains(&v) {
                return Err(format!(
                    "{path} = \"{v}\" is not a known model; valid options: {}",
                    options.join(", ")
                ));
            }
        }
        Ok(())
    }
}
