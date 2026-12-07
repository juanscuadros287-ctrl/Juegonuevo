import type { GameState } from './state';
import type { SimContext } from './context';
import type { Relevance, SimEvent } from './events';
import { isTerminal } from '../project/helpers';
import { techUnlocked } from '../business/research';
import { hasPresence } from '../business/presence';
import { PLAYER_ID } from '../business/types';

/**
 * Relevancia de un evento para el JUGADOR (campo `SimEvent.relevance`), para que la UI silencie el ruido:
 *  - 'alta': decisiones y riesgos propios (resultado de un sorteo propio, problema en una obra o planta propia, caja,
 *    licitaciones propias, oportunidades a las que puede ofertar, eventos graves donde tiene proyectos);
 *  - 'media': registro útil (avances propios, eventos de su país, precios que afectan sus proyectos);
 *  - 'baja': noticias que no le afectan (oportunidades a las que no puede ofertar, combustibles o equipos que no usa,
 *    rivales, eventos lejanos, inicio de mes).
 * Determinista y solo con información del jugador.
 */
const HIGH_TYPES = new Set<SimEvent['type']>([
  'bankruptcy', 'cashNegative', 'emergencyCredit', 'commandRejected', 'directInvitation', 'employeeQuit', 'bidResult',
  'contractSigned', 'contractTerminated', 'contractPenalty', 'guaranteeExecuted', 'findingDiscovered', 'operationBlocked', 'plantDamaged',
  'ppaPenalty', 'permitDecided', 'ppaResult', 'financingResult', 'findingResolved', 'projectSold', 'saleFailed', 'projectOperational',
  'communityConflict', 'constructionAccident', 'equityRoundResult', 'stakeSold',
]);
const LOW_TYPES = new Set<SimEvent['type']>(['newMonth', 'newYear', 'competitorPlantOperational', 'competitorExpanded', 'worldEventEnded']);

function activeProjects(state: GameState) {
  return state.projects.filter((p) => !isTerminal(p));
}

function hasProjectsIn(state: GameState, iso: string | undefined): boolean {
  if (!iso) return false;
  return activeProjects(state).some((p) => p.countryCode === iso);
}

/** ¿Puede el jugador ofertar a esta oportunidad? (país con presencia, tecnología desbloqueada, invitación). */
function canBidOn(state: GameState, ctx: SimContext, opportunityId: string): boolean {
  const o = state.market?.opportunities?.find((x) => x.id === opportunityId);
  if (!o || o.status !== 'abierta') return false;
  if (o.invitedActorId && o.invitedActorId !== PLAYER_ID) return false;
  if (o.countryCode !== state.company.homeCountry && !hasPresence(state, o.countryCode)) return false;
  if (!o.techs.some((t) => ctx.data.technologies[t] && techUnlocked(state, ctx, t))) return false;
  return state.company.cashUsd >= o.bidBondUsd + o.prepCostUsd;
}

function fuelAffects(state: GameState, ctx: SimContext, fuelId: string): boolean {
  return activeProjects(state).some((p) => {
    const tipo = ctx.data.technologies[p.techId]?.combustible?.tipo;
    return !!tipo && ctx.data.countries[p.countryCode]?.combustibles?.[tipo]?.indice === fuelId;
  });
}

export function eventRelevance(state: GameState, ctx: SimContext | undefined, e: SimEvent): Relevance {
  const pid = (e as { projectId?: string }).projectId;
  // Proyectos de la IA (prefijo C1-…): no son del jugador.
  if (pid && /^C\d+-/.test(pid)) return 'baja';
  if (LOW_TYPES.has(e.type)) return 'baja';
  if (HIGH_TYPES.has(e.type)) return 'alta';
  const sev = (e as { severity?: string }).severity;
  if (pid) return sev === 'malo' ? 'alta' : 'media';
  if (!ctx) return 'media';
  switch (e.type) {
    case 'opportunityOpened': return canBidOn(state, ctx, e.opportunityId) ? 'alta' : 'baja';
    case 'fuelPriceChange': return fuelAffects(state, ctx, e.fuelId) ? (Math.abs(e.changePct) >= 25 ? 'alta' : 'media') : 'baja';
    case 'supplyPriceChange': return activeProjects(state).some((p) => p.techId === e.techId && !p.construction && !p.operation) ? 'media' : 'baja';
    case 'currencyShock': return hasProjectsIn(state, e.countryCode) ? 'alta' : 'baja';
    case 'competitorWonTender': {
      const o = state.market?.opportunities?.find((x) => x.id === e.opportunityId);
      return o?.bids.some((b) => b.actorId === PLAYER_ID) ? 'media' : 'baja';
    }
    case 'competitorBankrupt': return 'media';
    case 'worldEvent': {
      const mine = e.countryCode ? hasProjectsIn(state, e.countryCode) || e.countryCode === state.company.homeCountry : activeProjects(state).length > 0;
      if (!mine) return 'baja';
      return e.eventSeverity === 'grave' ? 'alta' : 'media';
    }
    case 'reputationChanged': return Math.abs(e.delta) >= 3 ? 'media' : 'baja';
    default: return sev === 'malo' ? 'alta' : 'media';
  }
}
