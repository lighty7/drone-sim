# Drone Delivery Simulator

An editable, deterministic quadcopter delivery simulator. Fly a ~2 kg drone across a 1 km x 1 km terrain, change
any physical constant or swap a whole model, then download the telemetry and compare runs offline.

One Rust core powers both a **browser app** (compiled to WebAssembly, no server) and a **native CLI** for batch runs.

**Live demo:** see the link in the repository description.

## Highlights

- **Everything is editable.** Gravity, air density, wind, drag, rotor constants, motor lag, battery, PID gains,
  mission waypoints. The UI builds its parameter panel straight from the engine's default config, with per-value reset.
- **Swap the physics.** Pick a model per subsystem (constant / exponential / ISA atmosphere, shear and Dryden wind,
  first-order or electrical motors, Wh counter or internal-resistance battery, Euler or RK4 integration).
- **Type your own formulas.** Four expression slots (`rho_h`, `thrust_w`, `drag_v`, `power_t_rho`) override a model
  with a safe math expression. No `eval`.
- **Deterministic.** Same config + seed gives the same flight on the same target, so comparisons are fair.
- **Offline analysis workflow.** Export config JSON, run, download `telemetry.csv`, load two runs and overlay them.
- **No backend, no accounts, no storage.** Static site plus a CLI.

## Quick start

No Rust needed (the prebuilt WASM engine is committed). Works on Windows, macOS and Linux.

```bash
git clone https://github.com/lighty7/drone-sim.git
cd drone-sim/web
npm install
npm run dev          # open the printed http://localhost URL
```

Press **Run**. The default mission takes off to 20 m, flies ~500 m to the drop-off, and lands.

## Using the app

| Area | What it does |
|---|---|
| Left panel | Parameter tree generated from `default_config()`: filter, per-value reset, Reset All, expression editors |
| 3D view | Terrain, flight path, pickup and drop-off markers, follow camera |
| Timeline | Play/pause, scrub, 0.25x-4x speed |
| Plots | Battery %, power, thrust, speed, altitude, synced to the timeline |
| Top bar | Import / Export config, Run, Download CSV, load run B, pin A to B for comparison with a metrics table |

Imported configs may omit keys (filled from defaults); unknown keys are rejected. A badge shows whether the real
`wasm` engine or the fallback `mock` engine is running.

## Repository layout

```
engine/                 Rust workspace
  crates/sim-core       physics, environment, controller, mission runner, config schema, telemetry
  crates/sim-cli        `sim` binary: default-config / run
  crates/sim-wasm       wasm-bindgen wrapper -> crates/sim-wasm/pkg (committed, prebuilt)
web/                    Vite + React + TypeScript + three.js UI (engine runs in a Web Worker)
CONTRACT.md             engine <-> web interface (WASM exports, CSV header)
PLAN.md                 design notes and the formula catalog
vercel.json             static hosting config
```

## Build from source

Prerequisites: Rust stable, `rustup target add wasm32-unknown-unknown`, `wasm-pack`, Node.js 18+.

```bash
cd engine
cargo test                                              # physics + determinism tests
wasm-pack build crates/sim-wasm --target web --release  # rebuild the committed pkg

cd ../web
npm install
npm run build       # static bundle in web/dist
npm run preview     # serve it locally
```

Rebuild the WASM package after every engine change, then rebuild the web app. `web/dist` must be served over HTTP
(a `file://` page cannot load the worker or `.wasm`).

## CLI

```bash
cd engine
cargo run --release -p sim-cli -- default-config > config.json
cargo run --release -p sim-cli -- run config.json --out run/
# -> run/telemetry.csv, run/manifest.json (engine version, seed, dt, summary, full config)
```

The CLI is the fast path for parameter sweeps and optimization: generate many configs, run them, compare the CSVs.

## Physics models

All units SI. Z is up, origin at the world centre, world spans `[-size_m/2, size_m/2]` in x and y.

| Subsystem | Model |
|---|---|
| Gravity | constant `g0`, or altitude-varying `g0 (Re/(Re+h))^2` |
| Atmosphere | constant `rho0`, exponential `rho0 e^(-h/H)`, or ISA lapse-rate troposphere |
| Wind | constant, power-law shear, or seeded Dryden-style gusts |
| Drag | `-1/2 rho CdA |v_rel| v_rel` relative to the air, per body axis |
| Rotors | thrust `kT w^2`, torque `kQ w^2`, scaled by `rho / rho_ref`; optional ground effect |
| Motors | first-order lag, or electrical (Kv, R, I0, rotor inertia) |
| Power | actuator disk `T^1.5 / sqrt(2 rho A)`, divided by figure of merit and drive efficiency, plus avionics |
| Battery | Wh counter, or internal resistance with OCV curve, I^2R loss and voltage cutoff |
| Rigid body | quaternion attitude, `I w' = tau - w x Iw` |
| Control | cascaded PID: position, attitude, rate |
| Integrators | semi-implicit Euler (default dt 2 ms) or RK4 |
| Terrain | seeded noise heightmap with ground collision |

### Model selectors

| Field | Options |
|---|---|
| `environment.gravity.model` | `const`, `altitude` |
| `environment.atmosphere.model` | `const`, `exponential`, `isa` |
| `environment.wind.model` | `const`, `shear`, `dryden` |
| `drone.motor.model` | `lag`, `electrical` |
| `drone.battery.model` | `wh`, `r_int` |
| `sim.integrator` | `semi_implicit_euler`, `rk4` |

Unknown values are rejected with an error listing the valid options.

### Expression slots

`expressions.*` override a model when non-empty. Invalid expressions are rejected before the run; if one yields a
non-finite value mid-run, the selected model is used for that step.

| Slot | Variables | Returns |
|---|---|---|
| `rho_h` | `h` altitude (m) | air density (kg/m^3) |
| `thrust_w` | `w` rotor speed (rad/s) | thrust of one rotor (N) |
| `drag_v` | `v` airspeed (m/s) | drag force magnitude (N) |
| `power_t_rho` | `T` total thrust (N), `rho` | rotor electrical power (W) |

Functions: `exp, sqrt, abs, sin, cos, ln, pow(a, b)`, operator `^`. Integer division truncates (`3/2` is `1`); write
`3.0/2` or `1.5`.

## Config

One JSON document with sections `world`, `environment`, `drone`, `controller`, `mission`, `sim`, `expressions`.
Mission altitudes (`takeoff_alt_agl`, waypoint `[x, y, alt_agl]`) are above terrain. When the battery reaches
`drone.battery.soc_reserve` the drone lands in place and the run is reported as not delivered. `sim.seed` and
`environment.wind.gust_seed` seed the gust generator.

## Telemetry CSV

One row per sample (`sim.telemetry_hz`, default 50 Hz) plus the final state:

```
t,x,y,z,vx,vy,vz,qw,qx,qy,qz,w1,w2,w3,w4,thrust_n,power_w,battery_wh,battery_pct,wind_x,wind_y,wind_z,rho
```

`t` s; position m and velocity m/s in the world frame; attitude quaternion body to world; `w1..w4` rotor speeds rad/s
(FR, RL, FL, RR); total thrust N; electrical power W; battery Wh and %; wind m/s; air density kg/m^3.

## Determinism

Runs are bit-for-bit reproducible for the same config on the same target (fixed dt, seeded RNG). Native and WASM
builds can differ in the last bits of floating-point results because of different math libraries.

## Known limitations

- Payload drop is not implemented yet.
- Model selectors in the panel are free-text fields, not dropdowns.
- The 3D view needs WebGL.

## License

MIT, see [LICENSE](LICENSE).
