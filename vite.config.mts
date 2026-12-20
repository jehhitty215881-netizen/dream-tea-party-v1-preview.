import { cpSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defineConfig } from 'vite';

// Keep both PixiJS lab entries isolated from the production GitHub Pages game.
// The atlas URL is intentionally stable (./assets/...) in dev and in the
// built equipment-ui-lab.html, so copy its complete directory into outDir.
export default defineConfig({
  base: './',
  build: {
    outDir: 'engine-lab',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'engine-lab.html'),
        equipmentUi: resolve(import.meta.dirname, 'equipment-ui-lab.html'),
      },
    },
  },
  plugins: [{
    name: 'copy-equipment-ui-assets',
    apply: 'build',
    closeBundle() {
      const source = resolve(import.meta.dirname, 'assets/ui/equipment-inventory');
      const target = resolve(import.meta.dirname, 'engine-lab/assets/ui/equipment-inventory');
      mkdirSync(dirname(target), { recursive: true });
      cpSync(source, target, { recursive: true });
    },
  }],
});
