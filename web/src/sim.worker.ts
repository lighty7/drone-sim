import {
  mockDefaultConfig,
  mockDefaultProjectileConfig,
  mockObstaclesList,
  mockRun,
  mockRunProjectile,
  mockTerrainGrid,
} from './mockEngine';

interface WasmBindings {
  __missing?: boolean;
  default?: (input?: unknown) => Promise<unknown>;
  default_config?: () => string;
  run?: (configJson: string) => string;
  terrain_grid?: (configJson: string, n: number) => string;
  obstacles_list?: (configJson: string) => string;
  default_projectile_config?: () => string;
  run_projectile?: (configJson: string, projectileJson: string) => string;
}

type WorkerRequest =
  | { id: number; type: 'init' }
  | { id: number; type: 'default_config' }
  | { id: number; type: 'run'; configJson: string }
  | { id: number; type: 'terrain'; configJson: string; n: number }
  | { id: number; type: 'obstacles'; configJson: string }
  | { id: number; type: 'default_projectile_config' }
  | { id: number; type: 'run_projectile'; configJson: string; projectileJson: string };

type WorkerResponse =
  | { id: number; ok: true; mode: 'wasm' | 'mock'; payload: string }
  | { id: number; ok: false; mode: 'wasm' | 'mock'; error: string };

let engineMode: 'wasm' | 'mock' = 'mock';
let wasmApi: {
  default_config: () => string;
  run: (cfg: string) => string;
  terrain_grid?: (cfg: string, n: number) => string;
  obstacles_list?: (cfg: string) => string;
  default_projectile_config?: () => string;
  run_projectile?: (cfg: string, proj: string) => string;
} | null = null;
let initPromise: Promise<'wasm' | 'mock'> | null = null;

async function ensureInitialized(): Promise<'wasm' | 'mock'> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      // @ts-ignore pkg may not exist (resolved by vite plugin)
      const mod = (await import('../../engine/crates/sim-wasm/pkg')) as WasmBindings;
      if (mod.__missing) {
        engineMode = 'mock';
        return engineMode;
      }
      if (typeof mod.default === 'function') {
        await mod.default();
      }
      if (typeof mod.default_config === 'function' && typeof mod.run === 'function') {
        wasmApi = {
          default_config: mod.default_config,
          run: mod.run,
          terrain_grid: typeof mod.terrain_grid === 'function' ? mod.terrain_grid : undefined,
          obstacles_list: typeof mod.obstacles_list === 'function' ? mod.obstacles_list : undefined,
          default_projectile_config:
            typeof mod.default_projectile_config === 'function' ? mod.default_projectile_config : undefined,
          run_projectile: typeof mod.run_projectile === 'function' ? mod.run_projectile : undefined,
        };
        engineMode = 'wasm';
        return engineMode;
      }
    } catch (err) {
      // Fallback to built-in mock simulator when WASM package is unavailable
      console.warn('sim-wasm failed to load, using mock engine:', err);
    }
    wasmApi = null;
    engineMode = 'mock';
    return engineMode;
  })();

  return initPromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    const mode = await ensureInitialized();
    if (req.type === 'init') {
      const resp: WorkerResponse = { id: req.id, ok: true, mode, payload: mode };
      self.postMessage(resp);
      return;
    }

    if (req.type === 'default_config') {
      const jsonStr = wasmApi ? wasmApi.default_config() : mockDefaultConfig();
      const resp: WorkerResponse = { id: req.id, ok: true, mode, payload: jsonStr };
      self.postMessage(resp);
      return;
    }

    if (req.type === 'terrain') {
      const payload = wasmApi?.terrain_grid
        ? wasmApi.terrain_grid(req.configJson, req.n)
        : mockTerrainGrid(req.configJson, req.n);
      const resp: WorkerResponse = { id: req.id, ok: true, mode, payload };
      self.postMessage(resp);
      return;
    }

    if (req.type === 'obstacles') {
      const payload = wasmApi?.obstacles_list
        ? wasmApi.obstacles_list(req.configJson)
        : mockObstaclesList(req.configJson);
      const resp: WorkerResponse = { id: req.id, ok: true, mode, payload };
      self.postMessage(resp);
      return;
    }

    if (req.type === 'default_projectile_config') {
      const payload = wasmApi?.default_projectile_config
        ? wasmApi.default_projectile_config()
        : mockDefaultProjectileConfig();
      const resp: WorkerResponse = { id: req.id, ok: true, mode, payload };
      self.postMessage(resp);
      return;
    }

    if (req.type === 'run_projectile') {
      const payload = wasmApi?.run_projectile
        ? wasmApi.run_projectile(req.configJson, req.projectileJson)
        : mockRunProjectile(req.configJson, req.projectileJson);
      const resp: WorkerResponse = { id: req.id, ok: true, mode, payload };
      self.postMessage(resp);
      return;
    }

    if (req.type === 'run') {
      const resultStr = wasmApi ? wasmApi.run(req.configJson) : mockRun(req.configJson);
      const resp: WorkerResponse = { id: req.id, ok: true, mode, payload: resultStr };
      self.postMessage(resp);
      return;
    }
  } catch (err) {
    const resp: WorkerResponse = {
      id: req.id,
      ok: false,
      mode: engineMode,
      error: err instanceof Error ? err.message : 'Worker execution failed',
    };
    self.postMessage(resp);
  }
};
