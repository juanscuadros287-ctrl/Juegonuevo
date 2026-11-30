import { useMemo, useState } from 'react';
import { gameData } from '@voltaje/data';
import { sim } from '../../worker/client';
import { useUi } from '../store';
import { Bar, ConfirmButton, Empty, Section, Stat } from '../common';
import { Chart, CHART, baseOption } from '../Chart';
import { fmtMoney, fmtNum, fmtPct, monthLabel } from '../format';
import { AXIS_COLOR, AXIS_LABEL, fmtMult, multTone, repTone } from './labels';
import type { ReputationView } from '../../worker/protocol';

/** Reputación por eje (gobierno y comunidades por país, clientes global), historial, causas, efectos e inversión social. */
export function ReputationTab() {
  const rep = useUi((s) => s.views?.team?.reputation);
  const home = useUi((s) => s.game?.company.homeCountry ?? 'PAN');
  const [country, setCountry] = useState<string>('');
  if (!rep) return <Empty>Calculando…</Empty>;
  const sel = rep.countries.find((c) => c.code === (country || home)) ?? rep.countries[0];
  return (
    <div data-testid="reputation-tab">
      <div className="stats-row">
        <Stat label="Clientes (global)" value={fmtNum(rep.clientes, 0)} tone={repTone(rep.clientes)} hint="licitaciones y PPA en todos los países" />
        {rep.countries.slice(0, 5).map((c) => (
          <Stat key={c.code} label={c.name} value={<><span style={{ color: AXIS_COLOR.gobierno }}>{fmtNum(c.gobierno, 0)}</span> · <span style={{ color: AXIS_COLOR.comunidad }}>{fmtNum(c.comunidad, 0)}</span></>} hint="gobierno · comunidades" />
        ))}
      </div>
      <div className="split">
        <div className="split-main">
          <Section title="Por país" right={<span className="dim small">0–100 · neutral ≈ 40–60 · vuelve despacio hacia 40</span>}>
            <div className="scroll-x">
            <table className="grid-table" data-testid="rep-countries">
              <thead><tr><th>País</th><th>Gobierno</th><th>Comunidades</th>
                <th className="num" title="Aprobación de permisos sociales (consulta, tierras, participación)">Perm. sociales</th>
                <th className="num" title="Probabilidad de conflictos comunitarios en obra">Conflictos</th>
                <th className="num" title="Spread de la banca de desarrollo">Spread BD</th>
                <th className="num" title="Reputación que cuenta en licitaciones públicas / solicitudes privadas">Licit. púb. / priv.</th>
                <th className="num" title="Probabilidad mensual de una invitación directa">Invit./mes</th></tr></thead>
              <tbody>
                {rep.countries.map((c) => (
                  <tr key={c.code} className={`clickable ${sel?.code === c.code ? 'selected' : ''}`} onClick={() => setCountry(c.code)} data-rep-country={c.code}>
                    <td><b>{c.name}</b></td>
                    <td style={{ minWidth: 96 }}><RepBar v={c.gobierno} color={AXIS_COLOR.gobierno} /></td>
                    <td style={{ minWidth: 96 }}><RepBar v={c.comunidad} color={AXIS_COLOR.comunidad} /></td>
                    {c.effects ? <>
                      <td className="num mono" style={{ color: tc(multTone(c.effects.socialPermitApproval, true)) }}>{fmtMult(c.effects.socialPermitApproval)}</td>
                      <td className="num mono" style={{ color: tc(multTone(c.effects.conflictFactor, false)) }}>{fmtMult(c.effects.conflictFactor)}</td>
                      <td className="num mono" style={{ color: tc(multTone(c.effects.developmentBankSpread, false)) }}>{fmtMult(c.effects.developmentBankSpread)}</td>
                      <td className="num mono">{fmtNum(c.effects.publicTenderReputation, 0)} / {fmtNum(c.effects.privateTenderReputation, 0)}</td>
                      <td className="num mono">{c.effects.invitationProbMonthly > 0 ? fmtPct(c.effects.invitationProbMonthly, 1) : <span className="dim">—</span>}</td>
                    </> : <td colSpan={5} />}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <div className="dim small" style={{ marginTop: 6 }}>Las invitaciones directas (solicitudes privadas solo para ti) exigen oficina local o sede y reputación combinada (70 % clientes + 30 % gobierno) sobre 50.</div>
          </Section>
          <HistoryChart rep={rep} code={sel?.code} />
        </div>
        <div className="side-card" style={{ width: 340 }}>
          {sel && <InvestCard code={sel.code} name={sel.name} comunidad={sel.comunidad} />}
          <div className="stat-label" style={{ margin: '14px 0 6px' }}>Causas recientes</div>
          <div className="scroll" style={{ maxHeight: 420 }} data-testid="rep-causes">
            {rep.recent.length === 0 ? <div className="dim small">Sin cambios todavía.</div> : rep.recent.map((r, i) => (
              <div key={i} className={`tl-item ${r.delta > 0 ? 'bueno' : 'malo'}`}>
                <span className="mono dim tl-date">{r.date}</span>
                <span><span className="mono" style={{ color: r.delta > 0 ? 'var(--good)' : 'var(--bad)' }}>{r.delta > 0 ? '+' : ''}{fmtNum(r.delta, 1)}</span> <span style={{ color: AXIS_COLOR[r.axis] }}>{AXIS_LABEL[r.axis]}</span>{r.countryName ? ` · ${r.countryName}` : ''}<div className="dim">{r.text}</div></span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const tc = (t: 'good' | 'bad' | undefined) => (t ? `var(--${t})` : undefined);

function RepBar({ v, color }: { v: number; color: string }) {
  const t = repTone(v);
  return <div className="row" style={{ gap: 6 }}><span className="mono" style={{ width: 24, color: t ? `var(--${t})` : undefined }}>{fmtNum(v, 0)}</span><div style={{ flex: 1 }}><Bar value={v / 100} color={color} height={5} /></div></div>;
}

function HistoryChart({ rep, code }: { rep: ReputationView; code?: string }) {
  const key = `${rep.history.length}-${code}-${rep.clientes.toFixed(1)}`;
  const opt = useMemo(() => {
    const h = rep.history.slice(-60);
    if (h.length < 2) return null;
    const o = baseOption(h.map((x) => monthLabel(x.year, x.month))) as Record<string, unknown>;
    const name = code ? gameData.simData.countries[code]?.nombre ?? code : '';
    return {
      ...o,
      yAxis: { type: 'value', min: 0, max: 100, splitLine: { lineStyle: { color: CHART.grid } }, axisLabel: { color: CHART.text } },
      series: [
        { name: 'Clientes', type: 'line', symbol: 'none', data: h.map((x) => +x.clientes.toFixed(1)), itemStyle: { color: AXIS_COLOR.clientes } },
        ...(code ? [
          { name: `Gobierno · ${name}`, type: 'line', symbol: 'none', data: h.map((x) => (x.gobierno[code] !== undefined ? +x.gobierno[code].toFixed(1) : null)), itemStyle: { color: AXIS_COLOR.gobierno } },
          { name: `Comunidades · ${name}`, type: 'line', symbol: 'none', data: h.map((x) => (x.comunidad[code] !== undefined ? +x.comunidad[code].toFixed(1) : null)), itemStyle: { color: AXIS_COLOR.comunidad } },
        ] : []),
      ],
    };
  }, [key]);
  return <Section title="Historial">{opt ? <Chart option={opt} height={220} /> : <div className="dim small">El historial empieza con el primer cierre de mes.</div>}</Section>;
}

function InvestCard({ code, name, comunidad }: { code: string; name: string; comunidad: number }) {
  const cfg = gameData.simData.team?.reputacion.inversion_social;
  const cash = useUi((s) => s.game?.company.cashUsd ?? 0);
  const [amount, setAmount] = useState(80000);
  const perPoint = cfg?.usd_por_punto.base ?? 40000;
  const cap = cfg?.tope_anual_puntos.base ?? 15;
  // misma fórmula que el motor (rendimiento decreciente con la reputación actual); el tope anual descuenta lo ya invertido
  const est = Math.min(cap, (amount / perPoint) * (1 - comunidad / 120));
  return (
    <div data-testid="invest-card">
      <div className="stat-label" style={{ marginBottom: 6 }}>Inversión social · {name}</div>
      <div className="dim small">Programas comunitarios (becas, agua, caminos). ≈ {fmtMoney(perPoint)} por punto con rendimiento decreciente; tope {cap} puntos por año y país. Reduce conflictos en obra y mejora la aprobación de permisos sociales.</div>
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <input type="range" min={20000} max={400000} step={10000} value={amount} onChange={(e) => setAmount(+e.target.value)} data-testid="invest-amount" />
        <span className="mono" style={{ width: 90, textAlign: 'right' }}>{fmtMoney(amount)}</span>
      </div>
      <div className="small" style={{ margin: '4px 0 8px' }}>Comunidades {fmtNum(comunidad, 0)} → ≈ <b style={{ color: 'var(--good)' }}>{fmtNum(Math.min(100, comunidad + est), 0)}</b> <span className="dim">(sin contar lo ya invertido este año)</span></div>
      <ConfirmButton className="primary" disabled={amount > cash} confirm={`¿Invertir ${fmtMoney(amount)} en ${name}?`} onConfirm={() => sim.command({ type: 'investInCommunity', countryCode: code, amountUsd: amount })}>Invertir</ConfirmButton>
    </div>
  );
}
