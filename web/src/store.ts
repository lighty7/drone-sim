import { create } from 'zustand';
import { executeSimulation, fetchDefaultConfig } from './engine';
import { parseTelemetryCsv } from './csv';
import { validateConfigAgainstDefault } from './schema';
import type { EngineMode, JsonObject, JsonValue, RunDataset } from './types';

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Deep-merge `over` onto `base` (objects only; arrays and leaves are replaced). */
function mergeOntoDefaults(base: JsonObject, over: JsonObject): JsonObject {
  const out: JsonObject = cloneJson(base);
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    const isObj = (x: unknown): x is JsonObject =>
      typeof x === 'object' && x !== null && !Array.isArray(x);
    out[k] = isObj(b) && isObj(v) ? mergeOntoDefaults(b, v) : cloneJson(v);
  }
  return out;
}

function getAtPath(obj: JsonObject, path: string[]): JsonValue | undefined {
  let cur: JsonValue = obj;
  for (const key of path) {
    if (typeof cur === 'object' && cur !== null && !Array.isArray(cur)) {
      cur = (cur as JsonObject)[key];
    } else {
      return undefined;
    }
  }
  return cur;
}

function setAtPath(obj: JsonObject, path: string[], value: JsonValue): JsonObject {
  if (path.length === 0) return obj;
  const copy: JsonObject = { ...obj };
  let cursor: JsonObject = copy;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    const next = cursor[key];
    const clonedChild =
      typeof next === 'object' && next !== null && !Array.isArray(next)
        ? { ...(next as JsonObject) }
        : {};
    cursor[key] = clonedChild;
    cursor = clonedChild;
  }
  cursor[path[path.length - 1]] = value;
  return copy;
}

export interface SimStoreState {
  engineMode: EngineMode;
  defaultConfig: JsonObject | null;
  config: JsonObject | null;
  validationErrors: string[];
  runError: string | null;
  isRunning: boolean;
  runA: RunDataset | null;
  runB: RunDataset | null;
  currentTime: number;
  isPlaying: boolean;
  playbackSpeed: number;
  followCam: boolean;
  showComparePanel: boolean;

  bootstrap: () => Promise<void>;
  updateLeaf: (path: string[], value: JsonValue) => void;
  resetLeaf: (path: string[]) => void;
  resetAllConfig: () => void;
  importConfigJson: (rawJson: string) => void;
  runSimulation: () => Promise<void>;
  loadCsvAsRun: (slot: 'A' | 'B', csvText: string, filename: string) => void;
  pinRunAToB: () => void;
  clearRunB: () => void;
  setCurrentTime: (t: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setPlaybackSpeed: (speed: number) => void;
  setFollowCam: (follow: boolean) => void;
  setShowComparePanel: (show: boolean) => void;
  clearErrors: () => void;
}

export const useSimStore = create<SimStoreState>((set, get) => ({
  engineMode: 'initializing',
  defaultConfig: null,
  config: null,
  validationErrors: [],
  runError: null,
  isRunning: false,
  runA: null,
  runB: null,
  currentTime: 0,
  isPlaying: false,
  playbackSpeed: 1,
  followCam: false,
  showComparePanel: false,

  bootstrap: async () => {
    try {
      const { mode, config } = await fetchDefaultConfig();
      set({
        engineMode: mode,
        defaultConfig: cloneJson(config),
        config: cloneJson(config),
        validationErrors: [],
        runError: null,
      });
      await get().runSimulation();
    } catch (err) {
      set({
        engineMode: 'mock',
        runError: err instanceof Error ? err.message : 'Failed to initialize engine',
      });
    }
  },

  updateLeaf: (path, value) => {
    const { config } = get();
    if (!config) return;
    set({
      config: setAtPath(config, path, value),
      validationErrors: [],
    });
  },

  resetLeaf: (path) => {
    const { config, defaultConfig } = get();
    if (!config || !defaultConfig) return;
    const defVal = getAtPath(defaultConfig, path);
    if (defVal === undefined) return;
    set({
      config: setAtPath(config, path, cloneJson(defVal)),
      validationErrors: [],
    });
  },

  resetAllConfig: () => {
    const { defaultConfig } = get();
    if (!defaultConfig) return;
    set({
      config: cloneJson(defaultConfig),
      validationErrors: [],
      runError: null,
    });
  },

  importConfigJson: (rawJson) => {
    const { defaultConfig } = get();
    if (!defaultConfig) return;
    try {
      const parsed = JSON.parse(rawJson) as unknown;
      const check = validateConfigAgainstDefault(parsed, defaultConfig);
      if (!check.valid) {
        set({
          validationErrors: check.errors,
          runError: `Config import failed Ajv validation (${check.errors.length} issue${check.errors.length === 1 ? '' : 's'}).`,
        });
        return;
      }
      set({
        config: mergeOntoDefaults(defaultConfig, parsed as JsonObject),
        validationErrors: [],
        runError: null,
      });
    } catch (err) {
      set({
        runError: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON file',
      });
    }
  },

  runSimulation: async () => {
    const { config, defaultConfig, isRunning } = get();
    if (!config || isRunning) return;

    if (defaultConfig) {
      const check = validateConfigAgainstDefault(config, defaultConfig);
      if (!check.valid) {
        set({
          validationErrors: check.errors,
          runError: 'Configuration validation failed before simulation run.',
        });
        return;
      }
    }

    set({ isRunning: true, runError: null, validationErrors: [] });
    try {
      const { mode, response } = await executeSimulation(config);
      set({ engineMode: mode });
      if (!response.ok) {
        set({
          isRunning: false,
          runError: response.error ?? 'Simulation returned an error',
        });
        return;
      }
      const dataset = parseTelemetryCsv(response.csv, 'Run A (Sim)', 'sim', response.summary);
      set({
        isRunning: false,
        runA: dataset,
        currentTime: dataset.rows[0]?.t ?? 0,
        isPlaying: false,
      });
    } catch (err) {
      set({
        isRunning: false,
        runError: err instanceof Error ? err.message : 'Simulation failed',
      });
    }
  },

  loadCsvAsRun: (slot, csvText, filename) => {
    try {
      const dataset = parseTelemetryCsv(csvText, `${slot}: ${filename}`, 'csv');
      if (slot === 'A') {
        set({
          runA: dataset,
          currentTime: dataset.rows[0]?.t ?? 0,
          isPlaying: false,
          runError: null,
        });
      } else {
        set({
          runB: dataset,
          showComparePanel: true,
          runError: null,
        });
      }
    } catch (err) {
      set({
        runError: err instanceof Error ? err.message : `Failed to load CSV for Run ${slot}`,
      });
    }
  },

  pinRunAToB: () => {
    const { runA } = get();
    if (!runA) return;
    set({
      runB: {
        ...runA,
        id: `pin-${Date.now()}`,
        label: 'Run B (Baseline)',
      },
      showComparePanel: true,
    });
  },

  clearRunB: () => {
    set({ runB: null, showComparePanel: false });
  },

  setCurrentTime: (t) => set({ currentTime: t }),
  setIsPlaying: (playing) => set({ isPlaying: playing }),
  togglePlay: () => set((s) => ({ isPlaying: !s.isPlaying })),
  setPlaybackSpeed: (speed) => set({ playbackSpeed: speed }),
  setFollowCam: (follow) => set({ followCam: follow }),
  setShowComparePanel: (show) => set({ showComparePanel: show }),
  clearErrors: () => set({ runError: null, validationErrors: [] }),
}));
