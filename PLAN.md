# Drone Delivery Simulator — Plan (v2)

## Context
Greenfield in `/home/lighty/Desktop/simulator`. A deterministic quadcopter delivery simulator on a 1 km x 1 km world. **No users, no storage, no server.** Workflow: edit config -> simulate in browser -> download telemetry -> compare/optimize offline. Export/import of config (and the built app) is the only persistence.

Decisions made: editable constants + model selectors + expression overrides for 4 slots; one Rust core (WASM + native CLI); build local first, publish later (confirm owner/names/license before any `gh repo create --public`). "agy/Antigravity" models are not available here; using haiku/sonnet subagents and the advisor.

## Architecture
```
simulator/
  engine/                Rust workspace (repo 1)
    crates/sim-core      math, atmosphere, wind, terrain, rigid body, motors, battery,
                         controllers, planner, integrators, config schema (serde), telemetry
    crates/sim-wasm      wasm-bindgen wrapper (load config JSON, step/run, get telemetry)
    crates/sim-cli       `sim run config.json --out run/` -> telemetry.csv + manifest.json
  web/                   Vite + React + TS + three.js (react-three-fiber) (repo 2)
```
- Z-up in engine, convert at render boundary. Fixed dt (default 1/120 s), semi-implicit Euler default, RK4 selectable. Seeded RNG.
- Determinism: identical on same target; WASM vs native may differ in last bits (libm). Documented, not promised.
- Toolchain: cargo 1.99 and node 26 present; need `rustup target add wasm32-unknown-unknown` and `wasm-pack` (install on approval). `gh` logged in.

## Config (single versioned JSON, the heart of the app)
Sections: `world` (size, terrain seed/noise, obstacles, materials), `environment` (gravity g, atmosphere model + params, wind model + params), `drone` (mass, inertia, arm length, kT, kQ, motor tau, Cd, A, prop area, figure of merit, battery capacity/voltage/R_int), `controller` (PID gains), `mission` (pickups/dropoffs, payload, waypoints), `sim` (dt, duration, integrator, seed).
Every constant has a default, unit, min/max, and "reset to default" in UI.
**Model selectors:** atmosphere {constant, exponential, ISA}, wind {constant, shear, Dryden gusts}, integrator {semi-implicit Euler, RK4}, battery {Wh counter, R_int sag}, motor {kT*w^2 lag, +electrical}.
**Expression slots** (safe parser such as `evalexpr`/`fasteval`, never JS eval): `rho(h)`, `thrust(w)`, `drag(v)`, `power(T,rho)`. Invalid expressions are rejected with an error message in UI; fall back to selected model.
The formula catalog table from research (below) is the authoritative parameter list — FILLED IN WHEN RESEARCH RETURNS.

## Exports
- Config: `config.json` (import/export button).
- Run: `telemetry.csv` (per tick: t, pos, vel, quat, motor w, thrust, power, battery Wh/%, wind, density) + `manifest.json` (config, seed, engine version, dt). Download from UI or produced by CLI.
- Build: static `web/dist` (deployable anywhere / opened locally) + CLI binary.

## UI (to be refined with research)
Left: grouped parameter panel (units, tooltips, reset, formula slot editors). Center: 3D viewport (terrain, drone, path, wind arrows, pickup/dropoff markers). Bottom: playback timeline + speed + telemetry plots (uPlot). Top: Import/Export config, Run, Download CSV, run-compare overlay (load two CSVs).

## Phases
1. Scaffolding (git init x2 local, workspace, Vite app, CI files, README/LICENSE placeholder).
2. sim-core physics sandbox: units/config schema, atmosphere/wind/gravity, projectile + drag; tests vs analytical.
3. Terrain + collisions.
4. Quadcopter: motors, rigid body, battery, hover power.
5. Controllers (cascaded PID) + mission runner (takeoff, waypoint, land).
6. CLI + CSV/manifest export; determinism test.
7. WASM wrapper + web app: params panel, 3D view, playback, plots, import/export, expression slots.
8. A* energy-aware planner, delivery missions; run-compare overlay.
9. (Later) Lua scripting, multi-drone.

## Milestone v0.1
Take off, hover at 20 m, fly ~500 m in wind, land; UI shows pose, RPM/thrust, power, battery; CSV downloadable; changing g or rho0 in UI visibly changes the result.

## Verification
`cargo test` (analytical checks, determinism hash test), `cargo clippy`; CLI run produces CSV; `npm run build` + run dev server and exercise import/export/run/download in browser; CI green before any publishing.

## Research results (merged)
**Config schema = formula catalog** (defaults for ~2 kg quad, 10" props, 4S 6 Ah; all editable, SI):
- Gravity: `g0`=9.80665; model {const, altitude: g0*(Re/(Re+h))^2, `earth_radius`=6371000}
- Atmosphere {const `rho0`=1.225 | exponential `rho0`,`scale_height`=8500 | ISA `t0`=288.15,`p0`=101325,`lapse_rate`=0.0065,`gas_constant`=287.053,`dt_isa`=0}
- Wind {const `wind_vec` | shear `wind_ref_speed`=3,`wind_ref_height`=10,`shear_alpha`=0.143,`wind_dir_deg` | Dryden `sigma_u/v/w`=1/1/0.5,`len_u/v/w`=200/200/50,`gust_seed`}
- Drag: F=-0.5*rho*CdA*|v_rel|*v_rel, `cd_a_body`=[0.04,0.04,0.07], `drag_lin`=0
- Rotor: T=kT*w^2, Q=kQ*w^2 (scaled rho/rho0); `k_t`=1.42e-5,`k_q`=1.8e-7,`arm_length`=0.23,`spin_dir`,`omega_min/max`=100/900; optional advance-ratio (`prop_diameter`=0.254,`j_zero_thrust`=0.7)
- Motor {first-order lag `motor_tau`=0.03 | electrical `motor_kv_rpm_per_v`=920,`motor_r`=0.10,`motor_i0`,`rotor_inertia`,`motor_b`}
- Power: P=T^1.5/sqrt(2*rho*A)/FM/eta; `rotor_disk_area`=0.0507,`figure_of_merit`=0.65,`drive_eff`=0.80,`avionics_w`=10
- Battery {Wh counter `capacity_wh`=88.8,`soc_reserve`=0.15 | R_int sag `cells_series`=4,`r_int`=0.03,`v_cell_cutoff`=3.3 | `ocv_curve` piecewise LiPo}
- Rigid body: I*w' = tau - w x Iw, quaternion integration; `mass`=2.0,`inertia_diag`=[0.012,0.012,0.022]
- Ground effect: Cheeseman-Bennett T/Tinf=1/(1-(R/4z)^2), `ge_rotor_radius`,`ge_max_ratio`=1.5
- Projectile payload drop: `payload_mass`,`payload_cd`,`payload_area`
- Integrator {semi-implicit `dt`=0.002 (default 500 Hz) | RK4 `dt`=0.005}; (dt default changed from 1/120 to 0.002)

**UI (adopt):** Gazebo-style viewport with follow-cam + pause/step/reset + real-time-factor bar; grouped parameter panel with units + reset; timeline scrubber 0.25x-4x; uPlot telemetry synced to cursor with per-signal toggles; waypoint/pickup/dropoff editor; client-side run comparison (overlay two CSVs + config diff + metrics table); download buttons for config JSON and CSV.
**Libraries:** react-three-fiber + drei, leva (or custom panel), uPlot, zustand, PapaParse, Ajv (config validation), simulation in a Web Worker.

## Execution strategy (token-lean)
Use haiku for mechanical scaffolding/boilerplate (CI, README, Vite setup, CSV/UI wiring), sonnet for physics/controller/WASM code and tests; advisor review before declaring each phase done. Subagents get narrow, file-scoped prompts.
