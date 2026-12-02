/**
 * @module exit-data
 *
 * Expert-iteration training targets (item C1 of
 * specs/2026-12-01-ai-player-improvement-plan.md), shared by the
 * `export-exit` CLI and its tests: turns a search's root statistics into
 * soft Q targets addressed by candidate index in the view.
 */

import type { GameAction } from '@meccg/shared';
import type { AgentContext, AgentDecision } from './types.js';
import { heuristicStrategy } from './ai/heuristic.js';
import { TIE_TOLERANCE } from './ai/strategy.js';
import { createRandomStream } from './random-stream.js';

/** One searched candidate: index into `view.legalActions`, mean value, playouts. */
export type QTarget = readonly [number, number, number];

/**
 * Root targets of a searched decision, as `[candidate index, mean, count]`
 * over the candidates that have a finite mean. Indices address
 * `view.legalActions`, which is what the candidate features line up with.
 */
export function rootTargets(context: AgentContext, decision: AgentDecision): QTarget[] {
  const search = decision.search;
  if (!search) return [];
  const indexOf = new Map<GameAction, number>(context.view.legalActions.map((e, i) => [e.action, i]));
  const targets: QTarget[] = [];
  search.actions.forEach((action, i) => {
    const index = indexOf.get(action);
    const mean = search.means[i];
    if (index !== undefined && Number.isFinite(mean) && search.counts[i] > 0) {
      targets.push([index, mean, search.counts[i]]);
    }
  });
  return targets;
}


/** Layout version of {@link heuristicPrior}'s columns. */
export const PRIOR_VERSION = 1;

/** Seed of the private stream the prior's weighing draws from. */
const PRIOR_STREAM_SEED = 0x9e3779b9;

/** Columns per candidate written by {@link heuristicPrior}. */
export const PRIOR_WIDTH = 3;

/**
 * Heuristics 1's opinion of every candidate in `view.legalActions`, as
 * `PRIOR_WIDTH` input columns: its weight over the decision's largest
 * weight, 1 if the weight ties the largest (the set Heuristics 1 picks
 * from), and its rank scaled to [0, 1] (1 = first). A candidate Heuristics 1
 * did not weigh gets zeros.
 *
 * This is an input feature, not a target: the apprentice still learns
 * playout values, and only reads the heuristic's ranking as evidence, so it
 * has to learn a correction rather than a ranking from scratch. Weighing is
 * stateless, so computing it changes nothing in the game.
 */
export function heuristicPrior(context: AgentContext): number[][] {
  const weighted = heuristicStrategy.weighActions({
    view: context.view,
    cardPool: context.cardPool,
    legalActions: context.legalActions,
    // One evaluator rolls a die (end-of-turn); a fixed private stream keeps
    // the prior reproducible and leaves the game's streams untouched.
    random: createRandomStream(PRIOR_STREAM_SEED),
  });
  const prior = context.view.legalActions.map(() => [0, 0, 0]);
  if (weighted.length === 0) return prior;
  const indexOf = new Map<GameAction, number>(context.view.legalActions.map((e, i) => [e.action, i]));
  let best = -Infinity;
  for (const w of weighted) if (w.weight > best) best = w.weight;
  const threshold = best - Math.abs(best) * TIE_TOLERANCE;
  const order = [...weighted].sort((a, b) => b.weight - a.weight);
  const last = Math.max(1, order.length - 1);
  order.forEach((w, rank) => {
    const index = indexOf.get(w.action);
    if (index === undefined) return;
    prior[index] = [
      best > 0 ? Math.max(-1, Math.min(1, w.weight / best)) : 0,
      w.weight >= threshold ? 1 : 0,
      order.length === 1 ? 1 : 1 - rank / last,
    ];
  });
  return prior;
}
