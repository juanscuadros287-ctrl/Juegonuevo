// Capturas de gráficos (globo + plantas) y métricas de render. Uso (desde energia/):
//   npm run build && node apps/game/src/models/tools/graficos.mjs [sufijo]
// Guarda docs/capturas/graficos/<nombre>-<sufijo>.png (sufijo por defecto: «despues») e imprime draw calls y triángulos.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../../..');
const OUT = join(ROOT, 'docs/capturas/graficos');
const PORT = Number(process.env.GRAFICOS_PORT ?? 4210);
const SUF = process.argv[2] ?? 'despues';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
mkdirSync(OUT, { recursive: true });

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: join(ROOT, 'apps/game'), stdio: 'pipe' });
process.on('exit', () => server.kill());
await new Promise((res) => server.stdout.on('data', (d) => String(d).includes(String(PORT)) && res()));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const metrics = [];
const SITE = { lat: 8.62, lon: -80.3 };
const BATTERY = { lat: -33.45, lon: -70.75 };
const want = (n) => !ONLY || ONLY.some((o) => n.startsWith(o));

try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(() => { try { localStorage.setItem('voltaje.ajustes', JSON.stringify({ tutorial: false, sound: false })); } catch { /* */ } });
  if (!process.env.SOLO_MODELOS) {
  await page.goto(`http://localhost:${PORT}/?tex=4096&aa=0&fx=${process.env.FX ?? '2'}`);
  await page.getByText('Nueva partida').waitFor({ timeout: 60000 });
  await page.waitForTimeout(2500);
  const shot = async (name) => {
    if (!want(name)) return;
    await page.screenshot({ path: join(OUT, `${name}-${SUF}.png`) });
    const st = await page.evaluate(() => window.__voltaje?.renderStats?.() ?? null);
    metrics.push({ name, ...st });
    console.log(name.padEnd(22), JSON.stringify(st));
  };
  await shot('01-menu');

  await page.getByText('Nueva partida').click();
  await page.locator('form input[type=number]').fill('7');
  await page.getByText('Fundar empresa').click();
  await page.waitForTimeout(2500);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__voltaje.flyTo(8, -78, 2.3, 0.1));
  await page.waitForTimeout(1500);
  await shot('02-america');
  await page.locator('[data-layer=ghi]').click();
  await page.waitForTimeout(1500);
  await shot('03-capa-solar');
  await page.locator('[data-layer=viento_tierra]').click().catch(() => {});
  await page.evaluate(() => window.__voltaje.flyTo(9, -79.5, 1.35, 0.1));
  await page.waitForTimeout(1500);
  await shot('04-capa-viento-cerca');
  await page.getByRole('button', { name: 'Mapa base' }).click();
  await page.evaluate(() => window.__voltaje.flyTo(9.2, -79.8, 1.1, 0.1));
  await page.waitForTimeout(1200);
  const hover = await page.evaluate(() => window.__voltaje.geoScreenPos(8.9, -80.2));
  if (hover) await page.mouse.move(hover.x, hover.y);
  await page.waitForTimeout(800);
  await shot('05-costa-cerca');

  // plantas en operación con el piloto de prueba (mismos atajos que tools/screenshots.mjs)
  const file = JSON.parse(await page.evaluate(() => window.__voltaje.saveText()));
  const st = file.state;
  for (const n of ['tec_baterias', 'mercado_regional', 'mercado_colombia', 'mercado_chile']) if (!st.business.research.completed.includes(n)) st.business.research.completed.push(n);
  st.business.presence = { ...(st.business.presence ?? {}), CHL: { status: 'activa', level: 'representante', requestedTick: st.tick, readyTick: st.tick, setupCostUsd: 0, monthlyCostUsd: 0 } };
  st.company.cashUsd = 3e8;
  await page.evaluate((t) => window.__voltaje.loadText(t), JSON.stringify(file));
  await page.waitForTimeout(2000);
  await page.evaluate(({ a, b }) => {
    window.__voltaje.command({ type: 'createProject', techId: 'solar_fv', mw: 20, ...a });
    window.__voltaje.command({ type: 'createProject', techId: 'eolica_tierra', mw: 30, lat: a.lat + 0.25, lon: a.lon + 0.35 });
    window.__voltaje.command({ type: 'createProject', techId: 'baterias', mw: 40, ...b });
  }, { a: SITE, b: BATTERY });
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__voltaje.autopilot(2600, 60));
  await page.waitForFunction(() => /20(29|3\d)/.test(document.querySelector('[data-testid=date]')?.textContent ?? ''), null, { timeout: 120000 }).catch(() => console.log('piloto: sin llegar a 2029'));
  await page.waitForTimeout(1500);
  await page.evaluate(({ lat, lon }) => window.__voltaje.flyTo(lat + 0.05, lon + 0.15, 1.1, 0.1), SITE);
  await page.waitForTimeout(1800);
  await shot('06-plantas-cerca');
  await page.evaluate(({ lat, lon }) => window.__voltaje.flyTo(lat, lon + 0.1, 1.04, 0.1), SITE);
  await page.waitForTimeout(1800);
  await shot('07-plantas-detalle');
  await page.evaluate(({ lat, lon }) => window.__voltaje.flyTo(lat, lon, 1.03, 0.1), BATTERY);
  await page.waitForTimeout(1800);
  await shot('08-bateria-chile');

  await page.evaluate(() => { window.__voltaje.worldEvent('huracan', ['PAN']); window.__voltaje.worldEvent('sequia', ['CHL']); });
  await page.waitForTimeout(500);
  while (await page.getByTestId('world-banner').count()) { await page.getByTestId('world-banner').first().getByRole('button', { name: '✕' }).click(); await page.waitForTimeout(100); }
  await page.evaluate(() => window.__voltaje.flyTo(-10, -72, 2.6, 0.1));
  await page.waitForTimeout(1600);
  await shot('09-eventos');
  await page.evaluate(() => window.__voltaje.flyTo(8, -80, 1.6, 0.1));
  await page.waitForTimeout(1600);
  await shot('10-evento-panama');
  // lado nocturno (si hay ciclo día/noche)
  await page.evaluate(() => window.__voltaje.setTimeOfDay?.(0.0));
  await page.evaluate(() => window.__voltaje.flyTo(20, -85, 2.4, 0.1));
  await page.waitForTimeout(1600);
  await shot('11-terminador');
  await page.evaluate(() => window.__voltaje.setTimeOfDay?.(null));

  }
  // vista previa de modelos
  if (want('12') || want('13') || want('14')) {
    await page.goto(`http://localhost:${PORT}/models.html`);
    await page.waitForFunction(() => window.__preview && window.__preview.frames() > 2, null, { timeout: 30000 });
    await page.evaluate(() => window.__preview.set({ ui: false, mode: 'globo', stage: 'operacion', detail: 2 }));
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(OUT, `12-modelos-globo-${SUF}.png`) });
    await page.evaluate(() => window.__preview.set({ ui: false, mode: 'cuadricula', stage: 'operacion', detail: 2, capMul: 1 }));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(OUT, `13-modelos-cuadricula-${SUF}.png`) });
    await page.evaluate(() => window.__preview.set({ ui: false, mode: 'etapas', kind: 'nuclear', progress: 0.5, detail: 2 }));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(OUT, `14-modelos-etapas-${SUF}.png`) });
  }
} finally {
  await browser.close();
  server.kill();
}
if (errors.length) { console.error('ERRORES:', errors.slice(0, 10)); process.exit(1); }
process.exit(0);
