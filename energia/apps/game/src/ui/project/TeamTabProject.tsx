import type { ProjectDetail } from '@voltaje/sim';
import { ui, useUi } from '../store';
import { Bar, Empty, Section, Stat } from '../common';
import { fmtNum, fmtPct } from '../format';
import { fmtMult, multTone, roleColor } from '../team/labels';

const tc = (t: 'good' | 'bad' | undefined) => (t ? `var(--${t})` : undefined);
/** Multiplicador con su color según convenga que suba o baje. */
function M({ v, up = false }: { v: number; up?: boolean }) {
  return <span className="mono" style={{ color: tc(multTone(v, up)) }}>{fmtMult(v)}</span>;
}

/** Fase 6: equipo del proyecto (puntaje por área, quién aporta) y los modificadores que se aplican hoy. */
export function TeamTabProject({ d }: { d: ProjectDetail }) {
  const t = useUi((s) => (s.views?.projectTeam?.projectId === d.summary.id ? s.views.projectTeam : null));
  if (!t) return <Empty>Calculando el equipo del proyecto…</Empty>;
  const a = t.applied;
  const staffed = t.areas.filter((x) => x.contributors.length).length;
  return (
    <div data-testid="project-team">
      <div className="stats-row">
        <Stat label="Personal dedicado" value={t.assigned.length} hint={t.assigned.length ? t.assigned.map((x) => x.name.split(' ')[0]).join(', ') : 'atiende la oficina'} />
        <Stat label="Áreas con equipo propio" value={`${staffed} / ${t.areas.length}`} hint="el resto: consultor externo (neutro)" />
        <Stat label="Costo de desarrollo" value={fmtMult(a.devCostMult)} tone={multTone(a.devCostMult, false)} hint="oficina en el país" />
        <Stat label="Conflicto comunitario" value={a.conflictProbMonthly ? `${fmtPct(a.conflictProbMonthly, 2)}/mes` : '—'} tone={a.conflictProbMonthly > 0.012 ? 'warn' : undefined} hint="solo durante la obra" />
      </div>
      <div className="row" style={{ margin: '10px 0 0' }}>
        <span className="dim small">Asigna personal desde la ventana Empresa (arrastrando en el tablero o con el selector de cada persona).</span>
        <span className="spacer" />
        <button onClick={() => ui.openCompany('equipo', false)}>Equipo de la empresa (G)…</button>
      </div>

      <Section title="Puntaje por área">
        <div className="area-grid">
          {t.areas.map((x) => (
            <div key={x.area} className="area-card" data-area={x.area}>
              <div className="row"><b>{x.label}</b><span className="spacer" /><span className="mono" style={{ color: x.gain > 0 ? 'var(--good)' : 'var(--text-dim)' }}>{fmtNum(x.score, 0)}</span></div>
              <Bar value={x.gain} color={x.gain > 0 ? 'var(--good)' : 'var(--text-dim)'} height={4} />
              {x.contributors.length === 0 ? <div className="dim small" style={{ marginTop: 3 }}>consultor externo</div> : x.contributors.map((c) => (
                <div key={c.employeeId} className="row small" style={{ gap: 4, marginTop: 3 }}>
                  <i className="dot" style={{ background: roleColor(c.role) }} /><span className="ellipsis" style={{ flex: 1 }} title={c.roleName}>{c.name}</span>
                  <span className="mono">{fmtNum(c.contribution, 0)}</span>
                  {c.dilution < 0.999 && <span className="small" style={{ color: 'var(--warn)' }} title={`carga ${fmtNum(c.load, 0)} / capacidad ${c.capacity}`}>×{fmtNum(c.dilution, 2)}</span>}
                </div>
              ))}
            </div>
          ))}
        </div>
      </Section>

      <div className="grid2">
        <Section title="Permisos (hoy)">
          <table className="grid-table">
            <thead><tr><th>Permiso</th><th className="num">Aprobación</th><th className="num">Rechazo</th><th className="num">Pedidos de info</th><th className="num">Plazo</th></tr></thead>
            <tbody>{a.permits.map((p) => (
              <tr key={p.id}><td className="small">{p.nombre}</td><td className="num"><M v={p.approve} up /></td><td className="num"><M v={p.reject} /></td><td className="num"><M v={p.info} /></td><td className="num"><M v={p.time} /></td></tr>
            ))}</tbody>
          </table>
        </Section>
        <div>
          <Section title="Estudios y recurso">
            <table className="kv"><tbody>
              <tr><td>Hallazgos bloqueantes</td><td><M v={a.study.block} /></td></tr>
              <tr><td>Sorpresas de CAPEX</td><td><M v={a.study.worse} /></td></tr>
              <tr><td>Incertidumbre de la medición (σ)</td><td><M v={a.study.sigma} /></td></tr>
              <tr><td>Pozos secos (geotermia)</td><td><M v={a.study.dry} /></td></tr>
            </tbody></table>
          </Section>
          <Section title="Obra">
            <table className="kv"><tbody>
              <tr><td>Probabilidad de sobrecosto</td><td><M v={a.build.overrunProb} /></td></tr>
              <tr><td>Tamaño del sobrecosto</td><td><M v={a.build.overrunSize} /></td></tr>
              <tr><td>Paros técnicos</td><td><M v={a.build.stoppage} /></td></tr>
              <tr><td>Accidentes</td><td><M v={a.build.accident} /></td></tr>
            </tbody></table>
          </Section>
          <Section title="Venta y operación">
            <table className="kv"><tbody>
              <tr><td>Éxito al buscar PPA</td><td><M v={a.ppa.success} up /></td></tr>
              <tr><td>Precio del PPA</td><td><M v={a.ppa.price} up /></td></tr>
              <tr><td>Fallas en operación</td><td><M v={a.om.failures} /></td></tr>
              <tr><td>Costo de reparación</td><td><M v={a.om.repair} /></td></tr>
            </tbody></table>
          </Section>
        </div>
      </div>
      <Section title="Financiamiento por prestamista (hoy)">
        <table className="grid-table">
          <thead><tr><th>Prestamista</th><th className="num">Spread</th><th className="num">Asesores</th><th className="num">Due diligence</th></tr></thead>
          <tbody>{a.finance.map((f) => (
            <tr key={f.id}><td>{f.nombre}</td><td className="num"><M v={f.spread} /></td><td className="num"><M v={f.fees} /></td><td className="num"><M v={f.days} /></td></tr>
          ))}</tbody>
        </table>
      </Section>
    </div>
  );
}
