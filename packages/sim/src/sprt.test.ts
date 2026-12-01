/**
 * @module sprt.test
 *
 * The sequential gate's statistics. The tests that matter are the simulated
 * ones: an A/A match (no true difference) must accept H0 of a gainer test, a
 * clearly stronger challenger must accept H1, and the error rates over many
 * simulated runs must stay near α and β. The rest pin the formulas.
 */

import { describe, test, expect } from 'vitest';
import {
  eloToScore, scoreToElo, llrBounds, pentanomialCell, pentanomialLlr, sprtStatus,
  pentanomialElo, varianceRatio, SprtTracker, parseSprtBounds,
  GAINER_BOUNDS, NON_REGRESSION_BOUNDS, MIN_PAIRS_FOR_DECISION,
} from './sprt.js';
import type { Pentanomial, SprtBounds, SprtDecision } from './sprt.js';
import { createRandomStream } from './random-stream.js';

/**
 * Simulates one sequential test. Each pair has a seat effect shared by both
 * games (`seatEdge`: probability the seat-0 player wins is 0.5 + seatEdge,
 * before the agents' difference), so pairing has something to cancel.
 */
function simulate(
  trueElo: number,
  bounds: SprtBounds,
  seed: number,
  maxPairs = 20000,
  seatEdge = 0.2,
): { decision: SprtDecision; pairs: number } {
  const random = createRandomStream(seed);
  const tracker = new SprtTracker(bounds);
  const edge = eloToScore(trueElo) - 0.5;
  for (let i = 0; i < maxPairs; i++) {
    // Challenger in seat 0, then in seat 1.
    const first = random() < 0.5 + seatEdge + edge ? 1 : 0;
    const second = random() < 0.5 - seatEdge + edge ? 1 : 0;
    const status = tracker.addPair(first, second);
    if (status.decision !== 'continue') return { decision: status.decision, pairs: status.pairs };
  }
  return { decision: 'continue', pairs: maxPairs };
}

describe('conversions and bounds', () => {
  test('Elo and score convert both ways', () => {
    expect(eloToScore(0)).toBe(0.5);
    expect(scoreToElo(0.5)).toBe(0);
    for (const elo of [-200, -30, 7, 35, 400]) {
      expect(scoreToElo(eloToScore(elo))).toBeCloseTo(elo, 6);
    }
  });

  test('α = β = 0.05 gives the familiar ±2.94', () => {
    const { lower, upper } = llrBounds();
    expect(lower).toBeCloseTo(-2.944, 3);
    expect(upper).toBeCloseTo(2.944, 3);
  });

  test('pentanomial cells follow the pair score', () => {
    expect(pentanomialCell(0, 0)).toBe(0);
    expect(pentanomialCell(0, 0.5)).toBe(1);
    expect(pentanomialCell(1, 0)).toBe(2);
    expect(pentanomialCell(1, 0.5)).toBe(3);
    expect(pentanomialCell(1, 1)).toBe(4);
  });
});

describe('the LLR', () => {
  test('a sample right at the H0 score favours H0, and one at H1 favours H1', () => {
    // 100 pairs scoring exactly 0.5 on average with real spread.
    const atH0: Pentanomial = [10, 0, 80, 0, 10];
    expect(pentanomialLlr(atH0, GAINER_BOUNDS)).toBeLessThan(0);
    // Shift the same spread up by a strong edge.
    const atH1: Pentanomial = [2, 0, 70, 0, 28];
    expect(pentanomialLlr(atH1, GAINER_BOUNDS)).toBeGreaterThan(0);
  });

  // Up to the empty-cell pseudo-counts, which do not scale with the sample.
  test('it grows with the sample at a fixed mean', () => {
    const small: Pentanomial = [3, 0, 14, 0, 8];
    const large: Pentanomial = [30, 0, 140, 0, 80];
    expect(pentanomialLlr(large, GAINER_BOUNDS)).toBeCloseTo(10 * pentanomialLlr(small, GAINER_BOUNDS), 2);
  });

  test('it never decides before the minimum number of pairs', () => {
    const lopsided: Pentanomial = [0, 0, 0, 0, MIN_PAIRS_FOR_DECISION - 1];
    expect(sprtStatus(lopsided, GAINER_BOUNDS).decision).toBe('continue');
    const enough: Pentanomial = [0, 0, 0, 0, MIN_PAIRS_FOR_DECISION];
    expect(sprtStatus(enough, GAINER_BOUNDS).decision).toBe('accept-h1');
  });

  test('an all-identical sample does not divide by zero', () => {
    const identical: Pentanomial = [0, 0, 50, 0, 0];
    const llr = pentanomialLlr(identical, GAINER_BOUNDS);
    expect(Number.isFinite(llr)).toBe(true);
    expect(sprtStatus(identical, GAINER_BOUNDS).decision).toBe('accept-h0');
  });
});

describe('simulated sequential tests', () => {
  test('A/A: no true difference accepts H0 of a gainer test', () => {
    const result = simulate(0, GAINER_BOUNDS, 1);
    expect(result.decision).toBe('accept-h0');
  });

  test('a clearly stronger challenger accepts H1', () => {
    const result = simulate(60, GAINER_BOUNDS, 2);
    expect(result.decision).toBe('accept-h1');
  });

  test('a clear regression fails non-regression', () => {
    const result = simulate(-60, NON_REGRESSION_BOUNDS, 3);
    expect(result.decision).toBe('accept-h0');
  });

  test('error rates stay near α and β', () => {
    const runs = 200;
    let falsePositives = 0;
    let falseNegatives = 0;
    for (let i = 0; i < runs; i++) {
      if (simulate(GAINER_BOUNDS.elo0, GAINER_BOUNDS, 1000 + i).decision === 'accept-h1') falsePositives++;
      if (simulate(GAINER_BOUNDS.elo1, GAINER_BOUNDS, 5000 + i).decision === 'accept-h0') falseNegatives++;
    }
    // Nominal 5% each; allow sampling slack over 200 runs.
    expect(falsePositives / runs).toBeLessThan(0.1);
    expect(falseNegatives / runs).toBeLessThan(0.1);
  });
});

describe('the paired reading', () => {
  test('the Elo interval comes from the pairs', () => {
    const elo = pentanomialElo([0, 10, 20, 30, 40]);
    expect(elo.score).toBeCloseTo(0.75, 9);
    expect(elo.low).toBeLessThan(elo.elo);
    expect(elo.high).toBeGreaterThan(elo.elo);
  });

  test('a seat effect that decides every game makes pairing nearly free', () => {
    // Seat 0 always wins: every pair splits 1–0, so the pair variance is zero.
    const pairs = Array.from({ length: 50 }, () => [1, 0] as const);
    const ratio = varianceRatio(pairs)!;
    expect(ratio.pairVariance).toBe(0);
    expect(ratio.ratio).toBe(0);
  });

  test('independent games give a ratio near one', () => {
    const random = createRandomStream(7);
    const pairs = Array.from({ length: 20000 }, () => [random() < 0.5 ? 1 : 0, random() < 0.5 ? 1 : 0] as const);
    expect(varianceRatio(pairs)!.ratio).toBeCloseTo(1, 1);
  });

  test('the tracker reports what it saw', () => {
    const tracker = new SprtTracker(GAINER_BOUNDS);
    tracker.addPair(1, 0);
    tracker.addPair(1, 1);
    tracker.addPair(0.5, 0);
    expect(tracker.status().pentanomial).toEqual([0, 1, 1, 0, 1]);
    expect(tracker.trinomial()).toEqual([2, 1, 3]);
  });
});

describe('parsing --sprt', () => {
  test('shorthands and explicit bounds', () => {
    expect(parseSprtBounds('gainer')).toEqual(GAINER_BOUNDS);
    expect(parseSprtBounds('non-regression')).toEqual(NON_REGRESSION_BOUNDS);
    expect(parseSprtBounds('-5, 15', 0.01)).toEqual({ elo0: -5, elo1: 15, alpha: 0.01 });
  });

  test('rejects malformed or inverted bounds', () => {
    expect(() => parseSprtBounds('30')).toThrow();
    expect(() => parseSprtBounds('30,0')).toThrow();
    expect(() => parseSprtBounds('a,b')).toThrow();
  });
});
