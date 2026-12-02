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

