export type JsonPrimitive = string | number | boolean;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export interface JsonObject {
  [key: string]: JsonValue;
}

export type EngineMode = 'initializing' | 'wasm' | 'mock';

export type AppTab = 'sim' | 'projectile';

export type CameraMode = 'orbit' | 'fly' | 'top' | 'follow';

export type AvoidanceMode = 'over' | 'around' | 'none';

export type TerrainFeatureKind = 'hill' | 'pit' | 'flat';

export interface TerrainFeature {
  kind: TerrainFeatureKind;
  x: number;
  y: number;
  radius: number;
  height: number;
}

export type ObstacleKind = 'tree' | 'building' | 'box' | 'cylinder';

export interface ObstacleItem {
  kind: ObstacleKind;
  x: number;
  y: number;
  radius: number;
  height: number;
  half_x: number;
  half_y: number;
}

export interface ForestConfig {
  enabled: boolean;
  count: number;
  seed: number;
  min_height: number;
  max_height: number;
  radius_min: number;
  radius_max: number;
  center_x: number;
  center_y: number;
  extent: number;
}

export type EditTool =
  | 'none'
  | 'raise'
  | 'lower'
  | 'flatten'
  | 'place_tree'
  | 'place_building'
  | 'place_box'
  | 'place_cylinder'
  | 'select_obstacle'
  | 'move_pickup'
  | 'move_dropoff';

export interface RunSummary {
  duration_s: number;
  distance_m: number;
  energy_wh: number;
  battery_end_pct: number;
  max_speed_mps: number;
  delivered: boolean;
  crashed?: boolean;
  obstacle_hits?: number;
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
  crashed: boolean;
  obstacle_hits: number;
}

export interface RunDataset {
  id: string;
  label: string;
  source: 'sim' | 'csv';
  rows: TelemetryRow[];
  csv: string;
  metrics: ComputedMetrics;
}

export interface ProjectileTrebuchetConfig {
  enabled: boolean;
  counterweight_kg: number;
  drop_height_m: number;
  efficiency: number;
  arm_ratio: number;
}

export interface ProjectileConfig {
  mass_kg: number;
  speed_mps: number;
  elevation_deg: number;
  azimuth_deg: number;
  origin: [number, number, number];
  drag_cd: number;
  area_m2: number;
  use_environment: boolean;
  dt: number;
  max_time_s: number;
  trebuchet: ProjectileTrebuchetConfig;
}

export interface ProjectileSummary {
  range_m: number;
  flight_time_s: number;
  max_height_m: number;
  impact_speed_mps: number;
  launch_speed_mps: number;
  landing: [number, number, number];
}

export type ProjectileHitType = 'ground' | 'obstacle' | 'timeout';

export interface ProjectileRunResponse {
  ok: boolean;
  error: string | null;
  summary: ProjectileSummary | null;
  hit: ProjectileHitType | null;
  points: [number, number, number, number][];
}

export interface ProjectileShot {
  id: string;
  index: number;
  color: string;
  config: ProjectileConfig;
  summary: ProjectileSummary;
  hit: ProjectileHitType;
  points: [number, number, number, number][];
}
