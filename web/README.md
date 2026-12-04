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

`src/engine.ts` communicates with a Web Worker (`src/sim.worker.ts`) that attempts to load `../../engine/crates/sim-wasm/pkg` (built with `wasm-pack --target web`) and invoke its `init()`, `default_config()`, and `run(config_json)` exports. When the WASM package is absent, the worker falls back to the built-in mock engine in `src/mockEngine.ts`.

## Features

- Auto-generated recursive parameter panel from `default_config()` JSON with per-leaf reset and expression textareas (`expressions.*`).
- Import/Export configuration JSON validated with Ajv.
- 3D viewport (`@react-three/fiber` + `@react-three/drei`) with 1000x1000 m ground, Z-up to Y-up coordinate conversion, pickup/dropoff markers, flight paths, and Follow Cam.
- Timeline playback (`0.25x` to `4x`) synced with 5 `uPlot` charts (`battery_pct`, `power_w`, `thrust_n`, `speed`, `z`) and click-to-seek.
- Run A/B CSV comparison overlay in 3D, charts, and metrics table.
