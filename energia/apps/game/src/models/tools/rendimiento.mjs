// Métricas de render del globo con N plantas sintéticas (draw calls, triángulos, ms de CPU del render y ms por cuadro).
// Uso (desde energia/): npm run build && node apps/game/src/models/tools/rendimiento.mjs [n=60]
// Nota: en este entorno el render es por CPU (swiftshader): los ms por cuadro solo sirven para comparar entre sí;
// las draw calls y los triángulos sí son los mismos que en una Mac.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const PORT = Number(process.env.GRAFICOS_PORT ?? 4210);
const N = Number(process.argv[2] ?? 60);

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: join(ROOT, 'apps/game'), stdio: 'pipe' });
process.on('exit', () => server.kill());
await new Promise((res) => server.stdout.on('data', (d) => String(d).includes(String(PORT)) && res()));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const rows = [];
try {
  for (const fx of ['0', '2']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => { try { localStorage.setItem('voltaje.ajustes', JSON.stringify({ tutorial: false, sound: false })); } catch { /* */ } });
    await page.goto(`http://localhost:${PORT}/?tex=4096&aa=0&fx=${fx}`);
    await page.getByText('Nueva partida').waitFor({ timeout: 60000 });
    await page.getByText('Nueva partida').click();
    await page.getByText('Fundar empresa').click();
    await page.waitForTimeout(2500);
    await page.keyboard.press('Escape');
    for (const n of [0, N]) {
      await page.evaluate((k) => window.__voltaje.stressSites(k), n);
      for (const d of [2.6, 1.3, 1.08]) {
        await page.evaluate((dd) => window.__voltaje.flyTo(8.6, -80.3, dd, 0.05), d);
        await page.waitForTimeout(3500);
        const st = await page.evaluate(() => window.__voltaje.renderStats());
        const row = { calidad: st.tier, plantas: n, distancia: d, calls: st.calls, triangulos: st.triangles, cpuMs: +st.cpuMs.toFixed(2), frameMs: +st.frameMs.toFixed(1) };
        rows.push(row);
        console.log(JSON.stringify(row));
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
}
console.log('\n| calidad | plantas | distancia | draw calls | triángulos | CPU render (ms) | ms/cuadro (swiftshader) |\n|---|---|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.calidad} | ${r.plantas} | ${r.distancia} | ${r.calls} | ${r.triangulos} | ${r.cpuMs} | ${r.frameMs} |`);
process.exit(0);
