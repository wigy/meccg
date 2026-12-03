/**
 * @module mc-rank.test
 *
 * The MC agent's root ranker (item C2 of
 * specs/2026-12-01-ai-player-improvement-plan.md): a `rank=` agent chooses
 * and orders the searched shortlist, while the fallback still decides the
 * views the search cannot handle.
 */

import { describe, test, expect } from 'vitest';
import * as path from 'path';
import type { GameAction } from '@meccg/shared';
import { createMcAgent } from './agents/mc-agent.js';
import { createHeuristicAgent } from './agents/heuristic-agent.js';
import { createApprenticeAgent } from './agents/apprentice-agent.js';
import { resolveAgent } from './cli/common.js';
import { playGame } from './runner.js';
import { loadDeck } from './decks.js';
import type { Agent, AgentContext, AgentDecision } from './types.js';

const FIXTURE = path.join(__dirname, '..', 'test-fixtures', 'apprentice-prior-mini-weights.json');
const DECKS: [ReturnType<typeof loadDeck>, ReturnType<typeof loadDeck>] =
  [loadDeck('challenge-deck-a'), loadDeck('challenge-deck-b')];

describe('mc rank=', () => {
  test('the spec takes an agent spec with slashes as its last key', () => {
    const agent = resolveAgent(`mc:rollouts=2/candidates=3/turns=1/rank=apprentice:${FIXTURE}@6`);
    expect(agent.name).toContain('mc:');
    expect(() => resolveAgent('mc:rollouts=2/rank=')).toThrow(/rank expects/);
  });

  test('the searched shortlist is the ranker\'s top candidates, in its order', () => {
    const rankerSpy = createApprenticeAgent(FIXTURE, { maxCandidates: 6 });
    const mc = createMcAgent({
      rollouts: 1,
      maxCandidates: 3,
      horizonTurns: 1,
      ranker: createApprenticeAgent(FIXTURE, { maxCandidates: 6 }),
    });
    let checked = 0;
    const probe: Agent = {
      name: 'probe',
      chooseAction(context: AgentContext): AgentDecision {
        const decision = mc.chooseAction(context);
        if (decision.search && checked < 6) {
          const ranked = [...(rankerSpy.chooseAction(context).considered ?? [])]
            .sort((a, b) => b.weight - a.weight)
            .map(c => c.action);
          const weight = new Map<GameAction, number>(
            (rankerSpy.chooseAction(context).considered ?? []).map(c => [c.action, c.weight]));
          // Every searched candidate is one the ranker weighed, and the
          // shortlist is in non-increasing ranker weight.
          for (const action of decision.search.actions) expect(ranked).toContain(action);
          const weights = decision.search.actions.map(a => weight.get(a)!);
          for (let i = 1; i < weights.length; i++) expect(weights[i]).toBeLessThanOrEqual(weights[i - 1]);
          checked++;
        }
        return decision;
      },
    };
    playGame({ agents: [probe, createHeuristicAgent()], decks: DECKS, seed: 515, maxDecisions: 150 });
    expect(checked).toBeGreaterThan(0);
  }, 300_000);
});
