/**
 * @module search/rollout-policy
 *
 * Rollout policies for the flat Monte-Carlo agent (item B2 of
 * specs/2026-12-01-ai-player-improvement-plan.md).
 *
 * The default playout policy is uniform random, and uniform playouts mostly
 * end on the cycle guard rather than at their horizon. In simplified Magic: The
 * Gathering a *weak, stochastic* heuristic beat a strong deterministic one as
 * the rollout policy by about ten points in every experiment, and uniform
 * rollouts were "very weak" (Cowling, Ward & Powley 2012). So the candidates
 * here are Heuristics 1 played straight (`heuristic`), Heuristics 1 sampled
 * from its own weights (`sample`), and either of them mixed with uniform
 * moves at rate ε.
 *
 * A heuristic step projects the actor's view of the (determinized) world,
 * which costs far more than a uniform pick. A heuristic rollout therefore
 * has to win at **equal wall-clock**, against more uniform rollouts in the
 * same time, not at equal rollout count.
 *
 * Policies are described by a plain {@link RolloutPolicySpec} so a worker
 * thread can rebuild the same policy from a message.
 */

import type { CardDefinition, GameAction } from '@meccg/shared';
import { projectPlayerView } from '@meccg/game-server';
import { heuristicStrategy } from '../ai/heuristic.js';
import { sampleWeighted, pickBest } from '../ai/strategy.js';
import type { RolloutPolicy, RolloutStep } from './rollout.js';

/** Which playout policy, and how much uniform noise to mix in. */
export interface RolloutPolicySpec {
  /** `uniform` (default), Heuristics 1 argmax, or sampled from H1's weights. */
  readonly kind: 'uniform' | 'heuristic' | 'sample';
  /** Probability of a uniform move instead of the policy's (default 0). */
  readonly epsilon?: number;
}

/** Uniform choice from the candidate list. */
function uniform(actions: readonly GameAction[], random: () => number): GameAction {
  return actions[Math.floor(random() * actions.length)];
}

/**
 * Builds a rollout policy from its spec, or undefined for plain uniform (the
 * rollout's own default, so the default path is untouched).
 */
export function createRolloutPolicy(
  spec: RolloutPolicySpec | undefined,
  cardPool: Readonly<Record<string, CardDefinition>>,
): RolloutPolicy | undefined {
  if (spec === undefined || spec.kind === 'uniform') return undefined;
  const epsilon = Math.min(Math.max(spec.epsilon ?? 0, 0), 1);
  const sample = spec.kind === 'sample';

  return (actions: readonly GameAction[], random: () => number, step?: RolloutStep): GameAction => {
    if (actions.length === 1) return actions[0];
    if (step === undefined || (epsilon > 0 && random() < epsilon)) return uniform(actions, random);
    const view = projectPlayerView(step.state, step.actor, step.legal);
    const weighted = heuristicStrategy.weighActions({ view, cardPool, legalActions: actions, random });
    if (weighted.length === 0) return uniform(actions, random);
    return sample ? sampleWeighted(weighted, random) : pickBest(weighted, random);
  };
}

/** Short label for agent names: '' for uniform, else e.g. `h`, `s`, `s.25`. */
export function rolloutPolicyLabel(spec: RolloutPolicySpec | undefined): string {
  if (spec === undefined || spec.kind === 'uniform') return '';
  const base = spec.kind === 'heuristic' ? 'h' : 's';
  return spec.epsilon ? `${base}${String(spec.epsilon).replace(/^0/, '')}` : base;
}
