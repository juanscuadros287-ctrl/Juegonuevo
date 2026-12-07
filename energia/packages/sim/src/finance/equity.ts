import type { GameState } from '../core/state';
import type { SimContext } from '../core/context';
import type { SimEvent } from '../core/events';
import { Rng, hashString, seedStream } from '../core/rng';
import { balanceSheet, postCash } from './company';
import { isTerminal } from '../project/helpers';
import { bookValue, saleValuation } from '../project/valuation';

/**
 * M-02 · Ampliación de capital de la empresa (ronda con nuevos accionistas). La empresa recibe caja a cambio de
 * acciones nuevas: la participación del fundador (el jugador) se diluye. Valoración antes del dinero = patrimonio
 * contable + 50 % de la plusvalía de la cartera (valor de venta de la parte propia − lo invertido), como haría un fondo
 * con un descuento por iliquidez y riesgo de ejecución. Proceso de 90–180 días; la probabilidad de cerrar depende de la
 * reputación con clientes, de tener plantas operando y del tamaño pedido frente a la valoración. Cuesta asesores al
 * pedir y una comisión de colocación al cerrar: no es gratis. Mismo comando para el jugador y la IA.
 */
export interface EquityRound {
  status: 'en_proceso' | 'cerrada' | 'fallida';
  startTick: number;
  endTick: number;
  amountUsd: number;
  preMoneyUsd: number;
  probability: number;
  /** Participación de los nuevos accionistas en la empresa (amount / post-money). */
  stake: number;
}

export interface EquityQuote {
  available: boolean;
  blockers: string[];
  preMoneyUsd: number;
  /** Plusvalía de la cartera reconocida (50 %). */
  portfolioUpliftUsd: number;
  bookEquityUsd: number;
  minUsd: number;
  maxUsd: number;
  /** Participación que se entrega por `amountUsd`. */
  stake: number;
  probability: number;
  advisorsUsd: number;
  placementFeeFrac: number;
  days: { min: number; base: number; max: number };
  founderShareNow: number;
  founderShareAfter: number;
  /** Patrimonio del fundador hoy (patrimonio contable × participación). */
  founderEquityUsd: number;
  founderEquityAfterUsd: number;
}

const ADVISORS_USD = 60_000;
const PLACEMENT_FEE = 0.05;
const MIN_USD = 300_000;
const COOLDOWN_DAYS = 365;
const DAYS = { min: 90, base: 120, max: 180 };

export function founderShare(state: GameState): number {
  return state.company.founderShare ?? 1;
}

/** Valoración de la empresa antes del dinero (ver arriba). */
export function companyPreMoney(state: GameState, ctx: SimContext): { preMoneyUsd: number; bookEquityUsd: number; upliftUsd: number } {
  const book = balanceSheet(state).equityUsd;
  let uplift = 0;
  for (const p of state.projects) {
    if (isTerminal(p) || p.sale?.status === 'en_proceso') continue;
    let v = 0;
    try { v = saleValuation(state, ctx, p).valueUsd * (1 - p.partnerShare); } catch { v = 0; }
    const ownBook = (bookValue(p) - (p.debt?.outstandingUsd ?? 0)) * (1 - p.partnerShare);
    uplift += Math.max(0, v - Math.max(0, ownBook));
  }
  const up = 0.5 * uplift;
  return { preMoneyUsd: Math.max(0, book + up), bookEquityUsd: book, upliftUsd: up };
}

/** Condiciones de una ronda por `amountUsd` hoy. */
export function equityQuote(state: GameState, ctx: SimContext, amountUsd: number): EquityQuote {
  const v = companyPreMoney(state, ctx);
  const blockers: string[] = [];
  const r = state.company.equityRound;
  if (r?.status === 'en_proceso') blockers.push('Ya hay una ronda de capital en curso.');
  if (r && r.status !== 'en_proceso' && state.tick - r.endTick < COOLDOWN_DAYS) blockers.push('Los inversores esperan al menos un año entre rondas.');
  if (v.preMoneyUsd < 500_000) blockers.push('Con un patrimonio menor a 0,5 M USD ningún fondo invierte (empresa sin activos que respalden la valoración).');
  if (state.company.cashUsd < ADVISORS_USD) blockers.push(`Hacen falta ${ADVISORS_USD.toLocaleString('es')} USD para asesores.`);
  const maxUsd = Math.max(0, v.preMoneyUsd);
  if (amountUsd < MIN_USD) blockers.push(`Mínimo ${MIN_USD.toLocaleString('es')} USD.`);
  if (amountUsd > maxUsd + 1e-6) blockers.push('Como máximo lo mismo que la valoración antes del dinero (los fundadores conservan al menos la mitad de lo que tenían).');
  const stake = amountUsd > 0 ? amountUsd / (v.preMoneyUsd + amountUsd) : 0;
  const rep = state.business?.reputation ?? 25;
  const operating = state.projects.some((p) => p.operation && !isTerminal(p));
  // Probabilidad: 35 % base; +0,5 pp por punto de reputación de clientes sobre 25; +15 pp con plantas operando;
  // −20 pp × (monto / valoración) (rondas grandes cuestan más de colocar). Entre 15 % y 85 %.
  const probability = Math.max(0.15, Math.min(0.85, 0.35 + 0.005 * (rep - 25) + (operating ? 0.15 : 0) - 0.2 * (v.preMoneyUsd > 0 ? amountUsd / v.preMoneyUsd : 1)));
  const fs = founderShare(state);
  return {
    available: blockers.length === 0, blockers, preMoneyUsd: v.preMoneyUsd, portfolioUpliftUsd: v.upliftUsd, bookEquityUsd: v.bookEquityUsd,
    minUsd: MIN_USD, maxUsd, stake, probability, advisorsUsd: ADVISORS_USD, placementFeeFrac: PLACEMENT_FEE, days: DAYS,
    founderShareNow: fs, founderShareAfter: fs * (1 - stake), founderEquityUsd: v.bookEquityUsd * fs,
    founderEquityAfterUsd: (v.bookEquityUsd + amountUsd * (1 - PLACEMENT_FEE) - ADVISORS_USD) * fs * (1 - stake),
  };
}

/** Comando `raiseEquity`. Devuelve un error o undefined. */
export function startEquityRound(state: GameState, ctx: SimContext, amountUsd: number, events: SimEvent[]): string | undefined {
  if (!(amountUsd > 0) || !Number.isFinite(amountUsd)) return 'Monto inválido.';
  const q = equityQuote(state, ctx, amountUsd);
  if (!q.available) return q.blockers.join(' ');
  postCash(state, 'desarrollo_gasto', -ADVISORS_USD, 'Asesores de la ronda de capital');
  const rng = new Rng(seedStream((state.seed ^ hashString(`equity@${state.tick}`)) >>> 0, 'equity'));
  const days = Math.round(rng.triangular(DAYS.min, DAYS.base, DAYS.max));
  state.company.equityRound = { status: 'en_proceso', startTick: state.tick, endTick: state.tick + days, amountUsd, preMoneyUsd: q.preMoneyUsd, probability: q.probability, stake: q.stake };
  events.push({ type: 'equityRoundStarted', amountUsd, preMoneyUsd: q.preMoneyUsd, severity: 'info',
    text: `Ronda de capital en marcha: ${fmtM(amountUsd)} por el ${(q.stake * 100).toFixed(1)} % de la empresa (valoración ${fmtM(q.preMoneyUsd)} antes del dinero), ~${days} días, probabilidad ${Math.round(q.probability * 100)} %.` });
  return undefined;
}

const fmtM = (v: number) => `${(v / 1e6).toFixed(2)} M USD`;

/** Avance diario: al vencer el plazo, los inversores firman o no (sorteo determinista por ronda). */
export function equityRoundDaily(state: GameState, events: SimEvent[]) {
  const r = state.company.equityRound;
  if (!r || r.status !== 'en_proceso' || state.tick < r.endTick) return;
  const rng = new Rng(seedStream((state.seed ^ hashString(`equity-close@${r.startTick}`)) >>> 0, 'equity'));
  if (rng.chance(r.probability)) {
    r.status = 'cerrada';
    const fee = r.amountUsd * PLACEMENT_FEE;
    postCash(state, 'ampliacion_capital', r.amountUsd, 'Ampliación de capital (nuevos accionistas)');
    postCash(state, 'desarrollo_gasto', -fee, 'Comisión de colocación de la ronda');
    const before = founderShare(state);
    state.company.founderShare = before * (1 - r.stake);
    state.company.capitalRaisedUsd = (state.company.capitalRaisedUsd ?? 0) + r.amountUsd;
    events.push({ type: 'equityRoundResult', success: true, amountUsd: r.amountUsd, founderShare: state.company.founderShare, severity: 'bueno', roundProbability: r.probability,
      text: `Ronda cerrada: entran ${fmtM(r.amountUsd)} (comisión ${fmtM(fee)}). Tu participación en la empresa pasa de ${(before * 100).toFixed(1)} % a ${(state.company.founderShare * 100).toFixed(1)} %.` });
  } else {
    r.status = 'fallida';
    events.push({ type: 'equityRoundResult', success: false, amountUsd: r.amountUsd, founderShare: founderShare(state), severity: 'malo', roundProbability: r.probability,
      text: `La ronda de capital no se cerró: los inversores no firmaron (probabilidad ${Math.round(r.probability * 100)} %). Más reputación con clientes, plantas operando o un monto menor la harían más probable.` });
  }
}
