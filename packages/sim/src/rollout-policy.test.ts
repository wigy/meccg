/**
 * @module rollout-policy.test
 *
 * Rollout policies for the Monte-Carlo agent (item B2 of
 * specs/2026-12-01-ai-player-improvement-plan.md): each one must pick a
 * legal candidate from a real determinized position, uniform must stay the
 * rollout's untouched default, and ε must actually mix in uniform moves.
 * Strength is a gate's question.
 */

import { describe, test, expect } from 'vitest';
import type { GameAction, PlayerId } from '@meccg/shared';
import { createRolloutPolicy, rolloutPolicyLabel } from './search/rollout-policy.js';
import type { RolloutPolicySpec } from './search/rollout-policy.js';
import { rollout } from './search/rollout.js';
import type { RolloutStep } from './search/rollout.js';
import { determinizeNull } from './search/determinize-null.js';
import { isDeterminizableView } from './search/determinize.js';
import { createRandomStream } from './random-stream.js';
import { createHeuristicAgent } from './agents/heuristic-agent.js';
import { playGame } from './runner.js';
import { loadDeck } from './decks.js';
import type { Agent, AgentContext } from './types.js';

/** A few searchable positions from a short heuristic game. */
function positions(): AgentContext[] {
  const found: AgentContext[] = [];
  const base = createHeuristicAgent();
  const spy: Agent = {
    name: 'spy',
    chooseAction(context) {
      if (found.length < 6 && context.legalActions.length > 3 && isDeterminizableView(context.view)) found.push(context);
      return base.chooseAction(context);
    },
  };
  playGame({
    agents: [spy, createHeuristicAgent()],
    decks: [loadDeck('challenge-deck-a'), loadDeck('challenge-deck-b')],
    seed: 21,
    maxDecisions: 600,
  });
  return found;
}

function playOut(context: AgentContext, spec: RolloutPolicySpec | undefined, seed: number) {
  const view = context.view;
  const searcher: PlayerId = view.self.id;
  const playerIds: [PlayerId, PlayerId] = view.selfIndex === 0 ? [searcher, view.opponent.id] : [view.opponent.id, searcher];
  const world = determinizeNull({ view, seed, cardPool: context.cardPool });
  const steps: RolloutStep[] = [];
  const inner = createRolloutPolicy(spec, context.cardPool);
  const chosen: { action: GameAction; actions: readonly GameAction[] }[] = [];
  const policy = (actions: readonly GameAction[], random: () => number, step?: RolloutStep): GameAction => {
    if (step) steps.push(step);
    const action = inner ? inner(actions, random, step) : actions[Math.floor(random() * actions.length)];
    chosen.push({ action, actions });
    return action;
  };
  const result = rollout(world.state, {
    playerIds, searcher, unknownInstances: world.unknownInstances,
    horizonTurns: 1, maxDecisions: 120, random: createRandomStream(seed), policy,
  });
  return { result, steps, chosen };
}

describe('rollout policies', () => {
  const contexts = positions();

  test('the positions exist', () => {
    expect(contexts.length).toBeGreaterThan(0);
  });

  test('uniform is the rollout default, not a policy object', () => {
    expect(createRolloutPolicy(undefined, {})).toBeUndefined();
    expect(createRolloutPolicy({ kind: 'uniform', epsilon: 0.5 }, {})).toBeUndefined();
  });

  for (const spec of [{ kind: 'heuristic' }, { kind: 'sample' }, { kind: 'sample', epsilon: 0.25 }] as const) {
    test(`${spec.kind}${'epsilon' in spec ? ` ε=${spec.epsilon}` : ''} always picks one of the candidates`, () => {
      for (const [k, context] of contexts.entries()) {
        const { result, steps, chosen } = playOut(context, spec, 100 + k);
        expect(['horizon', 'cycle', 'game-over', 'decision-cap', 'no-actions']).toContain(result.end);
        expect(steps.length).toBe(chosen.length);
        for (const { action, actions } of chosen) expect(actions).toContain(action);
      }
    });
  }

  test('ε = 1 is uniform: it never needs the step', () => {
    const policy = createRolloutPolicy({ kind: 'heuristic', epsilon: 1 }, {})!;
    const actions = [{ type: 'pass', player: 'p' }, { type: 'x', player: 'p' }] as unknown as GameAction[];
    const random = createRandomStream(3);
    const seen = new Set<GameAction>();
    for (let i = 0; i < 50; i++) seen.add(policy(actions, random));
    expect(seen.size).toBe(2);
  });

  test('labels name the policy for agent names', () => {
    expect(rolloutPolicyLabel(undefined)).toBe('');
    expect(rolloutPolicyLabel({ kind: 'heuristic' })).toBe('h');
    expect(rolloutPolicyLabel({ kind: 'sample', epsilon: 0.25 })).toBe('s.25');
  });
});
