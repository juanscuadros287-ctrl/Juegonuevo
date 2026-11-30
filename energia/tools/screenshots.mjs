// Prueba de humo de la UI + capturas. Uso: npm run build && npm run screens
// Levanta `vite preview`, juega un poco (Fase 1: globo y capas; Fase 2: proyecto solar en Coclé)
// y guarda capturas en docs/capturas/. Falla si hay errores de consola.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs/capturas');
const PORT = Number(process.env.SCREENS_PORT ?? 4173);
// Penonomé (Coclé), en el Arco Seco de Panamá
const SITE = { lat: 8.62, lon: -80.3 };

const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], { cwd: join(ROOT, 'apps/game'), stdio: 'pipe' });
// el servidor muere con el script aunque falle una espera de Playwright
process.on('exit', () => server.kill());
let serverErr = '';
server.stderr.on('data', (d) => (serverErr += d));
await new Promise((res, rej) => {
  server.stdout.on('data', (d) => String(d).includes(String(PORT)) && res());
  server.on('exit', (code) => rej(new Error(`vite preview terminó (${code}): ${serverErr.trim()} — prueba con SCREENS_PORT=otro puerto`)));
});

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
// ante un fallo: captura de la pantalla en el directorio temporal del sistema (voltaje-fallo.png) y errores de consola
const fail = async (m) => {
  console.error('FALLO:', m);
  if (errors.length) console.error(errors.join('\n'));
  if (shared) await shared.screenshot({ path: join(tmpdir(), 'voltaje-fallo.png') }).then(() => console.error('Captura del fallo:', join(tmpdir(), 'voltaje-fallo.png'))).catch(() => {});
  await browser.close(); server.kill(); process.exit(1);
};
const errors = [];

// Una sola página para todo el recorrido: cargar el mundo y armar las texturas del globo en CPU (swiftshader)
// es lo más lento. Entre partes se vuelve al menú y se cambia el tamaño de la ventana.
// `?tex=4096&aa=0`: texturas del globo a 4096 px y sin antialias (en el juego real, 8192 px con antialias).
let shared = null;
async function newPage(width, height) {
  if (shared) {
    await toMenu(shared);
    await shared.setViewportSize({ width, height });
    await shared.waitForTimeout(500);
    return shared;
  }
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(`[${page.viewportSize().width}] ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`[${page.viewportSize().width}] ${m.text()}`));
  // ajustes de la prueba: sin guía (la Fase 6 la activa en «Nueva partida») y sin sonido
  await page.addInitScript(() => { try { if (!localStorage.getItem('voltaje.ajustes')) localStorage.setItem('voltaje.ajustes', JSON.stringify({ tutorial: false, sound: false })); } catch { /* sin almacenamiento */ } });
  await page.goto(`http://localhost:${PORT}/?tex=4096&aa=0`);
  await page.getByText('Nueva partida').waitFor({ timeout: 30000 });
  await page.waitForTimeout(1200);
  shared = page;
  return page;
}

/** Vuelve al menú principal (cierra ventanas y sale de la partida). */
async function toMenu(page) {
  if (await page.getByText('Nueva partida').isVisible()) return;
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menú', exact: true }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Salir al menú principal' }).click();
  await page.getByText('Nueva partida').waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);
}

const T0 = Date.now();
const shot = async (page, name) => { const t = Date.now(); await page.screenshot({ path: join(OUT, name) }); if (process.env.SCREENS_TIMING) console.log(`${((Date.now() - T0) / 1000).toFixed(1)} s · ${name} (${Date.now() - t} ms)`); };
const speed = async (page, label, ms) => { await page.getByRole('button', { name: label, exact: true }).click(); await page.waitForTimeout(ms); await page.getByRole('button', { name: '❚❚' }).click(); await page.waitForTimeout(300); };
const tab = (page, id) => page.locator(`[data-tab=${id}]`).first().click();

/** Captura la misma pantalla en 1280×800 y vuelve a 1600×960 (sin otra partida). */
async function at1280(page, name, before) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(500);
  if (before) await before();
  await shot(page, name);
  await page.setViewportSize({ width: 1600, height: 960 });
  await page.waitForTimeout(400);
}

/** Nueva partida → celda en Coclé → proyecto solar de 10 MW → primer estudio. */
async function startProject(page, suffix) {
  await page.getByText('Nueva partida').click();
  await page.getByText('Fundar empresa').click();
  await page.waitForTimeout(3500);
  const vp = page.viewportSize();
  await page.evaluate(({ lat, lon }) => window.__voltaje.flyTo(lat, lon, 1.32, 0.1), SITE);
  await page.waitForTimeout(800);
  await page.mouse.click(vp.width / 2, vp.height / 2);
  await page.getByTestId('inspector').waitFor();
  const country = await page.getByTestId('inspector').locator('div').first().textContent();
  if (!country.includes('Panamá')) await fail('la celda elegida no es de Panamá: ' + country);
  await page.getByTestId('develop').click();
  await page.getByTestId('develop-dialog').waitFor();
  await page.getByTestId('mw').fill('10');
  await page.waitForTimeout(900);
  const txt = await page.getByTestId('develop-dialog').textContent();
  if (!txt.includes('TIR del capital')) await fail('la vista previa del sitio no cargó');
  await shot(page, `10-desarrollar${suffix}.png`);
  await at1280(page, `10-desarrollar-1280.png`);
  await page.getByTestId('create-project').click();
  await page.getByTestId('project-window').waitFor({ timeout: 5000 });
  await page.waitForTimeout(400);
  await tab(page, 'estudios');
  await page.waitForTimeout(300);
  await page.getByTestId('study-medicion_solar_satelital').click();
  await page.waitForTimeout(400);
  await page.getByTestId('study-prefactibilidad').click();
  await page.waitForTimeout(500);
  await shot(page, `11-estudios${suffix}.png`);
  await at1280(page, `11-estudios-1280.png`);
}

// SCREENS_ONLY=3 corre solo la parte de la Fase 3 (para iterar más rápido); también 4, 5 y 6, o varias separadas por comas
// (p. ej. SCREENS_ONLY=1,3 / SCREENS_ONLY=4,5,6). Sin SCREENS_ONLY corre todo.
const ONLY_LIST = (process.env.SCREENS_ONLY ?? '').split(',').map((x) => x.trim()).filter(Boolean);
/** ¿Corre la parte `n`? (sin SCREENS_ONLY, todas; la 1 incluye la Fase 2). */
const runs = (n) => !ONLY_LIST.length || ONLY_LIST.includes(n);

// ---------------------------------------------------------------- 1600×960: recorrido completo
if (runs('1')) {
  const page = await newPage(1600, 960);
  await shot(page, '01-menu.png');
  await page.getByText('Nueva partida').click();
  await page.getByText('Fundar empresa').click();
  await page.waitForTimeout(4500);
  await shot(page, '02-panama.png');

  await page.locator('[data-layer=ghi]').click();
  await page.mouse.click(800, 480);
  await page.getByTestId('inspector').waitFor();
  const country = await page.getByTestId('inspector').locator('div').first().textContent();
  if (!country.includes('Panamá')) await fail('la cámara no quedó sobre Panamá: ' + country);
  await page.waitForTimeout(500);
  await shot(page, '03-capa-solar.png');

  await page.locator('[data-layer=viento_tierra]').click();
  for (let i = 0; i < 4; i++) { await page.mouse.move(800, 480); await page.mouse.wheel(0, -300); await page.waitForTimeout(150); }
  await page.waitForTimeout(1200);
  await shot(page, '04-viento-cerca.png');

  const date0 = await page.getByTestId('date').textContent();
  const cash0 = await page.getByTestId('cash').textContent();
  await speed(page, '×8', 3000);
  const date1 = await page.getByTestId('date').textContent();
  const cash1 = await page.getByTestId('cash').textContent();
  if (date0 === date1) await fail('el tiempo no avanzó');
  if (cash0 === cash1) await fail('no se cobraron gastos fijos');
  console.log('Tiempo:', date0, '→', date1, '| caja:', cash0, '→', cash1);

  await page.locator('[data-layer=geotermia]').click();
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(1200);
  await shot(page, '05-geotermia.png');
  await page.getByRole('button', { name: 'Mapa base' }).click();

  // --- Fase 2: proyecto (en una partida nueva para empezar en 2026)
  await page.getByRole('button', { name: 'Menú', exact: true }).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Salir al menú principal' }).click();
  await page.waitForTimeout(1200);
  await startProject(page, '');

  // avanzar ~6 meses
  await page.getByTestId('project-window').getByRole('button', { name: '✕' }).first().click();
  await speed(page, '×8', 6500);
  const nProjects = await page.evaluate(() => document.querySelectorAll('[data-nav=projects]').length);
  if (!nProjects) await fail('no está el acceso a Proyectos');

  // el sitio en el globo (de cerca) y clic en el marcador abre el proyecto
  await page.evaluate(({ lat, lon }) => window.__voltaje.flyTo(lat, lon, 1.12, 0.1), SITE);
  await page.waitForTimeout(1500);
  await shot(page, '12-sitio-globo.png');
  const pos = await page.evaluate(() => window.__voltaje.siteScreenPos('P1'));
  if (!pos) await fail('el sitio P1 no está en pantalla');
  await page.mouse.click(pos.x, pos.y);
  await page.getByTestId('project-window').waitFor({ timeout: 3000 });
  await page.waitForTimeout(500);
  await shot(page, '13-proyecto-resumen.png');
  await tab(page, 'estudios'); await page.waitForTimeout(300);
  await shot(page, '14-proyecto-estudios.png');
  await tab(page, 'permisos'); await page.waitForTimeout(300);
  await shot(page, '15-proyecto-permisos.png');
  await tab(page, 'comercial'); await page.waitForTimeout(300);
  await shot(page, '16-proyecto-comercial.png');
  await tab(page, 'construccion'); await page.waitForTimeout(300);
  await shot(page, '17-proyecto-construccion.png');
  await page.getByTestId('select-suppliers').click();
  await page.waitForTimeout(400);
  await tab(page, 'financiacion'); await page.waitForTimeout(700);
  await shot(page, '18-proyecto-financiacion.png');
  await tab(page, 'resumen'); await page.waitForTimeout(200);
  await page.getByTestId('viability').click();
  await page.getByTestId('viability-card').getByText('Prob. de llegar a operación').waitFor({ timeout: 30000 });
  await page.waitForTimeout(300);
  await shot(page, '19-viabilidad.png');

  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  await page.getByTestId('projects-panel').waitFor();
  await page.waitForTimeout(300);
  await shot(page, '20-proyectos.png');
  await page.keyboard.press('f');
  await page.getByTestId('finance-panel').waitFor();
  await page.waitForTimeout(600);
  await shot(page, '21-finanzas.png');
  await tab(page, 'pyg'); await page.waitForTimeout(300);
  await shot(page, '22-finanzas-pyg.png');
  await page.keyboard.press('e');
  await page.getByTestId('event-log').waitFor();
  const logRows = await page.locator('.log-row').count();
  if (logRows < 3) await fail(`el registro de eventos tiene ${logRows} filas`);
  await shot(page, '23-eventos.png');
  await page.keyboard.press('Escape');

  // 1280×800: pantallas clave del proyecto y finanzas
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(500);
  await page.keyboard.press('p');
  await page.locator('[data-project=P1]').click();
  await page.getByTestId('project-window').waitFor();
  await page.waitForTimeout(400);
  await shot(page, '13-proyecto-resumen-1280.png');
  await tab(page, 'permisos'); await page.waitForTimeout(300);
  await shot(page, '15-proyecto-permisos-1280.png');
  await tab(page, 'construccion'); await page.waitForTimeout(300);
  await shot(page, '17-proyecto-construccion-1280.png');
  await page.keyboard.press('f');
  await page.getByTestId('finance-panel').waitFor();
  await page.waitForTimeout(500);
  await shot(page, '21-finanzas-1280.png');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1600, height: 960 });
  await page.waitForTimeout(400);

  // guardar → salir → continuar (el proyecto debe seguir)
  const dateS = await page.getByTestId('date').textContent();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.locator('form').getByRole('button', { name: 'Guardar' }).click();
  await page.waitForTimeout(500);
  await shot(page, '06-guardar.png');
  // salir al menú y continuar desde la partida guardada (IndexedDB) en lugar de recargar la página: recargar
  // vuelve a armar las texturas del globo en CPU (~15 s)
  await toMenu(page);
  await page.getByText('Continuar').click();
  await page.waitForTimeout(1800);
  const date2 = await page.getByTestId('date').textContent();
  if (date2 !== dateS) await fail(`la carga no restauró la fecha (${date2} ≠ ${dateS})`);
  await page.keyboard.press('p');
  await page.locator('[data-project=P1]').waitFor({ timeout: 3000 });
  console.log('Guardado/carga OK:', date2, '· proyecto P1 restaurado');
}

// ---------------------------------------------------------------- Fase 3: mercado, oferta, I+D, competidores, proveedores
// Semilla 59: hay una licitación de energía de ETESA abierta en enero de 2026 (31 MW, adjudica en mayo).
const SEED = 59;
async function newSeeded(page) {
  await page.getByText('Nueva partida').click();
  await page.locator('form input[type=number]').fill(String(SEED));
  await page.getByText('Fundar empresa').click();
  await page.waitForTimeout(2500);
}
const key = async (page, k, testId) => { await page.keyboard.press(k); await page.getByTestId(testId).waitFor({ timeout: 5000 }).catch(() => fail(`no se abrió ${testId} con la tecla ${k}\n${errors.join('\n')}`)); await page.waitForTimeout(350); };

/** Abre el mercado, elige la primera oportunidad en la que se puede ofertar y arma la oferta. */
async function armBid(page, suffix = '') {
  await key(page, 'm', 'market-panel');
  const row = page.locator('[data-opp]', { hasText: 'Puedes ofertar' }).first();
  await row.waitFor({ timeout: 5000 }).catch(() => fail('no hay oportunidades en las que se pueda ofertar'));
  await row.click();
  await page.waitForTimeout(300);
  if (!suffix) await shot(page, '30-mercado.png');
  await page.getByTestId('open-bid').click();
  await page.getByTestId('bid-dialog').waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-testid=bid-price]')?.textContent?.includes('—'), null, { timeout: 15000 });
  // margen bajo para competir en precio
  await page.getByTestId('bid-margin').fill('0.03');
  await page.waitForTimeout(700);
  await shot(page, `31-oferta${suffix}.png`);
}

if (runs('3')) {
  const page = await newPage(1600, 960);
  await newSeeded(page);
  // I+D: presupuesto y primera investigación
  await key(page, 'i', 'research-panel');
  await page.locator('[data-budget="100000"]').click();
  await page.locator('[data-node=contrato_ppa_corporativo]').click();
  await page.waitForTimeout(250);
  await page.getByTestId('research-start').click();
  await page.waitForTimeout(500);
  // la segunda queda en cola y seguirá en curso al llegar a la adjudicación
  await page.locator('[data-node=contrato_epc]').click();
  await page.waitForTimeout(250);
  await page.getByTestId('research-start').click();
  await page.waitForTimeout(400);
  const rd = await page.getByTestId('research-panel').textContent();
  if (!rd.includes('PPA corporativo')) await fail('la investigación no se inició');

  await armBid(page, '');
  // el mismo diálogo en 1280×800 (sin otra partida: solo se cambia el tamaño de la ventana)
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(700);
  await shot(page, '31-oferta-1280.png');
  await page.setViewportSize({ width: 1600, height: 960 });
  await page.waitForTimeout(500);
  await page.getByTestId('bid-dialog').getByRole('button', { name: 'Presentar oferta' }).click();
  await page.getByTestId('bid-dialog').getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForTimeout(700);
  const card = await page.getByTestId('opp-card').textContent();
  if (!card.includes('Tu oferta')) await fail('la oferta no quedó presentada: ' + card.slice(0, 200));
  await shot(page, '32-oferta-enviada.png');

  // avanzar hasta la adjudicación (mayo de 2026)
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '×8', exact: true }).click();
  await page.waitForFunction(() => /(mayo|junio|julio) de 2026/.test(document.querySelector('[data-testid=date]')?.textContent ?? ''), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: '❚❚' }).click();
  await page.waitForTimeout(300);
  await key(page, 'm', 'market-panel');
  await page.locator('[data-tab=mias]').click();
  await page.locator('[data-mybid]').first().waitFor();
  const st = await page.locator('[data-mybid]').first().textContent();
  if (/Presentada/.test(st)) await fail('la oferta sigue sin adjudicar: ' + st);
  if (!(await page.getByTestId('ranking').isVisible())) await page.locator('[data-mybid]').first().click();
  await page.getByTestId('ranking').waitFor({ timeout: 3000 });
  await page.waitForTimeout(300);
  await shot(page, '33-resultado.png');
  console.log('Licitación:', st.replace(/\s+/g, ' ').slice(0, 120));

  await key(page, 'c', 'contracts-panel');
  await shot(page, '34-contratos.png');
  await key(page, 'i', 'research-panel');
  await shot(page, '35-investigacion.png');
  await key(page, 'r', 'competitors-panel');
  await page.waitForTimeout(300);
  await shot(page, '36-competidores.png');
  await key(page, 'v', 'suppliers-panel');
  await shot(page, '37-proveedores.png');
  await page.locator('[data-tab=precios]').click();
  await page.waitForTimeout(500);
  await shot(page, '38-proveedores-precios.png');
  await page.keyboard.press('Escape');
  const rivals = await page.evaluate(() => window.__voltaje.rivalSites());
  console.log('Plantas visibles de competidores:', rivals.length);
  if (rivals.length) {
    await page.evaluate(() => window.__voltaje.flyTo(8.4, -80.2, 1.22, 0.1));
    await page.waitForTimeout(1200);
    await shot(page, '39-rivales-globo.png');
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await key(page, 'i', 'research-panel');
  await page.waitForTimeout(400);
  await shot(page, '35-investigacion-1280.png');
}

// ---------------------------------------------------------------- Fase 4: países, catálogo, combustibles, otras tecnologías, líneas
// Atajo de prueba (como en las pruebas del motor): se edita la partida guardada para tener I+D de tecnologías y mercados
// y caja suficiente; el resto se juega con la UI.
const P4_NODES = ['tec_baterias', 'est_geofisica', 'tec_geotermica', 'tec_transmision', 'mercado_regional', 'tec_interconexion', 'mercado_costa_rica', 'mercado_colombia',
  'tec_hidro_pasada', 'tec_biomasa', 'contrato_potencia', 'tec_gas', 'est_batimetria', 'tec_eolica_marina', 'tec_eficiencia'];
/** Abre «Desarrollar» en el centro de la pantalla tras volar a (lat, lon) y elige la tecnología. */
async function developAt(page, lat, lon, techId, mw) {
  await page.evaluate(({ lat, lon }) => window.__voltaje.flyTo(lat, lon, 1.3, 0.1), { lat, lon });
  await page.waitForTimeout(700);
  // la celda se elige con el gancho (un clic en el centro podría caer sobre una planta rival)
  await page.evaluate(({ lat, lon }) => window.__voltaje.select(lat, lon), { lat, lon });
  await page.getByTestId('inspector').waitFor();
  await page.getByTestId('develop').click();
  await page.getByTestId('develop-dialog').waitFor();
  await page.locator(`[data-tech=${techId}]`).click();
  if (mw) await page.getByTestId('mw').fill(String(mw));
  await page.waitForTimeout(250);
}
async function waitPreview(page) {
  await page.getByTestId('site-preview').waitFor({ timeout: 15000 }).catch(async () => fail('sin vista previa: ' + (await page.getByTestId('develop-dialog').textContent()).slice(0, 400)));
  await page.waitForTimeout(700);
}
async function createAndClose(page, name) {
  await page.getByTestId('create-project').click();
  await page.getByTestId('project-window').waitFor({ timeout: 5000 }).catch(() => fail('el proyecto no se creó'));
  await page.waitForTimeout(name ? 700 : 300);
  if (name) await shot(page, name);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
}

if (runs('4')) {
  const page = await newPage(1600, 960);
  await page.getByText('Nueva partida').click();
  await page.getByText('Fundar empresa').click();
  await page.waitForTimeout(2500);
  const text = await page.evaluate(() => window.__voltaje.saveText());
  const file = JSON.parse(text);
  file.state.business.research.completed.push(...P4_NODES.filter((n) => !file.state.business.research.completed.includes(n)));
  file.state.company.cashUsd = 40e6;
  await page.evaluate((t) => window.__voltaje.loadText(t), JSON.stringify(file));
  await page.waitForTimeout(2500);
  // unos meses para que haya historial de tipo de cambio y combustibles
  await speed(page, '×8', 3500);

  await key(page, 'x', 'countries-panel');
  await page.locator('[data-country=CRI]').waitFor();
  await shot(page, '40-paises.png');
  await page.locator('[data-country=CRI]').click();
  await page.getByTestId('country-sheet').waitFor({ timeout: 5000 }).catch(() => fail('no se abrió la ficha de Costa Rica'));
  await page.getByTestId('permit-tech').selectOption('hidro_pasada');
  await page.waitForTimeout(500);
  await shot(page, '41-ficha-pais.png');
  await page.getByTestId('permit-graph').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, '42-permisos-grafo.png');
  await page.getByTestId('presence-card').scrollIntoViewIfNeeded();
  await page.getByTestId('open-presence').click();
  await page.getByTestId('presence-card').getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForTimeout(800);
  const pc = await page.getByTestId('presence-card').textContent();
  if (!/trámite/.test(pc)) await fail('la presencia no quedó en trámite: ' + pc.slice(0, 200));
  await shot(page, '43-presencia.png');
  await at1280(page, '41-ficha-pais-1280.png');

  await key(page, 't', 'catalog-panel');
  await page.locator('[data-tech=geotermica]').first().waitFor({ timeout: 20000 }).catch(() => fail('el catálogo no cargó'));
  await page.locator('[data-tech=geotermica]').first().click();
  await page.waitForTimeout(400);
  await shot(page, '44-catalogo.png');
  await at1280(page, '44-catalogo-1280.png');
  await page.locator('[data-tab=lcoe]').click();
  await page.getByTestId('catalog-country').selectOption('CHL');
  await page.waitForTimeout(600);
  await shot(page, '45-catalogo-lcoe.png');

  await key(page, 'x', 'countries-panel');
  await page.locator('[data-tab=combustibles]').click();
  await page.getByTestId('fuels').waitFor();
  await page.waitForTimeout(500);
  await shot(page, '46-combustibles.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // baterías cerca de la ciudad de Panamá
  await developAt(page, 9.05, -79.45, 'baterias', 40);
  await waitPreview(page);
  await shot(page, '47-desarrollar-baterias.png');
  await at1280(page, '47-desarrollar-baterias-1280.png');
  await createAndClose(page, '47-proyecto-baterias.png');
  // geotermia en el volcán Barú (Chiriquí)
  await developAt(page, 8.8, -82.55, 'geotermica', 20);
  await waitPreview(page);
  await shot(page, '48-desarrollar-geotermia.png');
  if (await page.getByTestId('create-project').isEnabled()) await createAndClose(page); else { console.log('Geotermia no disponible en el sitio de prueba'); await page.keyboard.press('Escape'); }

  // línea de transmisión Coclé → ciudad de Panamá con el punto final elegido en el globo
  await developAt(page, SITE.lat, SITE.lon, 'linea_transmision', 300);
  await page.getByTestId('pick-route').click();
  await page.getByTestId('route-banner').waitFor();
  await page.waitForTimeout(400);
  const end = await page.evaluate(() => window.__voltaje.geoScreenPos(9.0, -79.55));
  if (!end) await fail('el extremo de la línea no está en pantalla');
  await page.mouse.click(end.x, end.y);
  await waitPreview(page);
  await shot(page, '49-linea.png');
  await createAndClose(page);

  // más tecnologías (comandos directos) para ver modelos variados en el globo
  for (const c of [
    { techId: 'hidro_pasada', mw: 20, lat: 8.85, lon: -82.15 }, { techId: 'gas_natural', mw: 300, lat: 9.3, lon: -79.9 },
    { techId: 'biomasa', mw: 25, lat: 8.0, lon: -80.6 }, { techId: 'eolica_tierra', mw: 50, lat: 8.5, lon: -80.75 },
  ]) await page.evaluate((cmd) => window.__voltaje.command({ type: 'createProject', ...cmd }), c);
  await page.waitForTimeout(800);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__voltaje.flyTo(8.75, -80.0, 1.16, 0.1));
  await page.waitForTimeout(1100);
  await shot(page, '50-linea-globo.png');
  await page.evaluate(() => window.__voltaje.flyTo(8.6, -80.9, 1.28, 0.1));
  await page.waitForTimeout(1100);
  await shot(page, '51-modelos-globo.png');
  await page.evaluate(() => window.__voltaje.flyTo(8.8, -82.4, 1.09, 0.1));
  await page.waitForTimeout(1100);
  await shot(page, '53-modelos-cerca.png');
  await page.evaluate(() => window.__voltaje.flyTo(5, -82, 2.4, 0.1));
  await page.waitForTimeout(1100);
  await shot(page, '52-paises-globo.png');
  const n = await page.evaluate(() => document.querySelector('[data-nav=projects]')?.textContent);
  console.log('Fase 4:', n);
}

// ---------------------------------------------------------------- Fase 5: mercado eléctrico, despacho, seguros, mundo
// Atajo de prueba: I+D de baterías y Chile, presencia en Chile y caja en el JSON de la partida; luego un piloto automático
// en el worker (`__voltaje.autopilot`, los mismos comandos que la UI) lleva una solar en Panamá y una batería en Chile a
// operación (≈ 4 años de juego) y un año más de historial. Los eventos del mundo se fuerzan con `__voltaje.worldEvent`.
const P5_NODES = ['tec_baterias', 'mercado_regional', 'mercado_colombia', 'mercado_chile'];
const BATTERY = { lat: -33.45, lon: -70.75 };
if (runs('5')) {
  const page = await newPage(1600, 960);
  await page.getByText('Nueva partida').click();
  await page.locator('form input[type=number]').fill('7');
  await page.getByText('Fundar empresa').click();
  await page.waitForTimeout(2500);
  const file = JSON.parse(await page.evaluate(() => window.__voltaje.saveText()));
  const st = file.state;
  st.business.research.completed.push(...P5_NODES.filter((n) => !st.business.research.completed.includes(n)));
  st.business.presence = { ...(st.business.presence ?? {}), CHL: { status: 'activa', level: 'representante', requestedTick: st.tick, readyTick: st.tick, setupCostUsd: 0, monthlyCostUsd: 0 } };
  st.company.cashUsd = 3e8;
  await page.evaluate((t) => window.__voltaje.loadText(t), JSON.stringify(file));
  await page.waitForTimeout(2000);
  await page.evaluate(({ a, b }) => {
    window.__voltaje.command({ type: 'createProject', techId: 'solar_fv', mw: 20, ...a });
    window.__voltaje.command({ type: 'createProject', techId: 'baterias', mw: 40, ...b });
  }, { a: SITE, b: BATTERY });
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__voltaje.autopilot(2600, 420));
  await page.waitForFunction(() => /20(29|3\d)/.test(document.querySelector('[data-testid=date]')?.textContent ?? ''), null, { timeout: 90000 }).catch(() => fail('el piloto automático no avanzó'));
  await page.waitForTimeout(1500);
  const nav = await page.evaluate(() => document.querySelector('[data-nav=projects]')?.textContent);
  console.log('Fase 5:', await page.getByTestId('date').textContent(), '·', nav);

  // oportunidades en el globo (clic en un marcador → Mercado)
  const marks = await page.evaluate(() => window.__voltaje.oppMarks());
  console.log('Oportunidades con ubicación:', marks.length);
  const pan = marks.find((m) => m.countryCode === 'PAN') ?? marks[0];
  if (pan) {
    await page.evaluate((m) => window.__voltaje.flyTo(m.lat, m.lon, 1.55, 0.1), pan);
    await page.waitForTimeout(1300);
    await shot(page, '60-oportunidades-globo.png');
    const pos = await page.evaluate((id) => window.__voltaje.oppScreenPos(id), pan.id);
    if (pos) {
      await page.mouse.click(pos.x, pos.y);
      await page.getByTestId('market-panel').waitFor({ timeout: 3000 }).catch(() => fail('el marcador de la oportunidad no abrió el Mercado'));
      await page.keyboard.press('Escape');
    }
  }

  // mercado eléctrico
  await key(page, 'l', 'power-panel');
  await page.waitForTimeout(700);
  await shot(page, '61-mercado-electrico.png');
  await at1280(page, '61-mercado-electrico-1280.png');
  await tab(page, 'prevision'); await page.waitForTimeout(500);
  await shot(page, '62-mercado-prevision.png');
  await tab(page, 'parque'); await page.waitForTimeout(500);
  await shot(page, '63-mercado-parque.png');
  await tab(page, 'comparar'); await page.waitForTimeout(500);
  await shot(page, '64-mercado-paises.png');
  await page.getByTestId('power-country').selectOption('CHL');
  await tab(page, 'mes'); await page.waitForTimeout(900);
  await shot(page, '65-mercado-chile.png');

  // batería en Chile: operación, despacho y política editada
  await key(page, 'p', 'projects-panel');
  await page.locator('[data-project=P2]').click();
  await page.getByTestId('project-window').waitFor();
  await tab(page, 'operacion'); await page.waitForTimeout(700);
  await shot(page, '66-operacion.png');
  await tab(page, 'despacho');
  await page.getByTestId('dispatch-policy').waitFor({ timeout: 5000 }).catch(() => fail('no cargó el despacho de la batería'));
  await page.waitForTimeout(600);
  await shot(page, '67-despacho.png');
  // umbrales según la escala del deslizador (1,3 × el precio máximo del mes): cargar bajo ≈ 65 % y descargar sobre ≈ 85 % del máximo
  const smax = Number(await page.getByTestId('pol-cargar').getAttribute('max'));
  const lo = Math.round(smax * 0.5), hi = Math.round(smax * 0.65);
  await page.getByTestId('pol-cargar-on').check();
  await page.getByTestId('pol-cargar').fill(String(lo));
  await page.getByTestId('pol-descargar-on').check();
  await page.getByTestId('pol-descargar').fill(String(hi));
  if (await page.getByTestId('pol-servicios').count()) { await page.getByTestId('pol-servicios').check(); await page.getByTestId('pol-fraccion').fill('0.25'); }
  await page.getByTestId('policy-preview').getByText('Reglas').waitFor({ timeout: 8000 }).catch(() => fail('sin vista previa de la política'));
  await page.waitForTimeout(500);
  await shot(page, '68-despacho-politica.png');
  await at1280(page, '68-despacho-politica-1280.png');
  await page.getByTestId('apply-policy').click();
  await page.waitForTimeout(800);
  const pol = await page.getByTestId('dispatch-policy').locator('..').textContent();
  if (!new RegExp(`carga bajo ${lo}`).test(pol)) await fail('la política no se aplicó: ' + pol.slice(0, 200));

  // solar en Panamá: venta (merchant y PPA) y seguro
  await key(page, 'p', 'projects-panel');
  await page.locator('[data-project=P1]').click();
  await page.getByTestId('project-window').waitFor();
  await tab(page, 'despacho'); await page.waitForTimeout(800);
  await page.locator('[data-settlement=bloque]').first().click().catch(() => {});
  await page.waitForTimeout(300);
  await shot(page, '69-despacho-solar.png');
  await tab(page, 'seguro');
  await page.getByTestId('insurance-quotes').waitFor({ timeout: 5000 }).catch(() => fail('sin cotizaciones de seguro'));
  await page.waitForTimeout(400);
  await shot(page, '70-seguro.png');
  await page.getByTestId('insurance-quotes').getByRole('button', { name: 'Contratar' }).last().click();
  await page.getByTestId('insurance-quotes').getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForTimeout(900);
  const ins = await page.getByTestId('project-window').textContent();
  if (!/carencia|Vigente/.test(ins)) await fail('el seguro no quedó contratado');
  await shot(page, '71-seguro-contratado.png');
  await page.keyboard.press('Escape');

  // eventos del mundo: huracán en Panamá (grave → aviso) y sequía en Chile
  await page.evaluate(() => { window.__voltaje.worldEvent('huracan', ['PAN']); window.__voltaje.worldEvent('sequia', ['CHL']); });
  await page.getByTestId('world-banner').first().waitFor({ timeout: 5000 }).catch(() => fail('sin aviso del evento grave'));
  await page.evaluate(() => window.__voltaje.flyTo(-28, -66, 2.5, 0.1));
  await page.waitForTimeout(1400);
  const icons = await page.evaluate(() => window.__voltaje.eventScreenPos());
  if (!icons.length) await fail('sin íconos de eventos en el globo');
  await shot(page, '72-evento-aviso.png');
  // sin los avisos: Panamá con el huracán (halo + ícono) y las oportunidades
  while (await page.getByTestId('world-banner').count()) { await page.getByTestId('world-banner').first().getByRole('button', { name: '✕' }).click(); await page.waitForTimeout(100); }
  await page.evaluate(() => window.__voltaje.flyTo(5, -79, 1.75, 0.1));
  await page.waitForTimeout(1400);
  await shot(page, '72-evento-globo.png');
  await key(page, 'w', 'world-panel');
  await page.waitForTimeout(500);
  const wtxt = await page.getByTestId('world-panel').textContent();
  if (!/Huracán/.test(wtxt)) await fail('el huracán no aparece en Mundo');
  await shot(page, '73-mundo.png');
  await at1280(page, '73-mundo-1280.png');
  await tab(page, 'gobiernos'); await page.waitForTimeout(400);
  await shot(page, '74-mundo-gobiernos.png');
  await key(page, 'r', 'competitors-panel');
  await page.getByText('Cuota de mercado histórica').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await shot(page, '75-competidores-cuota.png');
  await key(page, 'f', 'finance-panel');
  await page.waitForTimeout(600);
  await page.getByTestId('revenue-sources').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await shot(page, '76-finanzas-fuentes.png');
}

// ---------------------------------------------------------------- Fase 6: empresa, equipo, reputación, oficinas, dificultad, guía, ayuda y ajustes
// Atajo de prueba: I+D de Chile, presencia en Chile y caja en el JSON; tres proyectos por comando y el piloto automático
// (≈ 2 años) para tener obras, historial de reputación y meses de equipo. Luego se juega con la UI: contratar, asignar
// arrastrando, subir el salario, invertir en la comunidad y mejorar la oficina de Chile.
if (runs('6')) {
  const page = await newPage(1600, 960);
  await page.getByText('Nueva partida').click();
  await page.locator('form input[type=number]').fill('11');
  if (await page.getByTestId('difficulty').count()) await page.locator('[data-difficulty=realista]').click().catch(() => {});
  await page.getByTestId('guide-check').check();
  await page.waitForTimeout(200);
  await shot(page, '79-nueva-partida.png');
  if (await page.getByTestId('difficulty').count()) await page.locator('[data-difficulty=normal]').click().catch(() => {});
  await page.getByText('Fundar empresa').click();
  await page.waitForTimeout(2500);
  await page.getByTestId('tutorial').waitFor({ timeout: 5000 }).catch(() => fail('no apareció la guía de primeros pasos'));
  await page.locator('[data-layer=ghi]').click();
  await page.waitForTimeout(400);
  const tut = await page.getByTestId('tutorial').textContent();
  if (!/2\/6/.test(tut)) await fail('la guía no avanzó al elegir una capa: ' + tut);
  await shot(page, '80-guia.png');
  await page.getByRole('button', { name: 'Mapa base' }).click();
  await page.keyboard.press('h');
  await page.getByTestId('help-dialog').waitFor();
  await shot(page, '81-ayuda.png');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Menú', exact: true }).click();
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByTestId('settings-dialog').waitFor();
  await shot(page, '82-ajustes.png');
  await page.getByTestId('tutorial-toggle').uncheck();
  await page.keyboard.press('Escape');

  const file = JSON.parse(await page.evaluate(() => window.__voltaje.saveText()));
  const st = file.state;
  for (const n of ['tec_baterias', 'mercado_regional', 'mercado_colombia', 'mercado_chile']) if (!st.business.research.completed.includes(n)) st.business.research.completed.push(n);
  st.business.presence = { ...(st.business.presence ?? {}), CHL: { status: 'activa', level: 'representante', requestedTick: st.tick, readyTick: st.tick, setupCostUsd: 0, monthlyCostUsd: 0 } };
  st.company.cashUsd = 4e7;
  await page.evaluate((t) => window.__voltaje.loadText(t), JSON.stringify(file));
  await page.waitForTimeout(1800);
  await page.evaluate(({ a, b }) => {
    window.__voltaje.command({ type: 'createProject', techId: 'solar_fv', mw: 20, ...a });
    window.__voltaje.command({ type: 'createProject', techId: 'baterias', mw: 40, ...b });
  }, { a: SITE, b: BATTERY });
  await page.waitForTimeout(1000);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__voltaje.autopilot(760, 0));
  await page.waitForFunction(() => /2028/.test(document.querySelector('[data-testid=date]')?.textContent ?? ''), null, { timeout: 60000 }).catch(() => fail('el piloto automático no avanzó'));
  await page.waitForTimeout(1200);

  // resumen global
  await key(page, 'b', 'company-window');
  await page.getByTestId('company-overview').waitFor({ timeout: 5000 }).catch(() => fail('sin resumen global'));
  await page.waitForTimeout(500);
  await shot(page, '83-empresa-resumen.png');
  await at1280(page, '83-empresa-resumen-1280.png');

  // mercado laboral: contratar al candidato de mayor impacto en Panamá (la tabla los ordena así)
  await tab(page, 'contratar');
  await page.getByTestId('candidates').waitFor({ timeout: 5000 }).catch(() => fail('sin candidatos'));
  await page.locator('[data-candidate]').first().click();
  await page.waitForTimeout(300);
  await shot(page, '86-mercado-laboral.png');
  await page.getByTestId('candidate-card').getByRole('button', { name: 'Contratar' }).click();
  await page.getByTestId('candidate-card').getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForTimeout(700);
  await page.locator('[data-view=competidores]').click();
  await page.waitForTimeout(300);
  await shot(page, '87-personal-competidores.png');

  // equipo: plantilla con la persona nueva, subir el salario y asignar arrastrando
  await tab(page, 'equipo');
  await page.getByTestId('staff-table').waitFor();
  const rows = await page.locator('[data-employee]').count();
  if (rows < 3) await fail(`la contratación no quedó en la plantilla (${rows} personas)`);
  await page.locator('[data-employee]').first().click();
  await page.getByRole('button', { name: 'Mercado +5 %' }).click();
  await page.getByTestId('apply-salary').click();
  await page.waitForTimeout(600);
  await page.locator('.window-body').evaluate((e) => { e.scrollTop = 0; });
  await page.waitForTimeout(200);
  await shot(page, '84-equipo.png');
  await at1280(page, '84-equipo-1280.png');
  await page.locator('[data-view=asignacion]').click();
  await page.getByTestId('assign-board').waitFor();
  const target = page.locator('[data-drop]:not([data-drop="@oficina"])').first();
  const chip = page.locator('[data-drop="@oficina"] [data-chip]').first();
  if (await chip.count() && await target.count()) {
    await chip.dragTo(target);
    await page.waitForTimeout(800);
    const assigned = await target.locator('[data-chip]').count();
    if (!assigned) await fail('arrastrar no asignó a la persona al proyecto');
  }
  await shot(page, '85-asignacion.png');

  // reputación: inversión social en Panamá
  await tab(page, 'reputacion');
  await page.getByTestId('rep-countries').waitFor();
  await page.getByTestId('invest-card').getByRole('button', { name: 'Invertir' }).click();
  await page.getByTestId('invest-card').getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForTimeout(700);
  const causes = await page.getByTestId('rep-causes').textContent();
  if (!/inversión social/i.test(causes)) await fail('la inversión social no aparece en las causas');
  await shot(page, '88-reputacion.png');

  // oficinas: mejorar la de Chile a oficina local
  await tab(page, 'oficinas');
  await page.locator('[data-office=CHL]').waitFor();
  const up = page.locator('[data-office=CHL]').getByRole('button', { name: 'Mejorar' });
  if (await up.isEnabled()) {
    await up.click();
    await page.locator('[data-office=CHL]').getByRole('button', { name: 'Confirmar' }).click();
    await page.waitForTimeout(700);
    const oc = await page.locator('[data-office=CHL]').textContent();
    if (!/Mejorando/.test(oc)) await fail('la mejora de la oficina de Chile no empezó: ' + oc.slice(0, 200));
  } else console.log('Oficina de Chile: mejora bloqueada');
  await shot(page, '89-oficinas.png');

  // equipo del proyecto
  await key(page, 'p', 'projects-panel');
  await page.locator('[data-project=P1]').click();
  await page.getByTestId('project-window').waitFor();
  await tab(page, 'equipo');
  await page.getByTestId('project-team').waitFor({ timeout: 5000 }).catch(() => fail('sin pestaña Equipo del proyecto'));
  await page.waitForTimeout(400);
  await shot(page, '91-proyecto-equipo.png');
  await page.keyboard.press('Escape');

  // oficinas en el globo
  await page.evaluate(() => window.__voltaje.flyTo(-8, -76, 2.6, 0.1));
  await page.waitForTimeout(1400);
  const offs = await page.evaluate(() => window.__voltaje.officeScreenPos());
  if (offs.length < 2) await fail('faltan oficinas en el globo: ' + JSON.stringify(offs));
  await shot(page, '90-oficinas-globo.png');
  // Chile (en Panamá el rombo de una oportunidad puede quedar encima y gana el clic)
  const chl = offs.find((o) => o.code === 'CHL')?.screen;
  if (chl) {
    await page.mouse.click(chl.x, chl.y);
    await page.getByTestId('offices-tab').waitFor({ timeout: 3000 }).catch(() => fail('el ícono de la oficina no abrió Oficinas'));
  }
  console.log('Fase 6:', await page.getByTestId('date').textContent(), '· personas:', rows);
}

if (errors.length) await fail('errores en consola:\n' + errors.join('\n'));
console.log('Capturas en docs/capturas/');
await browser.close();
server.kill();
process.exit(0);
