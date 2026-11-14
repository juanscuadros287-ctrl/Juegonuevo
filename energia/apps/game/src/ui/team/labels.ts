/** Fase 6: etiquetas, colores e íconos compartidos por la ventana Empresa, el detalle de proyecto y el globo. */
import type { OfficeLevelId } from '@voltaje/sim';
import { gameData } from '@voltaje/data';

export const OFFICE_ICON: Record<OfficeLevelId, string> = { representante: '◇', oficina: '▣', sede: '★' };
export const OFFICE_COLOR: Record<OfficeLevelId, string> = { representante: '#94a3b8', oficina: '#4ade80', sede: '#ffcb3d' };
export const officeName = (l: OfficeLevelId | null | undefined) =>
  l ? gameData.simData.team?.oficinas.niveles.find((n) => n.id === l)?.nombre ?? l : 'Sin presencia';

export const AXIS_LABEL = { gobierno: 'Gobierno', comunidad: 'Comunidades', clientes: 'Clientes' } as const;
export const AXIS_COLOR = { gobierno: '#60a5fa', comunidad: '#4ade80', clientes: '#ffcb3d' } as const;

/** Tono de una reputación 0–100 (neutral 40–60). */
export const repTone = (v: number): 'good' | 'warn' | 'bad' | undefined => (v >= 60 ? 'good' : v < 30 ? 'bad' : v < 40 ? 'warn' : undefined);
/** Tono de la moral. */
export const moraleTone = (v: number): 'good' | 'warn' | 'bad' => (v >= 60 ? 'good' : v >= 45 ? 'warn' : 'bad');
/** Tono del riesgo mensual de renuncia. */
export const quitTone = (p: number): 'good' | 'warn' | 'bad' => (p < 0.02 ? 'good' : p < 0.05 ? 'warn' : 'bad');
/** Tono de un multiplicador según si conviene que suba (`higherBetter`) o baje. */
export const multTone = (m: number, higherBetter: boolean): 'good' | 'bad' | undefined =>
  Math.abs(m - 1) < 0.002 ? undefined : (m > 1) === higherBetter ? 'good' : 'bad';
/** Multiplicador como porcentaje con signo: «−12,0 %». */
export const fmtMult = (m: number, digits = 1) => (Math.abs(m - 1) < 0.0005 ? '±0 %' : `${m > 1 ? '+' : '−'}${Math.abs((m - 1) * 100).toFixed(digits).replace('.', ',')} %`);

/** Colores fijos por rol (chips de la plantilla y del tablero de asignación). */
const ROLE_COLORS: Record<string, string> = {
  ing_electrico: '#60a5fa', ing_civil: '#94a3b8', ing_recurso: '#facc15', geologo: '#f97316', abogado: '#a78bfa', social: '#4ade80',
  financiero: '#22d3ee', gerente_proyecto: '#f472b6', comercial: '#fb923c', analista: '#38bdf8',
};
export const roleColor = (role: string) => ROLE_COLORS[role] ?? '#8ea3b8';
export const roleName = (role: string) => gameData.simData.team?.roles.find((r) => r.id === role)?.nombre ?? role;
export const LANG_LABEL: Record<string, string> = { es: 'español', en: 'inglés', pt: 'portugués', id: 'indonesio', fil: 'filipino', sw: 'suajili', is: 'islandés' };
