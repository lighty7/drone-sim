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
- **Editable world.** Sculpt the terrain (raise / lower / flatten), place trees, buildings, boxes and cylinders, or
  grow a seeded forest. The drone flies over or around obstacles, or crashes into them.
- **Projectile / trebuchet lab.** Launch a mass with a given speed, or derive the speed from a trebuchet, through the
  same gravity, air density and wind as the drone.
- **Free camera.** Orbit, fly (WASD), top-down and follow modes on all axes.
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
| 3D view | Terrain, obstacles, flight path, pickup and drop-off markers, crash marker, camera modes, terrain editor |
| Timeline | Play/pause, scrub, 0.25x-4x speed |
| Plots | Battery %, power, thrust, speed, altitude, synced to the timeline |
| Top bar | Sim View / Projectile tabs, Import / Export config, Run, Download CSV, load run B, pin A to B for comparison with a metrics table; the summary shows DELIVERED / INCOMPLETE / CRASHED and obstacle hits |

Imported configs may omit keys (filled from defaults); unknown keys are rejected. A badge shows whether the real
`wasm` engine or the fallback `mock` engine is running.

### Camera

Buttons at the top right of the 3D view:

| Mode | Controls |
|---|---|
| Orbit (default) | Left-drag rotate (full range, including from below), right-drag pan, wheel zoom |
| Fly | `W A S D` move, `Q` / `E` down / up, `Shift` faster; drag to look, or double-click for mouse lock (`Esc` releases) |
| Top-down | Jumps to a view straight down over the mission; orbit controls stay active |
| Follow drone | Camera keeps its offset to the drone during playback (the projectile in the Projectile tab); orbit around it freely |
| Reset view | Back to the default overview |

### Terrain and obstacle editing

Press **Edit Terrain** in the 3D view (Sim View tab). Every edit writes into the config (`world.terrain.features`,
`world.obstacles`, `world.forest`, `mission.start_xy`, last waypoint), so it is exported with the config, used by the
next **Run**, and the terrain mesh and obstacles redraw immediately.

| Tool | Action |
|---|---|
| Raise / Lower | Click or drag on the ground to stamp a `hill` / `pit` feature (brush radius and strength in m) |
| Flatten | Stamps a `flat` pad levelled at the **Target Z** (absolute m), blending into the terrain at the edge |
| Undo / Clear Terrain | Remove the last feature / all features |
| Tree, Building, Box, Cylinder | Click to place, with the size fields shown (radius or half extents, height above ground) |
| Select | Click an obstacle to select it, then delete it |
| Pickup / Dropoff | Drag the start point or the final waypoint |
| Forest | Seeded random trees: count, seed, height and radius ranges, center, extent; Regenerate picks a new seed |

The base terrain comes from `world.terrain_seed` (noise seed), `world.terrain_max_height_m` (amplitude),
`world.terrain_frequency` and `world.terrain_octaves` in the parameter panel. Features are applied on top:
`hill` adds `height * (1 + cos(pi d/r)) / 2`, `pit` subtracts it, `flat` levels to `height` inside `0.6 r`.

### Obstacle avoidance and crashes

`mission.avoidance` (dropdown) and `mission.clearance_m` (default 5 m) control how the drone handles obstacles
(explicit ones plus the forest; an obstacle's base is the terrain height at its center):

| Mode | Behavior |
|---|---|
| `over` (default) | For each leg, the cruise altitude is raised to `top + clearance` of every obstacle within `clearance + 1 m` of the leg. The drone climbs in place first, crosses, then descends vertically at the drop-off. |
| `around` | Climbs to cruise altitude in place, then follows a grid A* detour (5 m cells, 8-connected) around obstacles that reach within `clearance` of the cruise altitude, inflated by `clearance + 1 m + waypoint_radius/2`, smoothed by line of sight. If no horizontal route exists (e.g. the start is inside a dense forest) that leg falls back to `over`. |
| `none` | Flies straight; may crash. |

A crash is any contact between the drone (0.3 m radius) and an obstacle volume. The run stops there, the summary
reports `crashed: true` and `obstacle_hits`, and the 3D view marks the crash point. Terrain is handled by the
controller (cruise stays at least 5 m above the ground below the drone).

### Projectile / trebuchet

Open the **Projectile** tab. Set mass, launch speed, elevation, azimuth (or click the ground to aim), origin
(`z` above terrain), drag coefficient and frontal area, then **Launch**. Each shot is listed with range, flight
time, max Z, impact speed and what it hit (`ground`, `obstacle` or `timeout`); replay it on the timeline, download
its CSV, or export all shots as JSON.

Dynamics (RK4, `dt` default 5 ms), with the world's environment when `use_environment` is on:

```
a = g(z) * (-z_hat) - (0.5 * rho(z) * Cd * A / m) * |v - w| * (v - w)
```

`g(z)` and `rho(z)` come from the selected gravity and atmosphere models at the projectile's altitude (so a launch
from a hill sees thinner air in the exponential / ISA models), and `w` is the wind at its position, so drag acts
against the velocity **relative to the air**: a tailwind lengthens the range, a headwind shortens it, a crosswind
pushes the landing point downwind. With `use_environment` off, `g0`, `rho0` and no wind are used. The shot stops at
the terrain or an obstacle (the impact point is refined by bisection).

**Trebuchet mode** (`trebuchet.enabled`) derives the release speed from energy: the counterweight `M` falls `h`;
a fraction `eta` of its potential energy goes into the counterweight and projectile, whose speeds are tied by the
arm ratio `r` (long arm / short arm, `v = r * v_cw`):

```
eta * M * g * h = 1/2 * M * (v / r)^2 + 1/2 * m * v^2   =>   v = sqrt(2 * eta * M * g * h / (m + M / r^2))
```

The derived speed is shown as the launch speed. Defaults: `M` 500 kg, `h` 3 m, `eta` 0.5, `r` 5 give 24.3 m/s for
a 5 kg projectile.

## Repository layout

```
engine/                 Rust workspace
  crates/sim-core       physics, environment, controller, mission runner, config schema, telemetry
  crates/sim-cli        `sim` binary: default-config / run / projectile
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

Projectile flights from the CLI print the same JSON as the `run_projectile` WASM export. The projectile file may
be partial; missing fields take their defaults (`{}` is the default shot):

```bash
echo '{"mass_kg": 5, "elevation_deg": 35, "trebuchet": {"enabled": true}}' > shot.json
cargo run --release -p sim-cli -- projectile config.json shot.json
# -> {"ok":true,"hit":"ground","summary":{"range_m":..,"flight_time_s":..,"max_height_m":..,
#     "impact_speed_mps":..,"launch_speed_mps":..,"landing":[x,y,z]},"points":[[t,x,y,z],...]}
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
| Terrain | seeded noise heightmap plus editable hill / pit / flat features, with ground collision |
| Obstacles | trees and cylinders (radius), buildings and boxes (half extents), height above local terrain; seeded forest |

### Model selectors

| Field | Options |
|---|---|
| `environment.gravity.model` | `const`, `altitude` |
| `environment.atmosphere.model` | `const`, `exponential`, `isa` |
| `environment.wind.model` | `const`, `shear`, `dryden` |
| `drone.motor.model` | `lag`, `electrical` |
| `drone.battery.model` | `wh`, `r_int` |
| `sim.integrator` | `semi_implicit_euler`, `rk4` |
| `mission.avoidance` | `over`, `around`, `none` |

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

## WASM exports

| Export | Returns |
|---|---|
| `default_config()` | default config JSON |
| `run(config)` | `{ok, error, summary: {duration_s, distance_m, energy_wh, battery_end_pct, max_speed_mps, delivered, crashed, obstacle_hits}, csv}` |
| `terrain_grid(config, n)` | `{size_m, n, heights}` row-major heightmap including features (rendering) |
| `obstacles_list(config)` | array of all effective obstacles, explicit plus forest (rendering) |
| `default_projectile_config()` | default projectile JSON |
| `run_projectile(config, projectile)` | `{ok, error, summary: {range_m, flight_time_s, max_height_m, impact_speed_mps, launch_speed_mps, landing}, hit, points}` |

`max_height_m` and `landing[2]` are absolute Z. Details in [CONTRACT.md](CONTRACT.md).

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

- Payload drop from the drone is not implemented yet (the Projectile tab is a separate launcher).
- Model selectors in the panel are free-text fields, except `mission.avoidance`.
- `over` and `around` only plan around obstacles; terrain is followed by the controller, not planned around.
- Terrain edits are stamped features, not a free-form heightmap; the mesh is sampled on a 129 x 129 grid (~8 m), so
  very small features look smoother than they fly.
- The 3D view needs WebGL.

## License

MIT, see [LICENSE](LICENSE).
