import type { EngineRunResponse, JsonObject, RunSummary } from './types';

export const CSV_HEADER =
  't,x,y,z,vx,vy,vz,qw,qx,qy,qz,w1,w2,w3,w4,thrust_n,power_w,battery_wh,battery_pct,wind_x,wind_y,wind_z,rho';

export function mockDefaultConfigObject(): JsonObject {
  return {
    world: {
      size_x_m: 1000,
      size_y_m: 1000,
      ground_z_m: 0,
      gravity_mps2: 9.80665,
    },
    environment: {
      atmosphere: {
        model: 'exponential',
        rho0_kgm3: 1.225,
        scale_height_m: 8500,
        temperature_c: 15,
      },
      wind: {
        model: 'constant',
        vx_mps: 2.0,
        vy_mps: -1.0,
        vz_mps: 0.0,
        turbulence_mps: 0.35,
      },
    },
    drone: {
      mass_kg: 2.8,
      payload_mass_kg: 0.7,
      arm_length_m: 0.28,
      drag_area_m2: 0.085,
      propulsion: {
        model: 'quadratic',
        k_thrust: 1.45e-5,
        k_torque: 2.4e-7,
        max_rpm: 12000,
        rotor_efficiency: 0.78,
      },
      battery: {
        capacity_wh: 180,
        initial_pct: 100,
        voltage_v: 22.2,
        avionics_power_w: 14,
      },
    },
    controller: {
      mode: 'cascaded_pid',
      max_speed_mps: 16,
      max_ascent_mps: 5,
      max_descent_mps: 3.5,
      max_tilt_deg: 28,
      pos_kp: 1.2,
      vel_kp: 2.4,
      att_kp: 6.0,
    },
    mission: {
      pickup_x_m: -250,
      pickup_y_m: -120,
      pickup_z_m: 0,
      dropoff_x_m: 250,
      dropoff_y_m: -120,
      dropoff_z_m: 0,
      cruise_alt_m: 45,
      hover_time_s: 4.0,
      drop_payload_at_dropoff: true,
    },
    sim: {
      dt_s: 0.05,
      max_time_s: 180,
      output_rate_hz: 10,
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

function num(obj: unknown, fallback: number): number {
  return typeof obj === 'number' && Number.isFinite(obj) ? obj : fallback;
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

function smoothstepDeriv01(u: number): number {
  if (u <= 0 || u >= 1) return 0;
  return 6 * u * (1 - u);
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

  // Desired forward direction in horizontal plane
  const xcX = Math.cos(yawRad);
  const xcY = Math.sin(yawRad);
  const xcZ = 0;

  // by = normalize(bz x xc)
  let byX = bzY * xcZ - bzZ * xcY;
  let byY = bzZ * xcX - bzX * xcZ;
  let byZ = bzX * xcY - bzY * xcX;
  const byMag = Math.hypot(byX, byY, byZ) || 1;
  byX /= byMag;
  byY /= byMag;
  byZ /= byMag;

  // bx = by x bz
  const bxX = byY * bzZ - byZ * bzY;
  const bxY = byZ * bzX - byX * bzZ;
  const bxZ = byX * bzY - byY * bzX;

  // Rotation matrix columns: [bx, by, bz]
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

  const g = num(getPath(cfg, ['world', 'gravity_mps2']), 9.80665);
  const rho0 = num(getPath(cfg, ['environment', 'atmosphere', 'rho0_kgm3']), 1.225);
  const scaleH = Math.max(100, num(getPath(cfg, ['environment', 'atmosphere', 'scale_height_m']), 8500));
  const windBaseX = num(getPath(cfg, ['environment', 'wind', 'vx_mps']), 2.0);
  const windBaseY = num(getPath(cfg, ['environment', 'wind', 'vy_mps']), -1.0);
  const windBaseZ = num(getPath(cfg, ['environment', 'wind', 'vz_mps']), 0.0);
  const turb = Math.max(0, num(getPath(cfg, ['environment', 'wind', 'turbulence_mps']), 0.35));

  const dryMass = num(getPath(cfg, ['drone', 'mass_kg']), 2.8);
  const payloadMass = Math.max(0, num(getPath(cfg, ['drone', 'payload_mass_kg']), 0.7));
  const armLen = Math.max(0.1, num(getPath(cfg, ['drone', 'arm_length_m']), 0.28));
  const dragArea = Math.max(0.005, num(getPath(cfg, ['drone', 'drag_area_m2']), 0.085));
  const kThrust = Math.max(1e-8, num(getPath(cfg, ['drone', 'propulsion', 'k_thrust']), 1.45e-5));
  const rotorEff = clamp(num(getPath(cfg, ['drone', 'propulsion', 'rotor_efficiency']), 0.78), 0.15, 0.99);
  const maxRpm = Math.max(1000, num(getPath(cfg, ['drone', 'propulsion', 'max_rpm']), 12000));
  const maxOmega = (maxRpm * 2 * Math.PI) / 60;

  const capWh = num(getPath(cfg, ['drone', 'battery', 'capacity_wh']), 180);
  const initPct = clamp(num(getPath(cfg, ['drone', 'battery', 'initial_pct']), 100), 0, 100);
  const avionicsW = Math.max(0, num(getPath(cfg, ['drone', 'battery', 'avionics_power_w']), 14));

  const maxSpeed = Math.max(1, num(getPath(cfg, ['controller', 'max_speed_mps']), 16));
  const maxAscent = Math.max(0.5, num(getPath(cfg, ['controller', 'max_ascent_mps']), 5));
  const maxDescent = Math.max(0.5, num(getPath(cfg, ['controller', 'max_descent_mps']), 3.5));

  const px = num(getPath(cfg, ['mission', 'pickup_x_m']), -250);
  const py = num(getPath(cfg, ['mission', 'pickup_y_m']), -120);
  const pz = num(getPath(cfg, ['mission', 'pickup_z_m']), 0);
  const dx = num(getPath(cfg, ['mission', 'dropoff_x_m']), 250);
  const dy = num(getPath(cfg, ['mission', 'dropoff_y_m']), -120);
  const dz = num(getPath(cfg, ['mission', 'dropoff_z_m']), 0);
  const cruiseAlt = Math.max(Math.max(pz, dz) + 2, num(getPath(cfg, ['mission', 'cruise_alt_m']), 45));
  const hoverTotal = Math.max(0.5, num(getPath(cfg, ['mission', 'hover_time_s']), 4.0));

  const dt = num(getPath(cfg, ['sim', 'dt_s']), 0.05);
  const maxTime = num(getPath(cfg, ['sim', 'max_time_s']), 180);
  const outHz = clamp(num(getPath(cfg, ['sim', 'output_rate_hz']), 10), 1, 100);

  if (dryMass <= 0 || capWh <= 0 || dt <= 0 || maxTime <= 0) {
    const resp: EngineRunResponse = {
      ok: false,
      error: 'Invalid physical parameter: mass_kg, capacity_wh, dt_s, and max_time_s must be > 0.',
      summary: null,
      csv: '',
    };
    return JSON.stringify(resp);
  }

  const totalMass = dryMass + payloadMass;
  const horizDist = Math.hypot(dx - px, dy - py);
  const heading = horizDist > 1e-4 ? Math.atan2(dy - py, dx - px) : 0;

  // Phase durations
  const climbDist = Math.max(1, cruiseAlt - pz);
  const tClimb = Math.max(2.0, (1.5 * climbDist) / maxAscent);
  const tHover1 = Math.max(0.5, hoverTotal * 0.5);
  const tCruise = horizDist > 0.5 ? Math.max(3.0, (1.5 * horizDist) / maxSpeed) : 0.5;
  const tHover2 = Math.max(0.5, hoverTotal * 0.5);
  const descendDist = Math.max(1, cruiseAlt - dz);
  const tDescend = Math.max(2.0, (1.5 * descendDist) / maxDescent);

  const tEndClimb = tClimb;
  const tEndHover1 = tEndClimb + tHover1;
  const tEndCruise = tEndHover1 + tCruise;
  const tEndHover2 = tEndCruise + tHover2;
  const tTotalMission = tEndHover2 + tDescend;
  const tLimit = Math.min(maxTime, tTotalMission);

  const sampleDt = 1 / outHz;
  const rotorDiskArea = 4 * Math.PI * Math.pow(armLen * 0.45, 2);
  let batteryWh = (capWh * initPct) / 100;
  const startBatteryWh = batteryWh;

  const lines: string[] = [CSV_HEADER];
  let prevX = px;
  let prevY = py;
  let prevZ = pz;
  let totalDist = 0;
  let maxObservedSpeed = 0;
  let delivered = false;

  const steps = Math.max(2, Math.floor(tLimit / sampleDt));
  for (let i = 0; i <= steps; i++) {
    const t = i === steps ? tLimit : i * sampleDt;

    let x = px;
    let y = py;
    let z = pz;
    let vx = 0;
    let vy = 0;
    let vz = 0;
    let ax = 0;
    let ay = 0;
    let az = 0;

    if (t <= tEndClimb) {
      const u = t / tClimb;
      z = pz + (cruiseAlt - pz) * smoothstep01(u);
      vz = ((cruiseAlt - pz) * smoothstepDeriv01(u)) / tClimb;
      az = ((cruiseAlt - pz) * (6 - 12 * u)) / (tClimb * tClimb);
    } else if (t <= tEndHover1) {
      z = cruiseAlt;
    } else if (t <= tEndCruise) {
      const u = (t - tEndHover1) / tCruise;
      const s = smoothstep01(u);
      const ds = smoothstepDeriv01(u) / tCruise;
      const dds = (6 - 12 * u) / (tCruise * tCruise);
      x = px + (dx - px) * s;
      y = py + (dy - py) * s;
      z = cruiseAlt;
      vx = (dx - px) * ds;
      vy = (dy - py) * ds;
      ax = (dx - px) * dds;
      ay = (dy - py) * dds;
    } else if (t <= tEndHover2) {
      x = dx;
      y = dy;
      z = cruiseAlt;
    } else {
      const u = (t - tEndHover2) / tDescend;
      x = dx;
      y = dy;
      z = cruiseAlt + (dz - cruiseAlt) * smoothstep01(u);
      vz = ((dz - cruiseAlt) * smoothstepDeriv01(u)) / tDescend;
      az = ((dz - cruiseAlt) * (6 - 12 * u)) / (tDescend * tDescend);
    }

    if (i > 0) {
      totalDist += Math.hypot(x - prevX, y - prevY, z - prevZ);
    }
    prevX = x;
    prevY = y;
    prevZ = z;

    const speed = Math.hypot(vx, vy, vz);
    if (speed > maxObservedSpeed) maxObservedSpeed = speed;

    const rho = rho0 * Math.exp(-Math.max(0, z) / scaleH);
    const wx = windBaseX + turb * Math.sin(0.7 * t + 0.02 * x);
    const wy = windBaseY + turb * Math.cos(0.55 * t + 0.02 * y);
    const wz = windBaseZ + 0.3 * turb * Math.sin(1.1 * t);

    const vrx = vx - wx;
    const vry = vy - wy;
    const vrz = vz - wz;
    const vrMag = Math.hypot(vrx, vry, vrz);
    const dragFactor = 0.5 * rho * dragArea * vrMag;
    const fDragX = -dragFactor * vrx;
    const fDragY = -dragFactor * vry;
    const fDragZ = -dragFactor * vrz;

    const fxReq = totalMass * ax - fDragX;
    const fyReq = totalMass * ay - fDragY;
    const fzReq = Math.max(0.5, totalMass * (g + az) - fDragZ);
    const thrustN = Math.hypot(fxReq, fyReq, fzReq);

    const [qw, qx, qy, qz] = quatFromThrustAndYaw(fxReq, fyReq, fzReq, heading);

    // Rotor angular speeds (rad/s)
    const omegaBase = Math.min(maxOmega, Math.sqrt(thrustN / (4 * kThrust)));
    const pitchTiltBias = clamp((fxReq * Math.cos(heading) + fyReq * Math.sin(heading)) / (thrustN + 1), -0.15, 0.15);
    const rollTiltBias = clamp((-fxReq * Math.sin(heading) + fyReq * Math.cos(heading)) / (thrustN + 1), -0.15, 0.15);
    const w1 = clamp(omegaBase * (1 - pitchTiltBias + rollTiltBias), 0, maxOmega);
    const w2 = clamp(omegaBase * (1 - pitchTiltBias - rollTiltBias), 0, maxOmega);
    const w3 = clamp(omegaBase * (1 + pitchTiltBias - rollTiltBias), 0, maxOmega);
    const w4 = clamp(omegaBase * (1 + pitchTiltBias + rollTiltBias), 0, maxOmega);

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

    if (batteryWh <= 0) {
      break;
    }
  }

  delivered = tLimit >= tTotalMission - 1e-3 && batteryWh > 0;
  const endPct = (batteryWh / capWh) * 100;
  const summary: RunSummary = {
    duration_s: Number(tLimit.toFixed(3)),
    distance_m: Number(totalDist.toFixed(2)),
    energy_wh: Number((startBatteryWh - batteryWh).toFixed(3)),
    battery_end_pct: Number(endPct.toFixed(2)),
    max_speed_mps: Number(maxObservedSpeed.toFixed(3)),
    delivered,
  };

  const resp: EngineRunResponse = {
    ok: true,
    error: null,
    summary,
    csv: lines.join('\n'),
  };
  return JSON.stringify(resp);
}
