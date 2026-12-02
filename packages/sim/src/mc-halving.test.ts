/**
 * @module mc-halving.test
 *
 * Sequential Halving at the Monte-Carlo root (item B1 of
 * specs/2026-12-01-ai-player-improvement-plan.md). The schedule must spend
 * the same budget as round-robin, and the halving agent must keep the
 * parallel pool's guarantee: at fixed rollouts, `jobs=2` plays the same game
 * as `jobs=1`. Whether halving is *stronger* is a gate's question, not a
 * test's.
 */

import { describe, test, expect } from 'vitest';
import { halvingSchedule, createMcAgent } from './agents/mc-agent.js';
import { createHeuristicAgent } from './agents/heuristic-agent.js';
import { playGame } from './runner.js';
import { loadDeck } from './decks.js';
import type { DecisionRecord, GameObserver } from './types.js';

const DECKS: [ReturnType<typeof loadDeck>, ReturnType<typeof loadDeck>] =
  [loadDeck('challenge-deck-a'), loadDeck('challenge-deck-b')];

const spent = (phases: ReturnType<typeof halvingSchedule>): number =>
  phases.reduce((sum, p) => sum + p.survivors * p.rounds, 0);

describe('the halving schedule', () => {
  test('8 candidates at 8 rollouts: three phases, survivors halving, budget kept', () => {
    const phases = halvingSchedule(8, 64);
    expect(phases.map(p => p.survivors)).toEqual([8, 4, 2]);
    // 21 playouts per phase; the last phase takes the rounding leftovers.
    expect(phases.map(p => p.rounds)).toEqual([2, 5, 14]);
    expect(spent(phases)).toBe(64);
  });

  test('4 candidates at 4 rollouts: the champion configuration', () => {
    const phases = halvingSchedule(4, 16);
    expect(phases).toEqual([{ survivors: 4, rounds: 2 }, { survivors: 2, rounds: 4 }]);
    expect(spent(phases)).toBe(16);
  });

  test('odd candidate counts round survivors up', () => {
    const phases = halvingSchedule(5, 40);
    expect(phases.map(p => p.survivors)).toEqual([5, 3, 2]);
    expect(spent(phases)).toBeLessThanOrEqual(40);
  });

  test('every phase plays at least one round, even on a starved budget', () => {
    const phases = halvingSchedule(8, 3);
    for (const phase of phases) expect(phase.rounds).toBeGreaterThanOrEqual(1);
  });

  test('never spends more than the round-robin budget when it can afford a round per phase', () => {
    for (const candidates of [3, 4, 5, 6, 7, 8]) {
      for (const rollouts of [2, 4, 8, 16]) {
        const budget = candidates * rollouts;
        const phases = halvingSchedule(candidates, budget);
        if (phases.every(p => p.rounds > 1)) expect(spent(phases)).toBeLessThanOrEqual(budget);
      }
    }
  });
});

describe('the halving agent', () => {
  const record = (jobs: number): { actions: string[]; halved: number; searched: number } => {
    const actions: string[] = [];
    let halved = 0;
    let searched = 0;
    const observer: GameObserver = {
      onDecision(r: DecisionRecord) {
        actions.push(JSON.stringify(r.action));
        if (r.agent !== 'mc-sh' || !r.note?.startsWith('mc ')) return;
        searched++;
        if (r.note.includes('halved to')) halved++;
      },
    };
    const run = playGame({
      agents: [
        createMcAgent({ rollouts: 3, maxCandidates: 4, horizonTurns: 1, jobs, allocation: 'halving', name: 'mc-sh' }),
        createHeuristicAgent(),
      ],
      decks: DECKS,
      seed: 4242,
      maxDecisions: 200,
      observers: [observer],
    });
    expect(run.result.outcome === 'completed' || run.result.outcome === 'decision-limit').toBe(true);
    return { actions, halved, searched };
  };

  test('actually halves, and jobs=2 plays the same game as jobs=1', () => {
    const serial = record(1);
    const parallel = record(2);
    // Both claims are empty unless decisions with more than two candidates were searched.
    expect(serial.halved).toBeGreaterThan(0);
    expect(parallel.searched).toBe(serial.searched);
    expect(parallel.actions).toEqual(serial.actions);
  }, 300_000);
});
