import { describe, expect, it } from 'vitest';
import { gameData } from '@voltaje/data';
import { createNewGame, deserialize, firmCredit, selectProjectDetail, serialize, step, type Command, type GameState } from '../src';
import { ctx, data } from './helpers';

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
export function chileBattery(seed: number, mw = 40, years = 6): GameState {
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
