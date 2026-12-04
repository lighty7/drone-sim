import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WASM_PKG_SPECIFIER = '../../engine/crates/sim-wasm/pkg';
const VIRTUAL_FALLBACK_ID = '\0sim-wasm-fallback';

function optionalWasmPkgPlugin(): Plugin {
  return {
    name: 'optional-wasm-pkg',
    resolveId(source) {
      if (source === WASM_PKG_SPECIFIER) {
        const pkgDir = path.resolve(__dirname, '../engine/crates/sim-wasm/pkg');
        const candidates = ['sim_wasm.js', 'index.js'];
        for (const entry of candidates) {
          const fullPath = path.join(pkgDir, entry);
          if (fs.existsSync(fullPath)) {
            return fullPath;
          }
        }
        return VIRTUAL_FALLBACK_ID;
      }
      return null;
    },
    load(id) {
      if (id === VIRTUAL_FALLBACK_ID) {
        return 'export const __missing = true;\nexport default async function init() { throw new Error("WASM package not built"); }\n';
      }
      return null;
    },
  };
}

export default defineConfig({
  // Relative asset URLs so dist/ works when hosted under any sub-path.
  base: './',
  plugins: [optionalWasmPkgPlugin(), react()],
  worker: {
    plugins: () => [optionalWasmPkgPlugin()],
    format: 'es',
  },
  server: {
    fs: {
      allow: ['..'],
    },
  },
});
