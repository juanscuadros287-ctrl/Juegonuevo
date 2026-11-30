import type { GameState } from '../core/state';
import type { SimContext } from '../core/context';
import type { SimEvent } from '../core/events';
import type { Project } from '../project/types';
import type { BridgeLoanDef } from '../data/types';
import { accrue, postCash } from './company';
import { fmtUsd, isTerminal, note } from '../project/helpers';
import { saleValuation } from '../project/valuation';

/**
 * Crédito puente de desarrollo (pulido del motor, balance): un fondo de deuda de desarrollo presta contra un proyecto
 * con ingresos asegurados (PPA firmado o contrato de licitación) mientras termina permisos y busca comprador o cierre
 * financiero. Garantía: las acciones del proyecto. Límite: el menor entre una fracción de lo invertido en desarrollo y una
 * fracción del valor de venta que estima el prestamista (la misma valoración del comprador). Intereses capitalizados
 * (PIK) cada mes; comisión de apertura en caja. Se paga con la venta, al empezar la obra, al abandonar o al vencer.
 * Mismo comando para el jugador y la IA. Sin `markets.yaml → credito_puente` no existe.
 */
export interface BridgeLoan {
  /** Saldo (principal + intereses capitalizados). */
  outstandingUsd: number;
  /** Tasa anual fija desde el primer desembolso. */
  rate: number;
  /** Total desembolsado (sin intereses). */
  drawnUsd: number;
  firstDrawTick: number;
  maturityTick: number;
}

export function bridgeDef(ctx: SimContext): BridgeLoanDef | undefined {
  return ctx.data.markets?.credito_puente;
}

export interface BridgeQuote {
  available: boolean;
  /** Monto adicional que se puede pedir hoy. */
  maxDrawUsd: number;
  /** Límite total (saldo incluido). */
  limitUsd: number;
  outstandingUsd: number;
  rate: number;
  feeFrac: number;
  maturityMonths: number;
  blockers: string[];
}

/** Condiciones del crédito puente de un proyecto hoy. */
export function bridgeQuote(state: GameState, ctx: SimContext, p: Project): BridgeQuote {
  const d = bridgeDef(ctx);
  const out = p.bridge?.outstandingUsd ?? 0;
  const base = { outstandingUsd: out, rate: p.bridge?.rate ?? d?.tasa_anual.base ?? 0, feeFrac: d?.comision_frac ?? 0, maturityMonths: d?.plazo_meses ?? 0 };
  if (!d) return { available: false, maxDrawUsd: 0, limitUsd: 0, blockers: ['Sin crédito puente en este juego.'], ...base };
  const blockers: string[] = [];
  if (isTerminal(p)) blockers.push('El proyecto está cerrado.');
  if (p.construction || p.operation) blockers.push('Solo para proyectos en desarrollo (la obra se financia con el cierre financiero).');
  if (p.sale?.status === 'en_proceso') blockers.push('El proyecto está en venta.');
  if (!p.contractId && p.ppa?.status !== 'firmado') blockers.push('Requiere un PPA firmado o un contrato de licitación (garantía de ingresos).');
  if (p.bridge && state.tick >= p.bridge.maturityTick) blockers.push('El crédito puente venció.');
  const value = blockers.length ? 0 : saleValuation(state, ctx, p).valueUsd;
  const limit = Math.max(0, Math.min(d.frac_costo_desarrollo * p.devCostUsd, d.frac_valor_venta * value));
  const max = Math.max(0, limit - out);
  if (!blockers.length && max < d.monto_min_usd) blockers.push(`El prestamista no presta menos de ${fmtUsd(d.monto_min_usd)} (límite ${fmtUsd(limit)}, saldo ${fmtUsd(out)}).`);
  return { available: blockers.length === 0, maxDrawUsd: blockers.length ? 0 : max, limitUsd: limit, blockers, ...base };
}

/** Desembolso: la comisión se descuenta del monto. */
export function drawBridge(state: GameState, ctx: SimContext, p: Project, amountUsd: number, events: SimEvent[]): string | null {
  const q = bridgeQuote(state, ctx, p);
  if (!q.available) return q.blockers.join(' ');
  if (!(amountUsd > 0)) return 'Monto inválido.';
  const d = bridgeDef(ctx)!;
  const amount = Math.min(amountUsd, q.maxDrawUsd);
  if (amount < d.monto_min_usd) return `El prestamista no presta menos de ${fmtUsd(d.monto_min_usd)}.`;
  const fee = amount * d.comision_frac;
  if (!p.bridge) p.bridge = { outstandingUsd: 0, rate: d.tasa_anual.base, drawnUsd: 0, firstDrawTick: state.tick, maturityTick: state.tick + Math.round(d.plazo_meses * 30.44) };
  p.bridge.outstandingUsd += amount;
  p.bridge.drawnUsd += amount;
  postCash(state, 'deuda_desembolso', amount, `${p.name}: crédito puente de desarrollo`);
  postCash(state, 'desarrollo_gasto', -fee, `${p.name}: comisión del crédito puente`);
  events.push(note(state, p, 'bridgeLoanDrawn', `Crédito puente: ${fmtUsd(amount)} al ${(p.bridge.rate * 100).toFixed(1)} % (intereses capitalizados, comisión ${fmtUsd(fee)}). Saldo ${fmtUsd(p.bridge.outstandingUsd)}; vence en ${Math.max(0, Math.round((p.bridge.maturityTick - state.tick) / 30.44))} meses o al vender o empezar la obra.`, 'info', { amountUsd: amount }));
  return null;
}

/** Pago (total por defecto). Con `force` se paga aunque deje la caja negativa (venta, obra, abandono, vencimiento). */
export function repayBridge(state: GameState, p: Project, events: SimEvent[], reason: string, amountUsd?: number, force = true): string | null {
  const b = p.bridge;
  if (!b || b.outstandingUsd <= 0) return force ? null : 'El proyecto no tiene crédito puente.';
  const pay = Math.min(b.outstandingUsd, amountUsd ?? b.outstandingUsd);
  if (!force && state.company.cashUsd < pay) return `Caja insuficiente: hacen falta ${fmtUsd(pay)}.`;
  postCash(state, 'deuda_amortizacion', -pay, `${p.name}: pago del crédito puente (${reason})`);
  b.outstandingUsd -= pay;
  if (b.outstandingUsd <= 1e-6) p.bridge = undefined;
  events.push(note(state, p, 'bridgeLoanRepaid', `Crédito puente pagado (${reason}): ${fmtUsd(pay)}.`, 'info', { amountUsd: pay }));
  return null;
}

/** Cierre de mes: intereses capitalizados y vencimiento. */
export function bridgeMonthly(state: GameState, p: Project, events: SimEvent[]) {
  const b = p.bridge;
  if (!b) return;
  const i = b.outstandingUsd * b.rate / 12;
  b.outstandingUsd += i;
  accrue(state, 'intereses_capitalizados', -i);
  if (state.tick >= b.maturityTick) repayBridge(state, p, events, 'vencimiento');
}
