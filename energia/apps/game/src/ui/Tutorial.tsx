import { useEffect, useSyncExternalStore } from 'react';
import type { GameState } from '@voltaje/sim';
import { ui, useUi, type UiState } from './store';
import { settings } from './settings';

interface Step { id: string; title: string; text: string; done: (s: UiState, g: GameState) => boolean; action?: { label: string; run: () => void } }

const firstProject = (g: GameState) => g.projects.find((p) => !['vendido', 'desmantelado', 'abandonado'].includes(p.stage));

/** Guía de primeros pasos: explorar capas → desarrollar un sitio → estudios → permisos → financiación → construcción. */
const STEPS: Step[] = [
  { id: 'capas', title: 'Explora las capas de recursos', text: 'En el panel izquierdo elige una capa (sol, viento, geotermia…). Las zonas claras tienen más recurso. Arrastra para girar el globo y usa la rueda para acercarte.',
    done: (s) => !!s.layerId },
  { id: 'sitio', title: 'Desarrolla un sitio', text: 'Haz clic en una celda de Panamá y pulsa «Desarrollar proyecto aquí». Compara TIR, VAN y probabilidad de éxito; luego crea el proyecto.',
    done: (_s, g) => g.projects.length > 0 },
  { id: 'estudios', title: 'Encarga estudios', text: 'En la pestaña Estudios del proyecto encarga la medición del recurso y la prefactibilidad: reducen la incertidumbre y descubren hallazgos a tiempo.',
    done: (_s, g) => g.projects.some((p) => Object.keys(p.studies).length > 0),
    action: { label: 'Abrir el proyecto', run: () => { const p = firstProject(ui.get().game!); if (p) ui.openProject(p.id, 'estudios'); } } },
  { id: 'permisos', title: 'Solicita los permisos', text: 'La pestaña Permisos muestra el grafo del país: pide los que ya tienen sus requisitos. Pon el juego en marcha (Espacio o 1–5) para que avance el tiempo.',
    done: (_s, g) => g.projects.some((p) => Object.keys(p.permits).length > 0),
    action: { label: 'Ver permisos', run: () => { const p = firstProject(ui.get().game!); if (p) ui.openProject(p.id, 'permisos'); } } },
  { id: 'financiacion', title: 'Consigue la financiación', text: 'Con permisos clave y un PPA (pestaña Comercial), elige banco y estructura en Financiación. La vista previa muestra deuda, aporte propio y TIR.',
    done: (_s, g) => g.projects.some((p) => p.financing?.status === 'cerrado'),
    action: { label: 'Ver financiación', run: () => { const p = firstProject(ui.get().game!); if (p) ui.openProject(p.id, 'financiacion'); } } },
  { id: 'obra', title: 'Construye', text: 'En Construcción elige proveedores de equipos y EPC e inicia la obra. Contrata un gerente de proyecto (G → Mercado laboral) para reducir sobrecostos y accidentes.',
    done: (_s, g) => g.projects.some((p) => !!p.construction),
    action: { label: 'Ver construcción', run: () => { const p = firstProject(ui.get().game!); if (p) ui.openProject(p.id, 'construccion'); } } },
];

export function Tutorial() {
  const show = useUi((s) => s.tutorial);
  const st = useSyncExternalStore(settings.subscribe, settings.get);
  const s = useUi((x) => x);
  const g = s.game;
  // marca los pasos cumplidos (se recuerdan entre partidas)
  const newly = g && show ? STEPS.filter((x) => !st.tutorialDone.includes(x.id) && x.done(s, g)).map((x) => x.id) : [];
  useEffect(() => { if (newly.length) settings.set({ tutorialDone: [...settings.get().tutorialDone, ...newly] }); }, [newly.join(',')]);
  if (!show || !g || s.window || s.developAt || s.dialog) return null;
  const done = new Set([...st.tutorialDone, ...newly]);
  const idx = STEPS.findIndex((x) => !done.has(x.id));
  const close = () => { settings.set({ tutorial: false }); ui.set({ tutorial: false }); };
  if (idx < 0) {
    return (
      <div className="panel tutorial" data-testid="tutorial">
        <div className="row"><b>¡Guía completada!</b><span className="spacer" /><button onClick={close} title="Cerrar la guía">✕</button></div>
        <div className="dim small">Ya conoces el ciclo completo. Pulsa H para ver los atajos o abre la ventana Empresa (B) para contratar y expandirte.</div>
      </div>
    );
  }
  const step = STEPS[idx];
  return (
    <div className="panel tutorial" data-testid="tutorial">
      <div className="row" style={{ gap: 6 }}>
        <span className="tutorial-step">{idx + 1}/{STEPS.length}</span><b>{step.title}</b><span className="spacer" />
        <button onClick={close} title="Ocultar la guía (se reactiva en Ajustes o con H)">✕</button>
      </div>
      <div className="small" style={{ margin: '6px 0 8px' }}>{step.text}</div>
      <div className="tutorial-dots">{STEPS.map((x, i) => <i key={x.id} className={done.has(x.id) ? 'done' : i === idx ? 'now' : ''} title={x.title} />)}</div>
      <div className="row" style={{ marginTop: 8, gap: 6 }}>
        {step.action && g.projects.length > 0 && <button onClick={step.action.run}>{step.action.label}</button>}
        <span className="spacer" />
        <button className="link small" onClick={() => settings.set({ tutorialDone: [...settings.get().tutorialDone, step.id] })}>Saltar paso</button>
      </div>
    </div>
  );
}
