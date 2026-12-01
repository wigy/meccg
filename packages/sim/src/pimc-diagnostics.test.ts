/**
 * @module pimc-diagnostics.test
 *
 * The arithmetic behind the PIMC diagnostics (item B4 of
 * specs/2026-12-01-ai-player-improvement-plan.md): leaf correlation, bias
 * and the two disambiguation rates, on hand-built inputs whose answers are
 * known.
 */

import { describe, test, expect } from 'vitest';
import {
  bucketOf, leafStats, addDisambiguation, disambiguation, newDisambiguationTally,
} from './pimc-diagnostics.js';
import type { InfoSnapshot } from './pimc-diagnostics.js';

describe('distance buckets', () => {
  test('cover 0–16 turns and nothing beyond', () => {
    expect(bucketOf(0)).toBe(0);
    expect(bucketOf(4)).toBe(3);
    expect(bucketOf(16)).toBe(5);
    expect(bucketOf(17)).toBe(-1);
  });
});

describe('leaf statistics', () => {
  test('all siblings agreeing is full correlation, and full bias when one side always wins', () => {
    const stats = leafStats([[1, 1, 1], [0, 0], [1, 1]]);
    expect(stats.leafCorrelation).toBe(1);
    expect(stats.pairAgreement).toBe(1);
    expect(stats.bias).toBe(1);
  });

  test('a split sample breaks correlation and has no bias', () => {
    const stats = leafStats([[1, 0], [1, 1, 0, 0]]);
    expect(stats.leafCorrelation).toBe(0);
    // Pairs: 1 disagreeing in the first sample; 2 agreeing of 6 in the second.
    expect(stats.pairAgreement).toBeCloseTo(2 / 7, 9);
    expect(stats.bias).toBe(0);
    expect(stats.actorWinRate).toBe(0.5);
  });

  test('unresolved playouts are left out, and a sample with one resolved sibling does not count', () => {
    const stats = leafStats([[1, null, 1], [null, 0], [null, null]]);
    expect(stats.samples).toBe(1);
    expect(stats.leafCorrelation).toBe(1);
    expect(stats.unresolved).toBeCloseTo(4 / 7, 9);
  });

  test('no samples gives no numbers rather than zeros', () => {
    expect(Number.isNaN(leafStats([]).leafCorrelation)).toBe(true);
  });
});

describe('disambiguation', () => {
  const snap = (turn: number, actorIndex: number, hand1: string[], revealed: string[]): InfoSnapshot => ({
    turn, actorIndex, hands: [[], hand1], revealed: new Set(revealed),
  });

  test('counts opponent moves that reveal a hidden hand card, and the per-turn fraction', () => {
    // Seat 1 holds a, b, c, d. On turn 1 it plays a (revealed), then makes a
    // move that reveals nothing; by turn 2 a and b are known.
    const snapshots = [
      snap(1, 1, ['a', 'b', 'c', 'd'], []),
      snap(1, 1, ['b', 'c', 'd'], ['a']),
      snap(1, 0, ['b', 'c', 'd'], ['a']),
      snap(2, 0, ['b', 'c', 'd'], ['a', 'b']),
    ];
    const tally = newDisambiguationTally();
    addDisambiguation(tally, snapshots);
    const result = disambiguation(tally);
    // Seat 0's view of seat 1: two seat-1 moves, the first revealing.
    expect(result.moves).toBe(2);
    expect(result.perMove).toBe(0.5);
    // Turn 1 started with a, b, c, d hidden; a and b were known at turn 2.
    expect(result.turns).toBe(1);
    expect(result.perTurn).toBe(0.5);
  });

  test('a card already revealed is not hidden again', () => {
    const snapshots = [snap(1, 1, ['a'], ['a']), snap(2, 1, ['a'], ['a'])];
    const tally = newDisambiguationTally();
    addDisambiguation(tally, snapshots);
    expect(disambiguation(tally).meanHiddenHand).toBe(0);
    expect(disambiguation(tally).turns).toBe(0);
  });
});
