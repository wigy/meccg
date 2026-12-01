/**
 * @module sprt
 *
 * Sequential gate statistics: a generalized sequential probability ratio test
 * (GSPRT) over **duplicate pairs**, the way Fishtest tests chess engines.
 *
 * A pair is one seed and one deck pair played twice, with the two agents
 * swapped across seats and decks. Seat, deck and shuffle luck are common to
 * both games and largely cancel inside the pair, so the pair — not the game —
 * is the independent observation. Its outcome is pentanomial: the challenger
 * scores 0, ¼, ½, ¾ or 1 over the two games.
 *
 * The test compares two hypotheses about the challenger's Elo advantage,
 * H0: `elo0` and H1: `elo1`, using the normal approximation to the
 * log-likelihood ratio on the pair-score mean and variance. It stops as soon
 * as the LLR leaves `[ln(β/(1−α)), ln((1−β)/α)]` — ±2.94 at α = β = 0.05 — so
 * a clear result costs a fraction of a fixed-length match, while the error
 * rates stay at α and β.
 *
 * Standard bounds (see `specs/2026-12-01-ai-player-improvement-plan.md`):
 * gainer `[0, 30]` ("is it better?") and non-regression `[−20, 0]` ("is it
 * no worse?"). The gate passes only when the test accepts H1.
 *
 * Draws are rare in MECCG, so per-game outcomes are near-maximal-variance
 * Bernoulli trials; {@link varianceRatio} measures how much of that variance
 * the pairing removes, by comparing the pentanomial (pair) model with the
 * trinomial (independent games) model on the same games.
 */

/** Pair scores indexed by pentanomial cell: 0, ¼, ½, ¾, 1. */
export const PENTANOMIAL_SCORES: readonly number[] = [0, 0.25, 0.5, 0.75, 1];

/** Counts of pairs per pentanomial cell (index i ⇔ pair score i/4). */
export type Pentanomial = [number, number, number, number, number];

/** Counts of games by challenger result: losses, draws, wins. */
export type Trinomial = [number, number, number];

/** A test's hypotheses and error rates. */
export interface SprtBounds {
  /** H0 Elo difference (challenger − champion). */
  readonly elo0: number;
  /** H1 Elo difference (challenger − champion); must exceed `elo0`. */
  readonly elo1: number;
  /** False-positive rate: accepting H1 when H0 holds (default 0.05). */
  readonly alpha?: number;
  /** False-negative rate: accepting H0 when H1 holds (default 0.05). */
  readonly beta?: number;
}

/** Gainer bounds: the challenger must be better. */
export const GAINER_BOUNDS: SprtBounds = { elo0: 0, elo1: 30 };

/** Non-regression bounds: the challenger must be no worse. */
export const NON_REGRESSION_BOUNDS: SprtBounds = { elo0: -20, elo1: 0 };

/**
 * Fewest complete pairs before the test may stop. The normal approximation
 * needs a sample: with a handful of identical pairs the variance estimate is
 * near zero and the LLR runs off to a bound on no evidence at all.
 */
export const MIN_PAIRS_FOR_DECISION = 20;

/** Expected score of a player with the given Elo advantage (logistic model). */
export function eloToScore(elo: number): number {
  return 1 / (1 + Math.pow(10, -elo / 400));
}

/** Elo advantage implied by an expected score (clamped away from 0 and 1). */
export function scoreToElo(score: number): number {
  const clamped = Math.min(Math.max(score, 0.001), 0.999);
  const elo = -400 * Math.log10(1 / clamped - 1);
  return elo === 0 ? 0 : elo;
}

/** The LLR stopping bounds `[lower, upper]` for the given error rates. */
export function llrBounds(alpha = 0.05, beta = 0.05): { lower: number; upper: number } {
  return {
    lower: Math.log(beta / (1 - alpha)),
    upper: Math.log((1 - beta) / alpha),
  };
}

/**
 * Pentanomial cell of a pair from the challenger's two game scores (each 0,
 * ½ or 1).
 */
export function pentanomialCell(first: number, second: number): number {
  const cell = Math.round((first + second) * 2);
  if (cell < 0 || cell > 4) throw new Error(`game scores must be in [0, 1], got ${first} and ${second}`);
  return cell;
}

/** Mean and per-observation variance of a categorical score distribution. */
function moments(counts: readonly number[], scores: readonly number[]): { n: number; mean: number; variance: number } {
  const n = counts.reduce((sum, c) => sum + c, 0);
  if (n === 0) return { n: 0, mean: 0.5, variance: 0 };
  const mean = counts.reduce((sum, c, i) => sum + c * scores[i], 0) / n;
  const variance = counts.reduce((sum, c, i) => sum + c * (scores[i] - mean) ** 2, 0) / n;
  return { n, mean, variance };
}

/**
 * Replaces empty cells with a small pseudo-count, as Fishtest does, so a
 * sample that happens to fall in one or two cells does not report zero
 * variance (and an infinite LLR).
 */
function regularize(counts: readonly number[]): number[] {
  return counts.map(c => (c === 0 ? 1e-3 : c));
}

/**
 * Generalized SPRT log-likelihood ratio of H1 against H0 for a pentanomial
 * sample. Under the normal approximation with the sample's own variance σ²
 * per pair and mean μ over N pairs:
 *
 *   LLR = N · (s1 − s0) · (2μ − s0 − s1) / (2σ²)
 *
 * where s0 and s1 are the expected scores at `elo0` and `elo1`.
 */
export function pentanomialLlr(counts: Pentanomial, bounds: SprtBounds): number {
  const total = counts.reduce((sum, c) => sum + c, 0);
  if (total === 0) return 0;
  const { mean, variance } = moments(regularize(counts), PENTANOMIAL_SCORES);
  if (variance <= 0) return 0;
  const s0 = eloToScore(bounds.elo0);
  const s1 = eloToScore(bounds.elo1);
  return (total * (s1 - s0) * (2 * mean - s0 - s1)) / (2 * variance);
}

/** Where a sequential test stands. */
export type SprtDecision = 'continue' | 'accept-h0' | 'accept-h1';

/** A snapshot of a sequential test. */
export interface SprtStatus {
  readonly decision: SprtDecision;
  /** Current log-likelihood ratio, H1 over H0. */
  readonly llr: number;
  /** Stopping bounds for the LLR. */
  readonly lower: number;
  readonly upper: number;
  /** Complete pairs seen. */
  readonly pairs: number;
  /** Pairs per pentanomial cell. */
  readonly pentanomial: Pentanomial;
}

/**
 * Evaluates the test on a pentanomial sample. It never stops before
 * `minPairs` complete pairs (default {@link MIN_PAIRS_FOR_DECISION}).
 */
export function sprtStatus(
  counts: Pentanomial,
  bounds: SprtBounds,
  minPairs: number = MIN_PAIRS_FOR_DECISION,
): SprtStatus {
  if (!(bounds.elo1 > bounds.elo0)) {
    throw new Error(`SPRT needs elo1 > elo0, got [${bounds.elo0}, ${bounds.elo1}]`);
  }
  const { lower, upper } = llrBounds(bounds.alpha, bounds.beta);
  const pairs = counts.reduce((sum, c) => sum + c, 0);
  const llr = pentanomialLlr(counts, bounds);
  let decision: SprtDecision = 'continue';
  if (pairs >= minPairs) {
    if (llr >= upper) decision = 'accept-h1';
    else if (llr <= lower) decision = 'accept-h0';
  }
  return { decision, llr, lower, upper, pairs, pentanomial: [...counts] as Pentanomial };
}

/** An Elo estimate with a 95% interval. */
export interface PairedElo {
  /** Mean challenger score per game, in [0, 1]. */
  readonly score: number;
  readonly elo: number;
  readonly low: number;
  readonly high: number;
}

/**
 * Elo difference from the pentanomial sample, with a 95% interval from the
 * per-pair variance — the reading the pairing pays for.
 */
export function pentanomialElo(counts: Pentanomial): PairedElo {
  const { n, mean, variance } = moments(counts, PENTANOMIAL_SCORES);
  if (n === 0) return { score: 0.5, elo: 0, low: -Infinity, high: Infinity };
  const margin = 1.96 * Math.sqrt(variance / n);
  return {
    score: mean,
    elo: scoreToElo(mean),
    low: scoreToElo(mean - margin),
    high: scoreToElo(mean + margin),
  };
}

/**
 * Collapses pairs into the games they contain: the trinomial view, which
 * treats every game as independent.
 */
export function trinomialFromPairs(pairs: readonly (readonly [number, number])[]): Trinomial {
  const counts: Trinomial = [0, 0, 0];
  for (const pair of pairs) {
    for (const score of pair) counts[Math.round(score * 2)]++;
  }
  return counts;
}

/** How much of the per-game variance the pairing removes. */
export interface VarianceRatio {
  /** Variance of one pair's mean score (pentanomial model). */
  readonly pairVariance: number;
  /** Variance the same pair would have if its games were independent: σ²_game / 2. */
  readonly independentVariance: number;
  /**
   * `pairVariance / independentVariance`. Below 1, pairing helps: a fixed
   * precision needs this fraction of the games independent play would need.
   */
  readonly ratio: number;
}

/**
 * Pentanomial against trinomial variance on the same games. Fishtest reports
 * this to show what the pairing is worth; it decays as the two agents' play
 * diverges within a pair, so it has to be measured, not assumed.
 */
export function varianceRatio(pairs: readonly (readonly [number, number])[]): VarianceRatio | null {
  if (pairs.length === 0) return null;
  const penta: Pentanomial = [0, 0, 0, 0, 0];
  for (const [a, b] of pairs) penta[pentanomialCell(a, b)]++;
  const pairVariance = moments(penta, PENTANOMIAL_SCORES).variance;
  const gameVariance = moments(trinomialFromPairs(pairs), [0, 0.5, 1]).variance;
  const independentVariance = gameVariance / 2;
  if (independentVariance === 0) return null;
  return { pairVariance, independentVariance, ratio: pairVariance / independentVariance };
}

/**
 * Accumulates duplicate pairs as they complete and reports the test after
 * each. Pairs arrive in completion order, not seed order — with parallel
 * workers that is the only order there is, and the test is valid in any
 * order that does not depend on the outcomes.
 */
export class SprtTracker {
  private readonly counts: Pentanomial = [0, 0, 0, 0, 0];
  private readonly pairScores: [number, number][] = [];

  constructor(
    readonly bounds: SprtBounds,
    readonly minPairs: number = MIN_PAIRS_FOR_DECISION,
  ) {
    // Validate eagerly so a bad --sprt flag fails before any game is played.
    sprtStatus(this.counts, bounds, minPairs);
  }

  /** Records one complete pair from the challenger's two game scores. */
  addPair(first: number, second: number): SprtStatus {
    this.counts[pentanomialCell(first, second)]++;
    this.pairScores.push([first, second]);
    return this.status();
  }

  /** The test on the pairs seen so far. */
  status(): SprtStatus {
    return sprtStatus(this.counts, this.bounds, this.minPairs);
  }

  /** Elo estimate from the pairs seen so far. */
  elo(): PairedElo {
    return pentanomialElo(this.counts);
  }

  /** Pentanomial vs trinomial variance on the pairs seen so far. */
  varianceRatio(): VarianceRatio | null {
    return varianceRatio(this.pairScores);
  }

  /** Games by challenger result: losses, draws, wins. */
  trinomial(): Trinomial {
    return trinomialFromPairs(this.pairScores);
  }
}

/** Parses an `elo0,elo1` flag, or the shorthands `gainer` and `non-regression`. */
export function parseSprtBounds(text: string, alpha?: number, beta?: number): SprtBounds {
  const trimmed = text.trim().toLowerCase();
  let base: SprtBounds;
  if (trimmed === 'gainer') base = GAINER_BOUNDS;
  else if (trimmed === 'non-regression' || trimmed === 'nonreg') base = NON_REGRESSION_BOUNDS;
  else {
    const parts = trimmed.split(',').map(p => Number(p.trim()));
    if (parts.length !== 2 || parts.some(p => !Number.isFinite(p))) {
      throw new Error(`--sprt expects "elo0,elo1", "gainer" or "non-regression", got "${text}"`);
    }
    base = { elo0: parts[0], elo1: parts[1] };
  }
  const bounds: SprtBounds = {
    ...base,
    ...(alpha !== undefined ? { alpha } : {}),
    ...(beta !== undefined ? { beta } : {}),
  };
  if (!(bounds.elo1 > bounds.elo0)) {
    throw new Error(`--sprt needs elo1 > elo0, got [${bounds.elo0}, ${bounds.elo1}]`);
  }
  return bounds;
}
