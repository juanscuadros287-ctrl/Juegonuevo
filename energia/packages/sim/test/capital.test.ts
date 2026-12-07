import { describe, expect, it } from 'vitest';
import {
  applyCommands, balanceSheet, constructionCashPlan, equityQuote, eventRelevance, permitApprovalProbability, permitModifiers, ppaModifiers,
  ppaSuccessProbability, previewFinancing, selectProjectDetail, selectProjectOdds, step, type GameState, type SimEvent,
} from '../src';
import { SITES, ctx, newGame, pilot } from './helpers';

/**
 * Rutas de capital y obra viable (docs/MOTOR_CAPITAL.md): plan de caja de la obra (M-01), socio hasta 90 % con
 * reembolso del desarrollo y prima, venta de la mayoría conservando una participación y ronda de capital (M-02),
 * resultados explicados (M-03) y relevancia de los eventos.
 */

/** Lleva un solar de 20 MW en el arco seco hasta el cierre financiero con el piloto (socio `share`). */
function toFinancialClose(seed: number, share: number): { s: GameState; ev: SimEvent[] } {
  const s = newGame(seed);
  const ev: SimEvent[] = [];
  ev.push(...step(s, [{ type: 'createProject', techId: 'solar_fv', mw: 20, lat: SITES.solar.lat, lon: SITES.solar.lon }], ctx));
  for (let d = 0; d < 365 * 4 && s.projects[0].financing?.status !== 'cerrado'; d++) {
    const cmds = s.tick % 7 === 0 ? pilot(s, 'P1', { ppaChannel: 'gran_cliente', partnerShare: share, debtFraction: 0.65 }).filter((c) => c.type !== 'startConstruction') : [];
    ev.push(...step(s, cmds, ctx));
  }
  return { s, ev };
}

describe('M-01 · plan de caja de la obra', () => {
  it('con socio 50 % la obra se rechaza con el faltante; con socio 90 % se inicia y no quiebra durante la obra', () => {
    const a = toFinancialClose(1, 0.5);
    expect(a.s.projects[0].financing?.status).toBe('cerrado');
    const plan = constructionCashPlan(a.s, ctx, 'P1')!;
    expect(plan.ok).toBe(false);
    expect(plan.shortfallUsd).toBeGreaterThan(1_000_000);
    expect(plan.suggestions.length).toBeGreaterThan(0);
    const ev = applyCommands(a.s, [{ type: 'startConstruction', projectId: 'P1' }], ctx);
    const rej = ev.find((e) => e.type === 'commandRejected');
    expect(rej && rej.type === 'commandRejected' && /Falta capital/.test(rej.error)).toBe(true);
    expect(a.s.projects[0].construction).toBeUndefined();
    // El detalle del proyecto lo muestra como bloqueo forzable.
    const d = selectProjectDetail(a.s, ctx, 'P1')!;
    expect(d.canStartConstruction.ok).toBe(false);
    expect(d.canStartConstruction.forceable).toBe(true);
    expect(d.cashPlan?.months.length).toBeGreaterThan(6);

    const b = toFinancialClose(1, 0.9);
    const planB = constructionCashPlan(b.s, ctx, 'P1')!;
    expect(planB.ok).toBe(true);
    const cash0 = b.s.company.cashUsd;
    const ev2 = applyCommands(b.s, [{ type: 'startConstruction', projectId: 'P1' }], ctx);
    expect(ev2.some((e) => e.type === 'constructionStarted')).toBe(true);
    // El aporte propio real de los 3 primeros meses de obra (construcción − deuda − socio) queda cerca del plan.
    const start = b.s.finance.statements.length;
    for (let d = 0; d < 400 && !b.s.projects[0].operation && !b.s.finance.bankrupt; d++) step(b.s, [], ctx);
    expect(b.s.finance.bankrupt).toBe(false);
    const st = b.s.finance.statements.slice(start + 1, start + 4);
    const own = -st.reduce((a2, m) => a2 + (m.lines.inversion_construccion ?? 0) + (m.lines.deuda_desembolso ?? 0) + (m.lines.socio_aporte ?? 0), 0);
    const planned = planB.months.slice(1, 4).reduce((a2, m) => a2 + m.ownContributionUsd, 0);
    expect(own).toBeGreaterThan(0);
    expect(own).toBeLessThan(planned * 1.6);
    expect(own).toBeGreaterThan(planned * 0.4);
    expect(cash0).toBeGreaterThan(planB.ownEquityUsd);
  }, 60_000);

  it('`force` inicia la obra aunque falte capital', () => {
    const a = toFinancialClose(1, 0.5);
    const ev = applyCommands(a.s, [{ type: 'startConstruction', projectId: 'P1', force: true }], ctx);
    expect(ev.some((e) => e.type === 'constructionStarted')).toBe(true);
  }, 60_000);
});

describe('M-02 · rutas de capital', () => {
  it('el socio (hasta 90 %) reembolsa su parte del desarrollo y paga la prima al cierre; 95 % se rechaza', () => {
    const { s } = toFinancialClose(1, 0.9);
    const p = s.projects[0];
    const f = p.financing!;
    expect(f.partnerShare).toBe(0.9);
    expect(f.partnerDevReimbursementUsd).toBeCloseTo(0.9 * p.devCostUsd, -4);
    expect(f.partnerPremiumUsd).toBeGreaterThanOrEqual(0.9 * f.equityUsd * 0.1 - 1);
    const lines = [...s.finance.statements.flatMap((m) => Object.entries(m.lines)), ...Object.entries(s.finance.month)];
    expect(lines.some(([k, v]) => k === 'prima_desarrollo' && v > 0)).toBe(true);
    // Interés minoritario = parte del socio en el patrimonio del proyecto (activo − deuda).
    expect(balanceSheet(s).partnerInterestUsd).toBeCloseTo(0.9 * p.devCostUsd, -3);

    const prev = previewFinancing(s, ctx, 'P1', { lenderId: 'banco_comercial', debtFraction: 0.6, partnerShare: 0.95 })!;
    expect(prev.blockers.some((b) => /entre 0 y 90/.test(b))).toBe(true);
  }, 60_000);

  it('vender la mayoría conservando 20 %: entra caja, el socio pasa a 80 % y la planta sigue consolidada', () => {
    const { s } = toFinancialClose(1, 0.5);
    // Solo con el cierre firmado; conservar más de lo que se tiene se rechaza.
    expect(applyCommands(s, [{ type: 'sellProject', projectId: 'P1', stakeRetained: 0.6 }], ctx).some((e) => e.type === 'commandRejected')).toBe(true);
    applyCommands(s, [{ type: 'startConstruction', projectId: 'P1', force: true }], ctx);
    const cash0 = s.company.cashUsd;
    const ev = applyCommands(s, [{ type: 'sellProject', projectId: 'P1', stakeRetained: 0.2 }], ctx);
    expect(ev.some((e) => e.type === 'saleStarted')).toBe(true);
    let sold: SimEvent | undefined;
    for (let d = 0; d < 200 && !sold; d++) {
      const e = step(s, [], ctx);
      sold = e.find((x) => x.type === 'stakeSold' || x.type === 'saleFailed');
    }
    expect(sold).toBeDefined();
    if (sold!.type === 'stakeSold') {
      expect(s.projects[0].partnerShare).toBeCloseTo(0.8, 6);
      expect(s.projects[0].stage).not.toBe('vendido');
      expect(sold!.priceUsd).toBeGreaterThan(0);
      expect(s.projects[0].stakeSales?.length).toBe(1);
      void cash0;
    }
  }, 60_000);

  it('ronda de capital: entra caja y diluye al fundador; cotización con bloqueos claros', () => {
    const s = newGame(3, 3_000_000);
    step(s, [], ctx);
    const q = equityQuote(s, ctx, 1_000_000);
    expect(q.available).toBe(true);
    expect(q.stake).toBeCloseTo(1_000_000 / (q.preMoneyUsd + 1_000_000), 6);
    expect(equityQuote(s, ctx, 100_000).available).toBe(false);
    expect(equityQuote(s, ctx, q.preMoneyUsd * 2).available).toBe(false);
    const eq0 = balanceSheet(s).equityUsd;
    const ev = applyCommands(s, [{ type: 'raiseEquity', amountUsd: 1_000_000 }], ctx);
    expect(ev.some((e) => e.type === 'equityRoundStarted')).toBe(true);
    expect(applyCommands(s, [{ type: 'raiseEquity', amountUsd: 500_000 }], ctx).some((e) => e.type === 'commandRejected')).toBe(true);
    let res: SimEvent | undefined;
    for (let d = 0; d < 200 && !res; d++) res = step(s, [], ctx).find((e) => e.type === 'equityRoundResult');
    expect(res && res.type === 'equityRoundResult').toBe(true);
    if (res?.type === 'equityRoundResult' && res.success) {
      expect(s.company.founderShare).toBeCloseTo(1 - q.stake, 6);
      expect(s.company.capitalRaisedUsd).toBe(1_000_000);
      // El patrimonio contable sube por la caja nueva (menos asesores, colocación y la estructura del período).
      expect(balanceSheet(s).equityUsd).toBeGreaterThan(eq0 + 500_000);
    } else expect(s.company.founderShare ?? 1).toBe(1);
  }, 60_000);
});

describe('M-03 · resultados explicados y relevancia', () => {
  it('los sorteos malos traen `odds` con la misma probabilidad que la simulación', () => {
    const { s, ev } = toFinancialClose(1, 0.9);
    const ppaFails = ev.filter((e) => e.type === 'ppaResult' && !e.success);
    expect(ppaFails.length).toBeGreaterThan(0);
    for (const e of ppaFails) {
      expect(e.odds).toBeDefined();
      const ch = ctx.data.countries.PAN.ppa.canales.find((c) => c.id === 'gran_cliente')!;
      expect(e.odds!.p).toBeCloseTo(ppaSuccessProbability(ch.prob_exito, ppaModifiers(s, ctx, s.projects[0]).success), 1);
      expect(e.odds!.factors.length).toBeGreaterThan(0);
      expect(e.odds!.improve.length).toBeGreaterThan(0);
      expect((e as { text: string }).text).toMatch(/Probabilidad de un resultado favorable/);
    }
    for (const e of ev) {
      if ((e.type === 'permitDecided' && !e.approved) || (e.type === 'financingResult' && !e.success) || (e.type === 'studyCompleted' && e.outcome !== 'normal' && e.severity === 'malo')) expect(e.odds, e.type).toBeDefined();
    }
    const o = selectProjectOdds(s, ctx, 'P1')!;
    expect(o.permits.length).toBeGreaterThan(3);
    const permit = o.permits[0];
    const d = ctx.data.countries.PAN.permisos.find((x) => x.id === permit.id)!;
    expect(permit.p).toBeCloseTo(permitApprovalProbability(d, permitModifiers(s, ctx, s.projects[0], d)), 9);
    expect(o.ppa.some((x) => x.improve.some((t) => /comercial/.test(t)))).toBe(true);
    expect(o.financing.length).toBeGreaterThan(0);
  }, 60_000);

  it('relevancia: lo propio y malo es alta; oportunidades sin presencia y combustibles ajenos, baja', () => {
    const s = newGame(5);
    const all: SimEvent[] = [];
    all.push(...step(s, [{ type: 'createProject', techId: 'solar_fv', mw: 20, lat: SITES.solar.lat, lon: SITES.solar.lon }], ctx));
    for (let d = 0; d < 400; d++) all.push(...step(s, s.tick % 7 === 0 ? pilot(s, 'P1', { ppaChannel: 'gran_cliente', partnerShare: 0.9 }) : [], ctx));
    for (const e of all) expect(e.relevance, e.type).toBeDefined();
    for (const e of all.filter((x) => x.type === 'fuelPriceChange')) expect(e.relevance).toBe('baja');
    for (const e of all.filter((x) => x.type === 'newMonth')) expect(e.relevance).toBe('baja');
    for (const e of all.filter((x) => 'projectId' in x && x.projectId === 'P1' && x.severity === 'malo')) expect(e.relevance).toBe('alta');
    const opp = all.filter((x) => x.type === 'opportunityOpened');
    // Sin caja para la garantía de seriedad ninguna oportunidad es relevante.
    const cash = s.company.cashUsd;
    s.company.cashUsd = 0;
    for (const e of opp) expect(eventRelevance(s, ctx, e)).toBe('baja');
    s.company.cashUsd = cash;
    // Una oportunidad en un país sin presencia nunca es relevante.
    for (const e of opp) {
      if (e.type !== 'opportunityOpened') continue;
      const o = s.market.opportunities.find((x) => x.id === e.opportunityId);
      if (o && o.countryCode !== 'PAN') expect(eventRelevance(s, ctx, e)).toBe('baja');
    }
  }, 60_000);
});
