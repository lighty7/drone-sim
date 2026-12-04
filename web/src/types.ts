export type JsonPrimitive = string | number | boolean;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export interface JsonObject {
  [key: string]: JsonValue;
}

export type EngineMode = 'initializing' | 'wasm' | 'mock';

export interface RunSummary {
  duration_s: number;
  distance_m: number;
  energy_wh: number;
  battery_end_pct: number;
  max_speed_mps: number;
  delivered: boolean;
}

export interface EngineRunResponse {
  ok: boolean;
  error: string | null;
  summary: RunSummary | null;
  csv: string;
}

export interface TelemetryRow {
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  qw: number;
  qx: number;
  qy: number;
  qz: number;
  w1: number;
  w2: number;
  w3: number;
  w4: number;
  thrust_n: number;
  power_w: number;
  battery_wh: number;
  battery_pct: number;
  wind_x: number;
  wind_y: number;
  wind_z: number;
  rho: number;
}

export interface ComputedMetrics extends RunSummary {
  max_z_m: number;
  mean_power_w: number;
  max_thrust_n: number;
  min_battery_pct: number;
  sample_count: number;
}

export interface RunDataset {
  id: string;
  label: string;
  source: 'sim' | 'csv';
  rows: TelemetryRow[];
  csv: string;
  metrics: ComputedMetrics;
}
