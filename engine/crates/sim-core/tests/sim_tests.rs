use glam::{DQuat, DVec3};
use sim_core::expr::CompiledExpressions;
use sim_core::physics::{step_physics, SimState};
use sim_core::terrain::Terrain;
use sim_core::{run_simulation, SimConfig, CSV_HEADER};

#[test]
fn projectile_vs_analytical() {
    let mut cfg = SimConfig::default();
    cfg.world.terrain_max_height_m = 0.0;
    cfg.environment.gravity.model = "const".to_string();
    cfg.environment.atmosphere.model = "const".to_string();
    cfg.environment.wind.model = "const".to_string();
    cfg.environment.wind.wind_vec = [0.0, 0.0, 0.0];
    cfg.drone.cd_a_body = [0.0, 0.0, 0.0];
    cfg.drone.drag_lin = 0.0;
    cfg.drone.rotor.k_t = 0.0;
    cfg.drone.rotor.k_q = 0.0;
    cfg.drone.rotor.omega_min = 0.0;
    cfg.drone.ground_effect.enabled = false;
    cfg.sim.integrator = "rk4".to_string();

    let mut exprs = CompiledExpressions::compile(&cfg.expressions).unwrap();
    let terrain = Terrain::from_config(&cfg.world);

    let p0 = DVec3::new(0.0, 0.0, 100.0);
    let v0 = DVec3::new(15.0, -5.0, 20.0);
    let mut state = SimState {
        t: 0.0,
        pos: p0,
        vel: v0,
        quat: DQuat::IDENTITY,
        omega_body: DVec3::ZERO,
        motor_omega: [0.0; 4],
        energy_used_wh: 0.0,
    };

    let dt = 0.005;
    let steps = 400; // 2.0 s
    for _ in 0..steps {
        step_physics(
            &mut state,
            [0.0; 4],
            DVec3::ZERO,
            &terrain,
            &cfg,
            &mut exprs,
            dt,
        );
    }

    let t = steps as f64 * dt;
    let g = cfg.environment.gravity.g0;
    let expected_pos = DVec3::new(
        p0.x + v0.x * t,
        p0.y + v0.y * t,
        p0.z + v0.z * t - 0.5 * g * t * t,
    );
    let expected_vel = DVec3::new(v0.x, v0.y, v0.z - g * t);

    assert!(
        (state.pos - expected_pos).length() < 1e-8,
        "pos mismatch: {:?} vs {:?}",
        state.pos,
        expected_pos
    );
    assert!(
        (state.vel - expected_vel).length() < 1e-8,
        "vel mismatch: {:?} vs {:?}",
        state.vel,
        expected_vel
    );
}

#[test]
fn terminal_velocity() {
    let mut cfg = SimConfig::default();
    cfg.world.terrain_max_height_m = 0.0;
    cfg.environment.gravity.model = "const".to_string();
    cfg.environment.atmosphere.model = "const".to_string();
    cfg.environment.wind.model = "const".to_string();
    cfg.environment.wind.wind_vec = [0.0, 0.0, 0.0];
    cfg.drone.rotor.k_t = 0.0;
    cfg.drone.rotor.k_q = 0.0;
    cfg.drone.rotor.omega_min = 0.0;
    cfg.drone.ground_effect.enabled = false;
    cfg.sim.integrator = "rk4".to_string();

    let mut exprs = CompiledExpressions::compile(&cfg.expressions).unwrap();
    let terrain = Terrain::from_config(&cfg.world);

    let mut state = SimState {
        t: 0.0,
        pos: DVec3::new(0.0, 0.0, 10_000.0),
        vel: DVec3::ZERO,
        quat: DQuat::IDENTITY,
        omega_body: DVec3::ZERO,
        motor_omega: [0.0; 4],
        energy_used_wh: 0.0,
    };

    let dt = 0.005;
    for _ in 0..3000 {
        // 15.0 s
        step_physics(
            &mut state,
            [0.0; 4],
            DVec3::ZERO,
            &terrain,
            &cfg,
            &mut exprs,
            dt,
        );
    }

    let g = cfg.environment.gravity.g0;
    let rho = cfg.environment.atmosphere.rho0;
    let cd_a_z = cfg.drone.cd_a_body[2];
    let v_term_analytical = (2.0 * cfg.drone.mass * g / (rho * cd_a_z)).sqrt();

    assert!(
        (state.vel.z.abs() - v_term_analytical).abs() < 1e-2,
        "terminal velocity {} vs analytical {}",
        state.vel.z.abs(),
        v_term_analytical
    );
}

#[test]
fn hover_thrust_balance() {
    let mut cfg = SimConfig::default();
    cfg.world.terrain_max_height_m = 0.0;
    cfg.environment.gravity.model = "const".to_string();
    cfg.environment.atmosphere.model = "const".to_string();
    cfg.environment.wind.model = "const".to_string();
    cfg.environment.wind.wind_vec = [0.0, 0.0, 0.0];
    cfg.drone.ground_effect.enabled = false;

    let mut exprs = CompiledExpressions::compile(&cfg.expressions).unwrap();
    let terrain = Terrain::from_config(&cfg.world);

    let g = cfg.environment.gravity.g0;
    let w_hover = (cfg.drone.mass * g / (4.0 * cfg.drone.rotor.k_t)).sqrt();
    let mut state = SimState::at_ground(0.0, 0.0, 50.0, w_hover);

    let dt = 0.002;
    let mut last_out = None;
    for _ in 0..1000 {
        last_out = Some(step_physics(
            &mut state,
            [w_hover; 4],
            DVec3::ZERO,
            &terrain,
            &cfg,
            &mut exprs,
            dt,
        ));
    }

    let out = last_out.unwrap();
    assert!((out.thrust_n - cfg.drone.mass * g).abs() < 1e-4);
    assert!((state.pos.z - 50.0).abs() < 1e-4);
    assert!(state.vel.length() < 1e-4);
}

#[test]
fn determinism() {
    let mut cfg = SimConfig::default();
    cfg.environment.wind.model = "dryden".to_string();
    cfg.sim.max_duration_s = 30.0;

    let r1 = run_simulation(&cfg).expect("first run");
    let r2 = run_simulation(&cfg).expect("second run");

    assert_eq!(r1.csv, r2.csv);
    assert_eq!(r1.summary.energy_wh, r2.summary.energy_wh);
    assert_eq!(r1.final_pos, r2.final_pos);
}

#[test]
fn full_mission() {
    let cfg = SimConfig::default();
    let res = run_simulation(&cfg).expect("default mission run");

    assert!(res.summary.delivered, "mission should complete delivery");
    assert!(
        res.summary.distance_m > 480.0,
        "expected >=480 m distance, got {}",
        res.summary.distance_m
    );
    assert!(res.summary.energy_wh > 0.0);
    assert!(res.summary.battery_end_pct < 100.0 && res.summary.battery_end_pct > 50.0);

    let target_x = cfg.mission.waypoints[0][0];
    let target_y = cfg.mission.waypoints[0][1];
    let horiz_err =
        ((res.final_pos[0] - target_x).powi(2) + (res.final_pos[1] - target_y).powi(2)).sqrt();
    assert!(
        horiz_err <= cfg.mission.waypoint_radius_m + 0.5,
        "landing horiz error too large: {}",
        horiz_err
    );

    let mut lines = res.csv.lines();
    assert_eq!(lines.next(), Some(CSV_HEADER));
    let first_data = lines.next().expect("at least one telemetry row");
    assert_eq!(first_data.split(',').count(), 23);
}

#[test]
fn expression_overrides_and_validation() {
    let mut cfg = SimConfig::default();
    cfg.expressions.rho_h = "1.225 * exp(-h / 8500)".to_string();
    cfg.expressions.thrust_w = "1.42e-5 * w^2".to_string();
    cfg.expressions.drag_v = "0.5 * 1.225 * 0.04 * v^2".to_string();
    cfg.expressions.power_t_rho = "T^1.5 / sqrt(2 * rho * 0.2028) / 0.65 / 0.80".to_string();
    cfg.sim.max_duration_s = 2.0;

    let ok_res = run_simulation(&cfg);
    assert!(ok_res.is_ok(), "valid expressions failed: {:?}", ok_res.err());

    cfg.expressions.rho_h = "1.225 * unknown_var".to_string();
    let err_res = run_simulation(&cfg);
    assert!(err_res.is_err(), "invalid expression should be rejected");
}

#[test]
fn rho0_changes_hover_rotor_speed() {
    // Thrust scales with rho/rotor.rho_ref, so lowering rho0 must raise hover omega.
    let mut cfg = SimConfig::default();
    cfg.sim.max_duration_s = 20.0;
    let base = run_simulation(&cfg).expect("base");
    cfg.environment.atmosphere.rho0 = 0.9;
    let thin = run_simulation(&cfg).expect("thin air");
    let last_w1 = |csv: &str| -> f64 {
        csv.lines().last().unwrap().split(',').nth(11).unwrap().parse().unwrap()
    };
    assert!(
        last_w1(&thin.csv) > last_w1(&base.csv) * 1.1,
        "hover omega should rise in thinner air"
    );
}

#[test]
fn unknown_model_selector_rejected() {
    let mut cfg = SimConfig::default();
    cfg.environment.atmosphere.model = "isa".to_string();
    cfg.sim.max_duration_s = 1.0;
    assert!(run_simulation(&cfg).is_ok());
    cfg.environment.atmosphere.model = "bogus".to_string();
    let err = run_simulation(&cfg).unwrap_err();
    assert!(err.contains("environment.atmosphere.model") && err.contains("exponential"));
}

#[test]
fn expression_runtime_failure_falls_back_to_model() {
    // sqrt of a negative value is NaN at runtime -> must fall back to k_t*w^2, not zero thrust.
    let mut cfg = SimConfig::default();
    cfg.expressions.thrust_w = "if(w > 450, sqrt(-1.0), 1.42e-5 * w^2)".to_string();
    let res = run_simulation(&cfg).expect("run");
    assert!(res.summary.delivered, "fallback thrust should still fly the mission");
}

#[test]
fn expression_slots_do_not_share_variables() {
    let mut cfg = SimConfig::default();
    cfg.expressions.drag_v = "h * v".to_string();
    assert!(run_simulation(&cfg).is_err(), "drag_v must not see rho_h's variable h");
}
