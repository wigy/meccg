/**
 * @module alignment-smoke.test
 *
 * The alignment smoke check: one row per alignment, failures contained per
 * alignment, reproducible from the seed.
 */

import { describe, test, expect } from 'vitest';
import { smokeAlignments, SMOKE_ALIGNMENTS } from './alignment-smoke.js';
import { createHeuristicAgent } from './agents/heuristic-agent.js';
import { loadDeck } from './decks.js';
import type { Agent } from './types.js';

const GAME_TIMEOUT = 240000;

const heuristics = (): [Agent, Agent] => [createHeuristicAgent(), createHeuristicAgent()];

describe('smokeAlignments', () => {
  test('returns one row per alignment, each with a deck of that alignment', () => {
    const rows = smokeAlignments({ agents: heuristics(), seeds: [1], maxDecisions: 5 });
    expect(rows.map(r => r.alignment)).toEqual([...SMOKE_ALIGNMENTS]);
    for (const row of rows) expect(loadDeck(row.deckId).alignmentLabel).toBe(row.alignment);
  });

  test('a throwing agent is recorded per row and does not stop the other alignments', () => {
    const thrower: Agent = {
      name: 'thrower',
      chooseAction() { throw new Error('boom'); },
    };
    const rows = smokeAlignments({ agents: [thrower, thrower], seeds: [1] });
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row.finished).toBe(false);
      expect(row.error).toBeDefined();
    }
  });

  test('maxDecisions cuts a game off without an exception', () => {
    const rows = smokeAlignments({ agents: heuristics(), seeds: [1], maxDecisions: 5 });
    for (const row of rows) {
      expect(row.finished).toBe(false);
      expect(row.error).toBeUndefined();
    }
  });

  test('a missing deck is recorded per row without stopping the others', () => {
    const rows = smokeAlignments({ agents: heuristics(), seeds: [1], maxDecisions: 5, deckIds: { minion: 'no-such-deck' } });
    expect(rows).toHaveLength(4);
    const minion = rows.find(r => r.alignment === 'minion');
    expect(minion?.finished).toBe(false);
    expect(minion?.error).toBeDefined();
    expect(rows.filter(r => r.alignment !== 'minion').every(r => r.error === undefined)).toBe(true);
  });

  test('the same seed gives identical finished games, a different seed does not', () => {
    const run = (seed: number) =>
      smokeAlignments({ agents: heuristics(), seeds: [seed], alignments: ['hero'] })[0];
    const a = run(3);
    const b = run(3);
    expect(a.finished).toBe(true);
    expect(a.decisions).toBeGreaterThan(300);
    expect(b.decisions).toBe(a.decisions);
    expect(run(4).decisions).not.toBe(a.decisions);
  }, GAME_TIMEOUT);

  // Real-engine games: all four alignments currently finish.
  describe('real heuristic games', () => {
    for (const alignment of SMOKE_ALIGNMENTS) {
      test(`${alignment} mirror game finishes`, () => {
        const rows = smokeAlignments({ agents: heuristics(), seeds: [1], alignments: [alignment] });
        expect(rows).toHaveLength(1);
        expect(rows[0].error).toBeUndefined();
        expect(rows[0].finished).toBe(true);
      }, GAME_TIMEOUT);
    }
  });
});
