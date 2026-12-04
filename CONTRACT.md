# Engine <-> Web contract
WASM module (wasm-pack --target web, output engine/crates/sim-wasm/pkg) exports:
- `default_config(): string`  -> JSON config (nested sections: world, environment, drone, controller, mission, sim). Every leaf numeric/enum/bool is editable. Model selectors are strings (e.g. environment.atmosphere.model = "exponential"). Expression slots are strings under `expressions` {rho_h, thrust_w, drag_v, power_t_rho}; empty string = use selected model.
- `run(config_json: string): string` -> JSON `{ "ok": bool, "error": string|null, "summary": {duration_s, distance_m, energy_wh, battery_end_pct, max_speed_mps, delivered: bool}, "csv": string }`
- CSV header: t,x,y,z,vx,vy,vz,qw,qx,qy,qz,w1,w2,w3,w4,thrust_n,power_w,battery_wh,battery_pct,wind_x,wind_y,wind_z,rho
Z is up (meters). World is 1000x1000 m. Web converts Z-up to three.js Y-up for rendering.
The web UI must generate the parameter panel generically from default_config() JSON (no hardcoded fields), with reset-to-default per leaf.
- Optional extra export (used for rendering only): `terrain_grid(config_json: string, n: number): string` -> JSON `{ size_m, n, heights }` (row-major `heights[iy*n+ix]`, sampled over [-size_m/2, size_m/2]^2, Z meters). The web falls back to a flat plane when absent (mock engine).
- Unknown model selector strings are rejected by `run` with `ok:false` and an error listing valid options.
