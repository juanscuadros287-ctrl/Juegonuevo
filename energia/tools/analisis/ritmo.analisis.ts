/**
 * Análisis de ritmo (docs/DISENO_MEJORAS.md §1). Mide, para el JUGADOR, cuántos eventos que abren una decisión aparecen
 * por mes, cuánto tarda el primer proyecto en llegar a operación y cuál es el hueco más largo sin nada nuevo que mirar.
 * Perfiles: el piloto «jugador razonable» de las pruebas (1 proyecto solar de 20 MW en el arco seco, empujado cada
 * semana) y los bots del arnés de balance (conservador, diversificado).
 *
 * Uso (desde energia/):
 *   npx vitest run -c tools/analisis/vitest.config.ts tools/analisis/ritmo.analisis.ts --silent=false
 * Variables: RITMO_SEEDS (por defecto 1,2,3), RITMO_YEARS (5).
 */
import { describe, it } from 'vitest';
import { step, type Command, type GameState, type SimEvent } from '../../packages/sim/src';
import { SITES, ctx, newGame, pilot } from '../../packages/sim/test/helpers';
import { BOT_DEFS, botCommands } from '../../packages/sim/test/balance';

/** Eventos que abren una decisión del jugador (algo nuevo que mirar o resolver). */
const DECISION = new Set([
  'studyCompleted', 'findingDiscovered', 'permitDecided', 'permitInfoRequested', 'ppaResult', 'financingResult',
  'projectOperational', 'bidResult', 'opportunityOpened', 'directInvitation', 'worldEvent', 'employeeQuit',
  'costOverrun', 'constructionDelay', 'plantDamaged', 'currencyShock', 'climateOutlook', 'contractSigned',
  'projectSold', 'saleFailed', 'communityConflict', 'constructionAccident', 'operationBlocked', 'cashNegative',
]);

interface Pace {
  label: string; seed: number; days: number;
  firstOperationalDay: number | null; operationalProjects: number;
  decisionEvents: number; perMonth: number; monthsWithoutDecision: number; longestGapDays: number;
  byType: Record<string, number>; bankrupt: boolean; cashEndUsd: number;
}

function measure(label: string, seed: number, years: number, decide: (s: GameState) => Command[]): Pace {
  const s = newGame(seed);
  const days = Math.round(years * 365.25);
  const evDays: number[] = [];
  const byType: Record<string, number> = {};
  let firstOp: number | null = null;
  let ops = 0;
  const monthHit = new Set<number>();
  for (let d = 0; d < days && !s.finance.bankrupt; d++) {
    const ev: SimEvent[] = step(s, decide(s), ctx);
    for (const e of ev) {
      if (!DECISION.has(e.type)) continue;
      const pid = (e as { projectId?: string }).projectId;
      if (pid && /^C\d/.test(pid)) continue; // eventos de la IA que se filtren
      evDays.push(s.tick);
      byType[e.type] = (byType[e.type] ?? 0) + 1;
      monthHit.add(Math.floor(s.tick / 30.44));
      if (e.type === 'projectOperational') { ops++; firstOp ??= s.tick; }
    }
  }
  const months = Math.max(1, Math.floor(s.tick / 30.44));
  let gap = 0;
  let prev = 0;
  for (const t of evDays) { gap = Math.max(gap, t - prev); prev = t; }
  gap = Math.max(gap, s.tick - prev);
  return {
    label, seed, days: s.tick, firstOperationalDay: firstOp, operationalProjects: ops, decisionEvents: evDays.length,
    perMonth: evDays.length / months, monthsWithoutDecision: months - monthHit.size, longestGapDays: gap, byType,
    bankrupt: s.finance.bankrupt, cashEndUsd: s.company.cashUsd,
  };
}

describe('Ritmo de una partida', () => {
  it('imprime el reporte', () => {
    const seeds = (process.env.RITMO_SEEDS ?? '1,2,3').split(',').map(Number);
    const years = Number(process.env.RITMO_YEARS ?? 5);
    const rows: Pace[] = [];
    for (const seed of seeds) {
      rows.push(measure('piloto 1 solar', seed, years, (s) => {
        if (s.tick === 1 && s.projects.length === 0) {
          return [{ type: 'createProject', techId: 'solar_fv', mw: 20, lat: SITES.solar.lat, lon: SITES.solar.lon }];
        }
        if (s.tick % 7 !== 0) return [];
        return s.projects.flatMap((p) => pilot(s, p.id, { ppaChannel: 'gran_cliente', partnerShare: 0.5, debtFraction: 0.65 }));
      }));
      for (const k of ['solar_conservador', 'diversificado'] as const) {
        const def = BOT_DEFS[k];
        rows.push(measure(`bot ${k}`, seed, years, (s) => (s.tick % def.dias_decision === 0 ? botCommands(s, def) : [])));
      }
    }
    const L: string[] = [`# Ritmo — ${years} años, semillas ${seeds.join(', ')}`, '',
      '| Perfil | Semilla | Quiebra | 1.ª operación (mes) | Plantas | Decisiones/mes | Meses sin decisión | Hueco máx. (días) | Hueco en s reales ×8 / ×4 | Caja final (M) |',
      '|---|---|---|---|---|---|---|---|---|---|'];
    for (const r of rows) {
      L.push(`| ${r.label} | ${r.seed} | ${r.bankrupt ? 'sí' : 'no'} | ${r.firstOperationalDay == null ? '—' : (r.firstOperationalDay / 30.44).toFixed(1)} | ${r.operationalProjects} | ${r.perMonth.toFixed(2)} | ${r.monthsWithoutDecision} | ${r.longestGapDays} | ${(r.longestGapDays / 30).toFixed(1)} / ${(r.longestGapDays / 7).toFixed(1)} | ${(r.cashEndUsd / 1e6).toFixed(2)} |`);
    }
    const tot: Record<string, number> = {};
    for (const r of rows) for (const [k, v] of Object.entries(r.byType)) tot[k] = (tot[k] ?? 0) + v;
    L.push('', '## Eventos de decisión por tipo (suma de todas las corridas)', '');
    for (const [k, v] of Object.entries(tot).sort((a, b) => b[1] - a[1])) L.push(`- ${k}: ${v}`);
    console.log(L.join('\n'));
  });
});
