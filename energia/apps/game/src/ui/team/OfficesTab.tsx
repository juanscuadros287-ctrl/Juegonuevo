import { gameData } from '@voltaje/data';
import { sim } from '../../worker/client';
import { ui, useUi } from '../store';
import { Bar, ConfirmButton, Empty, Pill, Section, Stat } from '../common';
import { fmtMoney, fmtNum, fmtPct } from '../format';
import { LANG_LABEL, OFFICE_COLOR, OFFICE_ICON, fmtMult, officeName } from './labels';
import type { OfficeView } from '../../worker/protocol';

/** Oficinas por país: nivel, personal/capacidad, costos, efectos y mejora/reducción. */
export function OfficesTab() {
  const offices = useUi((s) => s.views?.team?.offices);
  const rep = useUi((s) => s.views?.team?.reputation);
  if (!offices) return <Empty>Calculando…</Empty>;
  const monthly = offices.reduce((a, o) => a + o.monthlyCostUsd, 0);
  const staff = offices.reduce((a, o) => a + o.staff, 0);
  const levels = gameData.simData.team?.oficinas.niveles ?? [];
  return (
    <div data-testid="offices-tab">
      <div className="stats-row">
        <Stat label="Países con presencia" value={offices.filter((o) => o.level).length} />
        <Stat label="Oficinas locales" value={offices.filter((o) => o.level === 'oficina').length} />
        <Stat label="Sedes regionales" value={offices.filter((o) => o.level === 'sede').length} />
        <Stat label="Costo mensual" value={fmtMoney(monthly)} hint="oficinas + representantes" />
        <Stat label="Personal" value={staff} hint="contratado por país" />
      </div>
      <Section title="Niveles" right={<button onClick={() => ui.openWindow('countries')}>Abrir presencia en otro país (X)…</button>}>
        <div className="office-levels">
          {levels.map((l) => (
            <div key={l.id} className="office-level" style={{ borderColor: OFFICE_COLOR[l.id] }}>
              <div className="row" style={{ gap: 6 }}><span style={{ color: OFFICE_COLOR[l.id], fontSize: 16 }}>{OFFICE_ICON[l.id]}</span><b>{l.nombre}</b><span className="spacer" /><span className="dim small">{l.capacidad_personal} personas</span></div>
              <div className="dim small">{l.id === 'representante' ? 'Presencia de la Fase 4: constitución y representante mensual.' : `Apertura ${fmtMoney(l.costo_inicial_usd)} × índice del país, ${l.dias} días · ${fmtMoney(l.costo_mensual_usd)}/mes × índice.`}</div>
            </div>
          ))}
        </div>
      </Section>
      <div className="office-grid">
        {offices.map((o) => <OfficeCard key={o.code} o={o} gov={rep?.countries.find((c) => c.code === o.code)?.gobierno} />)}
      </div>
    </div>
  );
}

function OfficeCard({ o, gov }: { o: OfficeView; gov?: number }) {
  const lvl = o.level;
  return (
    <div className="side-card office-card" data-office={o.code} style={{ width: 'auto', borderTop: `3px solid ${lvl ? OFFICE_COLOR[lvl] : 'var(--panel-border)'}` }}>
      <div className="row" style={{ gap: 8 }}>
        <span style={{ fontSize: 20, color: lvl ? OFFICE_COLOR[lvl] : 'var(--text-dim)' }}>{lvl ? OFFICE_ICON[lvl] : '·'}</span>
        <div style={{ minWidth: 0 }}><div style={{ fontWeight: 700 }}>{o.name}{o.home && <span className="dim small"> · origen</span>}</div><div className="small" style={{ color: lvl ? OFFICE_COLOR[lvl] : undefined }}>{officeName(lvl)}</div></div>
        <span className="spacer" />
        <button className="link small" onClick={() => ui.openCountry(o.code)}>ficha →</button>
      </div>
      <div className="row small" style={{ gap: 6, margin: '8px 0 2px' }}><span className="dim">Personal</span><span className="spacer" /><span className="mono">{o.staff} / {o.capacity}</span></div>
      <Bar value={o.capacity ? o.staff / o.capacity : 0} color={o.staff >= o.capacity ? 'var(--warn)' : 'var(--good)'} height={4} />
      <table className="kv kv-wrap" style={{ marginTop: 8 }}><tbody>
        <tr><td>Costo mensual</td><td>{fmtMoney(o.monthlyCostUsd)}</td></tr>
        <tr><td>Costo de desarrollo</td><td style={{ color: o.effects.devCostMult < 0.999 ? 'var(--good)' : o.effects.devCostMult > 1.001 ? 'var(--bad)' : undefined }}>{fmtMult(o.effects.devCostMult)}</td></tr>
        <tr><td>Reputación con el gobierno</td><td>{gov !== undefined ? fmtNum(gov, 0) : '—'}{o.effects.governmentRepPerMonth ? ` (+${fmtNum(o.effects.governmentRepPerMonth, 1)}/mes)` : ''}</td></tr>
        <tr><td>Invitaciones privadas</td><td>{o.effects.privateInvitations ? (o.effects.invitationProbMonthly > 0 ? `${fmtPct(o.effects.invitationProbMonthly, 1)}/mes` : 'sí (reputación ≤ 50)') : 'no'}</td></tr>
        {o.effects.regionalHq && <tr><td>Sede regional</td><td>{gameData.simData.countries[o.effects.regionalHq]?.nombre ?? o.effects.regionalHq}</td></tr>}
        {o.labor && <tr><td>Mercado laboral</td><td>{LANG_LABEL[o.labor.language] ?? o.labor.language} · {fmtMoney(o.labor.salaryUsd)} · cargas {fmtPct(o.labor.socialCharges, 0)}</td></tr>}
      </tbody></table>
      {o.upgrading && <div className="notice good" style={{ marginTop: 8 }}>Mejorando a {officeName(o.upgrading.to)}: faltan {o.upgrading.daysLeft} días.</div>}
      {!o.upgrading && o.upgrade && (
        <div style={{ marginTop: 10 }}>
          <div className="stat-label">Mejorar a {o.upgrade.name}</div>
          <div className="small" style={{ margin: '3px 0 6px' }}>{fmtMoney(o.upgrade.setupUsd)} · {o.upgrade.days} días · {fmtMoney(o.upgrade.monthlyUsd)}/mes · capacidad {o.upgrade.capacity} · desarrollo {fmtMult(o.upgrade.devCostMult)}</div>
          {o.upgrade.blockers.map((b) => <div key={b} className="small" style={{ color: 'var(--warn)' }}>• {b}</div>)}
          <ConfirmButton className="primary" disabled={o.upgrade.blockers.length > 0} confirm={`¿Abrir por ${fmtMoney(o.upgrade.setupUsd)}?`} onConfirm={() => sim.command({ type: 'upgradeOffice', countryCode: o.code })}>Mejorar</ConfirmButton>
        </div>
      )}
      {!o.upgrade && lvl === 'sede' && <div style={{ marginTop: 10 }}><Pill tone="good">Nivel máximo</Pill></div>}
      {o.downgrade && (
        <div className="row" style={{ marginTop: 8 }}>
          <span className="dim small">Reducir a {officeName(o.downgrade.to)} (capacidad {o.downgrade.capacity})</span>
          <span className="spacer" />
          <ConfirmButton className="danger" disabled={!o.downgrade.ok} title={o.downgrade.ok ? undefined : 'Hay más personal que la capacidad del nivel inferior'} confirm="Sin reembolso de la apertura" onConfirm={() => sim.command({ type: 'downgradeOffice', countryCode: o.code })}>Reducir</ConfirmButton>
        </div>
      )}
    </div>
  );
}
