import { useEffect, useState } from 'react';
import type { CandidateView } from '@voltaje/sim';
import { sim } from '../../worker/client';
import { ui, useUi } from '../store';
import { ConfirmButton, Empty, Pill, Stat } from '../common';
import { fmtMoney, fmtNum } from '../format';
import { countryName } from '../tech';
import { LANG_LABEL, OFFICE_COLOR, OFFICE_ICON, officeName, roleColor, roleName } from './labels';
import type { RivalStaff } from '../../worker/protocol';

const cmd = (c: Parameters<typeof sim.command>[0]) => sim.command(c);
const NONE: RivalStaff[] = [];

/** Mercado laboral por país (candidatos con costo e impacto) y personal de los competidores. */
export function HireTab() {
  const labor = useUi((s) => s.views?.team?.labor);
  const rivals = useUi((s) => s.views?.team?.rivalStaff ?? NONE);
  const home = useUi((s) => s.game?.company.homeCountry ?? 'PAN');
  const cash = useUi((s) => s.game?.company.cashUsd ?? 0);
  const [country, setCountry] = useState<string>('');
  const [role, setRole] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [mode, setMode] = useState<'candidatos' | 'competidores'>('candidatos');
  useEffect(() => { if (!country && labor?.countries.length) setCountry(labor.countries.some((c) => c.code === home) ? home : labor.countries[0].code); }, [labor?.countries.length, home]);
  if (!labor) return <Empty>Calculando…</Empty>;
  const ctry = labor.countries.find((c) => c.code === country);
  // los de mayor impacto hoy primero (mejora del puntaje de su área), luego por habilidad
  const list = labor.candidates.filter((c) => (!country || c.countryCode === country) && (!role || c.role === role))
    .sort((a, b) => (b.impact.scoreWith - b.impact.scoreNow) - (a.impact.scoreWith - a.impact.scoreNow) || b.skill - a.skill);
  const sel = list.find((c) => c.id === pick) ?? list[0];
  const roles = [...new Set(labor.candidates.map((c) => c.role))];

  return (
    <div data-testid="hire-tab">
      <div className="row" style={{ gap: 4, marginBottom: 10 }}>
        <button className={mode === 'candidatos' ? 'active' : ''} onClick={() => setMode('candidatos')}>Candidatos</button>
        <button className={mode === 'competidores' ? 'active' : ''} onClick={() => setMode('competidores')} data-view="competidores">Personal de competidores ({rivals.length})</button>
        <span className="spacer" />
        {mode === 'candidatos' && <>
          <select value={country} onChange={(e) => { setCountry(e.target.value); setPick(null); }} data-testid="labor-country">
            {labor.countries.map((c) => <option key={c.code} value={c.code}>{c.name} · {c.candidates} candidatos · {c.staff}/{c.capacity}</option>)}
          </select>
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Todos los roles</option>
            {roles.map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
          </select>
        </>}
      </div>

      {mode === 'competidores' ? <RivalTable list={rivals} /> : (
        <>
          {ctry && (
            <div className="stats-row">
              <Stat label="Oficina" value={ctry.officeLevel ? <span style={{ color: OFFICE_COLOR[ctry.officeLevel] }}>{OFFICE_ICON[ctry.officeLevel]} {officeName(ctry.officeLevel)}</span> : 'Sin presencia'} />
              <Stat label="Personal / capacidad" value={`${ctry.staff} / ${ctry.capacity}`} tone={ctry.staff >= ctry.capacity ? 'warn' : undefined} hint={ctry.staff >= ctry.capacity ? 'oficina llena: mejora la oficina' : undefined} />
              <Stat label="Candidatos" value={ctry.candidates} hint="se renuevan cada mes" />
              <Stat label="Caja" value={fmtMoney(cash)} tone={cash < 0 ? 'bad' : undefined} />
            </div>
          )}
          {list.length === 0 ? <Empty>Sin candidatos en este país ahora. El mercado se renueva cada mes; abre presencia en otros países para ver más.</Empty> : (
            <div className="split">
              <div className="split-main">
                <table className="grid-table" data-testid="candidates">
                  <thead><tr><th>Candidato</th><th className="num">Habilidad</th><th className="num">Pide / mes</th><th className="num">Costo empresa</th><th className="num">Reclutamiento</th><th>Impacto hoy</th><th className="num">Vence</th></tr></thead>
                  <tbody>
                    {list.map((c) => (
                      <tr key={c.id} className={`clickable ${sel?.id === c.id ? 'selected' : ''}`} onClick={() => setPick(c.id)} data-candidate={c.id}>
                        <td><span className="swatch" style={{ background: roleColor(c.role) }} /><b>{c.name}</b><div className="dim small">{c.roleName} · {c.experienceYears} años · {c.languages.map((l) => LANG_LABEL[l] ?? l).join(', ')}</div></td>
                        <td className="num mono">{fmtNum(c.skill, 0)}</td>
                        <td className="num mono">{fmtMoney(c.askUsdMonth)}<div className="small" style={{ color: c.askUsdMonth > c.marketUsdMonth * 1.05 ? 'var(--warn)' : 'var(--text-dim)' }}>mercado {fmtMoney(c.marketUsdMonth)}</div></td>
                        <td className="num mono">{fmtMoney(c.employerCostUsdMonth)}</td>
                        <td className="num mono">{fmtMoney(c.recruitmentFeeUsd)}</td>
                        <td className="small"><ImpactLine c={c} /></td>
                        <td className="num mono dim">{c.expiresInDays} d</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {sel && <CandidateCard c={sel} />}
            </div>
          )}
        </>
      )}
      <div className="dim small" style={{ marginTop: 10 }}>Sin personal propio todo lo hacen consultores externos (puntaje 35, efectos neutros). Cada persona mejora su área hasta su capacidad de proyectos; con más carga su aporte se diluye. Abogados y especialistas sociales rinden menos fuera de su país o sin el idioma.</div>
    </div>
  );
}

function ImpactLine({ c }: { c: CandidateView }) {
  const d = c.impact.scoreWith - c.impact.scoreNow;
  return (
    <span>
      <b>{c.areas.find((a) => a.area === c.impact.area)?.label ?? c.impact.area}</b> {fmtNum(c.impact.scoreNow, 0)} → <span style={{ color: d > 0.5 ? 'var(--good)' : 'var(--text-dim)' }}>{fmtNum(c.impact.scoreWith, 0)}</span>
      {d > 0.5 && c.impact.effects[0] && <div className="dim">{c.impact.effects.slice(0, 2).map((e) => e.text).join(' · ')}</div>}
    </span>
  );
}

function CandidateCard({ c }: { c: CandidateView }) {
  const [salary, setSalary] = useState(Math.round(c.askUsdMonth));
  useEffect(() => setSalary(Math.round(c.askUsdMonth)), [c.id]);
  const low = salary < c.askUsdMonth;
  return (
    <div className="side-card" data-testid="candidate-card" style={{ borderTop: `3px solid ${roleColor(c.role)}` }}>
      <div style={{ fontSize: 15, fontWeight: 700 }}>{c.name}</div>
      <div className="small" style={{ color: roleColor(c.role), margin: '2px 0 6px' }}>{c.roleName} · {c.countryName}</div>
      <table className="kv"><tbody>
        <tr><td>Habilidad</td><td>{fmtNum(c.skill, 0)}</td></tr>
        <tr><td>Experiencia</td><td>{c.experienceYears} años</td></tr>
        <tr><td>Idiomas</td><td>{c.languages.map((l) => LANG_LABEL[l] ?? l).join(', ')}</td></tr>
        <tr><td>Salario pedido</td><td>{fmtMoney(c.askUsdMonth)}/mes</td></tr>
        <tr><td>Costo con cargas</td><td>{fmtMoney(c.employerCostUsdMonth)}/mes</td></tr>
        <tr><td>Salario de mercado</td><td>{fmtMoney(c.marketUsdMonth)}</td></tr>
        <tr><td>Reclutamiento (una vez)</td><td>{fmtMoney(c.recruitmentFeeUsd)}</td></tr>
        <tr><td>Disponible</td><td>{c.expiresInDays} días</td></tr>
      </tbody></table>
      <div className="stat-label" style={{ margin: '12px 0 4px' }}>Aporte por área</div>
      {c.areas.map((a) => <div key={a.area} className="row small"><span style={{ flex: 1 }}>{a.label}</span><span className="mono">{fmtNum(a.effectiveSkill, 0)}</span></div>)}
      <div className="stat-label" style={{ margin: '12px 0 4px' }}>Si la contratas hoy ({c.areas.find((a) => a.area === c.impact.area)?.label})</div>
      <div className="small">Puntaje {fmtNum(c.impact.scoreNow, 0)} → <b style={{ color: 'var(--good)' }}>{fmtNum(c.impact.scoreWith, 0)}</b></div>
      {c.impact.effects.map((e) => <div key={e.id} className="small dim">{e.text}</div>)}
      <div className="stat-label" style={{ margin: '12px 0 4px' }}>Oferta de salario</div>
      <div className="row" style={{ gap: 6 }}>
        <input type="number" value={salary} step={50} min={0} onChange={(e) => setSalary(Math.max(0, Math.round(+e.target.value || 0)))} data-testid="offer-salary" />
      </div>
      {low && <div className="small" style={{ color: 'var(--warn)', marginTop: 3 }}>Bajo lo que pide: puede rechazar la oferta (y empezaría con la moral baja).</div>}
      {c.blockers.map((b) => <div key={b} className="notice warn" style={{ marginTop: 6 }}>{b}</div>)}
      <div style={{ marginTop: 10 }}>
        <ConfirmButton className="primary" disabled={!c.canHire} confirm={`Reclutamiento ${fmtMoney(c.recruitmentFeeUsd)} + ${fmtMoney(salary)}/mes`} onConfirm={() => cmd({ type: 'hireCandidate', candidateId: c.id, salaryUsdMonth: salary })}>Contratar</ConfirmButton>
      </div>
    </div>
  );
}

function RivalTable({ list }: { list: RivalStaff[] }) {
  if (!list.length) return <Empty>Los competidores aún no tienen personal propio.</Empty>;
  return (
    <>
      <div className="dim small" style={{ marginBottom: 8 }}>Perfil público (rol, habilidad, país); su salario y su moral no se conocen. Aceptan si la oferta supera con holgura lo que ganan y si están descontentos. El honorario de reclutamiento se paga aunque rechacen.</div>
      <table className="grid-table" data-testid="rival-staff">
        <thead><tr><th>Persona</th><th>Empresa</th><th>País</th><th className="num">Habilidad</th><th className="num">Mercado</th><th>Oferta / mes</th><th /></tr></thead>
        <tbody>{list.map((r) => <RivalRow key={r.id} r={r} />)}</tbody>
      </table>
    </>
  );
}

function RivalRow({ r }: { r: RivalStaff }) {
  const [offer, setOffer] = useState(Math.round(r.marketUsdMonth * 1.25));
  return (
    <tr data-rival-staff={r.id}>
      <td><span className="swatch" style={{ background: roleColor(r.role) }} /><b>{r.name}</b><div className="dim small">{r.roleName} · {r.experienceYears} años</div></td>
      <td><button className="link" onClick={() => ui.openPanel('competitors', r.companyId)}>{r.companyName}</button></td>
      <td>{countryName(r.countryCode)}</td>
      <td className="num mono">{fmtNum(r.skill, 0)}</td>
      <td className="num mono">{fmtMoney(r.marketUsdMonth)}</td>
      <td style={{ width: 130 }}><input type="number" value={offer} step={100} onChange={(e) => setOffer(Math.max(0, Math.round(+e.target.value || 0)))} /></td>
      <td className="num"><ConfirmButton confirm={<>Honorario ~{fmtMoney(r.recruitmentFeeUsd * offer / Math.max(1, r.marketUsdMonth * 1.25))} <Pill tone="dim">aunque rechace</Pill></>} onConfirm={() => cmd({ type: 'poachEmployee', employeeId: r.id, salaryUsdMonth: offer })}>Ofertar</ConfirmButton></td>
    </tr>
  );
}
