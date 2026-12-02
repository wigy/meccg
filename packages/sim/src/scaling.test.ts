/**
 * @module scaling.test
 *
 * The Elo-per-doubling fit: exact on noiseless data, weighted toward the
 * precise levels, and honest about its own uncertainty.
 */

import { describe, test, expect } from 'vitest';
import { estimateLevel, fitEloPerDoubling } from './scaling.js';
import type { Pentanomial } from './sprt.js';
import { eloToScore } from './sprt.js';

/**
 * A large pentanomial sample with mean score at the given Elo: pairs split
 * between ½ and either 0 or 1, so the variance is realistic.
 */
function sampleAt(elo: number, pairs = 100000): Pentanomial {
  const score = eloToScore(elo);
  const half = Math.round(pairs * 0.6);
  // Mean = (0.5·half + ones) / pairs; solve for the pairs scoring 1.
  const ones = Math.round(score * pairs - 0.5 * half);
  return [pairs - half - ones, 0, half, 0, ones];
}

describe('a level estimate', () => {
  test('recovers the Elo of a large sample', () => {
    const level = estimateLevel({ multiple: 2, pentanomial: sampleAt(50) });
    expect(level.elo).toBeCloseTo(50, 0);
    expect(level.doublings).toBe(1);
    expect(level.se).toBeLessThan(2);
  });

  test('its standard error shrinks as 1/√pairs', () => {
    const small = estimateLevel({ multiple: 2, pentanomial: [10, 0, 60, 0, 30] });
    const large = estimateLevel({ multiple: 2, pentanomial: [100, 0, 600, 0, 300] });
    expect(small.se / large.se).toBeCloseTo(Math.sqrt(10), 6);
  });

  test('a one-sided sample still has a finite, non-zero error', () => {
    const level = estimateLevel({ multiple: 4, pentanomial: [0, 0, 0, 0, 30] });
    expect(Number.isFinite(level.se)).toBe(true);
    expect(level.se).toBeGreaterThan(0);
  });
});

describe('the fit', () => {
  test('a linear relation is recovered exactly', () => {
    const fit = fitEloPerDoubling([
      { multiple: 2, pentanomial: sampleAt(40) },
      { multiple: 4, pentanomial: sampleAt(80) },
      { multiple: 8, pentanomial: sampleAt(120) },
    ]);
    expect(fit.eloPerDoubling).toBeCloseTo(40, 0);
    expect(fit.low).toBeLessThan(fit.eloPerDoubling);
    expect(fit.high).toBeGreaterThan(fit.eloPerDoubling);
  });

  test('the precise level dominates the noisy one', () => {
    const fit = fitEloPerDoubling([
      { multiple: 2, pentanomial: sampleAt(40) },
      // One doubling, a wildly different reading, but from only 30 pairs.
      { multiple: 2, pentanomial: [0, 0, 5, 0, 25] },
    ]);
    expect(fit.eloPerDoubling).toBeLessThan(45);
  });

  test('a 1× level carries no slope information', () => {
    expect(() => fitEloPerDoubling([{ multiple: 1, pentanomial: [10, 0, 10, 0, 10] }])).toThrow();
  });
});
