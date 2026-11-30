import { useMemo } from 'react';
import { ui, useUi } from '../store';
import { Bar, Empty, Pill, Section, Stat } from '../common';
import { Chart, CHART, baseOption } from '../Chart';
import { fmtMoney, fmtNum } from '../format';
import { PLAYER_COLOR, rivalColor, techShort } from '../business/labels';
import { TECH_ICON } from '../tech';
import { getGlobe, countryCenter } from '../../globe/GlobeView';
import { OFFICE_COLOR, OFFICE_ICON, officeName, repTone } from './labels';

/** Resumen global de la empresa («Imperio»): países, MW por tecnología, patrimonio y ranking contra los competidores. */
export function OverviewTab() {
  const ov = useUi((s) => s.views?.team?.overview);
  const rep = useUi((s) => s.views?.team?.reputation);
  const offices = useUi((s) => s.views?.team?.offices);
  const rivals = useUi((s) => s.views?.business?.competitors.competitors ?? NO_RIVALS);
  const techKey = ov ? JSON.stringify(ov.mwByTech) : '';
  const techOpt = useMemo(() => {
    if (!ov) return null;
    const techs = [...new Set([...Object.keys(ov.mwByTech.operating), ...Object.keys(ov.mwByTech.construction), ...Object.keys(ov.mwByTech.development)])]
      .sort((a, b) => total(ov.mwByTech, b) - total(ov.mwByTech, a));
    if (!techs.length) return null;
    const o = baseOption(techs.map((t) => `${TECH_ICON[t] ?? ''} ${techShort(t)}`), { unit: ' MW' }) as Record<string, unknown>;
    return {
      ...o,
      grid: { left: 130, right: 18, top: 28, bottom: 22 },
      xAxis: { type: 'value', splitLine: { lineStyle: { color: CHART.grid } }, axisLabel: { color: CHART.text, formatter: (v: number) => `${v} MW` } },
      yAxis: { type: 'category', inverse: true, data: techs.map((t) => `${TECH_ICON[t] ?? ''} ${techShort(t)}`), axisLabel: { color: CHART.text, width: 120, overflow: 'truncate' }, axisLine: { lineStyle: { color: CHART.grid } } },
      series: [
        { name: 'En operación', type: 'bar', stack: 'mw', barWidth: 14, itemStyle: { color: CHART.good }, data: techs.map((t) => Math.round(ov.mwByTech.operating[t] ?? 0)) },
        { name: 'En obra', type: 'bar', stack: 'mw', itemStyle: { color: CHART.accent }, data: techs.map((t) => Math.round(ov.mwByTech.construction[t] ?? 0)) },
        { name: 'En desarrollo', type: 'bar', stack: 'mw', itemStyle: { color: CHART.info, opacity: 0.55 }, data: techs.map((t) => Math.round(ov.mwByTech.development[t] ?? 0)) },
      ],
    };
  }, [techKey]);
  const rankKey = ov ? ov.ranking.table.map((r) => `${r.id}:${Math.round(r.equityUsd / 1e4)}`).join('|') : '';
  const equityOpt = useMemo(() => {
    if (!ov) return null;
    const rows = ov.ranking.table;
    const o = baseOption(rows.map((r) => r.name), { money: true }) as Record<string, unknown>;
    return {
      ...o,
      grid: { left: 160, right: 18, top: 8, bottom: 22 },
      legend: { show: false },
      xAxis: { type: 'value', splitLine: { lineStyle: { color: CHART.grid } }, axisLabel: { color: CHART.text, formatter: (v: number) => fmtMoney(v).replace('US$ ', '') } },
      yAxis: { type: 'category', inverse: true, data: rows.map((r) => r.name), axisLabel: { color: CHART.text, width: 150, overflow: 'truncate' }, axisLine: { lineStyle: { color: CHART.grid } } },
      series: [{ name: 'Patrimonio', type: 'bar', barWidth: 14, data: rows.map((r) => ({ value: Math.round(r.equityUsd), itemStyle: { color: colorOf(r.id, rivals.map((c) => c.id)) } })) }],
    };
  }, [rankKey]);
  if (!ov) return <Empty>Calculando…</Empty>;
  const b = ov.balance;
  const me = ov.ranking.table.find((r) => r.id === 'jugador');
  const opMw = Object.values(ov.mwByTech.operating).reduce((a, v) => a + v, 0);
  const buildMw = Object.values(ov.mwByTech.construction).reduce((a, v) => a + v, 0);
  const devMw = Object.values(ov.mwByTech.development).reduce((a, v) => a + v, 0);
  const officeOf = (code: string) => offices?.find((o) => o.code === code);

  return (
    <div data-testid="company-overview">
      <div className="stats-row">
        <Stat label="Patrimonio" value={fmtMoney(b.equityUsd)} tone={b.equityUsd < 0 ? 'bad' : undefined} hint={`activos ${fmtMoney(b.totalAssetsUsd)}`} />
        <Stat label="Caja" value={fmtMoney(b.cashUsd)} tone={b.cashUsd < 0 ? 'bad' : undefined} hint={b.restrictedCashUsd ? `+ ${fmtMoney(b.restrictedCashUsd)} en garantías` : undefined} />
        <Stat label="Deuda" value={fmtMoney(b.debtUsd)} />
        <Stat label="En operación" value={`${fmtNum(opMw, 0)} MW`} hint={`obra ${fmtNum(buildMw, 0)} · desarrollo ${fmtNum(devMw, 0)} MW`} />
        <Stat label="Países" value={ov.countries.length} hint={`${ov.countries.filter((c) => c.office === 'oficina' || c.office === 'sede').length} con oficina`} />
        <Stat label="Plantilla" value={ov.headcount} hint={`experiencia ${fmtNum(ov.experienceMw, 0)} MW`} />
        <Stat label="Ranking patrimonio" value={`${ov.ranking.byEquity}.º de ${ov.ranking.of}`} tone={ov.ranking.byEquity === 1 ? 'good' : undefined} />
        <Stat label="Ranking MW" value={`${ov.ranking.byOperatingMw}.º de ${ov.ranking.of}`} tone={ov.ranking.byOperatingMw === 1 && opMw > 0 ? 'good' : undefined} />
      </div>

      <div className="grid2">
        <Section title="Capacidad por tecnología" right={<span className="dim small">operación · obra · desarrollo</span>}>
          {techOpt ? <Chart option={techOpt} height={Math.max(150, 40 + 26 * Object.keys({ ...ov.mwByTech.operating, ...ov.mwByTech.construction, ...ov.mwByTech.development }).length)} />
            : <div className="dim small">Aún no tienes proyectos. Elige una celda en el globo y pulsa «Desarrollar proyecto aquí».</div>}
        </Section>
        <Section title="Patrimonio frente a los competidores" right={<span className="dim small">estimado con registros públicos</span>}>
          {equityOpt && <Chart option={equityOpt} height={40 + 26 * ov.ranking.table.length} />}
        </Section>
      </div>

      <Section title="Ranking de empresas">
        <table className="grid-table">
          <thead><tr><th>#</th><th>Empresa</th><th className="num">Patrimonio</th><th className="num">Caja</th><th className="num">Deuda</th><th className="num">Operando</th><th className="num">Países</th><th className="num">Reputación</th></tr></thead>
          <tbody>
            {ov.ranking.table.map((r, i) => (
              <tr key={r.id} className={r.id === 'jugador' ? 'me' : 'clickable'} onClick={() => r.id !== 'jugador' && ui.openPanel('competitors', r.id)} data-rank={r.id}>
                <td className="mono dim">{i + 1}</td>
                <td><span className="swatch" style={{ background: colorOf(r.id, rivals.map((c) => c.id)) }} /><b>{r.name}</b>{r.id === 'jugador' && <span className="dim"> (tú)</span>}{r.bankrupt && <> <Pill tone="bad">Quebrada</Pill></>}</td>
                <td className="num mono">{fmtMoney(r.equityUsd)}</td>
                <td className="num mono">{fmtMoney(r.cashUsd)}</td>
                <td className="num mono">{fmtMoney(r.debtUsd)}</td>
                <td className="num mono">{fmtNum(r.operatingMw, 0)} MW</td>
                <td className="num mono">{r.countries}</td>
                <td className="num mono">{fmtNum(r.reputation, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {me && <div className="dim small" style={{ marginTop: 6 }}>Las cifras de los competidores salen de su balance (caja, activos y deuda) tal como lo verían los analistas del sector.</div>}
      </Section>

      <Section title="Presencia en el mundo" right={<button onClick={() => ui.setCompanyTab('oficinas')}>Oficinas…</button>}>
        <table className="grid-table">
          <thead><tr><th>País</th><th>Oficina</th><th className="num">Personal</th><th className="num">Proyectos</th><th className="num">Operando</th><th className="num">Gobierno</th><th className="num">Comunidades</th><th /></tr></thead>
          <tbody>
            {ov.countries.map((c) => {
              const r = rep?.countries.find((x) => x.code === c.code);
              const o = officeOf(c.code);
              return (
                <tr key={c.code} className="clickable" onClick={() => ui.openCountry(c.code)} data-overview-country={c.code}>
                  <td><b>{c.name}</b></td>
                  <td>{c.office ? <span style={{ color: OFFICE_COLOR[c.office] }}>{OFFICE_ICON[c.office]} {officeName(c.office)}</span> : <span className="dim">Sin presencia</span>}</td>
                  <td className="num mono">{o ? `${o.staff} / ${o.capacity}` : '—'}</td>
                  <td className="num mono">{c.projects}</td>
                  <td className="num mono">{fmtNum(c.operatingMw, 0)} MW</td>
                  <td className="num mono">{r ? <RepCell v={r.gobierno} /> : '—'}</td>
                  <td className="num mono">{r ? <RepCell v={r.comunidad} /> : '—'}</td>
                  <td className="num"><button className="link" onClick={(e) => { e.stopPropagation(); const p = countryCenter(c.code); if (p) { ui.openWindow(null); getGlobe()?.flyTo(p.lat, p.lon, 1.8); } }}>⌖ globo</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rep && <div className="row small" style={{ marginTop: 8, gap: 16 }}><span className="dim">Reputación con clientes (global):</span><span className="mono" style={{ width: 40 }}>{fmtNum(rep.clientes, 0)}</span><div style={{ width: 200 }}><Bar value={rep.clientes / 100} color="var(--accent)" /></div></div>}
      </Section>
    </div>
  );
}

function RepCell({ v }: { v: number }) {
  const t = repTone(v);
  return <span style={{ color: t ? `var(--${t})` : undefined }}>{fmtNum(v, 0)}</span>;
}

const NO_RIVALS: never[] = [];
const total = (m: { operating: Record<string, number>; construction: Record<string, number>; development: Record<string, number> }, t: string) =>
  (m.operating[t] ?? 0) + (m.construction[t] ?? 0) + (m.development[t] ?? 0);

function colorOf(id: string, rivalIds: string[]) {
  return id === 'jugador' ? PLAYER_COLOR : rivalColor(Math.max(0, rivalIds.indexOf(id)));
}
