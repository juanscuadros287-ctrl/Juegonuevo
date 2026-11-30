import { describe, expect, it } from 'vitest';
import { gameData } from '@voltaje/data';
import {
  bridgeQuote, createNewGame, currentDate, deserialize, distanceKm, firmCredit, regionExposure, selectPlantDispatch, selectProjectDetail, selectWorldEvents, serialize, stateHash, step,
  triggerWorldEvent, type Command, type GameState, type SimEvent,
} from '../src';
import { ctx, data, grid, newGame, SITES } from './helpers';

/** Piloto mínimo con capital propio (sin PPA): lleva un proyecto a operación con el primer proveedor disponible. */
function equityPilot(s: GameState, projectId: string): Command[] {
  const d = selectProjectDetail(s, ctx, projectId);
  if (!d || !d.summary.active) return [];
  const cmds: Command[] = [];
  for (const f of d.findings) if (f.status === 'abierto' && f.mitigable) cmds.push({ type: 'mitigateFinding', projectId, findingId: f.id });
  if (d.findings.some((f) => f.status !== 'mitigado')) return cmds;
  const groups = new Map<string, typeof d.studies>();
  for (const st of d.studies) groups.set(st.grupo, [...(groups.get(st.grupo) ?? []), st]);
  for (const [, list] of groups) {
    if (!list.some((x) => x.required) || list.some((x) => x.status === 'en_curso' || x.status === 'completado')) continue;
    const avail = list.filter((x) => x.status === 'disponible');
    if (avail.length) cmds.push({ type: 'commissionStudy', projectId, studyId: avail[0].id });
  }
  for (const p of d.permits) if (p.status === 'disponible' || (p.status === 'rechazado' && p.blockers.length === 0)) cmds.push({ type: 'applyPermit', projectId, permitId: p.id });
  if (d.canFinance.blockers.length === 1 && d.canFinance.blockers[0] === 'Elegir proveedores.') {
    cmds.push({ type: 'selectSuppliers', projectId, equipmentId: d.suppliers.equipment[0].id, epcId: d.suppliers.epc[0].id });
  } else if (d.canFinance.ok) cmds.push({ type: 'arrangeFinancing', projectId, lenderId: 'banco_comercial', debtFraction: 0, partnerShare: 0 });
  if (d.canStartConstruction.ok) cmds.push({ type: 'startConstruction', projectId });
  return cmds;
}

/** Partida con una batería de 4 h en Chile (atajo de prueba: I+D y presencia editadas, como en phase4.test.ts). */
function chileBattery(seed: number, mw = 40, years = 6): GameState {
  const s = createNewGame(gameData.sim, { seed, companyName: 'x', competitors: false });
  s.company.cashUsd = 1e9;
  step(s, [], ctx);
  s.business.research.completed.push('tec_baterias', 'mercado_regional', 'mercado_colombia', 'mercado_chile');
  s.business.presence!.CHL = { status: 'activa', level: 'representante', requestedTick: 0, readyTick: 0, setupCostUsd: 0, monthlyCostUsd: 3000 };
  step(s, [{ type: 'createProject', techId: 'baterias', mw, lat: -33.45, lon: -70.75 }], ctx);
  const id = s.projects[0].id;
  for (let i = 0; i < 365 * years; i++) step(s, s.tick % 7 === 0 ? equityPilot(s, id) : [], ctx);
  return s;
}

describe('Calibración de ingresos de baterías (Chile, 4 h)', () => {
  it('el crédito firme del almacenamiento se reconoce según su duración', () => {
    expect(firmCredit(ctx, 'baterias')).toBeCloseTo(data.power!.credito_firme_tecnologia.baterias * 4 / 5, 6);
    expect(firmCredit(ctx, 'hidro_bombeo')).toBeCloseTo(data.power!.credito_firme_tecnologia.hidro_bombeo, 6); // 8 h ≥ 5 h
    expect(firmCredit(ctx, 'gas_natural')).toBe(data.power!.credito_firme_tecnologia.gas_natural);
  });

  it('ingresos totales 100–250 kUSD/MW-año; capacidad ≈ 50–90 kUSD/MW-año y < 60 % del total; arbitraje neto positivo', () => {
    const mw = 40;
    const s = chileBattery(7, mw, 6);
    const p = s.projects[0];
    expect(p.stage).toBe('operacion');
    const years = new Map<number, { rev: number; cap: number; n: number }>();
    for (const h of p.operation!.history) {
      const y = years.get(h.year) ?? { rev: 0, cap: 0, n: 0 };
      y.rev += h.revenueUsd; y.cap += h.capacityUsd ?? 0; y.n++;
      years.set(h.year, y);
    }
    const full = [...years.values()].filter((y) => y.n === 12);
    expect(full.length).toBeGreaterThanOrEqual(1);
    for (const y of full) {
      const perMw = y.rev / mw / 1000;
      expect(perMw).toBeGreaterThan(100);
      expect(perMw).toBeLessThan(250);
      expect(y.cap / mw / 1000).toBeGreaterThan(50);
      expect(y.cap / mw / 1000).toBeLessThan(90);
      expect(y.cap / y.rev).toBeLessThan(0.6);
    }
    const last = s.finance.statements.slice(-12).reduce((a, st) => { for (const [k, v] of Object.entries(st.lines)) a[k] = (a[k] ?? 0) + v; return a; }, {} as Record<string, number>);
    expect(last.ingresos + last.combustible).toBeGreaterThan(0); // descarga − carga
  }, 60_000);
});

/** Pulido del motor (después de la Fase 6): dificultad, calibración de baterías y pedidos de la UI de la Fase 5. */
describe('Dificultad al crear partida', () => {
  it('game.yaml trae las tres dificultades y normal por defecto', () => {
    const d = gameData.game.dificultades!;
    expect(d.map((x) => [x.id, x.caja_usd])).toEqual([['realista', 750_000], ['normal', 1_200_000], ['holgada', 3_000_000]]);
    expect(gameData.game.dificultad_defecto).toBe('normal');
    expect(gameData.game.empresa_inicial.caja_usd).toBeGreaterThan(0);
  });

  it('createNewGame aplica la caja de la dificultad y la guarda; las IA no cambian', () => {
    const def = createNewGame(gameData.sim, { seed: 4, companyName: 'x' });
    expect(def.difficultyId).toBe('normal');
    expect(def.company.cashUsd).toBe(1_200_000);
    const hard = createNewGame(gameData.sim, { seed: 4, companyName: 'x', difficultyId: 'realista' });
    const easy = createNewGame(gameData.sim, { seed: 4, companyName: 'x', difficultyId: 'holgada' });
    expect(hard.company.cashUsd).toBe(750_000);
    expect(easy.company.cashUsd).toBe(3_000_000);
    expect(easy.company.ledger[0].amountUsd).toBe(3_000_000);
    expect(createNewGame(gameData.sim, { seed: 4, companyName: 'x', difficultyId: 'no-existe' }).difficultyId).toBe('normal');
    step(hard, [], ctx);
    step(easy, [], ctx);
    expect(hard.competitors.map((c) => c.company.cashUsd)).toEqual(easy.competitors.map((c) => c.company.cashUsd));
    expect(deserialize(serialize(easy)).difficultyId).toBe('holgada');
  });

  it('sin dificultades en los datos se usa empresa_inicial.caja_usd', () => {
    const s = createNewGame({ ...gameData.sim, difficulties: undefined }, { seed: 1, companyName: 'x', difficultyId: 'holgada' });
    expect(s.company.cashUsd).toBe(gameData.sim.company.cashUsd);
    expect(s.difficultyId).toBeUndefined();
  });
});

describe('Crédito puente de desarrollo', () => {
  it('solo con PPA o contrato; límite, comisión, intereses capitalizados y pago con la venta', () => {
    const s = newGame(5, 5e6, false);
    step(s, [{ type: 'createProject', techId: 'solar_fv', mw: 20, lat: SITES.solar.lat, lon: SITES.solar.lon }], ctx); // sin PPA
    const p = s.projects[0];
    expect(bridgeQuote(s, ctx, p).available).toBe(false);
    const ev = step(s, [{ type: 'drawBridgeLoan', projectId: p.id, amountUsd: 200_000 }], ctx);
    expect(ev.some((e) => e.type === 'commandRejected')).toBe(true);
    // Atajo de prueba: PPA firmado y desarrollo invertido.
    p.devCostUsd = 800_000;
    p.ppa = { channelId: 'x', status: 'firmado', startTick: 0, endTick: 0, priceUsdMwh: 160, years: 15, indexation: 0, codDeadlineTick: s.tick + 1500, penaltyUsdMwMonth: 500 } as unknown as NonNullable<typeof p.ppa>;
    const q = bridgeQuote(s, ctx, p);
    expect(q.limitUsd).toBeLessThanOrEqual(0.6 * 800_000 + 1e-6);
    expect(q.available, q.blockers.join(' ')).toBe(true);
    const cash = s.company.cashUsd;
    step(s, [{ type: 'drawBridgeLoan', projectId: p.id, amountUsd: q.maxDrawUsd }], ctx);
    expect(p.bridge!.outstandingUsd).toBeCloseTo(q.maxDrawUsd, 0);
    expect(s.company.cashUsd).toBeLessThan(cash + q.maxDrawUsd); // comisión y gastos del día
    const before = p.bridge!.outstandingUsd;
    for (let i = 0; i < 40; i++) step(s, [], ctx);
    expect(p.bridge!.outstandingUsd).toBeGreaterThan(before); // PIK
    step(s, [{ type: 'repayBridgeLoan', projectId: p.id }], ctx);
    expect(p.bridge).toBeUndefined();
  });
});

describe('Pedidos de la UI de la Fase 5', () => {
  it('eventos del mundo: nombre y gravedad en el SimEvent, gravedad/tono/zona en la vista; zona dentro del país', () => {
    const s = createNewGame(gameData.sim, { seed: 3, companyName: 'x', competitors: false });
    step(s, [], ctx);
    const ev: SimEvent[] = [];
    const e = triggerWorldEvent(s, ctx, 'terremoto', ['CHL'], ev)!;
    triggerWorldEvent(s, ctx, 'huracan', ['PAN'], ev);
    triggerWorldEvent(s, ctx, 'crisis_petrolera', null, ev);
    triggerWorldEvent(s, ctx, 'impuesto_carbono', ['PAN'], ev);
    expect(e.region).toBeDefined();
    expect(e.region!.countryCode).toBe('CHL');
    expect(grid.cell(e.region!.lat, e.region!.lon).country?.code).toBe('CHL');
    expect(e.region!.radiusKm).toBeGreaterThanOrEqual(80);
    const we = ev.filter((x) => x.type === 'worldEvent') as Extract<SimEvent, { type: 'worldEvent' }>[];
    const hur = we.find((x) => x.eventId === 'huracan')!; // el jugador está en Panamá: solo se avisa lo que le toca
    expect(we.some((x) => x.eventId === 'terremoto')).toBe(false);
    expect(hur.name).toBe('Huracán');
    expect(hur.eventSeverity).toBe('grave');
    expect(hur.region?.countryCode).toBe('PAN');
    const v = selectWorldEvents(s, ctx);
    const byId = (id: string) => v.active.find((x) => x.id === id)!;
    expect(byId('terremoto').severity).toBe('grave');
    expect(byId('terremoto').region).toEqual(e.region);
    expect(byId('crisis_petrolera').severity).toBe('grave');
    expect(byId('crisis_petrolera').region).toBeUndefined();
    expect(byId('impuesto_carbono').severity).toBe('leve');
    expect(byId('impuesto_carbono').tone).toBe('info');
    // Exposición: dentro de la zona 1, fuera la fracción `fuera`.
    expect(regionExposure(ctx, e, e.region!.lat, e.region!.lon)).toBe(1);
    expect(regionExposure(ctx, e, e.region!.lat + 8, e.region!.lon)).toBeCloseTo(0.05, 6);
    expect(distanceKm(0, 0, 1, 0)).toBeCloseTo(111.2, 0);
  });

  it('despacho: política candidata sin tocar la partida e ingresos previstos del mes por fuente', () => {
    const s = chileBattery(7, 40, 4);
    const p = s.projects[0];
    expect(p.stage).toBe('operacion');
    // Avanzar al primer día de un mes para comparar la previsión con el cierre.
    while (currentDate(s).day !== 1) step(s, [], ctx);
    const h0 = stateHash(s);
    const now = selectPlantDispatch(s, ctx, p.id)!;
    const cand = selectPlantDispatch(s, ctx, p.id, { policy: { servicios: true, fraccionServicios: 0.5 } })!;
    expect(stateHash(s)).toBe(h0);
    expect(p.dispatch).toBeUndefined();
    expect(cand.candidate?.error).toBeUndefined();
    expect(cand.plan!.servicesFrac).toBeCloseTo(0.5, 6);
    expect(now.plan!.servicesFrac).toBe(0);
    expect(cand.forecastMonth!.servicesUsd).toBeGreaterThan(0);
    expect(cand.forecastMonth!.spotUsd).toBeLessThan(now.forecastMonth!.spotUsd);
    expect(selectPlantDispatch(s, ctx, p.id, { policy: { reservaMin: 5 } })!.candidate?.error).toBeTruthy();
    // La previsión del mes se parece al cierre real (sin ruido diario ni fallas).
    const f = now.forecastMonth!;
    expect(f.capacityUsd).toBeGreaterThan(0);
    expect(f.netUsd).toBeCloseTo(f.spotUsd + f.capacityUsd + f.servicesUsd + f.ppaUsd - f.purchasesUsd - f.chargeUsd, 6);
    const n = p.operation!.history.length;
    while (p.operation!.history.length === n) step(s, [], ctx);
    const real = p.operation!.history.at(-1)!;
    expect(real.month).toBe(f.month);
    expect(Math.abs(real.capacityUsd! / f.capacityUsd - 1)).toBeLessThan(0.1);
    expect(Math.abs(real.spotUsd! / f.spotUsd - 1)).toBeLessThan(0.25);
  }, 60_000);
});
