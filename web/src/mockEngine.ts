import type {
  EngineRunResponse,
  JsonObject,
  ObstacleItem,
  ProjectileConfig,
  ProjectileHitType,
  ProjectileRunResponse,
  RunSummary,
  TerrainFeature,
} from './types';

export const CSV_HEADER =
  't,x,y,z,vx,vy,vz,qw,qx,qy,qz,w1,w2,w3,w4,thrust_n,power_w,battery_wh,battery_pct,wind_x,wind_y,wind_z,rho';

export function mockDefaultConfigObject(): JsonObject {
  return {
    world: {
      size_m: 1000,
      terrain_seed: 42,
      terrain_max_height_m: 15,
      terrain_frequency: 0.004,
      terrain_octaves: 4,
      restitution: 0,
      ground_friction: 0.85,
      terrain: {
        features: [],
      },
      obstacles: [],
      forest: {
        enabled: false,
        count: 40,
        seed: 1,
        min_height: 8,
        max_height: 22,
        radius_min: 1.5,
        radius_max: 4.0,
        center_x: 0,
        center_y: 0,
        extent: 350,
      },
    },
    environment: {
      gravity: {
        model: 'const',
        g0: 9.80665,
        earth_radius: 6371000,
      },
      atmosphere: {
        model: 'exponential',
        rho0: 1.225,
        scale_height: 8500,
        t0: 288.15,
        p0: 101325,
        lapse_rate: 0.0065,
        gas_constant: 287.053,
        dt_isa: 0,
      },
      wind: {
        model: 'const',
        wind_vec: [2.0, 0.5, 0.0],
        wind_ref_speed: 3.0,
        wind_ref_height: 10,
        shear_alpha: 0.143,
        wind_dir_deg: 0,
        sigma_u: 1.0,
        sigma_v: 1.0,
        sigma_w: 0.5,
        len_u: 200,
        len_v: 200,
        len_w: 50,
        gust_seed: 1337,
      },
    },
    drone: {
      mass: 2.0,
      inertia_diag: [0.012, 0.012, 0.022],
      arm_length: 0.23,
      cd_a_body: [0.04, 0.04, 0.07],
      drag_lin: 0,
      rotor: {
        k_t: 1.42e-5,
        k_q: 1.8e-7,
        spin_dir: [1, 1, -1, -1],
        omega_min: 100,
        omega_max: 900,
        prop_diameter: 0.254,
        j_zero_thrust: 0.7,
        use_advance_ratio: false,
        rho_ref: 1.225,
      },
      motor: {
        model: 'lag',
        motor_tau: 0.03,
        motor_kv_rpm_per_v: 920,
        motor_r: 0.1,
        motor_i0: 0.5,
        rotor_inertia: 3.5e-5,
        motor_b: 1e-5,
      },
      power: {
        rotor_disk_area: 0.0507,
        figure_of_merit: 0.65,
        drive_eff: 0.8,
        avionics_w: 10,
      },
      battery: {
        model: 'wh',
        capacity_wh: 88.8,
        soc_reserve: 0.15,
        cells_series: 4,
        r_int: 0.03,
        v_cell_cutoff: 3.3,
        ocv_curve: [
          [0.0, 3.3],
          [0.1, 3.65],
          [0.2, 3.73],
          [0.5, 3.84],
          [0.8, 4.02],
          [1.0, 4.2],
        ],
      },
      ground_effect: {
        enabled: true,
        ge_rotor_radius: 0.127,
        ge_max_ratio: 1.5,
      },
      payload: {
        payload_mass: 0,
        payload_cd: 0.47,
        payload_area: 0.01,
      },
    },
    controller: {
      pos_kp: [1.2, 1.2, 2.0],
      pos_ki: [0.02, 0.02, 0.05],
      pos_kd: [0.05, 0.05, 0.1],
      max_horiz_speed: 12,
      max_ascent_speed: 4,
      max_descent_speed: 2,
      vel_kp: [2.5, 2.5, 5.0],
      vel_ki: [0.2, 0.2, 0.5],
      vel_kd: [0.02, 0.02, 0.05],
      max_tilt_deg: 30,
      att_kp: [6.0, 6.0, 3.0],
      rate_kp: [0.18, 0.18, 0.12],
      rate_ki: [0.02, 0.02, 0.01],
      rate_kd: [0.002, 0.002, 0.001],
    },
    mission: {
      start_xy: [-200, -100],
      takeoff_alt_agl: 25,
      waypoints: [[220, 140, 25]],
      waypoint_radius_m: 3,
      hover_time_s: 2,
      landing_speed_mps: 1.2,
      yaw_deg: 0,
      avoidance: 'over',
      clearance_m: 5,
    },
    sim: {
      dt: 0.002,
      max_duration_s: 180,
      integrator: 'semi_implicit_euler',
      telemetry_hz: 20,
      seed: 42,
    },
    expressions: {
      rho_h: '',
      thrust_w: '',
      drag_v: '',
      power_t_rho: '',
    },
  };
}

export function mockDefaultConfig(): string {
  return JSON.stringify(mockDefaultConfigObject(), null, 2);
}

export function mockDefaultProjectileConfigObject(): ProjectileConfig {
  return {
    mass_kg: 2.0,
    speed_mps: 60.0,
    elevation_deg: 45.0,
    azimuth_deg: 0.0,
    origin: [0, 0, 2],
    drag_cd: 0.47,
    area_m2: 0.01,
    use_environment: true,
    dt: 0.02,
    max_time_s: 60.0,
    trebuchet: {
      enabled: false,
      counterweight_kg: 200.0,
      drop_height_m: 4.0,
      efficiency: 0.75,
      arm_ratio: 4.0,
    },
  };
}

export function mockDefaultProjectileConfig(): string {
  return JSON.stringify(mockDefaultProjectileConfigObject(), null, 2);
}

function num(obj: unknown, fallback: number): number {
  return typeof obj === 'number' && Number.isFinite(obj) ? obj : fallback;
}

function bool(obj: unknown, fallback: boolean): boolean {
  return typeof obj === 'boolean' ? obj : fallback;
}

function str(obj: unknown, fallback: string): string {
  return typeof obj === 'string' ? obj : fallback;
}

function getPath(root: Record<string, unknown>, path: string[]): unknown {
  let cur: unknown = root;
  for (const key of path) {
    if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
      cur = (cur as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }
  return cur;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep01(u: number): number {
  const t = clamp(u, 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2d(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function valueNoise2d(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep01(x - ix);
  const fy = smoothstep01(y - iy);
  const v00 = hash2d(ix, iy, seed);
  const v10 = hash2d(ix + 1, iy, seed);
  const v01 = hash2d(ix, iy + 1, seed);
  const v11 = hash2d(ix + 1, iy + 1, seed);
  const x0 = v00 + (v10 - v00) * fx;
  const x1 = v01 + (v11 - v01) * fx;
  return x0 + (x1 - x0) * fy;
}

function parseTerrainFeatures(world: Record<string, unknown>): TerrainFeature[] {
  const raw = getPath(world, ['terrain', 'features']);
  if (!Array.isArray(raw)) return [];
  const out: TerrainFeature[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const f = item as Record<string, unknown>;
    const kind = f.kind === 'pit' || f.kind === 'flat' ? f.kind : 'hill';
    const radius = Math.max(0.5, num(f.radius, 30));
    out.push({
      kind,
      x: num(f.x, 0),
      y: num(f.y, 0),
      radius,
      height: num(f.height, 10),
    });
  }
  return out;
}

function evalTerrainAt(
  x: number,
  y: number,
  seed: number,
  maxH: number,
  freq: number,
  octaves: number,
  features: TerrainFeature[],
): number {
  let z = 0;
  if (maxH > 0 && freq > 0) {
    let amp = 1;
    let f = freq;
    let sum = 0;
    let norm = 0;
    const octCount = Math.max(1, Math.min(8, Math.floor(octaves)));
    for (let o = 0; o < octCount; o++) {
      sum += valueNoise2d(x * f, y * f, seed + o * 1013) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    z = norm > 0 ? (sum / norm) * maxH : 0;
  }

  for (const feat of features) {
    const d = Math.hypot(x - feat.x, y - feat.y);
    if (d >= feat.radius) continue;
    const u = d / feat.radius;
    const w = 0.5 * (1 + Math.cos(Math.PI * u));
    if (feat.kind === 'hill') {
      z += feat.height * w;
    } else if (feat.kind === 'pit') {
      z -= feat.height * w;
    } else {
      const blend = smoothstep01(1 - u);
      z = z + (feat.height - z) * blend;
    }
  }
  return z;
}

function createSeededRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function extractObstaclesFromWorld(world: Record<string, unknown>): ObstacleItem[] {
  const out: ObstacleItem[] = [];
  const rawObs = world.obstacles;
  if (Array.isArray(rawObs)) {
    for (const item of rawObs) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const kind =
        o.kind === 'building' || o.kind === 'box' || o.kind === 'cylinder' ? o.kind : 'tree';
      out.push({
        kind,
        x: num(o.x, 0),
        y: num(o.y, 0),
        radius: Math.max(0, num(o.radius, 0)),
        height: Math.max(0.5, num(o.height, 10)),
        half_x: Math.max(0, num(o.half_x, 0)),
        half_y: Math.max(0, num(o.half_y, 0)),
      });
    }
  }

  const forest = world.forest;
  if (forest && typeof forest === 'object' && !Array.isArray(forest)) {
    const f = forest as Record<string, unknown>;
    if (bool(f.enabled, false)) {
      const count = clamp(Math.floor(num(f.count, 0)), 0, 1000);
      const rng = createSeededRng(Math.floor(num(f.seed, 1)));
      const minH = num(f.min_height, 8);
      const maxH = Math.max(minH, num(f.max_height, 20));
      const minR = Math.max(0.2, num(f.radius_min, 1.5));
      const maxR = Math.max(minR, num(f.radius_max, 4.0));
      const cx = num(f.center_x, 0);
      const cy = num(f.center_y, 0);
      const extent = Math.max(10, num(f.extent, 300));
      for (let i = 0; i < count; i++) {
        const x = cx + (rng() - 0.5) * extent;
        const y = cy + (rng() - 0.5) * extent;
        const h = minH + rng() * (maxH - minH);
        const r = minR + rng() * (maxR - minR);
        out.push({
          kind: 'tree',
          x,
          y,
          radius: r,
          height: h,
          half_x: 0,
          half_y: 0,
        });
      }
    }
  }
  return out;
}

function getWorldSampler(cfg: Record<string, unknown>) {
  const world = (cfg.world && typeof cfg.world === 'object' ? cfg.world : {}) as Record<string, unknown>;
  const sizeM = Math.max(50, num(world.size_m, num(world.size_x_m, 1000)));
  const seed = num(world.terrain_seed, 42);
  const maxH = num(world.terrain_max_height_m, 0);
  const freq = num(world.terrain_frequency, 0.004);
  const octaves = num(world.terrain_octaves, 4);
  const features = parseTerrainFeatures(world);
  const obstacles = extractObstaclesFromWorld(world);

  const heightAt = (x: number, y: number) => evalTerrainAt(x, y, seed, maxH, freq, octaves, features);
  return { sizeM, heightAt, obstacles };
}

export function mockTerrainGrid(configJson: string, n: number): string {
  try {
    const cfg = JSON.parse(configJson) as Record<string, unknown>;
    const clampedN = clamp(Math.floor(n), 2, 512);
    const { sizeM, heightAt } = getWorldSampler(cfg);
    const step = sizeM / (clampedN - 1);
    const heights: number[] = new Array(clampedN * clampedN);
    for (let iy = 0; iy < clampedN; iy++) {
      const y = -0.5 * sizeM + iy * step;
      for (let ix = 0; ix < clampedN; ix++) {
        const x = -0.5 * sizeM + ix * step;
        heights[iy * clampedN + ix] = Number(heightAt(x, y).toFixed(4));
      }
    }
    return JSON.stringify({ size_m: sizeM, n: clampedN, heights });
  } catch (err) {
    return JSON.stringify({
      error: err instanceof Error ? err.message : 'Invalid config JSON',
    });
  }
}

export function mockObstaclesList(configJson: string): string {
  try {
    const cfg = JSON.parse(configJson) as Record<string, unknown>;
    const world = (cfg.world && typeof cfg.world === 'object' ? cfg.world : {}) as Record<string, unknown>;
    return JSON.stringify(extractObstaclesFromWorld(world));
  } catch {
    return '[]';
  }
}

function footprintDist(o: ObstacleItem, x: number, y: number): number {
  if (o.kind === 'building' || o.kind === 'box') {
    const dx = Math.max(0, Math.abs(x - o.x) - Math.abs(o.half_x));
    const dy = Math.max(0, Math.abs(y - o.y) - Math.abs(o.half_y));
    return Math.hypot(dx, dy);
  }
  return Math.max(0, Math.hypot(x - o.x, y - o.y) - Math.abs(o.radius));
}

function segmentIntersectsObstacle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  o: ObstacleItem,
  margin: number,
): boolean {
  const dist = Math.hypot(bx - ax, by - ay);
  const samples = Math.max(2, Math.ceil(dist / 2.5));
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    if (footprintDist(o, x, y) <= margin) return true;
  }
  return false;
}

function planDetourAround(
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  cruiseZ: number,
  obstacles: Array<{ item: ObstacleItem; baseZ: number }>,
  clearance: number,
  worldHalf: number,
): Array<[number, number]> {
  const active = obstacles.filter((o) => cruiseZ <= o.baseZ + o.item.height + clearance * 0.5);
  if (active.length === 0) return [[goalX, goalY]];

  const hitsDirect = active.some((o) =>
    segmentIntersectsObstacle(startX, startY, goalX, goalY, o.item, clearance),
  );
  if (!hitsDirect) return [[goalX, goalY]];

  const pad = 120;
  const minX = Math.max(-worldHalf, Math.min(startX, goalX) - pad);
  const maxX = Math.min(worldHalf, Math.max(startX, goalX) + pad);
  const minY = Math.max(-worldHalf, Math.min(startY, goalY) - pad);
  const maxY = Math.min(worldHalf, Math.max(startY, goalY) + pad);
  const span = Math.max(maxX - minX, maxY - minY, 20);
  const cell = Math.max(5, Math.ceil(span / 140));
  const nx = Math.max(3, Math.ceil((maxX - minX) / cell) + 1);
  const ny = Math.max(3, Math.ceil((maxY - minY) / cell) + 1);

  const toGrid = (wx: number, wy: number): [number, number] => [
    clamp(Math.round((wx - minX) / cell), 0, nx - 1),
    clamp(Math.round((wy - minY) / cell), 0, ny - 1),
  ];
  const toWorld = (gx: number, gy: number): [number, number] => [minX + gx * cell, minY + gy * cell];

  const [sx, sy] = toGrid(startX, startY);
  const [ex, ey] = toGrid(goalX, goalY);
  const total = nx * ny;
  const blocked = new Uint8Array(total);
  for (let gy = 0; gy < ny; gy++) {
    for (let gx = 0; gx < nx; gx++) {
      if ((gx === sx && gy === sy) || (gx === ex && gy === ey)) continue;
      const [wx, wy] = toWorld(gx, gy);
      for (const o of active) {
        if (footprintDist(o.item, wx, wy) <= clearance) {
          blocked[gy * nx + gx] = 1;
          break;
        }
      }
    }
  }

  const startIdx = sy * nx + sx;
  const goalIdx = ey * nx + ex;
  const gScore = new Float64Array(total).fill(Infinity);
  const fScore = new Float64Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const open: number[] = [startIdx];

  gScore[startIdx] = 0;
  fScore[startIdx] = Math.hypot(ex - sx, ey - sy);

  const dirs: Array<[number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];

  while (open.length > 0) {
    let bestPos = 0;
    for (let i = 1; i < open.length; i++) {
      if (fScore[open[i]] < fScore[open[bestPos]]) bestPos = i;
    }
    const cur = open[bestPos];
    open.splice(bestPos, 1);

    if (cur === goalIdx) {
      const rev: Array<[number, number]> = [];
      let p = goalIdx;
      while (p !== -1 && p !== startIdx) {
        const gx = p % nx;
        const gy = Math.floor(p / nx);
        rev.push(toWorld(gx, gy));
        p = cameFrom[p];
      }
      rev.reverse();
      if (rev.length > 0) {
        rev[rev.length - 1] = [goalX, goalY];
      } else {
        rev.push([goalX, goalY]);
      }

      // Greedy line-of-sight smoothing
      const smoothed: Array<[number, number]> = [];
      let anchorX = startX;
      let anchorY = startY;
      let idx = 0;
      while (idx < rev.length) {
        let furthest = idx;
        for (let j = rev.length - 1; j > idx; j--) {
          const [tx, ty] = rev[j];
          const ok = !active.some((o) =>
            segmentIntersectsObstacle(anchorX, anchorY, tx, ty, o.item, clearance),
          );
          if (ok) {
            furthest = j;
            break;
          }
        }
        smoothed.push(rev[furthest]);
        anchorX = rev[furthest][0];
        anchorY = rev[furthest][1];
        idx = furthest + 1;
      }
      return smoothed;
    }

    closed[cur] = 1;
    const cx = cur % nx;
    const cy = Math.floor(cur / nx);
    for (const [dx, dy, cost] of dirs) {
      const nxIdx = cx + dx;
      const nyIdx = cy + dy;
      if (nxIdx < 0 || nxIdx >= nx || nyIdx < 0 || nyIdx >= ny) continue;
      const nb = nyIdx * nx + nxIdx;
      if (closed[nb] || blocked[nb]) continue;
      const tentG = gScore[cur] + cost;
      if (tentG < gScore[nb]) {
        cameFrom[nb] = cur;
        gScore[nb] = tentG;
        fScore[nb] = tentG + Math.hypot(ex - nxIdx, ey - nyIdx);
        if (!open.includes(nb)) open.push(nb);
      }
    }
  }

  return [[goalX, goalY]];
}

function quatFromThrustAndYaw(
  fx: number,
  fy: number,
  fz: number,
  yawRad: number,
): [number, number, number, number] {
  const fMag = Math.hypot(fx, fy, fz) || 1;
  const bzX = fx / fMag;
  const bzY = fy / fMag;
  const bzZ = fz / fMag;

  const xcX = Math.cos(yawRad);
  const xcY = Math.sin(yawRad);
  const xcZ = 0;

  let byX = bzY * xcZ - bzZ * xcY;
  let byY = bzZ * xcX - bzX * xcZ;
  let byZ = bzX * xcY - bzY * xcX;
  const byMag = Math.hypot(byX, byY, byZ) || 1;
  byX /= byMag;
  byY /= byMag;
  byZ /= byMag;

  const bxX = byY * bzZ - byZ * bzY;
  const bxY = byZ * bzX - byX * bzZ;
  const bxZ = byX * bzY - byY * bzX;

  const m00 = bxX, m01 = byX, m02 = bzX;
  const m10 = bxY, m11 = byY, m12 = bzY;
  const m20 = bxZ, m21 = byZ, m22 = bzZ;

  const trace = m00 + m11 + m22;
  let qw: number, qx: number, qy: number, qz: number;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1.0);
    qw = 0.25 / s;
    qx = (m21 - m12) * s;
    qy = (m02 - m20) * s;
    qz = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2.0 * Math.sqrt(1.0 + m00 - m11 - m22);
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2.0 * Math.sqrt(1.0 + m11 - m00 - m22);
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = 2.0 * Math.sqrt(1.0 + m22 - m00 - m11);
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  const n = Math.hypot(qw, qx, qy, qz) || 1;
  return [qw / n, qx / n, qy / n, qz / n];
}

export function mockRun(configJson: string): string {
  let cfg: Record<string, unknown>;
  try {
    cfg = JSON.parse(configJson) as Record<string, unknown>;
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      throw new Error('Config must be a JSON object');
    }
  } catch (err) {
    const resp: EngineRunResponse = {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid JSON config',
      summary: null,
      csv: '',
    };
    return JSON.stringify(resp);
  }

  const { sizeM, heightAt, obstacles } = getWorldSampler(cfg);
  const obsWithBase = obstacles.map((item) => ({ item, baseZ: heightAt(item.x, item.y) }));

  const g = num(
    getPath(cfg, ['environment', 'gravity', 'g0']),
    num(getPath(cfg, ['world', 'gravity_mps2']), 9.80665),
  );
  const rho0 = num(
    getPath(cfg, ['environment', 'atmosphere', 'rho0']),
    num(getPath(cfg, ['environment', 'atmosphere', 'rho0_kgm3']), 1.225),
  );
  const scaleH = Math.max(
    100,
    num(
      getPath(cfg, ['environment', 'atmosphere', 'scale_height']),
      num(getPath(cfg, ['environment', 'atmosphere', 'scale_height_m']), 8500),
    ),
  );

  const windVec = getPath(cfg, ['environment', 'wind', 'wind_vec']);
  const windBaseX = Array.isArray(windVec)
    ? num(windVec[0], 2.0)
    : num(getPath(cfg, ['environment', 'wind', 'vx_mps']), 2.0);
  const windBaseY = Array.isArray(windVec)
    ? num(windVec[1], 0.5)
    : num(getPath(cfg, ['environment', 'wind', 'vy_mps']), -1.0);
  const windBaseZ = Array.isArray(windVec)
    ? num(windVec[2], 0.0)
    : num(getPath(cfg, ['environment', 'wind', 'vz_mps']), 0.0);

  const dryMass = num(getPath(cfg, ['drone', 'mass']), num(getPath(cfg, ['drone', 'mass_kg']), 2.0));
  const payloadMass = Math.max(
    0,
    num(
      getPath(cfg, ['drone', 'payload', 'payload_mass']),
      num(getPath(cfg, ['drone', 'payload_mass_kg']), 0),
    ),
  );
  const armLen = Math.max(
    0.1,
    num(getPath(cfg, ['drone', 'arm_length']), num(getPath(cfg, ['drone', 'arm_length_m']), 0.23)),
  );
  const dragArea = Math.max(0.005, num(getPath(cfg, ['drone', 'drag_area_m2']), 0.06));
  const kThrust = Math.max(
    1e-8,
    num(
      getPath(cfg, ['drone', 'rotor', 'k_t']),
      num(getPath(cfg, ['drone', 'propulsion', 'k_thrust']), 1.42e-5),
    ),
  );
  const rotorEff = clamp(
    num(
      getPath(cfg, ['drone', 'power', 'drive_eff']),
      num(getPath(cfg, ['drone', 'propulsion', 'rotor_efficiency']), 0.8),
    ),
    0.15,
    0.99,
  );
  const maxOmega = Math.max(
    200,
    num(getPath(cfg, ['drone', 'rotor', 'omega_max']), 900),
  );

  const capWh = num(getPath(cfg, ['drone', 'battery', 'capacity_wh']), 88.8);
  const initPct = clamp(num(getPath(cfg, ['drone', 'battery', 'initial_pct']), 100), 0, 100);
  const avionicsW = Math.max(
    0,
    num(
      getPath(cfg, ['drone', 'power', 'avionics_w']),
      num(getPath(cfg, ['drone', 'battery', 'avionics_power_w']), 10),
    ),
  );

  const maxSpeed = Math.max(
    1,
    num(
      getPath(cfg, ['controller', 'max_horiz_speed']),
      num(getPath(cfg, ['controller', 'max_speed_mps']), 12),
    ),
  );
  const maxAscent = Math.max(
    0.5,
    num(
      getPath(cfg, ['controller', 'max_ascent_speed']),
      num(getPath(cfg, ['controller', 'max_ascent_mps']), 4),
    ),
  );
  const maxDescent = Math.max(
    0.5,
    num(
      getPath(cfg, ['controller', 'max_descent_speed']),
      num(getPath(cfg, ['controller', 'max_descent_mps']), 2),
    ),
  );

  const startXY = getPath(cfg, ['mission', 'start_xy']);
  const sx = Array.isArray(startXY)
    ? num(startXY[0], 0)
    : num(getPath(cfg, ['mission', 'pickup_x_m']), -200);
  const sy = Array.isArray(startXY)
    ? num(startXY[1], 0)
    : num(getPath(cfg, ['mission', 'pickup_y_m']), -100);
  const sz = heightAt(sx, sy);

  const rawWaypoints = getPath(cfg, ['mission', 'waypoints']);
  const takeoffAgl = Math.max(2, num(getPath(cfg, ['mission', 'takeoff_alt_agl']), 25));
  const rawGoals: Array<[number, number, number]> = [];
  if (Array.isArray(rawWaypoints) && rawWaypoints.length > 0) {
    for (const wp of rawWaypoints) {
      if (Array.isArray(wp) && wp.length >= 2) {
        const wx = num(wp[0], sx);
        const wy = num(wp[1], sy);
        const wAgl = num(wp[2], takeoffAgl);
        rawGoals.push([wx, wy, heightAt(wx, wy) + wAgl]);
      }
    }
  }
  if (rawGoals.length === 0) {
    const dx = num(getPath(cfg, ['mission', 'dropoff_x_m']), 200);
    const dy = num(getPath(cfg, ['mission', 'dropoff_y_m']), -100);
    const alt = num(getPath(cfg, ['mission', 'cruise_alt_m']), 35);
    rawGoals.push([dx, dy, Math.max(heightAt(dx, dy) + 5, alt)]);
  }

  const avoidance = str(getPath(cfg, ['mission', 'avoidance']), 'over');
  const clearance = Math.max(0.5, num(getPath(cfg, ['mission', 'clearance_m']), 5));
  const hoverTime = Math.max(0.2, num(getPath(cfg, ['mission', 'hover_time_s']), 2));

  const dt = num(getPath(cfg, ['sim', 'dt']), num(getPath(cfg, ['sim', 'dt_s']), 0.002));
  const maxTime = num(
    getPath(cfg, ['sim', 'max_duration_s']),
    num(getPath(cfg, ['sim', 'max_time_s']), 180),
  );
  const outHz = clamp(
    num(getPath(cfg, ['sim', 'telemetry_hz']), num(getPath(cfg, ['sim', 'output_rate_hz']), 20)),
    1,
    100,
  );

  if (dryMass <= 0 || capWh <= 0 || dt <= 0 || maxTime <= 0) {
    const resp: EngineRunResponse = {
      ok: false,
      error: 'Invalid physical parameter: drone.mass, battery.capacity_wh, sim.dt, and max_duration_s must be > 0.',
      summary: null,
      csv: '',
    };
    return JSON.stringify(resp);
  }

  // Build 3D trajectory segments [x, y, z, hoverAfter]
  const pathNodes: Array<[number, number, number, number]> = [];
  const takeoffZ = sz + takeoffAgl;
  pathNodes.push([sx, sy, takeoffZ, 0.5]);

  let curX = sx;
  let curY = sy;
  let curZ = takeoffZ;
  const worldHalf = sizeM * 0.5;

  for (let gi = 0; gi < rawGoals.length; gi++) {
    const [gx, gy, gz] = rawGoals[gi];
    if (avoidance === 'over') {
      let maxBlockZ = Math.max(curZ, gz);
      const samples = Math.max(5, Math.ceil(Math.hypot(gx - curX, gy - curY) / 4));
      for (let s = 0; s <= samples; s++) {
        const u = s / samples;
        const px = curX + (gx - curX) * u;
        const py = curY + (gy - curY) * u;
        const tz = heightAt(px, py) + clearance;
        if (tz > maxBlockZ) maxBlockZ = tz;
        for (const o of obsWithBase) {
          if (footprintDist(o.item, px, py) <= clearance) {
            const top = o.baseZ + o.item.height + clearance;
            if (top > maxBlockZ) maxBlockZ = top;
          }
        }
      }
      if (maxBlockZ > curZ + 0.5) {
        pathNodes.push([curX, curY, maxBlockZ, 0]);
      }
      pathNodes.push([gx, gy, maxBlockZ, gi === rawGoals.length - 1 ? hoverTime : 0.2]);
      if (Math.abs(gz - maxBlockZ) > 0.5) {
        pathNodes.push([gx, gy, gz, 0.2]);
      }
      curX = gx;
      curY = gy;
      curZ = gz;
    } else if (avoidance === 'around') {
      const cruiseZ = Math.max(curZ, gz);
      if (cruiseZ > curZ + 0.5) {
        pathNodes.push([curX, curY, cruiseZ, 0]);
      }
      const detours = planDetourAround(curX, curY, gx, gy, cruiseZ, obsWithBase, clearance, worldHalf);
      for (let di = 0; di < detours.length; di++) {
        const [wx, wy] = detours[di];
        const isLast = di === detours.length - 1;
        pathNodes.push([wx, wy, cruiseZ, isLast && gi === rawGoals.length - 1 ? hoverTime : 0]);
      }
      if (Math.abs(gz - cruiseZ) > 0.5) {
        pathNodes.push([gx, gy, gz, 0.2]);
      }
      curX = gx;
      curY = gy;
      curZ = gz;
    } else {
      // avoidance === 'none'
      pathNodes.push([gx, gy, gz, gi === rawGoals.length - 1 ? hoverTime : 0.2]);
      curX = gx;
      curY = gy;
      curZ = gz;
    }
  }

  // Final landing at last waypoint XY
  const finalGroundZ = heightAt(curX, curY);
  pathNodes.push([curX, curY, finalGroundZ, 0]);

  // Build timed piecewise segments from [sx, sy, sz]
  interface Segment {
    x0: number;
    y0: number;
    z0: number;
    x1: number;
    y1: number;
    z1: number;
    tStart: number;
    tEnd: number;
    hoverEnd: number;
  }

  const segments: Segment[] = [];
  let px = sx;
  let py = sy;
  let pz = sz;
  let tCursor = 0;

  for (const [nx, ny, nz, hoverAfter] of pathNodes) {
    const horiz = Math.hypot(nx - px, ny - py);
    const dz = nz - pz;
    const tHoriz = horiz > 1e-3 ? horiz / maxSpeed : 0;
    const tVert = dz > 0 ? dz / maxAscent : Math.abs(dz) / maxDescent;
    const dur = Math.max(0.25, tHoriz, tVert);
    segments.push({
      x0: px,
      y0: py,
      z0: pz,
      x1: nx,
      y1: ny,
      z1: nz,
      tStart: tCursor,
      tEnd: tCursor + dur,
      hoverEnd: tCursor + dur + hoverAfter,
    });
    tCursor += dur + hoverAfter;
    px = nx;
    py = ny;
    pz = nz;
  }

  const totalMass = dryMass + payloadMass;
  const sampleDt = 1 / outHz;
  const rotorDiskArea = 4 * Math.PI * Math.pow(armLen * 0.45, 2);
  let batteryWh = (capWh * initPct) / 100;
  const startBatteryWh = batteryWh;

  const lines: string[] = [CSV_HEADER];
  let prevX = sx;
  let prevY = sy;
  let prevZ = sz;
  let totalDist = 0;
  let maxObservedSpeed = 0;
  let crashed = false;
  let obstacleHits = 0;
  let finalT = 0;
  let reachedEnd = false;

  const tLimit = Math.min(maxTime, tCursor);
  const steps = Math.max(2, Math.ceil(tLimit / sampleDt));

  for (let i = 0; i <= steps; i++) {
    const t = i === steps ? tLimit : i * sampleDt;
    finalT = t;

    let x = px;
    let y = py;
    let z = pz;
    let vx = 0;
    let vy = 0;
    let vz = 0;

    for (const seg of segments) {
      if (t <= seg.tEnd) {
        const span = Math.max(1e-4, seg.tEnd - seg.tStart);
        const u = clamp((t - seg.tStart) / span, 0, 1);
        const s = smoothstep01(u);
        const ds = u > 0 && u < 1 ? (6 * u * (1 - u)) / span : 0;
        x = seg.x0 + (seg.x1 - seg.x0) * s;
        y = seg.y0 + (seg.y1 - seg.y0) * s;
        z = seg.z0 + (seg.z1 - seg.z0) * s;
        vx = (seg.x1 - seg.x0) * ds;
        vy = (seg.y1 - seg.y0) * ds;
        vz = (seg.z1 - seg.z0) * ds;
        break;
      } else if (t <= seg.hoverEnd) {
        x = seg.x1;
        y = seg.y1;
        z = seg.z1;
        break;
      }
    }

    if (i > 0) {
      totalDist += Math.hypot(x - prevX, y - prevY, z - prevZ);
    }

    // Check obstacle / terrain crash when airborne (skip initial/final touchdown pad within 1s)
    if (i > 1 && t < tCursor - 0.5) {
      const groundZ = heightAt(x, y);
      let hitCount = 0;
      for (const o of obsWithBase) {
        if (z <= o.baseZ + o.item.height && z >= o.baseZ - 0.5 && footprintDist(o.item, x, y) <= 0.35) {
          hitCount++;
        }
      }
      if (hitCount > 0 || z < groundZ - 0.1) {
        crashed = true;
        obstacleHits = Math.max(hitCount, z < groundZ - 0.1 ? 1 : 0);
        z = Math.max(z, groundZ);
        vx = 0;
        vy = 0;
        vz = 0;
      }
    }

    prevX = x;
    prevY = y;
    prevZ = z;

    const speed = Math.hypot(vx, vy, vz);
    if (speed > maxObservedSpeed) maxObservedSpeed = speed;

    const rho = rho0 * Math.exp(-Math.max(0, z) / scaleH);
    const wx = windBaseX;
    const wy = windBaseY;
    const wz = windBaseZ;

    const vrx = vx - wx;
    const vry = vy - wy;
    const vrz = vz - wz;
    const vrMag = Math.hypot(vrx, vry, vrz);
    const dragFactor = 0.5 * rho * dragArea * vrMag;
    const fDragX = -dragFactor * vrx;
    const fDragY = -dragFactor * vry;
    const fDragZ = -dragFactor * vrz;

    const fxReq = -fDragX;
    const fyReq = -fDragY;
    const fzReq = Math.max(0.5, totalMass * g - fDragZ);
    const thrustN = Math.hypot(fxReq, fyReq, fzReq);

    const heading = Math.hypot(vx, vy) > 0.2 ? Math.atan2(vy, vx) : 0;
    const [qw, qx, qy, qz] = quatFromThrustAndYaw(fxReq, fyReq, fzReq, heading);

    const omegaBase = Math.min(maxOmega, Math.sqrt(thrustN / (4 * kThrust)));
    const w1 = omegaBase;
    const w2 = omegaBase;
    const w3 = omegaBase;
    const w4 = omegaBase;

    const inducedPower = Math.pow(thrustN, 1.5) / Math.sqrt(2 * Math.max(0.2, rho) * rotorDiskArea);
    const parasiticPower = Math.max(0, -(fDragX * vx + fDragY * vy + fDragZ * vz));
    const powerW = avionicsW + (inducedPower + parasiticPower) / rotorEff;

    if (i > 0) {
      batteryWh = Math.max(0, batteryWh - (powerW * sampleDt) / 3600);
    }
    const batteryPct = (batteryWh / capWh) * 100;

    lines.push(
      [
        t.toFixed(3),
        x.toFixed(4),
        y.toFixed(4),
        z.toFixed(4),
        vx.toFixed(4),
        vy.toFixed(4),
        vz.toFixed(4),
        qw.toFixed(6),
        qx.toFixed(6),
        qy.toFixed(6),
        qz.toFixed(6),
        w1.toFixed(2),
        w2.toFixed(2),
        w3.toFixed(2),
        w4.toFixed(2),
        thrustN.toFixed(3),
        powerW.toFixed(3),
        batteryWh.toFixed(4),
        batteryPct.toFixed(3),
        wx.toFixed(3),
        wy.toFixed(3),
        wz.toFixed(3),
        rho.toFixed(5),
      ].join(','),
    );

    if (crashed || batteryWh <= 0) {
      break;
    }
    if (i === steps) {
      reachedEnd = tLimit >= tCursor - 1e-3;
    }
  }

  const delivered = !crashed && reachedEnd && batteryWh > 0;
  const endPct = (batteryWh / capWh) * 100;
  const summary: RunSummary = {
    duration_s: Number(finalT.toFixed(3)),
    distance_m: Number(totalDist.toFixed(2)),
    energy_wh: Number((startBatteryWh - batteryWh).toFixed(3)),
    battery_end_pct: Number(endPct.toFixed(2)),
    max_speed_mps: Number(maxObservedSpeed.toFixed(3)),
    delivered,
    crashed,
    obstacle_hits: obstacleHits,
  };

  const resp: EngineRunResponse = {
    ok: true,
    error: null,
    summary,
    csv: lines.join('\n'),
  };
  return JSON.stringify(resp);
}

export function mockRunProjectile(configJson: string, projectileJson: string): string {
  try {
    const cfg = JSON.parse(configJson) as Record<string, unknown>;
    const proj = JSON.parse(projectileJson) as Partial<ProjectileConfig>;

    const { heightAt, obstacles } = getWorldSampler(cfg);
    const obsWithBase = obstacles.map((item) => ({ item, baseZ: heightAt(item.x, item.y) }));
    const g = Math.max(
      0.1,
      num(getPath(cfg, ['environment', 'gravity', 'g0']), num(getPath(cfg, ['world', 'gravity_mps2']), 9.80665)),
    );

    const mass = Math.max(0.01, num(proj.mass_kg, 2.0));
    const elevRad = (num(proj.elevation_deg, 45) * Math.PI) / 180;
    const azimRad = (num(proj.azimuth_deg, 0) * Math.PI) / 180;
    const origin = Array.isArray(proj.origin) ? proj.origin : [0, 0, 2];
    const ox = num(origin[0], 0);
    const oy = num(origin[1], 0);
    const ozAgl = num(origin[2], 2);

    const treb = proj.trebuchet;
    let launchSpeed = Math.max(0, num(proj.speed_mps, 60));
    if (treb && treb.enabled) {
      const mCw = Math.max(0.1, num(treb.counterweight_kg, 200));
      const dropH = Math.max(0.1, num(treb.drop_height_m, 4));
      const eff = clamp(num(treb.efficiency, 0.75), 0.05, 1.0);
      const ratio = Math.max(0.5, num(treb.arm_ratio, 4));
      const energy = eff * mCw * g * dropH;
      const effMass = mass + mCw / (ratio * ratio);
      launchSpeed = Math.sqrt((2 * energy) / effMass);
    }

    const dt = clamp(num(proj.dt, 0.02), 0.002, 0.2);
    const maxTime = clamp(num(proj.max_time_s, 60), 0.5, 600);

    let x = ox;
    let y = oy;
    let z = heightAt(ox, oy) + ozAgl;
    const x0 = x;
    const y0 = y;

    const vHoriz = launchSpeed * Math.cos(elevRad);
    const vx = vHoriz * Math.cos(azimRad);
    const vy = vHoriz * Math.sin(azimRad);
    let vz = launchSpeed * Math.sin(elevRad);

    const points: [number, number, number, number][] = [[0, x, y, z]];
    let maxHeight = z;
    let hit: ProjectileHitType = 'timeout';
    let t = 0;

    const maxSteps = Math.ceil(maxTime / dt);
    for (let step = 1; step <= maxSteps; step++) {
      const prevX = x;
      const prevY = y;
      const prevZ = z;
      const prevT = t;

      t = step * dt;
      x += vx * dt;
      y += vy * dt;
      z += vz * dt - 0.5 * g * dt * dt;
      vz -= g * dt;
      if (z > maxHeight) maxHeight = z;

      // Check obstacle impact
      let hitObs = false;
      for (const o of obsWithBase) {
        if (z <= o.baseZ + o.item.height && z >= o.baseZ && footprintDist(o.item, x, y) <= 0.05) {
          hitObs = true;
          break;
        }
      }
      if (hitObs) {
        hit = 'obstacle';
        points.push([Number(t.toFixed(4)), x, y, z]);
        break;
      }

      const groundZ = heightAt(x, y);
      if (z <= groundZ && step > 1) {
        const prevGround = heightAt(prevX, prevY);
        const prevDiff = prevZ - prevGround;
        const curDiff = groundZ - z;
        const frac = prevDiff + curDiff > 1e-9 ? clamp(prevDiff / (prevDiff + curDiff), 0, 1) : 1;
        t = prevT + frac * dt;
        x = prevX + frac * (x - prevX);
        y = prevY + frac * (y - prevY);
        z = heightAt(x, y);
        hit = 'ground';
        points.push([Number(t.toFixed(4)), x, y, z]);
        break;
      }

      points.push([Number(t.toFixed(4)), x, y, z]);
    }

    const impactSpeed = Math.hypot(vx, vy, vz);
    const rangeM = Math.hypot(x - x0, y - y0);

    const resp: ProjectileRunResponse = {
      ok: true,
      error: null,
      hit,
      summary: {
        range_m: Number(rangeM.toFixed(3)),
        flight_time_s: Number(t.toFixed(4)),
        max_height_m: Number(maxHeight.toFixed(3)),
        impact_speed_mps: Number(impactSpeed.toFixed(3)),
        launch_speed_mps: Number(launchSpeed.toFixed(3)),
        landing: [Number(x.toFixed(3)), Number(y.toFixed(3)), Number(z.toFixed(3))],
      },
      points,
    };
    return JSON.stringify(resp);
  } catch (err) {
    const resp: ProjectileRunResponse = {
      ok: false,
      error: err instanceof Error ? err.message : 'Projectile simulation failed',
      summary: null,
      hit: null,
      points: [],
    };
    return JSON.stringify(resp);
  }
}
