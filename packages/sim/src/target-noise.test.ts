/**
 * @module target-noise.test
 *
 * Test-retest comparison of two root searches (see `target-noise`).
 */

import { describe, test, expect } from 'vitest';
import type { GameAction } from '@meccg/shared';
import type { RootSearchStats } from './types.js';
import { compareRetest, emptyTotals, addRetest, mergeTotals } from './target-noise.js';

const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => ({ type: 'pass', player: id }) as unknown as GameAction);

function stats(actions: GameAction[], means: number[], counts = means.map(() => 4)): RootSearchStats {
  return { unit: 'tsd', actions, means, counts };
}

describe('compareRetest', () => {
  test('identical searches agree on everything', () => {
    const s = stats([a, b, c], [3, 1, 2]);
    expect(compareRetest(s, s)).toEqual({ flat: false, bestAgrees: true, pairs: 3, pairsAgree: 3, pairsTiedInRetest: 0 });
  });

  test('a flat first search has no best to check and no pairs', () => {
    const r = compareRetest(stats([a, b], [1, 1]), stats([a, b], [2, 0]));
    expect(r.flat).toBe(true);
    expect(r.bestAgrees).toBeNull();
    expect(r.pairs).toBe(0);
  });

  test('a reversed retest disagrees on the best and every pair', () => {
    const r = compareRetest(stats([a, b, c], [3, 2, 1]), stats([a, b, c], [1, 2, 3]));
    expect(r.bestAgrees).toBe(false);
    expect(r.pairs).toBe(3);
    expect(r.pairsAgree).toBe(0);
  });

  test('pairs the retest ties are counted apart, and a tie for best still agrees', () => {
    const r = compareRetest(stats([a, b, c], [3, 2, 1]), stats([a, b, c], [2, 2, 1]));
    expect(r.bestAgrees).toBe(true);
    expect(r.pairsTiedInRetest).toBe(1);
    expect(r.pairs).toBe(2);
    expect(r.pairsAgree).toBe(2);
  });

  test('only candidates both searches scored are compared', () => {
    const r = compareRetest(
      stats([a, b, c], [3, 2, Number.NEGATIVE_INFINITY], [4, 4, 0]),
      stats([a, b, d], [1, 2, 9]),
    );
    expect(r.pairs).toBe(1);
    expect(r.pairsAgree).toBe(0);
    expect(r.bestAgrees).toBe(false);
  });
});

describe('retest totals', () => {
  test('add and merge sum field by field', () => {
    const one = emptyTotals();
    addRetest(one, { flat: false, bestAgrees: true, pairs: 3, pairsAgree: 2, pairsTiedInRetest: 1 }, 10);
    addRetest(one, { flat: true, bestAgrees: null, pairs: 0, pairsAgree: 0, pairsTiedInRetest: 0 }, 5);
    const all = emptyTotals();
    mergeTotals(all, one);
    mergeTotals(all, one);
    expect(all).toEqual({ positions: 4, flat: 2, bestChecked: 2, bestAgree: 2, pairs: 6, pairsAgree: 4, pairsTiedInRetest: 2, ms: 30 });
  });
});
