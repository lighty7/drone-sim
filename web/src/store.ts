import { create } from 'zustand';
import {
  executeProjectile,
  executeSimulation,
  fetchDefaultConfig,
  fetchDefaultProjectileConfig,
} from './engine';
import { parseTelemetryCsv } from './csv';
import { validateConfigAgainstDefault } from './schema';
import type {
  AppTab,
  CameraMode,
  EditTool,
  EngineMode,
  ForestConfig,
  JsonObject,
  JsonValue,
  ObstacleItem,
  ProjectileConfig,
  ProjectileShot,
  RunDataset,
  TerrainFeature,
} from './types';

const SHOT_COLORS = [
  '#22d3ee',
  '#f59e0b',
  '#10b981',
  '#f43f5e',
  '#a855f7',
  '#3b82f6',
  '#eab308',
  '#ec4899',
];

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isPlainObject(x: unknown): x is JsonObject {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Deep-merge `over` onto `base` (objects only; arrays and leaves are replaced). */
function mergeOntoDefaults(base: JsonObject, over: JsonObject): JsonObject {
  const out: JsonObject = cloneJson(base);
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    out[k] = isPlainObject(b) && isPlainObject(v) ? mergeOntoDefaults(b, v) : cloneJson(v);
  }
  return out;
}

const V2_FALLBACK_DEFAULTS: JsonObject = {
  world: {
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
  mission: {
    avoidance: 'over',
    clearance_m: 5,
  },
};

function ensureV2ConfigShape(cfg: JsonObject): JsonObject {
  // V2_FALLBACK_DEFAULTS is base so WASM-provided values take precedence
  return mergeOntoDefaults(V2_FALLBACK_DEFAULTS, cfg);
}

function getAtPath(obj: JsonObject, path: string[]): JsonValue | undefined {
  let cur: JsonValue = obj;
  for (const key of path) {
    if (isPlainObject(cur)) {
      cur = cur[key];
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
    const clonedChild = isPlainObject(next) ? { ...next } : {};
    cursor[key] = clonedChild;
    cursor = clonedChild;
  }
  cursor[path[path.length - 1]] = value;
  return copy;
}

function readTerrainFeatures(config: JsonObject | null): TerrainFeature[] {
  const raw = config ? getAtPath(config, ['world', 'terrain', 'features']) : undefined;
  return Array.isArray(raw) ? (cloneJson(raw) as unknown as TerrainFeature[]) : [];
}

function readExplicitObstacles(config: JsonObject | null): ObstacleItem[] {
  const raw = config ? getAtPath(config, ['world', 'obstacles']) : undefined;
  return Array.isArray(raw) ? (cloneJson(raw) as unknown as ObstacleItem[]) : [];
}

export interface SimStoreState {
  engineMode: EngineMode;
  activeTab: AppTab;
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
  cameraMode: CameraMode;
  resetViewToken: number;
  topViewToken: number;
  showComparePanel: boolean;

  // Terrain & Obstacle Editor state
  editMode: boolean;
  editTool: EditTool;
  brushRadius: number;
  brushStrength: number;
  placeTreeRadius: number;
  placeTreeHeight: number;
  placeBuildingHalfX: number;
  placeBuildingHalfY: number;
  placeBuildingHeight: number;
  placeBoxHalfX: number;
  placeBoxHalfY: number;
  placeBoxHeight: number;
  placeCylinderRadius: number;
  placeCylinderHeight: number;
  selectedObstacleIndex: number | null;

  // Projectile Tab state
  defaultProjectileConfig: ProjectileConfig | null;
  projectileConfig: ProjectileConfig | null;
  isLaunchingProjectile: boolean;
  projectileError: string | null;
  shots: ProjectileShot[];
  shotCounter: number;
  activeShotId: string | null;
  shotTime: number;
  isPlayingShot: boolean;

  bootstrap: () => Promise<void>;
  setActiveTab: (tab: AppTab) => void;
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
  setCameraMode: (mode: CameraMode) => void;
  triggerResetView: () => void;
  triggerTopDown: () => void;
  setShowComparePanel: (show: boolean) => void;
  clearErrors: () => void;

  // Editor actions
  setEditMode: (enabled: boolean) => void;
  setEditTool: (tool: EditTool) => void;
  setBrushRadius: (r: number) => void;
  setBrushStrength: (s: number) => void;
  setPlaceSize: (field: string, value: number) => void;
  setSelectedObstacleIndex: (idx: number | null) => void;
  appendTerrainFeature: (feature: TerrainFeature) => number;
  updateTerrainFeatureAt: (index: number, feature: TerrainFeature) => void;
  undoTerrainFeature: () => void;
  clearTerrainFeatures: () => void;
  addObstacle: (obs: ObstacleItem) => void;
  removeObstacle: (index: number) => void;
  clearExplicitObstacles: () => void;
  updateForest: (patch: Partial<ForestConfig>) => void;
  regenerateForest: () => void;
  setPickupXY: (x: number, y: number) => void;
  setDropoffXY: (x: number, y: number) => void;

  // Projectile actions
  setProjectileConfig: (cfg: ProjectileConfig) => void;
  resetProjectileConfig: () => void;
  setProjectileAzimuth: (deg: number) => void;
  launchProjectile: () => Promise<void>;
  selectShot: (id: string) => void;
  deleteShot: (id: string) => void;
  clearShots: () => void;
  setShotTime: (t: number) => void;
  setIsPlayingShot: (playing: boolean) => void;
}

export const useSimStore = create<SimStoreState>((set, get) => ({
  engineMode: 'initializing',
  activeTab: 'sim',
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
  cameraMode: 'orbit',
  resetViewToken: 0,
  topViewToken: 0,
  showComparePanel: false,

  editMode: false,
  editTool: 'raise',
  brushRadius: 60,
  brushStrength: 12,
  placeTreeRadius: 3.5,
  placeTreeHeight: 16,
  placeBuildingHalfX: 12,
  placeBuildingHalfY: 10,
  placeBuildingHeight: 30,
  placeBoxHalfX: 6,
  placeBoxHalfY: 6,
  placeBoxHeight: 12,
  placeCylinderRadius: 6,
  placeCylinderHeight: 24,
  selectedObstacleIndex: null,

  defaultProjectileConfig: null,
  projectileConfig: null,
  isLaunchingProjectile: false,
  projectileError: null,
  shots: [],
  shotCounter: 0,
  activeShotId: null,
  shotTime: 0,
  isPlayingShot: false,

  bootstrap: async () => {
    try {
      const [{ mode, config }, projRes] = await Promise.all([
        fetchDefaultConfig(),
        fetchDefaultProjectileConfig(),
      ]);
      const normalized = ensureV2ConfigShape(config);
      set({
        engineMode: mode,
        defaultConfig: cloneJson(normalized),
        config: cloneJson(normalized),
        defaultProjectileConfig: cloneJson(projRes.config),
        projectileConfig: cloneJson(projRes.config),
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

  setActiveTab: (tab) =>
    set((s) => ({
      activeTab: tab,
      isPlaying: tab === 'sim' ? s.isPlaying : false,
      isPlayingShot: tab === 'projectile' ? s.isPlayingShot : false,
    })),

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
      selectedObstacleIndex: null,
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
        selectedObstacleIndex: null,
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

  setFollowCam: (follow) =>
    set((s) => ({
      followCam: follow,
      cameraMode: follow ? 'follow' : s.cameraMode === 'follow' ? 'orbit' : s.cameraMode,
    })),

  setCameraMode: (mode) =>
    set((s) => ({
      cameraMode: mode,
      followCam: mode === 'follow',
      topViewToken: mode === 'top' ? s.topViewToken + 1 : s.topViewToken,
    })),

  triggerResetView: () =>
    set((s) => ({
      cameraMode: 'orbit',
      followCam: false,
      resetViewToken: s.resetViewToken + 1,
    })),

  triggerTopDown: () =>
    set((s) => ({
      cameraMode: 'top',
      followCam: false,
      topViewToken: s.topViewToken + 1,
    })),

  setShowComparePanel: (show) => set({ showComparePanel: show }),
  clearErrors: () => set({ runError: null, validationErrors: [], projectileError: null }),

  setEditMode: (enabled) => set({ editMode: enabled }),
  setEditTool: (tool) =>
    set({
      editTool: tool,
      selectedObstacleIndex: tool === 'select_obstacle' ? get().selectedObstacleIndex : null,
    }),
  setBrushRadius: (r) => set({ brushRadius: r }),
  setBrushStrength: (s) => set({ brushStrength: s }),
  setPlaceSize: (field, value) => {
    const allowed = new Set([
      'placeTreeRadius',
      'placeTreeHeight',
      'placeBuildingHalfX',
      'placeBuildingHalfY',
      'placeBuildingHeight',
      'placeBoxHalfX',
      'placeBoxHalfY',
      'placeBoxHeight',
      'placeCylinderRadius',
      'placeCylinderHeight',
    ]);
    if (allowed.has(field)) {
      set({ [field]: value } as Partial<SimStoreState>);
    }
  },
  setSelectedObstacleIndex: (idx) => set({ selectedObstacleIndex: idx }),

  appendTerrainFeature: (feature) => {
    const { config } = get();
    if (!config) return -1;
    const features = readTerrainFeatures(config);
    features.push(feature);
    set({
      config: setAtPath(config, ['world', 'terrain', 'features'], features as unknown as JsonValue),
      validationErrors: [],
    });
    return features.length - 1;
  },

  updateTerrainFeatureAt: (index, feature) => {
    const { config } = get();
    if (!config) return;
    const features = readTerrainFeatures(config);
    if (index < 0 || index >= features.length) return;
    features[index] = feature;
    set({
      config: setAtPath(config, ['world', 'terrain', 'features'], features as unknown as JsonValue),
      validationErrors: [],
    });
  },

  undoTerrainFeature: () => {
    const { config } = get();
    if (!config) return;
    const features = readTerrainFeatures(config);
    if (features.length === 0) return;
    features.pop();
    set({
      config: setAtPath(config, ['world', 'terrain', 'features'], features as unknown as JsonValue),
      validationErrors: [],
    });
  },

  clearTerrainFeatures: () => {
    const { config } = get();
    if (!config) return;
    set({
      config: setAtPath(config, ['world', 'terrain', 'features'], []),
      validationErrors: [],
    });
  },

  addObstacle: (obs) => {
    const { config } = get();
    if (!config) return;
    const list = readExplicitObstacles(config);
    list.push(obs);
    set({
      config: setAtPath(config, ['world', 'obstacles'], list as unknown as JsonValue),
      selectedObstacleIndex: list.length - 1,
      validationErrors: [],
    });
  },

  removeObstacle: (index) => {
    const { config, selectedObstacleIndex } = get();
    if (!config) return;
    const list = readExplicitObstacles(config);
    if (index < 0 || index >= list.length) return;
    list.splice(index, 1);
    let nextSelected: number | null = selectedObstacleIndex;
    if (selectedObstacleIndex === index) nextSelected = null;
    else if (selectedObstacleIndex !== null && selectedObstacleIndex > index) {
      nextSelected = selectedObstacleIndex - 1;
    }
    set({
      config: setAtPath(config, ['world', 'obstacles'], list as unknown as JsonValue),
      selectedObstacleIndex: nextSelected,
      validationErrors: [],
    });
  },

  clearExplicitObstacles: () => {
    const { config } = get();
    if (!config) return;
    set({
      config: setAtPath(config, ['world', 'obstacles'], []),
      selectedObstacleIndex: null,
      validationErrors: [],
    });
  },

  updateForest: (patch) => {
    const { config } = get();
    if (!config) return;
    const cur = getAtPath(config, ['world', 'forest']);
    const merged: JsonObject = {
      ...(isPlainObject(cur) ? cur : {}),
      ...(patch as unknown as JsonObject),
    };
    set({
      config: setAtPath(config, ['world', 'forest'], merged),
      validationErrors: [],
    });
  },

  regenerateForest: () => {
    const { config } = get();
    if (!config) return;
    const cur = getAtPath(config, ['world', 'forest']);
    const nextSeed = Math.floor(Math.random() * 999999) + 1;
    const merged: JsonObject = {
      ...(isPlainObject(cur) ? cur : {}),
      enabled: true,
      seed: nextSeed,
    };
    set({
      config: setAtPath(config, ['world', 'forest'], merged),
      validationErrors: [],
    });
  },

  setPickupXY: (x, y) => {
    const { config } = get();
    if (!config) return;
    const rx = Number(x.toFixed(1));
    const ry = Number(y.toFixed(1));
    let next = setAtPath(config, ['mission', 'start_xy'], [rx, ry]);
    // Also update legacy pickup_x_m / pickup_y_m if present
    if (getAtPath(next, ['mission', 'pickup_x_m']) !== undefined) {
      next = setAtPath(next, ['mission', 'pickup_x_m'], rx);
      next = setAtPath(next, ['mission', 'pickup_y_m'], ry);
    }
    set({ config: next, validationErrors: [] });
  },

  setDropoffXY: (x, y) => {
    const { config } = get();
    if (!config) return;
    const rx = Number(x.toFixed(1));
    const ry = Number(y.toFixed(1));
    const rawWps = getAtPath(config, ['mission', 'waypoints']);
    const takeoffAgl = getAtPath(config, ['mission', 'takeoff_alt_agl']);
    const defaultAlt = typeof takeoffAgl === 'number' && Number.isFinite(takeoffAgl) ? takeoffAgl : 20;

    let nextWps: JsonValue[];
    if (Array.isArray(rawWps) && rawWps.length > 0) {
      nextWps = cloneJson(rawWps);
      const last = nextWps[nextWps.length - 1];
      const alt = Array.isArray(last) && typeof last[2] === 'number' ? last[2] : defaultAlt;
      nextWps[nextWps.length - 1] = [rx, ry, alt];
    } else {
      nextWps = [[rx, ry, defaultAlt]];
    }

    let next = setAtPath(config, ['mission', 'waypoints'], nextWps);
    if (getAtPath(next, ['mission', 'dropoff_x_m']) !== undefined) {
      next = setAtPath(next, ['mission', 'dropoff_x_m'], rx);
      next = setAtPath(next, ['mission', 'dropoff_y_m'], ry);
    }
    set({ config: next, validationErrors: [] });
  },

  setProjectileConfig: (cfg) => set({ projectileConfig: cfg, projectileError: null }),

  resetProjectileConfig: () => {
    const { defaultProjectileConfig } = get();
    if (!defaultProjectileConfig) return;
    set({
      projectileConfig: cloneJson(defaultProjectileConfig),
      projectileError: null,
    });
  },

  setProjectileAzimuth: (deg) => {
    const { projectileConfig } = get();
    if (!projectileConfig) return;
    set({
      projectileConfig: {
        ...projectileConfig,
        azimuth_deg: Number(deg.toFixed(2)),
      },
    });
  },

  launchProjectile: async () => {
    const { config, projectileConfig, isLaunchingProjectile, shotCounter } = get();
    if (!config || !projectileConfig || isLaunchingProjectile) return;
    set({ isLaunchingProjectile: true, projectileError: null });
    try {
      const { mode, response } = await executeProjectile(config, projectileConfig);
      set({ engineMode: mode });
      if (!response.ok || !response.summary || !response.hit) {
        set({
          isLaunchingProjectile: false,
          projectileError: response.error ?? 'Projectile launch failed',
        });
        return;
      }
      const nextIndex = shotCounter + 1;
      const color = SHOT_COLORS[(nextIndex - 1) % SHOT_COLORS.length];
      const shot: ProjectileShot = {
        id: `shot-${Date.now()}-${nextIndex}`,
        index: nextIndex,
        color,
        config: cloneJson(projectileConfig),
        summary: response.summary,
        hit: response.hit,
        points: response.points,
      };
      set((s) => ({
        isLaunchingProjectile: false,
        shots: [...s.shots, shot],
        shotCounter: nextIndex,
        activeShotId: shot.id,
        shotTime: 0,
        isPlayingShot: true,
      }));
    } catch (err) {
      set({
        isLaunchingProjectile: false,
        projectileError: err instanceof Error ? err.message : 'Projectile simulation failed',
      });
    }
  },

  selectShot: (id) => {
    const shot = get().shots.find((s) => s.id === id);
    if (!shot) return;
    set({
      activeShotId: id,
      shotTime: 0,
      isPlayingShot: true,
    });
  },

  deleteShot: (id) => {
    set((s) => {
      const nextShots = s.shots.filter((sh) => sh.id !== id);
      const nextActive =
        s.activeShotId === id
          ? nextShots.length > 0
            ? nextShots[nextShots.length - 1].id
            : null
          : s.activeShotId;
      return {
        shots: nextShots,
        activeShotId: nextActive,
        shotTime: nextActive ? s.shotTime : 0,
        isPlayingShot: nextActive ? s.isPlayingShot : false,
      };
    });
  },

  clearShots: () =>
    set({
      shots: [],
      activeShotId: null,
      shotTime: 0,
      isPlayingShot: false,
    }),

  setShotTime: (t) => set({ shotTime: t }),
  setIsPlayingShot: (playing) => set({ isPlayingShot: playing }),
}));
