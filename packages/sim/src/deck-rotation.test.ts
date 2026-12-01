/**
 * @module deck-rotation.test
 *
 * Deck schedules for duplicate-pair gates: every matchup is covered, the
 * held-out decks stay out of the training rotation, and every worker agrees
 * on which decks a seed plays.
 */

import { describe, test, expect } from 'vitest';
import { allDeckPairs, rotationPairs, deckPairForSeed } from './deck-rotation.js';
import { formatDeckPairs, parseDeckPairs, challengerScore } from './cli/pair-worker.js';
import { workerSeedCount } from './cli/gate-sprt.js';

const APPROVED = ['a', 'b', 'c', 'd', 'e'];

describe('rotation pools', () => {
  test('all distinct unordered pairs', () => {
    expect(allDeckPairs(['a', 'b', 'c'])).toEqual([['a', 'b'], ['a', 'c'], ['b', 'c']]);
    expect(allDeckPairs(['a', 'a', 'b'])).toEqual([['a', 'b']]);
  });

  test('train excludes held-out decks entirely', () => {
    const pairs = rotationPairs('train', APPROVED, ['d']);
    expect(pairs).toHaveLength(6);
    expect(pairs.flat()).not.toContain('d');
  });

  test('held-out is every pair touching a held-out deck', () => {
    const pairs = rotationPairs('held-out', APPROVED, ['d']);
    expect(pairs).toHaveLength(4);
    for (const pair of pairs) expect(pair).toContain('d');
  });

  test('train and held-out partition the approved pairs', () => {
    const train = rotationPairs('train', APPROVED, ['d', 'e']);
    const heldOut = rotationPairs('held-out', APPROVED, ['d', 'e']);
    expect(train.length + heldOut.length).toBe(allDeckPairs(APPROVED).length);
  });

  test('an empty pool is an error, not a silent no-op', () => {
    expect(() => rotationPairs(['a'], APPROVED)).toThrow();
  });
});

describe('the seed schedule', () => {
  test('any window of consecutive seeds covers every matchup once', () => {
    const pairs = rotationPairs('train', APPROVED, ['d']);
    const seen = new Set<string>();
    for (let seed = 17; seed < 17 + pairs.length; seed++) seen.add(deckPairForSeed(pairs, 10, seed).join('/'));
    expect(seen.size).toBe(pairs.length);
  });

  test('seeds below the base still map into the pool', () => {
    const pairs = allDeckPairs(APPROVED);
    expect(pairs).toContainEqual(deckPairForSeed(pairs, 100, 3));
  });

  test('deck pairs survive the trip to a worker', () => {
    const pairs = rotationPairs('train', APPROVED, ['d']);
    expect(parseDeckPairs(formatDeckPairs(pairs))).toEqual(pairs);
  });

  test('strided workers cover the block exactly once', () => {
    for (const [maxPairs, jobs] of [[10, 3], [7, 7], [3, 8], [100, 1]] as const) {
      let total = 0;
      for (let i = 0; i < jobs; i++) total += workerSeedCount(maxPairs, jobs, i);
      expect(total).toBe(maxPairs);
    }
  });
});

describe('scoring a pair', () => {
  const game = (arrangement: 0 | 1, winnerIndex: number | null, outcome = 'completed') =>
    ({ arrangement, winnerIndex, outcome, decisions: 1, turns: 1 });

  test('the challenger scores from whichever seat it held', () => {
    expect(challengerScore(game(0, 0))).toBe(1);
    expect(challengerScore(game(0, 1))).toBe(0);
    expect(challengerScore(game(1, 1))).toBe(1);
    expect(challengerScore(game(1, 0))).toBe(0);
    expect(challengerScore(game(1, null))).toBe(0.5);
  });

  test('a game that did not complete has no score', () => {
    expect(challengerScore(game(0, null, 'decision-limit'))).toBeNull();
  });
});
