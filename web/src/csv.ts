import Papa from 'papaparse';
import type { ComputedMetrics, RunDataset, RunSummary, TelemetryRow } from './types';

const REQUIRED_COLUMNS = [
  't',
  'x',
  'y',
  'z',
  'vx',
  'vy',
  'vz',
  'qw',
  'qx',
  'qy',
  'qz',
  'w1',
  'w2',
  'w3',
  'w4',
  'thrust_n',
  'power_w',
  'battery_wh',
  'battery_pct',
  'wind_x',
  'wind_y',
  'wind_z',
  'rho',
] as const;

function asFinite(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export function computeMetricsFromRows(
  rows: TelemetryRow[],
  summary?: RunSummary | null,
): ComputedMetrics {
  if (rows.length === 0) {
    return {
      duration_s: summary?.duration_s ?? 0,
      distance_m: summary?.distance_m ?? 0,
      energy_wh: summary?.energy_wh ?? 0,
      battery_end_pct: summary?.battery_end_pct ?? 0,
      max_speed_mps: summary?.max_speed_mps ?? 0,
      delivered: summary?.delivered ?? false,
      max_z_m: 0,
      mean_power_w: 0,
      max_thrust_n: 0,
      min_battery_pct: 0,
      sample_count: 0,
      crashed: summary?.crashed ?? false,
      obstacle_hits: summary?.obstacle_hits ?? 0,
    };
  }

  let dist = 0;
  let maxSpeed = 0;
  let maxZ = -Infinity;
  let powerSum = 0;
  let maxThrust = 0;
  let minBattPct = Infinity;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (i > 0) {
      const p = rows[i - 1];
      dist += Math.hypot(r.x - p.x, r.y - p.y, r.z - p.z);
    }
    if (r.speed > maxSpeed) maxSpeed = r.speed;
    if (r.z > maxZ) maxZ = r.z;
    if (r.thrust_n > maxThrust) maxThrust = r.thrust_n;
    if (r.battery_pct < minBattPct) minBattPct = r.battery_pct;
    powerSum += r.power_w;
  }

  const first = rows[0];
  const last = rows[rows.length - 1];
  const duration = Math.max(0, last.t - first.t);
  const energyWh = Math.max(0, first.battery_wh - last.battery_wh);
  const inferredDelivered = last.z <= first.z + 0.5 && dist > 10 && last.battery_pct > 0;

  return {
    duration_s: summary?.duration_s ?? Number(duration.toFixed(3)),
    distance_m: summary?.distance_m ?? Number(dist.toFixed(2)),
    energy_wh: summary?.energy_wh ?? Number(energyWh.toFixed(3)),
    battery_end_pct: summary?.battery_end_pct ?? Number(last.battery_pct.toFixed(2)),
    max_speed_mps: summary?.max_speed_mps ?? Number(maxSpeed.toFixed(3)),
    delivered: summary?.delivered ?? inferredDelivered,
    max_z_m: Number((Number.isFinite(maxZ) ? maxZ : 0).toFixed(2)),
    mean_power_w: Number((powerSum / rows.length).toFixed(2)),
    max_thrust_n: Number(maxThrust.toFixed(2)),
    min_battery_pct: Number((Number.isFinite(minBattPct) ? minBattPct : 0).toFixed(2)),
    sample_count: rows.length,
    crashed: summary?.crashed ?? false,
    obstacle_hits: summary?.obstacle_hits ?? 0,
  };
}

export function parseTelemetryCsv(
  csvText: string,
  label: string,
  source: 'sim' | 'csv',
  engineSummary?: RunSummary | null,
): RunDataset {
  const parsed = Papa.parse<Record<string, unknown>>(csvText.trim(), {
    header: true,
    dynamicTyping: true,
    skipEmptyLines: true,
  });

  if (parsed.errors.length > 0) {
    throw new Error(`CSV parse error: ${parsed.errors[0].message}`);
  }

  const fields = parsed.meta.fields ?? [];
  const missing = REQUIRED_COLUMNS.filter((col) => !fields.includes(col));
  if (missing.length > 0) {
    throw new Error(`CSV missing required columns: ${missing.join(', ')}`);
  }

  const rows: TelemetryRow[] = [];
  for (const raw of parsed.data) {
    if (typeof raw.t !== 'number' || !Number.isFinite(raw.t)) continue;
    const vx = asFinite(raw.vx);
    const vy = asFinite(raw.vy);
    const vz = asFinite(raw.vz);
    rows.push({
      t: raw.t,
      x: asFinite(raw.x),
      y: asFinite(raw.y),
      z: asFinite(raw.z),
      vx,
      vy,
      vz,
      speed: Math.hypot(vx, vy, vz),
      qw: asFinite(raw.qw, 1),
      qx: asFinite(raw.qx),
      qy: asFinite(raw.qy),
      qz: asFinite(raw.qz),
      w1: asFinite(raw.w1),
      w2: asFinite(raw.w2),
      w3: asFinite(raw.w3),
      w4: asFinite(raw.w4),
      thrust_n: asFinite(raw.thrust_n),
      power_w: asFinite(raw.power_w),
      battery_wh: asFinite(raw.battery_wh),
      battery_pct: asFinite(raw.battery_pct),
      wind_x: asFinite(raw.wind_x),
      wind_y: asFinite(raw.wind_y),
      wind_z: asFinite(raw.wind_z),
      rho: asFinite(raw.rho, 1.225),
    });
  }

  if (rows.length === 0) {
    throw new Error('CSV contains no valid telemetry rows');
  }

  rows.sort((a, b) => a.t - b.t);

  return {
    id: `${source}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label,
    source,
    rows,
    csv: csvText,
    metrics: computeMetricsFromRows(rows, engineSummary),
  };
}

function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

export function sampleTelemetryAtTime(rows: TelemetryRow[], t: number): TelemetryRow | null {
  if (rows.length === 0) return null;
  if (t <= rows[0].t) return rows[0];
  const last = rows[rows.length - 1];
  if (t >= last.t) return last;

  let lo = 0;
  let hi = rows.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].t <= t) lo = mid;
    else hi = mid;
  }

  const a = rows[lo];
  const b = rows[hi];
  const span = b.t - a.t;
  const alpha = span > 1e-9 ? (t - a.t) / span : 0;

  // Shortest-arc normalized quaternion interpolation
  const dot = a.qw * b.qw + a.qx * b.qx + a.qy * b.qy + a.qz * b.qz;
  const sign = dot < 0 ? -1 : 1;
  let qw = lerp(a.qw, b.qw * sign, alpha);
  let qx = lerp(a.qx, b.qx * sign, alpha);
  let qy = lerp(a.qy, b.qy * sign, alpha);
  let qz = lerp(a.qz, b.qz * sign, alpha);
  const qNorm = Math.hypot(qw, qx, qy, qz) || 1;
  qw /= qNorm;
  qx /= qNorm;
  qy /= qNorm;
  qz /= qNorm;

  const vx = lerp(a.vx, b.vx, alpha);
  const vy = lerp(a.vy, b.vy, alpha);
  const vz = lerp(a.vz, b.vz, alpha);

  return {
    t,
    x: lerp(a.x, b.x, alpha),
    y: lerp(a.y, b.y, alpha),
    z: lerp(a.z, b.z, alpha),
    vx,
    vy,
    vz,
    speed: Math.hypot(vx, vy, vz),
    qw,
    qx,
    qy,
    qz,
    w1: lerp(a.w1, b.w1, alpha),
    w2: lerp(a.w2, b.w2, alpha),
    w3: lerp(a.w3, b.w3, alpha),
    w4: lerp(a.w4, b.w4, alpha),
    thrust_n: lerp(a.thrust_n, b.thrust_n, alpha),
    power_w: lerp(a.power_w, b.power_w, alpha),
    battery_wh: lerp(a.battery_wh, b.battery_wh, alpha),
    battery_pct: lerp(a.battery_pct, b.battery_pct, alpha),
    wind_x: lerp(a.wind_x, b.wind_x, alpha),
    wind_y: lerp(a.wind_y, b.wind_y, alpha),
    wind_z: lerp(a.wind_z, b.wind_z, alpha),
    rho: lerp(a.rho, b.rho, alpha),
  };
}
