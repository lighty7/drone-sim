use serde::Serialize;
use sim_core::{run_simulation, SimConfig, SimSummary};
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
struct RunResponse {
    ok: bool,
    error: Option<String>,
    summary: Option<SimSummary>,
    csv: String,
}

/// Returns the default simulation configuration as pretty JSON.
#[wasm_bindgen]
pub fn default_config() -> String {
    serde_json::to_string_pretty(&SimConfig::default()).unwrap_or_else(|_| "{}".to_string())
}

/// Runs the simulation from `config_json` and returns JSON `{ ok, error, summary, csv }`.
#[wasm_bindgen]
pub fn run(config_json: &str) -> String {
    let resp = match serde_json::from_str::<SimConfig>(config_json) {
        Ok(cfg) => match run_simulation(&cfg) {
            Ok(res) => RunResponse {
                ok: true,
                error: None,
                summary: Some(res.summary),
                csv: res.csv,
            },
            Err(err) => RunResponse {
                ok: false,
                error: Some(err),
                summary: None,
                csv: String::new(),
            },
        },
        Err(err) => RunResponse {
            ok: false,
            error: Some(format!("Invalid config JSON: {err}")),
            summary: None,
            csv: String::new(),
        },
    };

    serde_json::to_string(&resp).unwrap_or_else(|e| {
        format!(
            r#"{{"ok":false,"error":"Serialization failed: {}","summary":null,"csv":""}}"#,
            e
        )
    })
}

#[derive(Serialize)]
struct TerrainGrid {
    size_m: f64,
    n: usize,
    /// Row-major heights (Z, meters): index = iy * n + ix, x = -size/2 + ix*size/(n-1), same for y.
    heights: Vec<f64>,
}

/// Samples the terrain heightmap on an n x n grid centered on the origin (for rendering).
/// Returns JSON `{ size_m, n, heights }`, or `{"error": ...}` on invalid config.
#[wasm_bindgen]
pub fn terrain_grid(config_json: &str, n: usize) -> String {
    let cfg = match serde_json::from_str::<SimConfig>(config_json) {
        Ok(c) => c,
        Err(e) => return serde_json::json!({ "error": e.to_string() }).to_string(),
    };
    let n = n.clamp(2, 512);
    let terrain = sim_core::terrain::Terrain::from_config(&cfg.world);
    let size = cfg.world.size_m;
    let step = size / (n - 1) as f64;
    let mut heights = Vec::with_capacity(n * n);
    for iy in 0..n {
        for ix in 0..n {
            let x = -0.5 * size + ix as f64 * step;
            let y = -0.5 * size + iy as f64 * step;
            heights.push(terrain.height_at(x, y));
        }
    }
    serde_json::to_string(&TerrainGrid { size_m: size, n, heights }).unwrap_or_default()
}

/// All effective obstacles (explicit + forest) as a JSON array, for rendering.
#[wasm_bindgen]
pub fn obstacles_list(config_json: &str) -> String {
    match serde_json::from_str::<SimConfig>(config_json) {
        Ok(c) => serde_json::to_string(&sim_core::obstacles::effective_obstacles(&c.world)).unwrap_or_else(|_| "[]".to_string()),
        Err(e) => serde_json::json!({ "error": e.to_string() }).to_string(),
    }
}

/// Default projectile configuration as pretty JSON.
#[wasm_bindgen]
pub fn default_projectile_config() -> String {
    serde_json::to_string_pretty(&sim_core::projectile::ProjectileConfig::default()).unwrap_or_else(|_| "{}".to_string())
}

/// Runs a projectile flight; returns JSON `{ok,error,summary,hit,points}`.
#[wasm_bindgen]
pub fn run_projectile(config_json: &str, projectile_json: &str) -> String {
    sim_core::projectile::run_projectile_json(config_json, projectile_json)
}
