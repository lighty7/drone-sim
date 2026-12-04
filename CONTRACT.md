# Engine <-> Web contract
WASM module (wasm-pack --target web, output engine/crates/sim-wasm/pkg) exports:
- `default_config(): string`  -> JSON config (nested sections: world, environment, drone, controller, mission, sim). Every leaf numeric/enum/bool is editable. Model selectors are strings (e.g. environment.atmosphere.model = "exponential"). Expression slots are strings under `expressions` {rho_h, thrust_w, drag_v, power_t_rho}; empty string = use selected model.
- `run(config_json: string): string` -> JSON `{ "ok": bool, "error": string|null, "summary": {duration_s, distance_m, energy_wh, battery_end_pct, max_speed_mps, delivered: bool}, "csv": string }`
- CSV header: t,x,y,z,vx,vy,vz,qw,qx,qy,qz,w1,w2,w3,w4,thrust_n,power_w,battery_wh,battery_pct,wind_x,wind_y,wind_z,rho
Z is up (meters). World is 1000x1000 m. Web converts Z-up to three.js Y-up for rendering.
The web UI must generate the parameter panel generically from default_config() JSON (no hardcoded fields), with reset-to-default per leaf.
- Optional extra export (used for rendering only): `terrain_grid(config_json: string, n: number): string` -> JSON `{ size_m, n, heights }` (row-major `heights[iy*n+ix]`, sampled over [-size_m/2, size_m/2]^2, Z meters). The web falls back to a flat plane when absent (mock engine).
- Unknown model selector strings are rejected by `run` with `ok:false` and an error listing valid options.

## v2 additions (terrain editing, obstacles, projectile)
Config additions (all inside default_config(), all editable):
- `world.terrain.features`: array of `{kind:"hill"|"pit"|"flat", x, y, radius, height}` applied on top of the noise heightmap (flat = level pad at height). `terrain_grid` must include them.
- `world.obstacles`: array of `{kind:"tree"|"building"|"box"|"cylinder", x, y, radius, height, half_x, half_y}` (radius for tree/cylinder, half_x/half_y for building/box; unused fields 0).
- `world.forest`: `{enabled, count, seed, min_height, max_height, radius_min, radius_max, center_x, center_y, extent}` generates extra trees deterministically; merged with `obstacles` for collision and rendering.
- `mission.avoidance`: "over" | "around" | "none"; `mission.clearance_m` (default 5). over = raise cruise altitude above obstacles along each leg; around = grid A* detour (5 m cells) at cruise altitude; none = fly straight (may crash).
- run summary adds `crashed: bool`, `obstacle_hits: number`; run ends on crash. 
New wasm exports:
- `obstacles_list(config_json): string` -> JSON array of all effective obstacles (explicit + forest) for rendering.
- `default_projectile_config(): string` -> JSON `{mass_kg, speed_mps, elevation_deg, azimuth_deg, origin:[x,y,z_agl], drag_cd, area_m2, use_environment:true, dt, max_time_s, trebuchet:{enabled:false, counterweight_kg, drop_height_m, efficiency, arm_ratio}}`. When trebuchet.enabled, release speed = sqrt(2*efficiency*counterweight_kg*g*drop_height_m*(arm_ratio... )/ (mass_kg+...)) – any documented energy model is fine, return the derived `speed_mps` in the summary.
- `run_projectile(config_json, projectile_json): string` -> `{ok,error,summary:{range_m,flight_time_s,max_height_m,impact_speed_mps,launch_speed_mps,landing:[x,y,z]},hit:"ground"|"obstacle"|"timeout",points:[[t,x,y,z],...]}`. Uses the world config's gravity, atmosphere (rho at altitude), wind relative drag, terrain height and obstacles for impact.
