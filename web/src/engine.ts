import type {
  EngineMode,
  EngineRunResponse,
  JsonObject,
  ObstacleItem,
  ProjectileConfig,
  ProjectileRunResponse,
} from './types';

interface WorkerReply {
  id: number;
  ok: boolean;
  mode: 'wasm' | 'mock';
  payload?: string;
  error?: string;
}

interface PendingCall {
  resolve: (value: { mode: 'wasm' | 'mock'; payload: string }) => void;
  reject: (reason: Error) => void;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, PendingCall>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const msg = event.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok && typeof msg.payload === 'string') {
        entry.resolve({ mode: msg.mode, payload: msg.payload });
      } else {
        entry.reject(new Error(msg.error ?? 'Unknown worker error'));
      }
    };
    worker.onerror = (event: ErrorEvent) => {
      const err = new Error(event.message || 'Simulation worker crashed');
      for (const entry of pending.values()) {
        entry.reject(err);
      }
      pending.clear();
    };
  }
  return worker;
}

function callWorker(message: Record<string, unknown>): Promise<{ mode: 'wasm' | 'mock'; payload: string }> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ ...message, id });
  });
}

export async function initEngine(): Promise<EngineMode> {
  const res = await callWorker({ type: 'init' });
  return res.mode;
}

export async function fetchDefaultConfig(): Promise<{ mode: 'wasm' | 'mock'; config: JsonObject }> {
  const res = await callWorker({ type: 'default_config' });
  const parsed = JSON.parse(res.payload) as JsonObject;
  return { mode: res.mode, config: parsed };
}

export async function executeSimulation(
  config: JsonObject,
): Promise<{ mode: 'wasm' | 'mock'; response: EngineRunResponse }> {
  const res = await callWorker({
    type: 'run',
    configJson: JSON.stringify(config),
  });
  const parsed = JSON.parse(res.payload) as EngineRunResponse;
  return { mode: res.mode, response: parsed };
}

export interface TerrainGrid {
  size_m: number;
  n: number;
  /** Row-major Z heights: index = iy * n + ix, sampled over [-size/2, size/2]^2. */
  heights: number[];
}

export async function fetchTerrainGrid(config: JsonObject, n = 129): Promise<TerrainGrid | null> {
  const res = await callWorker({ type: 'terrain', configJson: JSON.stringify(config), n });
  const parsed = JSON.parse(res.payload) as Partial<TerrainGrid> & { error?: string };
  if (parsed.error || !parsed.n || !parsed.heights || parsed.heights.length === 0) return null;
  return parsed as TerrainGrid;
}

export async function fetchObstaclesList(config: JsonObject): Promise<ObstacleItem[]> {
  const res = await callWorker({ type: 'obstacles', configJson: JSON.stringify(config) });
  const parsed = JSON.parse(res.payload) as unknown;
  if (!Array.isArray(parsed)) return [];
  return parsed as ObstacleItem[];
}

export async function fetchDefaultProjectileConfig(): Promise<{
  mode: 'wasm' | 'mock';
  config: ProjectileConfig;
}> {
  const res = await callWorker({ type: 'default_projectile_config' });
  const parsed = JSON.parse(res.payload) as ProjectileConfig;
  return { mode: res.mode, config: parsed };
}

export async function executeProjectile(
  config: JsonObject,
  projectile: ProjectileConfig,
): Promise<{ mode: 'wasm' | 'mock'; response: ProjectileRunResponse }> {
  const res = await callWorker({
    type: 'run_projectile',
    configJson: JSON.stringify(config),
    projectileJson: JSON.stringify(projectile),
  });
  const parsed = JSON.parse(res.payload) as ProjectileRunResponse;
  return { mode: res.mode, response: parsed };
}
