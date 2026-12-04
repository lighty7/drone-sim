# Flight Dynamics Simulator Web UI

Static browser UI (Vite + React + TypeScript) for the drone flight dynamics simulator.

## Setup & Run

```bash
npm install
npm run dev
```

Build production bundle:

```bash
npm run build
```

## Engine Integration

`src/engine.ts` communicates with a Web Worker (`src/sim.worker.ts`) that attempts to load `../../engine/crates/sim-wasm/pkg` (built with `wasm-pack --target web`) and invoke `init()`, `default_config()`, `run(config_json)`, plus feature-detected v2 exports (`terrain_grid`, `obstacles_list`, `default_projectile_config`, `run_projectile`). When the WASM package or an export is absent, the worker falls back to the built-in mock engine in `src/mockEngine.ts`.

## Features

- Auto-generated recursive parameter panel from `default_config()` JSON with per-leaf reset, `mission.avoidance` selector (`over`/`around`/`none`), `mission.clearance_m`, and expression textareas (`expressions.*`).
- Import/Export configuration JSON validated with Ajv, preserving terrain, obstacle, forest, and mission edits.
- 3D viewport (`@react-three/fiber` + `@react-three/drei`) with terrain heightmap mesh, rendered obstacles (trees, buildings, boxes, cylinders), crash marker, free camera modes (`Orbit`, `Fly` WASD+QE + pointer lock/drag, `Top-down`, `Follow drone`, `Reset view`), and an Edit mode toolbar (Raise/Lower/Flatten brushes, obstacle placement & deletion, pickup/dropoff placement, and Forest generator).
- Timeline playback (`0.25x` to `4x`) synced with 5 `uPlot` charts, summary crash/hit status, and Run A/B CSV comparison overlay.
- Projectile tab with `default_projectile_config()` form (ballistics and trebuchet toggle), click-on-ground aiming, animated 3D trajectories, and past shots table with per-shot CSV (`t,x,y,z`) and JSON export.
