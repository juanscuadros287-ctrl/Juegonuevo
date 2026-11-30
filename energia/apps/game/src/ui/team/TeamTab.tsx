import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { gameData } from '@voltaje/data';
import type { EmployeeView, TeamOverview } from '@voltaje/sim';
import { sim } from '../../worker/client';
import { ui, useUi } from '../store';
import { Bar, ConfirmButton, Empty, Pill, Section, Stat } from '../common';
import { Chart, CHART, baseOption } from '../Chart';
import { fmtMoney, fmtNum, fmtPct, monthLabel } from '../format';
import { countryName } from '../tech';
import { LANG_LABEL, fmtMult, moraleTone, multTone, quitTone, roleColor } from './labels';

const cmd = (c: Parameters<typeof sim.command>[0]) => sim.command(c);

/** Efectos que conviene que suban (el resto conviene que bajen). */
const HIGHER_BETTER = new Set(['permisos_aprobacion', 'social_aprobacion', 'mercado_ppa_exito', 'mercado_ppa_precio', 'ofertas_puntaje']);

/** Plantilla: salario vs mercado, moral, riesgo de renuncia, carga, asignación y aporte por proyecto. */
export function TeamTab() {
  const team = useUi((s) => s.views?.team?.team);
  const work = useUi((s) => s.views?.team?.workload);
  const [view, setView] = useState<'plantilla' | 'asignacion'>('plantilla');
  const [pick, setPick] = useState<string | null>(null);
  if (!team) return <Empty>Calculando…</Empty>;
  const sel = team.employees.find((e) => e.id === pick) ?? team.employees[0];
  const risky = team.employees.filter((e) => e.quitRiskMonthly >= 0.05).length;
  const over = team.employees.filter((e) => e.overloaded).length;

  return (
    <div data-testid="team-tab">
      <div className="stats-row">
        <Stat label="Plantilla" value={team.headcount} hint={`${team.hires} contratadas · ${team.quits} renuncias · ${team.fired} despidos`} />
        <Stat label="Costo mensual" value={fmtMoney(team.monthlyCostUsd)} hint="salarios + cargas sociales" />
        <Stat label="Moral media" value={team.headcount ? fmtNum(team.avgMorale, 0) : '—'} tone={team.headcount ? moraleTone(team.avgMorale) : undefined} />
        <Stat label="Riesgo de renuncia alto" value={risky} tone={risky ? 'bad' : 'good'} hint="≥ 5 % al mes" />
        <Stat label="Sobrecargadas" value={over} tone={over ? 'warn' : 'good'} hint="más proyectos que su capacidad" />
        <Stat label="Sin personal propio" value={`${team.externalScore} pts`} hint="consultor externo (efectos neutros)" />
      </div>

      <AreaGrid team={team} />

      <div className="row" style={{ margin: '14px 0 6px', gap: 4 }}>
        <button className={view === 'plantilla' ? 'active' : ''} onClick={() => setView('plantilla')} data-view="plantilla">Plantilla</button>
        <button className={view === 'asignacion' ? 'active' : ''} onClick={() => setView('asignacion')} data-view="asignacion">Tablero de asignación</button>
        <span className="spacer" />
        <button className="primary" onClick={() => ui.setCompanyTab('contratar')}>Contratar…</button>
      </div>

      {team.employees.length === 0 ? <Empty>No tienes personal propio: todo lo hacen consultores externos (efectos neutros). Contrata en el mercado laboral.</Empty> : view === 'plantilla' ? (
        <div className="split">
          <div className="split-main">
            <StaffTable list={team.employees} sel={sel?.id} onPick={setPick} />
            <HistoryChart team={team} />
          </div>
          {sel && <EmployeeCard e={sel} />}
        </div>
      ) : (
        <AssignmentBoard team={team} work={work} />
      )}
    </div>
  );
}

function AreaGrid({ team }: { team: TeamOverview }) {
  return (
    <Section title="Capacidad del equipo por área" right={<span className="dim small">puntaje 35 (consultor externo) → 100 · en la oficina del país de origen</span>}>
      <div className="area-grid">
        {team.areas.map((a) => (
          <div key={a.area} className="area-card" data-area={a.area}>
            <div className="row" style={{ gap: 6 }}><b>{a.label}</b><span className="spacer" /><span className="mono" style={{ color: a.gain > 0.25 ? 'var(--good)' : a.gain > 0 ? 'var(--text)' : 'var(--text-dim)' }}>{fmtNum(a.score, 0)}</span></div>
            <Bar value={(a.score - a.external) / (100 - a.external)} color={a.gain > 0 ? 'var(--good)' : 'var(--text-dim)'} height={4} />
            <div className="dim small" style={{ margin: '3px 0' }}>{a.people ? `${a.people} persona(s)` : 'consultor externo'}</div>
            {a.gain > 0 && a.effects.map((ef) => <div key={ef.id} className="small" style={{ color: tone(multTone(ef.multiplier, HIGHER_BETTER.has(ef.id))) }}>{ef.text}</div>)}
          </div>
        ))}
      </div>
    </Section>
  );
}

const NO_PROJECTS: never[] = [];
const tone = (t: 'good' | 'bad' | undefined) => (t ? `var(--${t})` : undefined);

function StaffTable({ list, sel, onPick }: { list: EmployeeView[]; sel?: string; onPick: (id: string) => void }) {
  return (
    <table className="grid-table" data-testid="staff-table">
      <thead><tr><th>Persona</th><th>País</th><th className="num">Habilidad</th><th className="num">Salario / mercado</th><th>Moral</th><th className="num">Renuncia/mes</th><th className="num">Carga</th><th>Asignación</th></tr></thead>
      <tbody>
        {list.map((e) => (
          <tr key={e.id} className={`clickable ${sel === e.id ? 'selected' : ''}`} onClick={() => onPick(e.id)} data-employee={e.id}>
            <td><span className="swatch" style={{ background: roleColor(e.role) }} /><b>{e.name}</b>{e.training.active && <> <Pill tone="info">capacitación</Pill></>}<div className="dim small">{e.roleName} · {fmtNum(e.experienceYears, 0)} años</div></td>
            <td>{countryName(e.countryCode)}</td>
            <td className="num mono">{fmtNum(e.skill, 0)}<div className="dim small">efectiva {fmtNum(e.effectiveSkill, 0)}</div></td>
            <td className="num mono">{fmtMoney(e.salaryUsdMonth)}<div className="small" style={{ color: e.payRatio < 0.97 ? 'var(--bad)' : e.payRatio > 1.05 ? 'var(--good)' : 'var(--text-dim)' }}>{fmtMult(e.payRatio, 0)} vs {fmtMoney(e.marketUsdMonth)}</div></td>
            <td style={{ minWidth: 110 }}><div className="row" style={{ gap: 6 }}><span className="mono" style={{ color: `var(--${moraleTone(e.morale)})` }}>{fmtNum(e.morale, 0)}</span><span className="dim small">→ {fmtNum(e.moraleTarget, 0)}</span></div><Bar value={e.morale / 100} color={`var(--${moraleTone(e.morale)})`} height={4} /></td>
            <td className="num mono" style={{ color: `var(--${quitTone(e.quitRiskMonthly)})` }}>{fmtPct(e.quitRiskMonthly, 1)}</td>
            <td className="num mono" style={{ color: e.overloaded ? 'var(--warn)' : undefined }}>{fmtNum(e.load, 0)} / {e.capacity}{e.overloaded && <div className="small">rinde {fmtPct(e.dilution, 0)}</div>}</td>
            <td className="small">{e.assignment.kind === 'oficina' ? <span className="dim">Oficina (todos)</span> : e.assignment.projects.map((p) => p.name).join(', ')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function HistoryChart({ team }: { team: TeamOverview }) {
  const key = `${team.history.length}-${team.history[team.history.length - 1]?.headcount ?? 0}`;
  const opt = useMemo(() => {
    const h = team.history.slice(-36);
    if (h.length < 2) return null;
    const o = baseOption(h.map((x) => monthLabel(x.year, x.month))) as Record<string, unknown>;
    const maxN = Math.max(1, ...h.map((x) => x.headcount));
    return {
      ...o,
      grid: { left: 40, right: 60, top: 30, bottom: 26 },
      yAxis: [
        { type: 'value', min: 0, max: 100, splitLine: { lineStyle: { color: CHART.grid } }, axisLabel: { color: CHART.text } },
        { type: 'value', min: 0, splitLine: { show: false }, axisLabel: { color: CHART.text, formatter: (v: number) => fmtMoney(v).replace('US$ ', '') } },
        { type: 'value', min: 0, max: maxN * 2.2, show: false },
      ],
      tooltip: { ...(o.tooltip as object), valueFormatter: undefined },
      series: [
        { name: 'Personas', type: 'bar', yAxisIndex: 2, data: h.map((x) => x.headcount), itemStyle: { color: CHART.info, opacity: 0.35 }, barMaxWidth: 14, tooltip: { valueFormatter: (v: unknown) => `${v} persona(s)` } },
        { name: 'Moral media', type: 'line', symbol: 'none', data: h.map((x) => Math.round(x.avgMorale)), itemStyle: { color: CHART.good }, lineStyle: { width: 2 } },
        { name: 'Costo mensual', type: 'line', yAxisIndex: 1, symbol: 'none', data: h.map((x) => Math.round(x.costUsd)), itemStyle: { color: CHART.accent }, tooltip: { valueFormatter: (v: unknown) => fmtMoney(Number(v)) } },
      ],
    };
  }, [key]);
  return <Section title="Historial del equipo">{opt ? <Chart option={opt} height={200} /> : <div className="dim small">El historial empieza con el primer cierre de mes.</div>}</Section>;
}

function EmployeeCard({ e }: { e: EmployeeView }) {
  const projects = useUi((s) => s.views?.projects ?? NO_PROJECTS);
  const active = projects.filter((p) => p.active);
  const [salary, setSalary] = useState(Math.round(e.salaryUsdMonth));
  const [assign, setAssign] = useState<string[]>(e.assignment.kind === 'proyectos' ? e.assignment.projects.map((p) => p.id) : []);
  useEffect(() => { setSalary(Math.round(e.salaryUsdMonth)); }, [e.id, e.salaryUsdMonth]);
  const assignKey = e.assignment.kind === 'proyectos' ? e.assignment.projects.map((p) => p.id).join(',') : '';
  useEffect(() => { setAssign(assignKey ? assignKey.split(',') : []); }, [e.id, assignKey]);
  const train = gameData.simData.team?.mercado_laboral;
  const changed = assign.slice().sort().join(',') !== assignKey.split(',').filter(Boolean).sort().join(',');
  const toggle = (id: string) => setAssign((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));
  return (
    <div className="side-card" data-testid="employee-card" style={{ borderTop: `3px solid ${roleColor(e.role)}` }}>
      <div style={{ fontSize: 15, fontWeight: 700 }}>{e.name}</div>
      <div className="small" style={{ color: roleColor(e.role), margin: '2px 0 6px' }}>{e.roleName} · {countryName(e.countryCode)}</div>
      <table className="kv"><tbody>
        <tr><td>Habilidad (efectiva)</td><td>{fmtNum(e.skill, 0)} ({fmtNum(e.effectiveSkill, 0)})</td></tr>
        <tr><td>Experiencia</td><td>{fmtNum(e.experienceYears, 1)} años</td></tr>
        <tr><td>Idiomas</td><td>{e.languages.map((l) => LANG_LABEL[l] ?? l).join(', ')}</td></tr>
        <tr><td>Costo para la empresa</td><td>{fmtMoney(e.employerCostUsdMonth)}/mes</td></tr>
        <tr><td>Moral (objetivo)</td><td>{fmtNum(e.morale, 0)} → {fmtNum(e.moraleTarget, 0)}</td></tr>
        <tr><td>Riesgo de renuncia</td><td style={{ color: `var(--${quitTone(e.quitRiskMonthly)})` }}>{fmtPct(e.quitRiskMonthly, 1)} al mes</td></tr>
        <tr><td>Contratación</td><td>{e.hiredDate}</td></tr>
        <tr><td>Capacitaciones</td><td>{e.trainings}{e.training.active ? ` (en curso, ${e.training.daysLeft} d)` : ''}</td></tr>
      </tbody></table>

      <div className="stat-label" style={{ margin: '12px 0 4px' }}>Aporte por proyecto (puntaje del área sin → con)</div>
      {e.perProject.length === 0 ? <div className="dim small">Sin proyectos activos que atender.</div> : e.perProject.map((p) => (
        <div key={p.projectId} className="row small" style={{ gap: 6 }}>
          <button className="link ellipsis" style={{ flex: 1, textAlign: 'left' }} onClick={() => ui.openProject(p.projectId, 'equipo')}>{p.name}</button>
          <span className="mono dim">{fmtNum(p.scoreWithout, 0)} → </span><span className="mono" style={{ color: p.scoreWith > p.scoreWithout + 0.5 ? 'var(--good)' : undefined }}>{fmtNum(p.scoreWith, 0)}</span>
        </div>
      ))}

      <div className="stat-label" style={{ margin: '12px 0 4px' }}>Salario mensual</div>
      <div className="row" style={{ gap: 6 }}>
        <input type="number" value={salary} step={50} min={0} style={{ flex: 1, minWidth: 0 }} onChange={(ev) => setSalary(Math.max(0, Math.round(+ev.target.value || 0)))} data-testid="salary-input" />
        <button style={{ whiteSpace: 'nowrap' }} onClick={() => setSalary(Math.round(e.marketUsdMonth * 1.05))} title="Salario de mercado + 5 %">Mercado +5 %</button>
        <button className="primary" disabled={salary === Math.round(e.salaryUsdMonth)} onClick={() => cmd({ type: 'setSalary', employeeId: e.id, salaryUsdMonth: salary })} data-testid="apply-salary">Aplicar</button>
      </div>
      <div className="dim small" style={{ marginTop: 3 }}>Mercado {fmtMoney(e.marketUsdMonth)} · nuevo {fmtMult(salary / Math.max(1, e.marketUsdMonth), 0)} vs mercado. La moral sube con el sueldo y baja con la sobrecarga.</div>

      <div className="stat-label" style={{ margin: '12px 0 4px' }}>Asignación</div>
      <div className="assign-list">
        <label className="row small"><input type="checkbox" checked={assign.length === 0} onChange={() => setAssign([])} /> Oficina (atiende todos los proyectos que necesitan su área)</label>
        {active.map((p) => (
          <label key={p.id} className="row small"><input type="checkbox" checked={assign.includes(p.id)} onChange={() => toggle(p.id)} /> <span className="ellipsis">{p.name}</span><span className="spacer" /><span className="dim">{p.stageLabel}</span></label>
        ))}
      </div>
      <button className="primary" style={{ marginTop: 6 }} disabled={!changed} onClick={() => cmd({ type: 'assignEmployee', employeeId: e.id, projectIds: assign })} data-testid="apply-assign">Asignar</button>

      <div className="row" style={{ marginTop: 14, gap: 6, flexWrap: 'wrap' }}>
        <button disabled={e.training.active} onClick={() => cmd({ type: 'trainEmployee', employeeId: e.id })}
          title={train ? `Costo ${fmtMoney(train.capacitacion_costo_usd.min)}–${fmtMoney(train.capacitacion_costo_usd.max)}, ${train.capacitacion_dias.min}–${train.capacitacion_dias.max} días sin trabajar; +${train.capacitacion_ganancia.base} × (1 − habilidad/100) puntos` : undefined}>
          Capacitar{train ? ` (~${fmtMoney(train.capacitacion_costo_usd.base)})` : ''}
        </button>
        <span className="spacer" />
        <ConfirmButton className="danger" confirm={`Indemnización ${fmtMoney(e.severanceUsd)}`} onConfirm={() => cmd({ type: 'fireEmployee', employeeId: e.id })}>Despedir</ConfirmButton>
      </div>
    </div>
  );
}

/** Tablero: arrastrar a una persona sobre un proyecto la asigna (se suma a sus proyectos); sobre «Oficina» la devuelve a la oficina. */
function AssignmentBoard({ team, work }: { team: TeamOverview; work?: { projects: { projectId: string; name: string; stage: string; dedicated: string[]; scores: Record<string, number> }[] } }) {
  const [over, setOver] = useState<string | null>(null);
  const byId = new Map(team.employees.map((e) => [e.id, e]));
  const drop = (target: string) => (ev: DragEvent) => {
    ev.preventDefault();
    setOver(null);
    const id = ev.dataTransfer.getData('text/voltaje-employee');
    const e = byId.get(id);
    if (!e) return;
    const cur = e.assignment.kind === 'proyectos' ? e.assignment.projects.map((p) => p.id) : [];
    const next = target === '@oficina' ? [] : cur.includes(target) ? cur : [...cur, target];
    cmd({ type: 'assignEmployee', employeeId: id, projectIds: next });
  };
  const zone = (id: string) => ({
    onDragOver: (ev: DragEvent) => { ev.preventDefault(); setOver(id); },
    onDragLeave: () => setOver((o) => (o === id ? null : o)),
    onDrop: drop(id),
    className: `drop-zone ${over === id ? 'over' : ''}`,
  });
  const chip = (e: EmployeeView, fromProject?: string) => (
    <span key={e.id + (fromProject ?? '')} className="person-chip" draggable data-chip={e.id}
      onDragStart={(ev) => { ev.dataTransfer.setData('text/voltaje-employee', e.id); ev.dataTransfer.effectAllowed = 'move'; }}
      style={{ borderColor: roleColor(e.role) }} title={`${e.roleName} · habilidad ${fmtNum(e.skill, 0)} · carga ${fmtNum(e.load, 0)}/${e.capacity}`}>
      <i style={{ background: roleColor(e.role) }} />{e.name.split(' ')[0]}{e.overloaded && <span style={{ color: 'var(--warn)' }}> ●</span>}
      {fromProject && <button className="chip-x" title="Quitar de este proyecto" onClick={() => {
        const cur = e.assignment.kind === 'proyectos' ? e.assignment.projects.map((p) => p.id) : [];
        cmd({ type: 'assignEmployee', employeeId: e.id, projectIds: cur.filter((x) => x !== fromProject) });
      }}>×</button>}
    </span>
  );
  const officeStaff = team.employees.filter((e) => e.assignment.kind === 'oficina');
  return (
    <div data-testid="assign-board">
      <div className="dim small" style={{ marginBottom: 8 }}>Arrastra a una persona sobre un proyecto para dedicarla a él (puede atender varios). En la oficina atiende todos los proyectos que necesitan su área, con más carga.</div>
      <div {...zone('@oficina')} data-drop="@oficina">
        <div className="row"><b>Oficina</b><span className="dim small">atiende todos los proyectos</span></div>
        <div className="chips">{officeStaff.length ? officeStaff.map((e) => chip(e)) : <span className="dim small">nadie</span>}</div>
      </div>
      <div className="board-grid">
        {(work?.projects ?? []).map((p) => (
          <div key={p.projectId} {...zone(p.projectId)} data-drop={p.projectId}>
            <div className="row" style={{ gap: 6 }}><b className="ellipsis">{p.name}</b><span className="spacer" /><button className="link small" onClick={() => ui.openProject(p.projectId, 'equipo')}>equipo →</button></div>
            <div className="dim small">permisos {fmtNum(p.scores.permisos ?? 35, 0)} · recurso {fmtNum(p.scores.recurso ?? 35, 0)} · obra {fmtNum(p.scores.obra ?? 35, 0)} · finanzas {fmtNum(p.scores.finanzas ?? 35, 0)}</div>
            <div className="chips">{p.dedicated.length ? p.dedicated.map((id) => byId.get(id)).filter((e): e is EmployeeView => !!e).map((e) => chip(e, p.projectId)) : <span className="dim small">sin personal dedicado</span>}</div>
          </div>
        ))}
        {!work?.projects.length && <Empty>Sin proyectos activos.</Empty>}
      </div>
    </div>
  );
}
