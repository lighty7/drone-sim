use std::fs;
use std::path::PathBuf;
use std::process;

use serde::Serialize;
use sim_core::{run_simulation, SimConfig, SimSummary};

#[derive(Serialize)]
struct Manifest<'a> {
    engine_version: &'a str,
    seed: u64,
    dt: f64,
    summary: &'a SimSummary,
    config: &'a SimConfig,
}

fn main() {
    if let Err(err) = try_main() {
        eprintln!("error: {err}");
        process::exit(1);
    }
}

fn try_main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("default-config") => {
            let json = serde_json::to_string_pretty(&SimConfig::default())
                .map_err(|e| format!("failed to serialize default config: {e}"))?;
            println!("{json}");
            Ok(())
        }
        Some("run") => cmd_run(&args[1..]),
        Some("projectile") => {
            let (cfg_path, proj_path) = match (args.get(1), args.get(2)) {
                (Some(a), Some(b)) => (a, b),
                _ => return Err("usage: sim projectile <config.json> <projectile.json>".to_string()),
            };
            let cfg = fs::read_to_string(cfg_path).map_err(|e| format!("failed to read {cfg_path}: {e}"))?;
            let proj = fs::read_to_string(proj_path).map_err(|e| format!("failed to read {proj_path}: {e}"))?;
            println!("{}", sim_core::projectile::run_projectile_json(&cfg, &proj));
            Ok(())
        }
        _ => Err(
            "usage:\n  sim default-config\n  sim run <config.json> --out <dir>\n  sim projectile <config.json> <projectile.json>".to_string(),
        ),
    }
}

fn cmd_run(args: &[String]) -> Result<(), String> {
    let mut config_path: Option<PathBuf> = None;
    let mut out_dir: Option<PathBuf> = None;

    let mut i = 0;
    while i < args.len() {
        let arg = &args[i];
        if arg == "--out" {
            i += 1;
            let val = args
                .get(i)
                .ok_or_else(|| "missing value after --out".to_string())?;
            out_dir = Some(PathBuf::from(val));
        } else if let Some(val) = arg.strip_prefix("--out=") {
            out_dir = Some(PathBuf::from(val));
        } else if arg.starts_with('-') {
            return Err(format!("unknown flag: {arg}"));
        } else if config_path.is_none() {
            config_path = Some(PathBuf::from(arg));
        } else {
            return Err(format!("unexpected argument: {arg}"));
        }
        i += 1;
    }

    let config_path = config_path.ok_or_else(|| "missing <config.json> path".to_string())?;
    let out_dir = out_dir.unwrap_or_else(|| PathBuf::from("."));

    let raw = fs::read_to_string(&config_path)
        .map_err(|e| format!("failed to read {}: {e}", config_path.display()))?;
    let cfg: SimConfig = serde_json::from_str(&raw)
        .map_err(|e| format!("failed to parse {}: {e}", config_path.display()))?;

    let result = run_simulation(&cfg)?;

    fs::create_dir_all(&out_dir)
        .map_err(|e| format!("failed to create {}: {e}", out_dir.display()))?;

    let csv_path = out_dir.join("telemetry.csv");
    fs::write(&csv_path, &result.csv)
        .map_err(|e| format!("failed to write {}: {e}", csv_path.display()))?;

    let manifest = Manifest {
        engine_version: env!("CARGO_PKG_VERSION"),
        seed: cfg.sim.seed,
        dt: cfg.sim.dt,
        summary: &result.summary,
        config: &cfg,
    };
    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("failed to serialize manifest: {e}"))?;
    let manifest_path = out_dir.join("manifest.json");
    fs::write(&manifest_path, manifest_json)
        .map_err(|e| format!("failed to write {}: {e}", manifest_path.display()))?;

    let summary_json = serde_json::to_string_pretty(&result.summary)
        .map_err(|e| format!("failed to serialize summary: {e}"))?;
    println!("{summary_json}");
    Ok(())
}
