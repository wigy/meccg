/**
 * @module target-noise
 *
 * Test-retest reliability of a search's root statistics: the same position
 * searched twice with independent random streams. The apprentice of the
 * expert-iteration plan (item C1) learns those statistics, so how often two
 * searches of one position agree bounds how well any net can fit them. A
 * net cannot order a pair of candidates more consistently than the expert
 * orders it against itself.
 */

import type { GameAction } from '@meccg/shared';
import type { RootSearchStats } from './types.js';

/** One retest: two searches of the same position. */
export interface RetestComparison {
  /** Every candidate of the first search has the same mean. */
  readonly flat: boolean;
  /**
   * Whether the second search rates the first search's best candidate as
   * (tied for) its own best; `null` when the first search is flat.
   */
  readonly bestAgrees: boolean | null;
  /** Candidate pairs both searches tell apart. */
  readonly pairs: number;
  /** Of those, pairs both searches order the same way. */
  readonly pairsAgree: number;
  /** Candidate pairs the first search tells apart but the second ties. */
  readonly pairsTiedInRetest: number;
}

/** Finite means by action, for the candidates both searches scored. */
function meansByAction(stats: RootSearchStats): Map<GameAction, number> {
  const means = new Map<GameAction, number>();
  stats.actions.forEach((action, i) => {
    if (Number.isFinite(stats.means[i]) && stats.counts[i] > 0) means.set(action, stats.means[i]);
  });
  return means;
}

/**
 * Compares two searches of the same position over the candidates both
 * scored (a prior's tie-break may shortlist slightly different sets).
 */
export function compareRetest(first: RootSearchStats, second: RootSearchStats): RetestComparison {
  const a = meansByAction(first);
  const b = meansByAction(second);
  const common = [...a.keys()].filter(action => b.has(action));
  const va = common.map(action => a.get(action)!);
  const vb = common.map(action => b.get(action)!);

  const flat = va.length < 2 || va.every(v => v === va[0]);
  let bestAgrees: boolean | null = null;
  if (!flat) {
    const bestA = va.indexOf(Math.max(...va));
    bestAgrees = vb[bestA] === Math.max(...vb);
  }

  let pairs = 0;
  let pairsAgree = 0;
  let pairsTiedInRetest = 0;
  for (let i = 0; i < common.length; i++) {
    for (let j = i + 1; j < common.length; j++) {
      if (va[i] === va[j]) continue;
      if (vb[i] === vb[j]) {
        pairsTiedInRetest++;
        continue;
      }
      pairs++;
      if ((va[i] > va[j]) === (vb[i] > vb[j])) pairsAgree++;
    }
  }
  return { flat, bestAgrees, pairs, pairsAgree, pairsTiedInRetest };
}

/** Running totals of {@link RetestComparison}s for one search spec. */
export interface RetestTotals {
  positions: number;
  flat: number;
  bestChecked: number;
  bestAgree: number;
  pairs: number;
  pairsAgree: number;
  pairsTiedInRetest: number;
  /** Wall-clock of all searches, both runs, in ms. */
  ms: number;
}

/** An empty {@link RetestTotals}. */
export function emptyTotals(): RetestTotals {
  return { positions: 0, flat: 0, bestChecked: 0, bestAgree: 0, pairs: 0, pairsAgree: 0, pairsTiedInRetest: 0, ms: 0 };
}

/** Adds one comparison (and its two searches' wall-clock) to the totals. */
export function addRetest(totals: RetestTotals, comparison: RetestComparison, ms: number): void {
  totals.positions++;
  if (comparison.flat) totals.flat++;
  if (comparison.bestAgrees !== null) {
    totals.bestChecked++;
    if (comparison.bestAgrees) totals.bestAgree++;
  }
  totals.pairs += comparison.pairs;
  totals.pairsAgree += comparison.pairsAgree;
  totals.pairsTiedInRetest += comparison.pairsTiedInRetest;
  totals.ms += ms;
}

/** Sums totals field by field (merging parallel shards). */
export function mergeTotals(into: RetestTotals, from: RetestTotals): void {
  for (const key of Object.keys(into) as (keyof RetestTotals)[]) into[key] += from[key];
}
