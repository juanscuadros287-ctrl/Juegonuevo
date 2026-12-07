import type { GameState } from '../core/state';
import type { SimContext } from '../core/context';
import type { Project } from './types';
import { permitApprovalProbability } from './outcomes';
import { applicablePermits, applicableStudies } from './requirements';
import { geoWellProbabilities } from '../tech/models';
import {
  areaScore, gainForSkill, isSocialPermit, permitModFromGains, permitModifiers, ppaModFromGains, ppaModifiers, ppaSuccessProbability,
  repOf, studyModFromGain, studyModifiers, teamGain,
} from '../team/team';

/**
 * M-03 · Resultados explicados. Cada sorteo expone la probabilidad con la que se sorteó (la MISMA función que usan la
 * simulación y el Monte Carlo), los factores que la componen y qué la mejoraría. Va en el `SimEvent` (`odds`) y en el
 * selector `selectProjectOdds`. Solo información visible: equipo, reputación, estudios, país (nunca el recurso real).
 */
export type OddsKind = 'permiso' | 'estudio' | 'ppa' | 'financiamiento' | 'mitigacion' | 'venta' | 'pozos' | 'licitacion';

export interface OddsFactor {
  label: string;
  /** Multiplicador sobre la probabilidad (o sobre el puntaje en licitaciones). */
  mult?: number;
  /** Valor del factor (probabilidad base, puntaje, reputación…). */
  value?: number;
  note?: string;
}

export interface Odds {
  kind: OddsKind;
  /** Id del permiso/estudio/canal/prestamista/oportunidad. */
  id: string;
  /** Probabilidad del resultado favorable con la que se sortea (null si no es un sorteo, p. ej. licitación por puntaje). */
  p: number | null;
  /** Probabilidad base del país/dato sin equipo ni reputación. */
  baseP: number | null;
  factors: OddsFactor[];
  /** Qué la mejoraría (con la probabilidad resultante cuando se puede calcular). */
  improve: string[];
  /** Resumen en una línea: «probabilidad 45 %: base 40 %, equipo ×1,0, reputación ×0,93…». */
  text: string;
}

const pct = (x: number) => `${Math.round(x * 100)} %`;
const mul = (x: number) => `×${x.toFixed(2).replace('.', ',')}`;
const SKILL_REF = 70;

function summary(label: string, p: number | null, factors: OddsFactor[]): string {
  const parts = factors.map((f) => `${f.label}${f.mult !== undefined ? ` ${mul(f.mult)}` : f.value !== undefined ? ` ${f.value <= 1 ? pct(f.value) : Math.round(f.value)}` : ''}`);
  return `${label}${p !== null ? ` (probabilidad ${pct(p)})` : ''}: ${parts.join(', ')}.`;
}

function areaLabel(state: GameState, ctx: SimContext, area: Parameters<typeof areaScore>[2], projectId?: string, countryCode?: string): OddsFactor {
  const sc = areaScore(state, ctx, area, { projectId, countryCode });
  const who = sc.contributors.length ? sc.contributors.map((c) => c.name).join(', ') : 'consultor externo';
  return { label: `Equipo de ${area} (puntaje ${Math.round(sc.score)}: ${who})`, value: sc.score };
}

/** Permiso: probabilidad de aprobación de la solicitud (incluye los pedidos de información). */
export function permitOdds(state: GameState, ctx: SimContext, p: Project, permitId: string): Odds | undefined {
  const d = ctx.data.countries[p.countryCode]?.permisos.find((x) => x.id === permitId);
  if (!d) return undefined;
  const t = ctx.data.team;
  const mod = permitModifiers(state, ctx, p, d);
  const base = permitApprovalProbability(d);
  const prob = permitApprovalProbability(d, mod);
  const social = isSocialPermit(ctx, d);
  const factors: OddsFactor[] = [{ label: `Base de ${d.autoridad}`, value: base }];
  const improve: string[] = [];
  if (t) {
    const gP = teamGain(state, ctx, 'permisos', { projectId: p.id });
    const gS = social ? teamGain(state, ctx, 'social', { projectId: p.id }) : 0;
    const rep = repOf(state, ctx, 'comunidad', p.countryCode);
    const team = permitModFromGains(t, social, gP, gS, 50);
    factors.push({ ...areaLabel(state, ctx, 'permisos', p.id), mult: team.approve, note: `rechazo ${mul(team.reject)}, información adicional ${mul(team.info)}, plazo ${mul(team.time)}` });
    if (social) {
      const f = mod.approve / team.approve;
      factors.push({ label: `Reputación con la comunidad (${Math.round(rep)})`, mult: f, value: rep });
      if (rep < 60) improve.push(`Con reputación comunitaria 60 (inversión social, obras a tiempo): ${pct(permitApprovalProbability(d, permitModFromGains(t, true, gP, gS, 60)))}.`);
    }
    const gRef = gainForSkill(ctx, SKILL_REF);
    if (gP < gRef) improve.push(`Con un abogado regulatorio propio de habilidad ${SKILL_REF} asignado: ${pct(permitApprovalProbability(d, permitModFromGains(t, social, gRef, social ? Math.max(gS, 0) : 0, rep)))} y plazos ${mul(permitModFromGains(t, social, gRef, gS, rep).time)}.`);
    if (social && gS < gRef) improve.push(`Con un especialista social de habilidad ${SKILL_REF}: ${pct(permitApprovalProbability(d, permitModFromGains(t, true, gP, gRef, rep)))}.`);
  }
  if (d.reintentable) improve.push('Si lo rechazan se puede volver a solicitar (otro costo y plazo).');
  return { kind: 'permiso', id: d.id, p: prob, baseP: base, factors, improve, text: summary(d.nombre, prob, factors) };
}

/** Estudio (no de medición): probabilidad de terminar «sin sorpresas» (sin bloqueo ni sobrecosto). */
export function studyOdds(state: GameState, ctx: SimContext, p: Project, studyId: string): Odds | undefined {
  const s = ctx.data.studies[studyId];
  if (!s) return undefined;
  const t = ctx.data.team;
  if (s.sigma_recurso !== undefined && !s.pozos_exploratorios) {
    const sm = studyModifiers(state, ctx, p);
    const sig = s.sigma_recurso * sm.sigma;
    const factors: OddsFactor[] = [{ label: `Incertidumbre del estudio ±${(s.sigma_recurso * 100).toFixed(1)} %`, value: s.sigma_recurso }, { ...areaLabel(state, ctx, 'recurso', p.id), mult: sm.sigma }];
    const improve = [`Resultado: ±${(sig * 100).toFixed(1)} % (hoy ±${(p.estimate.sigma * 100).toFixed(1)} %). La medición puede salir mejor o peor que la estimación; los bancos exigen una incertidumbre baja.`];
    if (t && teamGain(state, ctx, 'recurso', { projectId: p.id }) < gainForSkill(ctx, SKILL_REF)) improve.push(`Con un ingeniero de recurso de habilidad ${SKILL_REF}: ±${(s.sigma_recurso * studyModFromGain(t, gainForSkill(ctx, SKILL_REF)).sigma * 100).toFixed(1)} %.`);
    return { kind: 'estudio', id: s.id, p: null, baseP: null, factors, improve, text: summary(s.nombre, null, factors) };
  }
  if (s.pozos_exploratorios) return wellOdds(state, ctx, p, s.id);
  const sm = studyModifiers(state, ctx, p);
  const base = 1 - s.resultados.bloqueo - s.resultados.peor;
  const prob = 1 - s.resultados.bloqueo * sm.block - s.resultados.peor * sm.worse;
  const factors: OddsFactor[] = [
    { label: 'Base del estudio', value: base, note: `bloqueo ${pct(s.resultados.bloqueo)}, peor ${pct(s.resultados.peor)}` },
    { ...areaLabel(state, ctx, 'recurso', p.id), mult: prob / Math.max(1e-9, base), note: `bloqueo ${mul(sm.block)}, peor ${mul(sm.worse)}` },
  ];
  const improve: string[] = [];
  if (t && teamGain(state, ctx, 'recurso', { projectId: p.id }) < gainForSkill(ctx, SKILL_REF)) {
    const m = studyModFromGain(t, gainForSkill(ctx, SKILL_REF));
    improve.push(`Con un ingeniero de recurso o geólogo de habilidad ${SKILL_REF}: ${pct(1 - s.resultados.bloqueo * m.block - s.resultados.peor * m.worse)} sin sorpresas.`);
  }
  if (s.resultados.bloqueo > 0) improve.push('Un hallazgo bloqueante se puede mitigar (costo y plazo) o obliga a abandonar; elegir sitios con mejor información pública reduce el riesgo.');
  return { kind: 'estudio', id: s.id, p: prob, baseP: base, factors, improve, text: summary(s.nombre, prob, factors) };
}

/** Geotermia: probabilidad de que al menos un pozo exploratorio encuentre fluido (con la ESTIMACIÓN del recurso). */
export function wellOdds(state: GameState, ctx: SimContext, p: Project, studyId: string): Odds | undefined {
  const s = ctx.data.studies[studyId];
  const tech = ctx.data.technologies[p.techId];
  if (!s?.pozos_exploratorios || !tech?.geotermia) return undefined;
  const pr = geoWellProbabilities(tech, p.estimate.value);
  const sm = studyModifiers(state, ctx, p);
  const dry = pr.dry * sm.dry;
  const prob = 1 - Math.pow(dry, s.pozos_exploratorios);
  const factors: OddsFactor[] = [
    { label: `Pozo seco (estimación del reservorio)`, value: pr.dry },
    { ...areaLabel(state, ctx, 'recurso', p.id), mult: sm.dry },
    { label: `${s.pozos_exploratorios} pozos exploratorios`, value: s.pozos_exploratorios },
  ];
  const t = ctx.data.team;
  const improve: string[] = [];
  if (t && teamGain(state, ctx, 'recurso', { projectId: p.id }) < gainForSkill(ctx, SKILL_REF)) {
    improve.push(`Con un geólogo de habilidad ${SKILL_REF}: ${pct(1 - Math.pow(pr.dry * studyModFromGain(t, gainForSkill(ctx, SKILL_REF)).dry, s.pozos_exploratorios))}.`);
  }
  improve.push('Estudios geofísicos previos (MT) afinan la estimación antes de perforar.');
  return { kind: 'pozos', id: s.id, p: prob, baseP: 1 - Math.pow(pr.dry, s.pozos_exploratorios), factors, improve, text: summary(s.nombre, prob, factors) };
}

/** PPA: probabilidad de cerrar el contrato en un canal. */
export function ppaOdds(state: GameState, ctx: SimContext, p: Project, channelId: string): Odds | undefined {
  const c = ctx.data.countries[p.countryCode];
  const ch = c?.ppa.canales.find((x) => x.id === channelId);
  if (!ch) return undefined;
  const pm = ppaModifiers(state, ctx, p);
  const prob = ppaSuccessProbability(ch.prob_exito, pm.success);
  const factors: OddsFactor[] = [{ label: `Base del canal ${ch.nombre}`, value: ch.prob_exito }, { ...areaLabel(state, ctx, 'ofertas', p.id, p.countryCode), mult: pm.success }];
  const improve: string[] = [];
  const t = ctx.data.team;
  const gRef = gainForSkill(ctx, SKILL_REF);
  if (t && teamGain(state, ctx, 'ofertas', { projectId: p.id, countryCode: p.countryCode }) < gRef) improve.push(`Con un comercial propio de habilidad ${SKILL_REF}: ${pct(ppaSuccessProbability(ch.prob_exito, ppaModFromGains(t, gRef, 0).success))}.`);
  const better = c.ppa.canales.filter((x) => x.id !== ch.id && x.prob_exito > ch.prob_exito && (!x.tecnologias || x.tecnologias.includes(p.techId)) && p.mw >= x.mw_min && p.mw <= x.mw_max)
    .sort((a, b) => b.prob_exito - a.prob_exito)[0];
  if (better) improve.push(`Otro canal: ${better.nombre} (base ${pct(better.prob_exito)}, precio típico ${better.precio_usd_mwh.base} USD/MWh).`);
  improve.push('Si falla, se puede intentar otra vez (nuevo costo y plazo) o vender al spot.');
  return { kind: 'ppa', id: ch.id, p: prob, baseP: ch.prob_exito, factors, improve, text: summary(`PPA ${ch.nombre}`, prob, factors) };
}

/** Financiamiento: probabilidad de aprobación del comité de crédito (más los requisitos de cobertura). */
export function financingOdds(state: GameState, ctx: SimContext, p: Project, lenderId: string): Odds | undefined {
  const c = ctx.data.countries[p.countryCode];
  const l = c?.finanzas.prestamistas.find((x) => x.id === lenderId);
  if (!l) return undefined;
  const hasPpa = p.ppa?.status === 'firmado';
  const factors: OddsFactor[] = [
    { label: `Comité de crédito de ${l.nombre}`, value: l.prob_aprobacion },
    { label: `Cobertura exigida (DSCR) ${hasPpa ? l.dscr_ppa : l.dscr_merchant} ${hasPpa ? 'con PPA' : 'sin PPA (merchant)'}`, value: hasPpa ? l.dscr_ppa : l.dscr_merchant },
    { label: `Incertidumbre del recurso ±${(p.estimate.sigma * 100).toFixed(1)} % (máx. ${(l.sigma_recurso_max * 100).toFixed(1)} %)`, value: p.estimate.sigma },
  ];
  const improve: string[] = [];
  if (!hasPpa) improve.push(`Con un PPA firmado la cobertura exigida baja a ${l.dscr_ppa} y el banco presta más.`);
  if (p.estimate.sigma > l.sigma_recurso_max) improve.push('Una medición de recurso en sitio (estación de 12 meses) es requisito del banco.');
  const alt = c.finanzas.prestamistas.filter((x) => x.id !== l.id && x.prob_aprobacion > l.prob_aprobacion).sort((a, b) => b.prob_aprobacion - a.prob_aprobacion)[0];
  if (alt) improve.push(`${alt.nombre}: aprobación ${pct(alt.prob_aprobacion)}${alt.requiere_ppa ? ' (exige PPA)' : ''}.`);
  improve.push('Un financiero propio abarata asesores, acorta la due diligence y baja el spread (no cambia la aprobación).');
  return { kind: 'financiamiento', id: l.id, p: l.prob_aprobacion, baseP: l.prob_aprobacion, factors, improve, text: summary(`Financiamiento con ${l.nombre}`, l.prob_aprobacion, factors) };
}

/** Mitigación de un hallazgo. */
export function mitigationOdds(_state: GameState, ctx: SimContext, p: Project, findingId: string): Odds | undefined {
  const d = ctx.data.findings[findingId];
  if (!d) return undefined;
  const prob = d.prob_exito_mitigacion ?? 0.5;
  const f = p.findings.find((x) => x.id === findingId);
  const factors: OddsFactor[] = [{ label: `Éxito típico de la mitigación de «${d.nombre}»`, value: prob }];
  if (f?.attempts) factors.push({ label: `Intentos previos ${f.attempts}`, value: f.attempts });
  return { kind: 'mitigacion', id: d.id, p: prob, baseP: prob, factors, improve: ['Cada intento cuesta y tarda lo mismo; si falla varias veces conviene vender o abandonar.'], text: summary(`Mitigación de ${d.nombre}`, prob, factors) };
}

/** Probabilidad de encontrar comprador al poner un proyecto a la venta (la misma que usa la simulación). */
export function saleProbability(p: Pick<Project, 'operation' | 'construction'>): number {
  return p.operation ? 0.95 : p.construction ? 0.85 : 0.8;
}

export function saleOdds(_state: GameState, _ctx: SimContext, p: Project): Odds {
  const prob = saleProbability(p);
  const stage = p.operation ? 'en operación' : p.construction ? 'en obra' : 'en desarrollo';
  const factors: OddsFactor[] = [{ label: `Comprador para un proyecto ${stage}`, value: prob }];
  const improve = p.operation ? [] : ['Una planta en operación encuentra comprador casi siempre (95 %); un PPA firmado sube el precio.'];
  return { kind: 'venta', id: p.id, p: prob, baseP: prob, factors, improve, text: summary('Venta del proyecto', prob, factors) };
}

export interface ProjectOdds {
  permits: Odds[];
  studies: Odds[];
  ppa: Odds[];
  financing: Odds[];
  findings: Odds[];
  sale: Odds;
}

/** Selector: probabilidades explicadas de todo lo que el jugador puede sortear hoy en un proyecto. */
export function selectProjectOdds(state: GameState, ctx: SimContext, projectId: string): ProjectOdds | undefined {
  const p = state.projects.find((x) => x.id === projectId);
  if (!p) return undefined;
  const c = ctx.data.countries[p.countryCode];
  const out: ProjectOdds = { permits: [], studies: [], ppa: [], financing: [], findings: [], sale: saleOdds(state, ctx, p) };
  for (const d of applicablePermits(ctx, p)) { const o = permitOdds(state, ctx, p, d.id); if (o) out.permits.push(o); }
  for (const s of applicableStudies(ctx, p)) { const o = studyOdds(state, ctx, p, s.id); if (o) out.studies.push(o); }
  for (const ch of c.ppa.canales) { const o = ppaOdds(state, ctx, p, ch.id); if (o) out.ppa.push(o); }
  for (const l of c.finanzas.prestamistas) { const o = financingOdds(state, ctx, p, l.id); if (o) out.financing.push(o); }
  for (const f of p.findings) { const o = mitigationOdds(state, ctx, p, f.id); if (o) out.findings.push(o); }
  return out;
}
