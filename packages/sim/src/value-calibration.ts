/**
 * @module value-calibration
 *
 * The first check of value truncation (item C3 of
 * specs/2026-12-01-ai-player-improvement-plan.md): before a value head may
 * cut playouts short, its estimates must predict real game outcomes better
 * than a single playout does.
 *
 * Each {@link CalibrationPosition} is one position of a played game, from
 * the acting seat's side, with the game's real outcome. It carries the
 * estimates available at the position itself and a few one-turn playouts
 * from it, each scored at its leaf both by score and by the value head.
 * {@link scoreLeaf} turns a leaf into the win probability a search would
 * use at a given λ; {@link calibrate} measures a predictor against the
 * outcomes.
 */

import type { WinProbModel } from './ai/h2/core/winprob.js';
import { winProbability } from './ai/h2/core/winprob.js';
import { valueToTsd } from './search/leaf-value.js';

/** One playout from a calibration position, scored at its leaf. */
export interface CalibrationLeaf {
  /** TSD the playout reached (±WIN_TSD when the game ended in it). */
  readonly tsd: number;
  /** Game turn at the leaf. */
  readonly turn: number;
  /** Value head at the leaf, searcher-oriented; null when the game ended. */
  readonly value: number | null;
}

/** One position of a played game, from the acting seat's side. */
export interface CalibrationPosition {
  /** Real outcome for the acting seat: 1 win, 0 loss. */
  readonly won: 0 | 1;
  /** Game turn at the position. */
  readonly turn: number;
  /** TSD at the position, acting-seat oriented. */
  readonly tsd: number;
  /** Value head on the acting seat's own view. */
  readonly value: number;
  /** One-turn playouts from the position. */
  readonly leaves: readonly CalibrationLeaf[];
}

type WinProb = Pick<WinProbModel, 'tsd' | 'tsdTurn' | 'turnScale'>;

/** The win probability a search at value weight λ assigns a leaf. */
export function scoreLeaf(model: WinProb, leaf: CalibrationLeaf, lambda: number): number {
  const tsd = leaf.value === null ? leaf.tsd : lambda * valueToTsd(model, leaf.value, leaf.turn) + (1 - lambda) * leaf.tsd;
  return winProbability(model as WinProbModel, tsd, leaf.turn);
}

/** How well a predictor's win probabilities match the outcomes. */
export interface CalibrationScore {
  readonly n: number;
  /** Mean negative log-likelihood (nats); 0.693 is a coin flip. */
  readonly logLoss: number;
  /** Mean squared error; 0.25 is a coin flip. */
  readonly brier: number;
  /** Share of positions where p > ½ matches a win (p = ½ counts half). */
  readonly sign: number;
}

/** Clamp before the log, so one confident miss cannot dominate the mean. */
const P_CLAMP = 1e-3;

/** Scores win probabilities `p[i]` against outcomes `won[i]`. */
export function calibrate(p: readonly number[], won: readonly (0 | 1)[]): CalibrationScore {
  let logLoss = 0;
  let brier = 0;
  let sign = 0;
  p.forEach((raw, i) => {
    const q = Math.min(Math.max(raw, P_CLAMP), 1 - P_CLAMP);
    logLoss -= won[i] === 1 ? Math.log(q) : Math.log(1 - q);
    brier += (raw - won[i]) ** 2;
    sign += raw === 0.5 ? 0.5 : (raw > 0.5) === (won[i] === 1) ? 1 : 0;
  });
  const n = p.length;
  return { n, logLoss: n ? logLoss / n : NaN, brier: n ? brier / n : NaN, sign: n ? sign / n : NaN };
}

/** Mean of the first `k` leaves' win probabilities at λ (all leaves when k is larger). */
export function meanLeafProbability(model: WinProb, position: CalibrationPosition, lambda: number, k: number): number {
  const leaves = position.leaves.slice(0, k);
  return leaves.reduce((sum, leaf) => sum + scoreLeaf(model, leaf, lambda), 0) / leaves.length;
}
