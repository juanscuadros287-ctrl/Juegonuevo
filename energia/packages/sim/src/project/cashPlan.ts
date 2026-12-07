import type { GameState } from '../core/state';
import type { SimContext } from '../core/context';
import type { Project } from './types';
import { isTerminal } from './helpers';
import { projectCapex } from './economics';
import { employerCostUsd, officeMonthlyUsd } from '../team/team';
import { partnerEntryTerms } from './commands';
import { bankDebtSizing } from './tick';

/**
 * M-01 · Plan de caja de la obra. Cuánto capital propio exige la obra mes a mes frente a la caja y la estructura de la
 * empresa. Lo usan el selector `constructionCashPlan` (UI), `startConstruction` (rechazo con el faltante) y la IA
 * (mismos números para todos).
 *
 * Supuestos (deterministas, sin sorteos): el presupuesto se gasta parejo en los meses de obra previstos (base del YAML ×
 * plazo del EPC); la deuda desembolsa a prorrata del gasto; el socio aporta su parte del capital; contingencia de
 * sobrecostos del 5 % del presupuesto sobre el capital propio (la pagan los accionistas, como en la obra real);
 * estructura = gastos fijos + personal + oficinas + representantes + I+D del mes.
 */
export interface CashPlanMonth {
  /** Mes desde el inicio de la obra (1 = primero). */
  month: number;
  /** Aporte propio del mes (USD, positivo = sale de la caja). */
  ownContributionUsd: number;
  /** Estructura de la empresa del mes. */
  structureUsd: number;
  /** Aporte propio de otras obras en curso. */
  otherCommitmentsUsd: number;
  /** Caja proyectada al cierre del mes (sin ingresos nuevos salvo los de las plantas en operación). */
  cashEndUsd: number;
}

export interface ConstructionCashPlan {
  projectId: string;
  /** 'cierre' = con el cierre financiero ya firmado; 'estimado' = con la estructura que se pidió o se propone. */
  basis: 'cierre' | 'estimado';
  budgetUsd: number;
  debtUsd: number;
  equityUsd: number;
  partnerShare: number;
  partnerEquityUsd: number;
  /** Aporte de capital propio que falta poner en esta obra (sin contingencia). */
  ownEquityUsd: number;
  /** Contingencia de sobrecostos sobre la parte propia. */
  contingencyUsd: number;
  /** Lo que el socio pagará al cierre (prima + reembolso del desarrollo) si aún no se cerró. */
  partnerEntryUsd: number;
  /** Crédito puente que hay que pagar al iniciar la obra. */
  bridgeRepayUsd: number;
  /** Aporte propio pendiente de otras obras en curso. */
  otherCommitmentsUsd: number;
  structureMonthlyUsd: number;
  /** Ingreso neto mensual esperado de las plantas en operación (parte propia, aproximado con el último trimestre). */
  operatingIncomeMonthlyUsd: number;
  /** Margen exigido: 6 meses de estructura. */
  marginUsd: number;
  months: CashPlanMonth[];
  /** Caja necesaria hoy para iniciar la obra con margen: aporte + contingencia + puente + otras obras + margen − entrada del socio. */
  requiredUsd: number;
  cashUsd: number;
  shortfallUsd: number;
  ok: boolean;
  /** Primer mes con caja negativa en la proyección (null si nunca). */
  firstNegativeMonth: number | null;
  minCashUsd: number;
  message: string;
  /** Qué haría viable la obra (más socio, vender, etc.). */
  suggestions: string[];
}

/** Estructura mensual de la empresa (gastos fijos, personal, oficinas, representantes e I+D). */
export function monthlyStructureUsd(state: GameState, ctx: SimContext): number {
  let s = state.company.monthlyFixedCostUsd;
  for (const e of state.business?.team?.employees ?? []) s += employerCostUsd(ctx, e);
  for (const [iso, o] of Object.entries(state.business?.offices ?? {})) s += officeMonthlyUsd(state, ctx, iso, o.level);
  for (const p of Object.values(state.business?.presence ?? {})) if (p.status !== 'cerrada') s += p.monthlyCostUsd;
  s += state.business?.research?.budgetUsdMonth ?? 0;
  return s;
}

/** Aporte propio pendiente de una obra en curso (sin contingencia). */
export function remainingOwnEquity(p: Project): number {
  if (!p.construction || p.operation || isTerminal(p) || !p.financing) return 0;
  const f = p.financing;
  const left = Math.max(0, f.budgetUsd - p.construction.spentUsd);
  const debtShare = f.budgetUsd > 0 ? f.debtUsd / f.budgetUsd : 0;
  return left * (1 - debtShare) * (1 - f.partnerShare);
}

/** Ingreso neto de caja mensual de las plantas en operación (último trimestre, aproximado). */
function operatingIncomeMonthly(state: GameState): number {
  const st = state.finance.statements.slice(-3);
  if (!st.length || !state.projects.some((p) => p.operation && !isTerminal(p))) return 0;
  const keys = ['ingresos', 'ingresos_capacidad', 'ingresos_servicios', 'om', 'seguro', 'terreno', 'reparaciones', 'combustible', 'carbono', 'intereses', 'deuda_amortizacion', 'socio_distribucion', 'gestion_activos', 'compras_energia'];
  let s = 0;
  for (const m of st) for (const k of keys) s += m.lines[k] ?? 0;
  // Sin los aportes de socios (los de obras no son ingreso operativo); tope en 0 (conservador).
  return Math.max(0, s / st.length);
}

export interface CashPlanOptions {
  /** Estructura propuesta (antes del cierre). Por defecto la del financiamiento en proceso o 0,7 de deuda y sin socio. */
  partnerShare?: number;
  debtFraction?: number;
  lenderId?: string;
}

const MARGIN_MONTHS = 6;
const CONTINGENCY = 0.05;

/** Plan de caja de la obra de un proyecto (ver arriba). `undefined` si el proyecto no existe o ya está en operación. */
export function constructionCashPlan(state: GameState, ctx: SimContext, projectId: string, o: CashPlanOptions = {}): ConstructionCashPlan | undefined {
  const p = state.projects.find((x) => x.id === projectId);
  if (!p || isTerminal(p) || p.operation) return undefined;
  const tech = ctx.data.technologies[p.techId];
  const c = ctx.data.countries[p.countryCode];
  const f = p.financing;
  const closed = f?.status === 'cerrado';
  let budget: number, debt: number, share: number, partnerEntry = 0;
  if (closed) {
    budget = f!.budgetUsd; debt = f!.debtUsd; share = f!.partnerShare;
  } else {
    budget = f?.status === 'en_proceso' ? f.budgetUsd : projectCapex(ctx, p, state).totalUsd;
    share = o.partnerShare ?? (f?.status === 'en_proceso' ? f.partnerShare : 0);
    const frac = o.debtFraction ?? (f?.status === 'en_proceso' ? f.requestedDebtFraction : 0.7);
    const lenderId = o.lenderId ?? (f?.status === 'en_proceso' ? f.lenderId : c.finanzas.prestamistas[0]?.id);
    const l = c.finanzas.prestamistas.find((x) => x.id === lenderId);
    debt = budget * frac;
    if (l && frac > 0) {
      try {
        const dscr = p.ppa?.status === 'firmado' ? l.dscr_ppa : l.dscr_merchant;
        debt = bankDebtSizing(state, ctx, p, { lenderId: l.id, budgetUsd: budget, rate: f?.status === 'en_proceso' ? f.rate : c.finanzas.tasa_libre_riesgo.base + l.spread.base, tenorYears: l.plazo_anos, dscr, requestedFraction: frac }).debtUsd;
      } catch { /* sin datos de mercado: se usa la fracción pedida */ }
    }
    partnerEntry = partnerEntryTerms(state, ctx, p, share, budget - debt).totalUsd;
  }
  const equity = budget - debt;
  const partnerEquity = equity * share;
  const spent = p.construction?.spentUsd ?? 0;
  const left = Math.max(0, budget - spent);
  const debtShare = budget > 0 ? debt / budget : 0;
  const own = left * (1 - debtShare) * (1 - share);
  const contingency = budget * CONTINGENCY * (1 - share) * (p.construction ? left / Math.max(1, budget) : 1);
  const bridge = p.construction ? 0 : p.bridge?.outstandingUsd ?? 0;
  const others = state.projects.filter((x) => x.id !== p.id).reduce((a, x) => a + remainingOwnEquity(x), 0);
  const structure = monthlyStructureUsd(state, ctx);
  const income = operatingIncomeMonthly(state);
  const margin = MARGIN_MONTHS * structure;
  const plannedMonths = p.construction
    ? Math.max(1, Math.ceil((1 - p.construction.progress) * p.construction.plannedDays / 30.44))
    : Math.max(1, Math.round(tech.construccion_meses.base * (p.suppliers ? ctx.data.suppliers[p.suppliers.epcId]?.factor_plazo ?? 1 : 1)));
  const months: CashPlanMonth[] = [];
  let cash = state.company.cashUsd + (closed ? 0 : partnerEntry) - bridge;
  let firstNeg: number | null = null, minCash = cash;
  // Las otras obras se reparten en 12 meses (aproximación) para la proyección.
  const otherPerMonth = others / 12;
  for (let m = 1; m <= plannedMonths; m++) {
    const ownM = (own + contingency) / plannedMonths;
    const oth = m <= 12 ? otherPerMonth : 0;
    cash += income - ownM - structure - oth;
    months.push({ month: m, ownContributionUsd: ownM, structureUsd: structure, otherCommitmentsUsd: oth, cashEndUsd: cash });
    if (cash < 0 && firstNeg === null) firstNeg = m;
    minCash = Math.min(minCash, cash);
  }
  const required = own + contingency + bridge + others + margin - (closed ? 0 : partnerEntry);
  const shortfall = Math.max(0, required - state.company.cashUsd);
  const ok = shortfall <= 0;
  const fmt = (v: number) => `${(v / 1e6).toFixed(2)} M USD`;
  const suggestions: string[] = [];
  const maxShare = c.finanzas.socio_equity.participacion_max;
  if (!ok) {
    if (!closed && share < maxShare - 1e-9) suggestions.push(`Subir la participación del socio (hasta ${Math.round(maxShare * 100)} %): con ${Math.round(maxShare * 100)} % tu aporte baja a ≈ ${fmt(left * (1 - debtShare) * (1 - maxShare))}.`);
    if (closed) suggestions.push('El cierre ya fijó la estructura: vende una participación o el proyecto completo listo para construir (sellProject).');
    suggestions.push('Vender el proyecto listo para construir (o la mayoría, conservando una participación minoritaria).');
    if (debtShare < 0.7) suggestions.push('Un PPA firmado y una medición bancable permiten más deuda (menor cobertura exigida por el banco).');
    suggestions.push('Ampliar el capital de la empresa con nuevos accionistas (raiseEquity) a cambio de dilución.');
  }
  const message = ok
    ? `Aporte propio ${fmt(own + contingency)} (incluye ${fmt(contingency)} de contingencia) en ${plannedMonths} meses; caja ${fmt(state.company.cashUsd)}${!closed && partnerEntry > 0 ? ` + ${fmt(partnerEntry)} del socio al cierre` : ''}: alcanza con margen de ${MARGIN_MONTHS} meses de estructura.${firstNeg !== null ? ` Atención: sin ingresos nuevos la caja se volvería negativa en el mes ${firstNeg} de obra.` : ''}`
    : `Falta capital para la obra: aporte propio ${fmt(own + contingency)}${bridge > 0 ? ` + puente ${fmt(bridge)}` : ''}${others > 0 ? ` + otras obras ${fmt(others)}` : ''} + margen ${fmt(margin)}${!closed && partnerEntry > 0 ? ` − entrada del socio ${fmt(partnerEntry)}` : ''} = ${fmt(required)}; caja ${fmt(state.company.cashUsd)}; faltan ${fmt(shortfall)}.`;
  return {
    projectId: p.id, basis: closed ? 'cierre' : 'estimado', budgetUsd: budget, debtUsd: debt, equityUsd: equity, partnerShare: share, partnerEquityUsd: partnerEquity,
    ownEquityUsd: own, contingencyUsd: contingency, partnerEntryUsd: closed ? 0 : partnerEntry, bridgeRepayUsd: bridge, otherCommitmentsUsd: others,
    structureMonthlyUsd: structure, operatingIncomeMonthlyUsd: income, marginUsd: margin, months, requiredUsd: required, cashUsd: state.company.cashUsd,
    shortfallUsd: shortfall, ok, firstNegativeMonth: firstNeg, minCashUsd: minCash, message, suggestions,
  };
}
