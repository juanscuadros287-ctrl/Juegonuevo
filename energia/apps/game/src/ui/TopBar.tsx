import { useEffect, useRef, useState } from 'react';
import { gameData } from '@voltaje/data';
import { currentDate, formatDate } from '@voltaje/sim';
import { FUELS_PICK, ui, useUi, type WindowId } from './store';
import { fmtMoney, fmtNum } from './format';
import { riskLevel } from './FinancePanel';
import { isGrave } from './power/worldLabels';

function NavButton({ id, label, keyHint, badge, tone, title }: { id: WindowId; label: string; keyHint: string; badge?: number; tone?: string; title?: string }) {
  const open = useUi((s) => s.window === id || (id === 'projects' && s.window === 'project'));
  return (
    <button className={open ? 'active' : ''} data-nav={id} onClick={() => ui.openWindow(id)} title={`${title ?? label} (${keyHint})`} style={{ position: 'relative' }}>
      {label}
      {!!badge && <span className="nav-badge" style={{ background: tone ?? 'var(--accent)' }}>{badge > 99 ? '99+' : badge}</span>}
    </button>
  );
}

/** Menú desplegable «Más» con las ventanas de consulta (competidores y proveedores). */
function MoreMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const win = useUi((s) => s.window);
  const active = win === 'competitors' || win === 'suppliers' || win === 'countries' || win === 'catalog' || win === 'power' || win === 'world';
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', off);
    return () => window.removeEventListener('mousedown', off);
  }, [open]);
  const item = (id: WindowId, label: string, key: string, hint: string) => (
    <button className={`menu-item ${win === id ? 'selected' : ''}`} data-nav={id} onClick={() => { setOpen(false); ui.openWindow(id); }}>
      <span>{label}<span className="dim menu-hint">{hint}</span></span><span className="spacer" /><kbd>{key}</kbd>
    </button>
  );
  return (
    <div className="menu-wrap" ref={ref}>
      <button className={active ? 'active' : ''} data-nav="more" onClick={() => setOpen(!open)} title="Mercado eléctrico, mundo, países, tecnologías, competidores y proveedores">
        Más ▾
      </button>
      {open && (
        <div className="panel menu">
          {item('power', 'Mercado eléctrico', 'L', 'spot horario, oferta, previsión, clima')}
          {item('world', 'Mundo', 'W', 'eventos, gobiernos, regulación')}
          <div className="menu-sep" />
          {item('countries', 'Países y expansión', 'X', 'presencia, moneda, permisos, mercados')}
          {item('catalog', 'Tecnologías', 'T', 'catálogo comparativo y LCOE por país')}
          <button className="menu-item" data-nav="fuels" onClick={() => { setOpen(false); ui.openPanel('countries', FUELS_PICK); }}>
            <span>Combustibles<span className="dim menu-hint">precios e historial</span></span><span className="spacer" />
          </button>
          <div className="menu-sep" />
          {item('competitors', 'Competidores', 'R', 'empresas rivales, cuota y plantas')}
          {item('suppliers', 'Proveedores', 'V', 'precios, materiales y plazos')}
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const game = useUi((s) => s.game);
  const speedId = useUi((s) => s.speedId);
  const unread = useUi((s) => s.unread);
  const fin = useUi((s) => s.views?.finance);
  const projects = useUi((s) => s.views?.projects);
  const biz = useUi((s) => s.views?.business);
  const contractAlerts = useUi((s) => (s.game?.business?.contracts ?? []).filter((k) => k.status === 'sin_proyecto' || ((k.status === 'en_desarrollo') && s.game!.tick > k.codDeadlineTick)).length);
  const researching = useUi((s) => !!s.game?.business?.research.active);
  const teamAlerts = useUi((s) => s.views?.team?.alerts ?? 0);
  if (!game) return null;
  const date = currentDate(game);
  const cash = game.company.cashUsd;
  const runway = fin?.bankruptcy.runwayMonths ?? null;
  const risk = fin ? riskLevel(fin) : null;
  const alerts = (projects ?? []).filter((p) => p.active).reduce((a, p) => a + p.warnings.length, 0);
  const active = (projects ?? []).filter((p) => p.active).length;

  return (
    <div className="panel row topbar">
      <div className="brand">{gameData.game.nombre.toUpperCase()}</div>
      <div className="company ellipsis" title={game.company.name}>{game.company.name}</div>
      <div className="row" style={{ gap: 4 }}>
        <NavButton id="projects" label={`Proyectos${active ? ` · ${active}` : ''}`} keyHint="P" badge={alerts} tone="var(--warn)" />
        <NavButton id="market" label="Mercado" keyHint="M" title="Licitaciones y ofertas" badge={biz?.biddableCount} tone="var(--info)" />
        <NavButton id="contracts" label="Contratos" keyHint="C" badge={contractAlerts} tone="var(--warn)" />
        <NavButton id="research" label="I+D" keyHint="I" title={researching ? 'Investigación y desarrollo (investigando)' : 'Investigación y desarrollo: nada en curso'} badge={researching ? 0 : 1} tone="var(--warn)" />
        <NavButton id="finance" label="Finanzas" keyHint="F" />
        <NavButton id="company" label="Empresa" keyHint="B" title="Empresa: resumen global, equipo (G), reputación (U) y oficinas (O)" badge={teamAlerts} tone="var(--warn)" />
        <NavButton id="events" label="Eventos" keyHint="E" badge={unread} />
        <MoreMenu />
      </div>
      <div className="spacer" />
      <WorldChip />
      <div className="mono date" title={formatDate(date)}><span className="date-long" data-testid="date">{formatDate(date)}</span><span className="date-short">{formatDate(date, true)}</span></div>
      <div className="row" style={{ gap: 4 }}>
        <button className={speedId === null ? 'active' : ''} onClick={() => ui.setSpeed(null)} title="Pausa (Espacio)">❚❚</button>
        {gameData.game.velocidades.map((v, i) => (
          <button key={v.id} className={speedId === v.id ? 'active' : ''} onClick={() => ui.setSpeed(v.id)}
            title={`${v.dias_por_segundo} día(s) por segundo (tecla ${i + 1})`}>{v.etiqueta}</button>
        ))}
      </div>
      <div className="spacer" />
      <button className="cash" onClick={() => ui.openWindow('finance')}
        title={`Caja · ${runway === null ? 'la empresa genera caja' : `alcanza para ~${fmtNum(runway, 0)} meses`}${risk ? ` · riesgo de quiebra: ${risk.label.toLowerCase()}` : ''}`}>
        <span className="dim cash-label">Caja </span>
        <span className="mono" style={{ fontSize: 15, fontWeight: 700, color: cash < 0 ? 'var(--bad)' : runway !== null && runway < 6 ? 'var(--warn)' : 'var(--good)' }} data-testid="cash">{fmtMoney(cash)}</span>
        {runway !== null && <span className="dim mono" style={{ fontSize: 11 }}> · {fmtNum(runway, 0)} m</span>}
      </button>
      <div className="row" style={{ gap: 4 }}>
        <button onClick={() => ui.set({ dialog: 'save' })} title="Guardar (⌘S)">Guardar</button>
        <button className="topbar-extra" onClick={() => ui.set({ dialog: 'load' })}>Cargar</button>
        <button className="topbar-extra" onClick={() => ui.set({ dialog: 'help' })} title="Ayuda y atajos (H)" data-nav="help">?</button>
        <button onClick={() => ui.set({ dialog: 'menu' })}>Menú</button>
      </div>
    </div>
  );
}

/** Clima del año y eventos activos del mundo (clic → Mundo). */
function WorldChip() {
  const p = useUi((s) => s.views?.power);
  const open = useUi((s) => s.window === 'world');
  if (!p) return null;
  const grave = p.worldActive.filter(isGrave).length;
  const n = p.worldActive.length;
  const enso = p.climate.enso;
  return (
    <button className={`world-chip ${open ? 'active' : ''}`} data-nav="world-chip" onClick={() => ui.openWindow('world')}
      title={`Mundo (W): ${n} evento(s) activo(s)${grave ? `, ${grave} grave(s)` : ''} · ${p.climate.ensoLabel} · ${p.climate.hydrologyLabel.toLowerCase()} en el país de origen`} style={{ position: 'relative' }}>
      <span style={{ color: open ? 'inherit' : enso === 'nino' ? 'var(--warn)' : enso === 'nina' ? 'var(--info)' : 'var(--text-dim)' }}>{enso === 'neutral' ? '◌' : '●'}</span>
      <span className="wc-text"> {p.climate.ensoLabel}</span>
      <span> Mundo</span>
      {n > 0 && <span className="nav-badge" style={{ background: grave ? 'var(--bad)' : 'var(--info)' }}>{n}</span>}
    </button>
  );
}
