/**
 * @module scaling
 *
 * The "Elo per doubling" exchange rate (item A3 of
 * `specs/2026-12-01-ai-player-improvement-plan.md`).
 *
 * Flat Monte-Carlo gets stronger with more rollouts, so any change that makes
 * a decision slower has a price: the Elo the same wall-clock would have
 * bought as extra rollouts. This module turns a set of paired matches — the
 * agent at k× its base budget against itself at 1× — into that rate, by a
 * weighted least-squares fit of Elo against log₂(k) through the origin (1×
 * against 1× is 0 Elo by construction).
 *
 * Every Elo here comes from a fixed-length pentanomial sample. A sequential
 * test is the wrong source: stopping on a boundary biases the estimate.
 */

import { PENTANOMIAL_SCORES, scoreToElo } from './sprt.js';
import type { Pentanomial } from './sprt.js';

/** One level's paired match: budget multiple and pentanomial result. */
export interface ScalingPoint {
  /** Budget relative to the base (2 = twice the rollouts). */
  readonly multiple: number;
  readonly pentanomial: Pentanomial;
}

/** A level's Elo with its standard error. */
export interface ScalingEstimate {
  readonly multiple: number;
  readonly doublings: number;
  readonly pairs: number;
  readonly score: number;
  readonly elo: number;
  /** Standard error of `elo` (delta method on the pair-score mean). */
  readonly se: number;
}

/** The fitted exchange rate. */
export interface ScalingFit {
  readonly points: readonly ScalingEstimate[];
  /** Elo gained per doubling of the budget. */
  readonly eloPerDoubling: number;
  /** Standard error of the slope. */
  readonly se: number;
  /** 95% interval of the slope. */
  readonly low: number;
  readonly high: number;
}

/**
 * Elo and its standard error from a pentanomial sample. The score's standard
 * error is √(σ²/N) over pairs; the logistic curve's slope at the observed
 * score, 400 / (ln 10 · s(1−s)), carries it to Elo.
 */
export function estimateLevel(point: ScalingPoint): ScalingEstimate {
  const counts = point.pentanomial;
  const pairs = counts.reduce((sum, c) => sum + c, 0);
  if (pairs === 0) throw new Error(`level ${point.multiple}× has no pairs`);
  const score = counts.reduce((sum, c, i) => sum + c * PENTANOMIAL_SCORES[i], 0) / pairs;
  const variance = counts.reduce((sum, c, i) => sum + c * (PENTANOMIAL_SCORES[i] - score) ** 2, 0) / pairs;
  // Keep the slope finite at a 0% or 100% score; such a level is off the
  // useful range anyway and the clamp makes its weight tiny, not infinite.
  const s = Math.min(Math.max(score, 0.01), 0.99);
  const slope = 400 / (Math.LN10 * s * (1 - s));
  // A zero-variance sample still has sampling error; floor it at one pair's worth.
  const scoreSe = Math.sqrt(Math.max(variance, 1 / 16) / pairs);
  return {
    multiple: point.multiple,
    doublings: Math.log2(point.multiple),
    pairs,
    score,
    elo: scoreToElo(score),
    se: scoreSe * slope,
  };
}

/**
 * Weighted least squares of Elo on log₂(multiple) through the origin,
 * weights 1/se². Levels at 1× carry no slope information and are skipped.
 */
export function fitEloPerDoubling(points: readonly ScalingPoint[]): ScalingFit {
  const estimates = points.map(estimateLevel);
  const informative = estimates.filter(e => e.doublings !== 0);
  if (informative.length === 0) throw new Error('need at least one level other than 1×');
  let sxx = 0;
  let sxy = 0;
  for (const e of informative) {
    const w = 1 / (e.se * e.se);
    sxx += w * e.doublings * e.doublings;
    sxy += w * e.doublings * e.elo;
  }
  const slope = sxy / sxx;
  const se = 1 / Math.sqrt(sxx);
  return {
    points: estimates,
    eloPerDoubling: slope,
    se,
    low: slope - 1.96 * se,
    high: slope + 1.96 * se,
  };
}
