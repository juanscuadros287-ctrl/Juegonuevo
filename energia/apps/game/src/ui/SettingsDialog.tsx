import { useSyncExternalStore, type ReactNode } from 'react';
import { gameData } from '@voltaje/data';
import { ui, useUi } from './store';
import { settings, type Settings } from './settings';
import { sound } from './sound';

function useSettings(): Settings {
  return useSyncExternalStore(settings.subscribe, settings.get);
}

function Modal({ title, children, width = 520, testId }: { title: string; children: ReactNode; width?: number; testId?: string }) {
  const close = () => ui.set({ dialog: null });
  return (
    <div className="modal-back" onClick={close}>
      <div className="panel modal" style={{ width: `min(${width}px, calc(100vw - 24px))` }} onClick={(e) => e.stopPropagation()} data-testid={testId}>
        <div className="row" style={{ marginBottom: 12 }}><div className="window-title" style={{ fontSize: 16 }}>{title}</div><span className="spacer" /><button onClick={close} title="Cerrar (Esc)">✕</button></div>
        {children}
      </div>
    </div>
  );
}

/** Ajustes: calidad gráfica, sonido, guía e idioma (no se guardan en la partida). */
export function SettingsDialog() {
  const dialog = useUi((s) => s.dialog);
  const st = useSettings();
  const screen = useUi((s) => s.screen);
  if (dialog !== 'settings') return null;
  const reload = () => {
    if (screen === 'game' && !confirm('Recargar aplica la calidad gráfica, pero perderás el progreso no guardado. ¿Continuar?')) return;
    location.reload();
  };
  return (
    <Modal title="Ajustes" testId="settings-dialog">
      <div className="settings-grid">
        <div className="stat-label">Calidad gráfica</div>
        <div>
          <div className="row" style={{ gap: 4 }}>
            <span className="dim small" style={{ marginRight: 4 }}>Texturas del globo</span>
            <button className={st.texSize === 4096 ? 'active' : ''} onClick={() => settings.set({ texSize: 4096 })}>4096 px</button>
            <button className={st.texSize === 8192 ? 'active' : ''} onClick={() => settings.set({ texSize: 8192 })}>8192 px</button>
          </div>
          <label className="row small" style={{ marginTop: 6 }}><input type="checkbox" checked={st.antialias} onChange={(e) => settings.set({ antialias: e.target.checked })} /> Antialias (bordes suaves)</label>
          <div className="dim small" style={{ marginTop: 4 }}>8192 px muestra costas nítidas de cerca (Apple Silicon); 4096 px carga más rápido y usa menos memoria. Se aplica al recargar.</div>
          <button style={{ marginTop: 6 }} onClick={reload}>Recargar ahora</button>
        </div>

        <div className="stat-label">Sonido</div>
        <div>
          <label className="row small"><input type="checkbox" checked={st.sound} onChange={(e) => settings.set({ sound: e.target.checked })} data-testid="sound-toggle" /> Clics y notificaciones</label>
          <div className="row" style={{ gap: 8, marginTop: 6 }}>
            <span className="dim small">Volumen</span>
            <input type="range" min={0} max={1} step={0.05} value={st.volume} disabled={!st.sound} onChange={(e) => settings.set({ volume: +e.target.value })} />
            <span className="mono small" style={{ width: 46, whiteSpace: 'nowrap' }}>{Math.round(st.volume * 100)} %</span>
            <button disabled={!st.sound} onClick={() => sound.notify('good')}>Probar</button>
          </div>
        </div>

        <div className="stat-label">Guía</div>
        <div>
          <label className="row small"><input type="checkbox" checked={st.tutorial} onChange={(e) => { settings.set({ tutorial: e.target.checked }); ui.set({ tutorial: e.target.checked }); }} data-testid="tutorial-toggle" /> Mostrar la guía de primeros pasos</label>
          <button style={{ marginTop: 6 }} onClick={() => { settings.set({ tutorial: true, tutorialDone: [] }); ui.set({ tutorial: true }); }}>Reiniciar la guía</button>
        </div>

        <div className="stat-label">Idioma</div>
        <div><select disabled value="es"><option value="es">Español</option></select></div>
      </div>
    </Modal>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Espacio', 'Pausa / reanudar'],
  [`1 – ${gameData.game.velocidades.length}`, `Velocidad (${gameData.game.velocidades.map((v) => `${v.etiqueta} = ${v.dias_por_segundo} d/s`).join(' · ')})`], ['+ / −', 'Acercar / alejar el globo'],
  ['P', 'Proyectos'], ['M', 'Mercado (licitaciones)'], ['C', 'Contratos'], ['I', 'Investigación (I+D)'], ['F', 'Finanzas'], ['E', 'Registro de eventos'],
  ['B', 'Empresa: resumen global'], ['G', 'Equipo'], ['U', 'Reputación'], ['O', 'Oficinas'],
  ['L', 'Mercado eléctrico'], ['W', 'Mundo'], ['X', 'Países y expansión'], ['T', 'Tecnologías'], ['R', 'Competidores'], ['V', 'Proveedores'],
  ['H o ?', 'Esta ayuda'], ['Esc', 'Cerrar (diálogo → ventana → selección)'], ['⌘/Ctrl + S', 'Guardar'],
];

/** Ayuda: atajos y primeros pasos. */
export function HelpDialog() {
  const dialog = useUi((s) => s.dialog);
  if (dialog !== 'help') return null;
  return (
    <Modal title="Ayuda" width={780} testId="help-dialog">
      <div className="grid2">
        <div>
          <div className="stat-label" style={{ marginBottom: 6 }}>Atajos de teclado</div>
          <table className="kv"><tbody>
            {SHORTCUTS.map(([k, v]) => <tr key={k}><td>{v}</td><td><kbd>{k}</kbd></td></tr>)}
          </tbody></table>
        </div>
        <div className="help-text">
          <div className="stat-label" style={{ marginBottom: 6 }}>Primeros pasos</div>
          <ol>
            <li><b>Explora las capas</b> (panel izquierdo): sol, viento, geotermia, lluvia… Las zonas claras tienen más recurso.</li>
            <li><b>Elige una celda</b> y pulsa «Desarrollar proyecto aquí»: compara TIR, VAN y probabilidad de éxito antes de gastar.</li>
            <li><b>Estudios</b>: reducen la incertidumbre del recurso y descubren hallazgos (mejor antes que en la obra).</li>
            <li><b>Permisos</b>: siguen un grafo por país; algunos se pueden pedir en paralelo. Un buen abogado y la reputación con la comunidad ayudan.</li>
            <li><b>PPA y financiación</b>: un contrato de venta y un banco bajan el capital propio necesario.</li>
            <li><b>Construcción</b>: elige proveedores y EPC; un gerente de proyecto reduce sobrecostos y accidentes.</li>
          </ol>
          <div className="stat-label" style={{ margin: '10px 0 6px' }}>Consejos</div>
          <ul>
            <li>Nada es gratis: cada decisión cuesta caja, tiempo y riesgo. Vigila los meses de caja en la barra.</li>
            <li>«Comprobar viabilidad» simula el resto del ciclo (Monte Carlo) con el riesgo real.</li>
            <li>Vender un proyecto listo para construir es una forma de hacer caja al principio.</li>
            <li>Sin personal propio trabajas con consultores (efectos neutros); contrata cuando tengas varios proyectos.</li>
          </ul>
          <button style={{ marginTop: 8 }} onClick={() => { settings.set({ tutorial: true }); ui.set({ tutorial: true, dialog: null }); }}>Mostrar la guía de primeros pasos</button>
        </div>
      </div>
    </Modal>
  );
}
