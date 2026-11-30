/** Lo que el motor necesita de los datos del juego (lo llena @voltaje/data a partir de los YAML). */
export interface SimConfig {
  dataVersion: number;
  startDate: string; // ISO
  startCountry: string; // código ADM0_A3
  company: { cashUsd: number; monthlyFixedCostUsd: number };
  /** Dificultades al crear partida (solo cambian la caja inicial del jugador). Opcional: sin ellas vale `company.cashUsd`. */
  difficulties?: DifficultyDef[];
  /** Id de la dificultad por defecto (`game.yaml → dificultad_defecto`). */
  defaultDifficultyId?: string;
}

export interface DifficultyDef { id: string; name: string; cashUsd: number; description: string }

/**
 * Dificultad efectiva: la pedida si existe; si no, la por defecto; si no hay dificultades en los datos, `undefined`
 * (se usa `company.cashUsd`).
 */
export function resolveDifficulty(config: SimConfig, difficultyId?: string): DifficultyDef | undefined {
  const list = config.difficulties ?? [];
  return list.find((d) => d.id === difficultyId) ?? list.find((d) => d.id === config.defaultDifficultyId);
}
