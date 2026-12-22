/**
 * @module launcher-puzzle-result.test
 *
 * Parsing of the puzzle result line a game server prints for the lobby that
 * launched it: only a well-formed result for the launched scenario counts.
 */

import { describe, test, expect } from 'vitest';
import { parsePuzzleResult } from './launcher.js';

describe('parsePuzzleResult', () => {
  const json = (o: unknown): string => JSON.stringify(o);

  test('accepts a solved and a failed result of the launched scenario', () => {
    expect(parsePuzzleResult(json({ scenarioId: 'a', outcome: 'solved', actions: 5 }), 'a')).toEqual({ outcome: 'solved', actions: 5 });
    expect(parsePuzzleResult(json({ scenarioId: 'a', outcome: 'failed', actions: 0 }), 'a')).toEqual({ outcome: 'failed', actions: 0 });
  });

  test('ignores another scenario, a bad outcome, a bad count and malformed text', () => {
    expect(parsePuzzleResult(json({ scenarioId: 'b', outcome: 'solved', actions: 5 }), 'a')).toBeNull();
    expect(parsePuzzleResult(json({ scenarioId: 'a', outcome: 'running', actions: 5 }), 'a')).toBeNull();
    expect(parsePuzzleResult(json({ scenarioId: 'a', outcome: 'solved', actions: -1 }), 'a')).toBeNull();
    expect(parsePuzzleResult(json({ scenarioId: 'a', outcome: 'solved', actions: 1.5 }), 'a')).toBeNull();
    expect(parsePuzzleResult(json({ scenarioId: 'a', outcome: 'solved', actions: '5' }), 'a')).toBeNull();
    expect(parsePuzzleResult(json(null), 'a')).toBeNull();
    expect(parsePuzzleResult('not json', 'a')).toBeNull();
    expect(parsePuzzleResult(json({ scenarioId: 'a', outcome: 'solved', actions: 5 }), undefined)).toBeNull();
  });
});
