use std::fmt::Write as _;

use glam::DVec3;
use serde::{Deserialize, Serialize};

use crate::config::SimConfig;
use crate::controller::CascadedController;
use crate::env::{density_at, gravity_at, WindState};
use crate::expr::CompiledExpressions;
use crate::obstacles::ObstacleSet;
use crate::planner::build_plan;
use crate::physics::{evaluate_outputs, step_physics, SimState, StepOutputs};
use crate::terrain::Terrain;

pub const CSV_HEADER: &str = "t,x,y,z,vx,vy,vz,qw,qx,qy,qz,w1,w2,w3,w4,thrust_n,power_w,battery_wh,battery_pct,wind_x,wind_y,wind_z,rho";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimSummary {
    pub duration_s: f64,
    pub distance_m: f64,
    pub energy_wh: f64,
    pub battery_end_pct: f64,
    pub max_speed_mps: f64,
    pub delivered: bool,
    #[serde(default)]
    pub crashed: bool,
    #[serde(default)]
    pub obstacle_hits: u32,
}

#[derive(Debug, Clone)]
pub struct SimResult {
    pub summary: SimSummary,
    pub csv: String,
    pub final_pos: [f64; 3],
}

const DRONE_RADIUS_M: f64 = 0.3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MissionPhase {
    Takeoff,
    Cruise(usize),
    HoverBeforeLand,
    Land,
    /// Battery reached `soc_reserve`: descend in place, mission not delivered.
    FailsafeLand,
    Done,
}

/// Runs a full mission simulation from `cfg`, returning telemetry CSV and summary metrics.
pub fn run_simulation(cfg: &SimConfig) -> Result<SimResult, String> {
    if cfg.sim.dt <= 0.0 || !cfg.sim.dt.is_finite() {
        return Err("sim.dt must be positive and finite".to_string());
    }
    if cfg.sim.max_duration_s <= 0.0 || !cfg.sim.max_duration_s.is_finite() {
        return Err("sim.max_duration_s must be positive and finite".to_string());
    }
    if cfg.drone.mass <= 0.0 {
        return Err("drone.mass must be positive".to_string());
    }

    cfg.validate()?;
    let mut exprs = CompiledExpressions::compile(&cfg.expressions)?;
    let terrain = Terrain::from_config(&cfg.world);
    let obstacles = ObstacleSet::new(&cfg.world, &terrain);
    let mut wind_state = WindState::new(&cfg.environment.wind, cfg.sim.seed);
    let mut controller = CascadedController::new();

    let start_x = cfg.mission.start_xy[0];
    let start_y = cfg.mission.start_xy[1];
    let start_ground_z = terrain.height_at(start_x, start_y);
    let mut state = SimState::at_ground(start_x, start_y, start_ground_z, cfg.drone.rotor.omega_min);

    let takeoff_z = start_ground_z + cfg.mission.takeoff_alt_agl.max(1.0);
    let plan = build_plan(cfg, &terrain, &obstacles, takeoff_z)?;
    let mut crashed = false;
    let mut obstacle_hits = 0u32;

    let dt = cfg.sim.dt;
    let max_steps = (cfg.sim.max_duration_s / dt).ceil() as usize;
    let sample_interval = 1.0 / cfg.sim.telemetry_hz.max(0.1);
    let mut next_sample_t = 0.0;

    let mut csv = String::with_capacity(64 * 1024);
    csv.push_str(CSV_HEADER);
    csv.push('\n');

    let mut phase = MissionPhase::Takeoff;
    let mut hover_elapsed = 0.0;
    let mut distance_m = 0.0;
    let mut max_speed_mps = 0.0_f64;
    let mut prev_pos = state.pos;
    let yaw_target_rad = cfg.mission.yaw_deg.to_radians();
    let mut failsafe_xy = [start_x, start_y];
    let reserve_pct = cfg.drone.battery.soc_reserve.clamp(0.0, 1.0) * 100.0;
    let v_pack_cutoff = cfg.drone.battery.v_cell_cutoff * cfg.drone.battery.cells_series.max(1) as f64;

    // Sample initial wind and record t = 0
    let init_wind = wind_state.sample(&cfg.environment.wind, state.pos.z, start_ground_z, 0.0, 0.0);
    let mut last_outputs = evaluate_outputs(&state, init_wind, start_ground_z, cfg, &mut exprs);
    append_csv_row(&mut csv, &state, &last_outputs);
    next_sample_t += sample_interval;
    let mut last_logged_t = state.t;

    let final_xy = cfg
        .mission
        .waypoints
        .last()
        .map(|wp| [wp[0], wp[1]])
        .unwrap_or(cfg.mission.start_xy);

    for _step in 0..max_steps {
        let terrain_z = terrain.height_at(state.pos.x, state.pos.y);
        let g = gravity_at(&cfg.environment.gravity, state.pos.z);
        let rho = density_at(
            &cfg.environment.atmosphere,
            &cfg.environment.gravity,
            state.pos.z,
            &mut exprs,
        );

        let (pos_target, vel_ff) = match phase {
            MissionPhase::Takeoff => {
                let target_z = start_ground_z + cfg.mission.takeoff_alt_agl.max(1.0);
                let target = DVec3::new(start_x, start_y, target_z);
                if (state.pos.z - target_z).abs() < 0.6 && state.vel.z.abs() < 0.6 {
                    if plan.is_empty() {
                        hover_elapsed = 0.0;
                        phase = MissionPhase::HoverBeforeLand;
                    } else {
                        phase = MissionPhase::Cruise(0);
                    }
                }
                (target, DVec3::ZERO)
            }
            MissionPhase::Cruise(idx) => {
                let wp = plan[idx];
                let cruise_z = wp.z.max(terrain_z + 5.0);
                let target = DVec3::new(wp.x, wp.y, cruise_z);
                let horiz_dist = ((state.pos.x - wp.x).powi(2) + (state.pos.y - wp.y).powi(2)).sqrt();
                if horiz_dist <= cfg.mission.waypoint_radius_m.max(0.5)
                    && (state.pos.z - wp.z).abs() <= 2.0
                {
                    if idx + 1 < plan.len() {
                        phase = MissionPhase::Cruise(idx + 1);
                    } else {
                        hover_elapsed = 0.0;
                        phase = MissionPhase::HoverBeforeLand;
                    }
                }
                (target, DVec3::ZERO)
            }
            MissionPhase::HoverBeforeLand => {
                let alt_agl = cfg
                    .mission
                    .waypoints
                    .last()
                    .map(|wp| wp[2])
                    .unwrap_or(cfg.mission.takeoff_alt_agl);
                let target_ground_z = terrain.height_at(final_xy[0], final_xy[1]);
                let target = DVec3::new(final_xy[0], final_xy[1], target_ground_z + alt_agl);
                hover_elapsed += dt;
                if hover_elapsed >= cfg.mission.hover_time_s.max(0.0) {
                    phase = MissionPhase::Land;
                }
                (target, DVec3::ZERO)
            }
            MissionPhase::Land => {
                let target_ground_z = terrain.height_at(final_xy[0], final_xy[1]);
                let z_agl = state.pos.z - target_ground_z;
                if z_agl <= 0.12 && state.vel.length() < 0.6 {
                    phase = MissionPhase::Done;
                    break;
                }
                let target = DVec3::new(final_xy[0], final_xy[1], target_ground_z);
                let v_desc = -cfg.mission.landing_speed_mps.abs().max(0.3);
                (target, DVec3::new(0.0, 0.0, v_desc))
            }
            MissionPhase::FailsafeLand => {
                if state.pos.z - terrain_z <= 0.12 && state.vel.length() < 0.6 {
                    break;
                }
                let target = DVec3::new(failsafe_xy[0], failsafe_xy[1], terrain_z);
                let v_desc = -cfg.mission.landing_speed_mps.abs().max(0.3);
                (target, DVec3::new(0.0, 0.0, v_desc))
            }
            MissionPhase::Done => break,
        };

        let motor_cmd = controller.compute(
            &state,
            pos_target,
            vel_ff,
            yaw_target_rad,
            g,
            rho,
            cfg,
            dt,
        );

        let airspeed = (state.vel - last_outputs.wind).length();
        let wind = wind_state.sample(&cfg.environment.wind, state.pos.z, terrain_z, airspeed, dt);
        last_outputs = step_physics(&mut state, motor_cmd, wind, &terrain, cfg, &mut exprs, dt);

        if !obstacles.is_empty() {
            let n = obstacles.hits(state.pos.x, state.pos.y, state.pos.z, DRONE_RADIUS_M);
            if n > 0 {
                crashed = true;
                obstacle_hits = n as u32;
                append_csv_row(&mut csv, &state, &last_outputs);
                last_logged_t = state.t;
                break;
            }
        }

        distance_m += (state.pos - prev_pos).length();
        prev_pos = state.pos;
        max_speed_mps = max_speed_mps.max(state.vel.length());

        if state.t + 1e-9 >= next_sample_t {
            append_csv_row(&mut csv, &state, &last_outputs);
            last_logged_t = state.t;
            while next_sample_t <= state.t + 1e-9 {
                next_sample_t += sample_interval;
            }
        }

        if last_outputs.battery_pct <= 0.0 {
            break;
        }
        // Terminal voltage below cutoff (r_int model): pack is exhausted.
        if last_outputs.battery_voltage < v_pack_cutoff
            && matches!(cfg.drone.battery.model.as_str(), "r_int" | "sag")
        {
            break;
        }
        if last_outputs.battery_pct <= reserve_pct
            && !matches!(phase, MissionPhase::Land | MissionPhase::FailsafeLand | MissionPhase::Done)
        {
            failsafe_xy = [state.pos.x, state.pos.y];
            phase = MissionPhase::FailsafeLand;
        }
    }

    if (state.t - last_logged_t).abs() > 1e-9 {
        append_csv_row(&mut csv, &state, &last_outputs);
    }

    let summary = SimSummary {
        duration_s: state.t,
        distance_m,
        energy_wh: state.energy_used_wh,
        battery_end_pct: last_outputs.battery_pct,
        max_speed_mps,
        delivered: phase == MissionPhase::Done && !crashed,
        crashed,
        obstacle_hits,
    };

    Ok(SimResult {
        summary,
        csv,
        final_pos: [state.pos.x, state.pos.y, state.pos.z],
    })
}

fn append_csv_row(buf: &mut String, s: &SimState, o: &StepOutputs) {
    let _ = writeln!(
        buf,
        "{:.4},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6},{:.6}",
        s.t,
        s.pos.x,
        s.pos.y,
        s.pos.z,
        s.vel.x,
        s.vel.y,
        s.vel.z,
        s.quat.w,
        s.quat.x,
        s.quat.y,
        s.quat.z,
        s.motor_omega[0],
        s.motor_omega[1],
        s.motor_omega[2],
        s.motor_omega[3],
        o.thrust_n,
        o.power_w,
        o.battery_wh,
        o.battery_pct,
        o.wind.x,
        o.wind.y,
        o.wind.z,
        o.rho,
    );
}
