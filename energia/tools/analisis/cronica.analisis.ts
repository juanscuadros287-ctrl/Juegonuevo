/**
 * Crónica de una partida (docs/DISENO_MEJORAS.md §1): imprime, mes a mes, lo que ve un jugador novato que sigue el camino
 * «natural» de la guía (crear un solar de 20 MW el primer día, estudios, permisos, PPA con gran cliente, deuda 65 %,
 * socio 50 %, obra) junto con su caja. Sirve para revisar los primeros 30 minutos y detectar trampas y tiempos muertos.
 *
 * Uso (desde energia/):
 *   npx vitest run -c tools/analisis/vitest.config.ts tools/analisis/cronica.analisis.ts --silent=false
 * Variables: CRONICA_SEED (1), CRONICA_YEARS (4), CRONICA_MW (20), CRONICA_SOCIO (0.5), CRONICA_DEUDA (0.65).
 */
import { describe, it } from 'vitest';
import { step, type SimEvent } from '../../packages/sim/src';
import { SITES, ctx, newGame, pilot } from '../../packages/sim/test/helpers';

const SKIP = new Set(['newMonth', 'newYear', 'opportunityOpened', 'commandRejected']);

describe('Crónica de una partida', () => {
  it('imprime la crónica', () => {
    const seed = Number(process.env.CRONICA_SEED ?? 1);
    const years = Number(process.env.CRONICA_YEARS ?? 4);
    const mw = Number(process.env.CRONICA_MW ?? 20);
    const partnerShare = Number(process.env.CRONICA_SOCIO ?? 0.5);
    const debtFraction = Number(process.env.CRONICA_DEUDA ?? 0.65);
    const s = newGame(seed);
    const L: string[] = [`# Crónica — semilla ${seed}, solar ${mw} MW, socio ${partnerShare}, deuda ${debtFraction}`, ''];
    let rejected = 0;
    let lastRejection = '';
    for (let d = 0; d < Math.round(years * 365.25) && !s.finance.bankrupt; d++) {
      const cmds = s.tick === 1 && s.projects.length === 0
        ? [{ type: 'createProject' as const, techId: 'solar_fv', mw, lat: SITES.solar.lat, lon: SITES.solar.lon }]
        : s.tick % 7 === 0 ? s.projects.flatMap((p) => pilot(s, p.id, { ppaChannel: 'gran_cliente', partnerShare, debtFraction })) : [];
      const ev: SimEvent[] = step(s, cmds, ctx);
      for (const e of ev) {
        if (e.type === 'commandRejected') { rejected++; lastRejection = (e as { error: string }).error; continue; }
        if (SKIP.has(e.type)) continue;
        const pid = (e as { projectId?: string }).projectId;
        if (pid && /^C\d/.test(pid)) continue;
        const text = (e as { text?: string }).text ?? '';
        L.push(`- mes ${(s.tick / 30.44).toFixed(1)} · caja ${(s.company.cashUsd / 1e6).toFixed(2)} M · ${e.type}${text ? ` — ${text}` : ''}`);
      }
    }
    L.push('', `Comandos rechazados: ${rejected} (último: ${lastRejection || '—'})`, `Quiebra: ${s.finance.bankrupt ? 'sí' : 'no'} · caja ${(s.company.cashUsd / 1e6).toFixed(2)} M`);
    console.log(L.join('\n'));
  });
});
