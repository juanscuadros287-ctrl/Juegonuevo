import { describe, expect, it } from 'vitest';
import { gameData } from '@voltaje/data';
import { createNewGame, deserialize, serialize, step } from '../src';
import { ctx } from './helpers';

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
