/* tslint:disable */
/* eslint-disable */

/**
 * Returns the default simulation configuration as pretty JSON.
 */
export function default_config(): string;

/**
 * Default projectile configuration as pretty JSON.
 */
export function default_projectile_config(): string;

/**
 * All effective obstacles (explicit + forest) as a JSON array, for rendering.
 */
export function obstacles_list(config_json: string): string;

/**
 * Runs the simulation from `config_json` and returns JSON `{ ok, error, summary, csv }`.
 */
export function run(config_json: string): string;

/**
 * Runs a projectile flight; returns JSON `{ok,error,summary,hit,points}`.
 */
export function run_projectile(config_json: string, projectile_json: string): string;

/**
 * Samples the terrain heightmap on an n x n grid centered on the origin (for rendering).
 * Returns JSON `{ size_m, n, heights }`, or `{"error": ...}` on invalid config.
 */
export function terrain_grid(config_json: string, n: number): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly default_config: () => [number, number];
    readonly default_projectile_config: () => [number, number];
    readonly obstacles_list: (a: number, b: number) => [number, number];
    readonly run: (a: number, b: number) => [number, number];
    readonly run_projectile: (a: number, b: number, c: number, d: number) => [number, number];
    readonly terrain_grid: (a: number, b: number, c: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
