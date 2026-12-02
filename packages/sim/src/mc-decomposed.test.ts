/**
 * @module mc-decomposed.test
 *
 * The decomposed root search (item B1b of
 * specs/2026-12-01-ai-player-improvement-plan.md), driven by synthetic
 * playout values so the allocation policy is tested on its own: it must
 * keep to its budget, find a clearly best action hidden in a wide node, pool
 * a card's targets, and respect the per-level cap. Whether it plays better is
 * a gate's question.
 */

import { describe, test, expect } from 'vitest';
import type { GameAction } from '@meccg/shared';
import { decomposedSearch, primaryCardKey } from './agents/mc-decomposed.js';
import type { DecomposedTally } from './agents/mc-decomposed.js';
import { createMcAgent } from './agents/mc-agent.js';
import { createHeuristicAgent } from './agents/heuristic-agent.js';
import { playGame } from './runner.js';
import { loadDeck } from './decks.js';
import type { DecisionRecord, GameObserver } from './types.js';

/** A fake action: only the fields the decomposition reads. */
function action(type: string, card?: string, target?: string): GameAction {
  return {
    type,
    player: 'p1',
    ...(card !== undefined ? { cardInstanceId: card } : {}),
    ...(target !== undefined ? { targetCharacterId: target } : {}),
  } as unknown as GameAction;
}

/** Runs the search with deterministic per-action values plus round noise. */
function search(
  actions: readonly GameAction[],
  value: (index: number) => number,
  budget: number,
  options: { prior?: number[]; groupCap?: number; noise?: number } = {},
) {
  const tallies: DecomposedTally[] = actions.map(() => ({ sum: 0, count: 0 }));
  let spent = 0;
  const result = decomposedSearch({
    actions,
    prior: options.prior ?? actions.map(() => 0),
    budget,
    groupCap: options.groupCap ?? 8,
    tallies,
    playRound: (indices, round) => {
      // Common random numbers: one shared shift per round, as a world would give.
      const shift = (options.noise ?? 0) * Math.sin(round * 12.9898);
      for (const i of indices) {
        tallies[i].sum += value(i) + shift;
        tallies[i].count += 1;
        spent++;
      }
    },
  });
  return { ...result, spent, tallies };
}

describe('primary card key', () => {
  test('uses the most specific card field the action names', () => {
    expect(primaryCardKey(action('play-hazard', 'c1', 't1'))).toBe('cardInstanceId=c1');
    expect(primaryCardKey({ type: 'pass', player: 'p1' } as unknown as GameAction)).toBe('');
  });
});

describe('decomposed search', () => {
  test('finds the best action hidden among many targets of one card', () => {
    // Three types; the "play" type has one card with 30 targets, one of them excellent.
    const actions: GameAction[] = [
      action('pass'),
      action('move', 'site-a'),
      action('move', 'site-b'),
      ...Array.from({ length: 30 }, (_, t) => action('play', 'card-x', `t${t}`)),
    ];
    const best = 3 + 17;
    // Enough budget to try all 30 targets at least once (30+15+8+4+2 = 59
    // playouts at the target level); a smaller budget narrows by prior first.
    const result = search(actions, i => (i === best ? 10 : i >= 3 ? 2 : 0), 96, { groupCap: 32, noise: 5 });
    expect(result.best).toBe(best);
  });

  test('pools a card across its targets', () => {
    // Card A: every target decent. Card B: one target slightly better, the rest awful.
    const actions = [
      ...Array.from({ length: 6 }, (_, t) => action('play', 'card-a', `t${t}`)),
      ...Array.from({ length: 6 }, (_, t) => action('play', 'card-b', `t${t}`)),
    ];
    const result = search(actions, i => (i < 6 ? 3 : i === 6 ? 4 : -10), 40);
    expect(result.best).toBeLessThan(6);
  });

  test('keeps to its budget', () => {
    const actions = Array.from({ length: 40 }, (_, i) => action(`type-${i % 5}`, `card-${i % 11}`, `t${i}`));
    for (const budget of [16, 32, 64]) {
      const result = search(actions, i => i % 7, budget);
      expect(result.spent).toBeLessThanOrEqual(budget);
      expect(result.spent).toBeGreaterThan(budget / 2);
    }
  });

  test('the cap keeps the prior-best groups, so a high-prior action always competes', () => {
    const actions = Array.from({ length: 20 }, (_, i) => action(`type-${i}`));
    const prior = actions.map((_, i) => (i === 19 ? Infinity : -i));
    const result = search(actions, i => (i === 19 ? 5 : 0), 24, { prior, groupCap: 4 });
    expect(result.widths[0]).toBe(4);
    expect(result.best).toBe(19);
  });

  test('a single action needs no playouts', () => {
    const result = search([action('pass')], () => 0, 16);
    expect(result.best).toBe(0);
    expect(result.spent).toBe(0);
  });
});

describe('the decomposed agent', () => {
  test('plays a real game and searches decomposed decisions', () => {
    let decomposed = 0;
    const observer: GameObserver = {
      onDecision(r: DecisionRecord) {
        if (r.agent === 'mc-dc' && r.note?.includes('decomposed')) decomposed++;
      },
    };
    const run = playGame({
      agents: [
        createMcAgent({ rollouts: 2, maxCandidates: 4, horizonTurns: 1, allocation: 'decomposed', name: 'mc-dc' }),
        createHeuristicAgent(),
      ],
      decks: [loadDeck('challenge-deck-a'), loadDeck('challenge-deck-b')],
      seed: 4242,
      maxDecisions: 150,
      observers: [observer],
    });
    expect(run.result.outcome === 'completed' || run.result.outcome === 'decision-limit').toBe(true);
    expect(decomposed).toBeGreaterThan(0);
  }, 300_000);
});
