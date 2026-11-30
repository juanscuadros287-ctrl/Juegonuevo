import { defineConfig } from 'vitest/config';
import yaml from '@modyfi/vite-plugin-yaml';

/** Configuración solo para los scripts de análisis de diseño (no forman parte de `npm test`). */
export default defineConfig({
  plugins: [yaml()],
  test: { include: ['tools/analisis/**/*.analisis.ts'], testTimeout: 3_600_000 },
});
