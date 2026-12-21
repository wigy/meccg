/**
 * @module cli/human-results-core.test
 *
 * The scoreboard's counting rules.
 */

import { describe, expect, test } from 'vitest';
import {
  categoryTable, median, paceTable, playedOut, resultsByMonth, seatsOf, verdictOf, wilsonInterval, winRateOf,
} from './human-results-core.js';
import type { FinishedGame, FinishedSeat, Pace, WinRate } from './human-results-core.js';

function seat(name: string, human: boolean, finalScore: number, item = 0): FinishedSeat {
  return { playerId: human ? 'p1' : 'p2', name, human, finalScore, mp: { item } };
}

function game(startedAt: string, human: number, ai: number, winReason = 'marshalling-points'): FinishedGame {
  return {
    gameId: `${startedAt}-${human}-${ai}`,
    startedAt,
    winReason,
    winner: human > ai ? 'Hannah' : 'AI-Modular',
    players: [seat('Hannah', true, human, human), seat('AI-Modular', false, ai)],
  };
}

describe('seatsOf', () => {
  test('is only for a game between one human and one AI', () => {
    expect(seatsOf(game('2026-10-01', 40, 10))?.ai.name).toBe('AI-Modular');
    const twoHumans = { ...game('2026-10-01', 40, 10), players: [seat('A', true, 1), seat('B', true, 2)] };
    expect(seatsOf(twoHumans)).toBeNull();
  });
});

describe('playedOut', () => {
  test('leaves out a forfeited game, and only that', () => {
    expect(playedOut(game('2026-10-01', 40, 10))).toBe(true);
    expect(playedOut(game('2026-10-01', 40, 10, 'one-ring'))).toBe(true);
    expect(playedOut(game('2026-10-01', 40, 10, 'concession'))).toBe(false);
  });
});

describe('median', () => {
  test('of odd, even and empty lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

describe('resultsByMonth', () => {
  test('groups by month and AI, and leaves concessions out', () => {
    const rows = resultsByMonth([
      game('2026-09-01', 40, 10),
      game('2026-10-01', 40, 10),
      game('2026-10-02', 20, 30),
      game('2026-10-03', 0, 0, 'concession'),
    ]);
    expect(rows).toEqual([
      { month: '2026-09', agent: 'AI-Modular', finished: 1, aiWins: 0, medianMargin: 30 },
      { month: '2026-10', agent: 'AI-Modular', finished: 2, aiWins: 1, medianMargin: 10 },
    ]);
  });
});

describe('wilsonInterval', () => {
  test('stays inside 0–1 at the extremes', () => {
    const none = wilsonInterval(0, 10);
    expect(none.low).toBe(0);
    expect(none.high).toBeGreaterThan(0);
    expect(wilsonInterval(10, 10).high).toBe(1);
  });

  test('is roughly 0.40–0.60 for 50 of 100, and 0–1 for no games', () => {
    const half = wilsonInterval(50, 100);
    expect(half.low).toBeCloseTo(0.404, 2);
    expect(half.high).toBeCloseTo(0.596, 2);
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1 });
  });
});

describe('winRateOf', () => {
  test('counts only the named agent, skipping forfeits, two-human games and earlier games', () => {
    const other = { ...game('2026-10-01', 10, 40), players: [seat('Hannah', true, 10), seat('AI-Other', false, 40)] };
    const twoHumans = { ...game('2026-10-01', 40, 10), players: [seat('A', true, 1), seat('B', true, 2)] };
    const rate = winRateOf([
      game('2026-10-01', 40, 10),
      game('2026-10-02', 20, 30),
      game('2026-10-03', 20, 30, 'one-ring'),
      game('2026-10-04', 0, 0, 'concession'),
      game('2026-09-01', 20, 30),
      other,
      twoHumans,
    ], 'AI-Modular', '2026-10');
    expect(rate).toMatchObject({ games: 3, aiWins: 2 });
    expect(rate.rate).toBeCloseTo(2 / 3);
  });
});

describe('verdictOf', () => {
  const rate = (aiWins: number, games: number): WinRate => winRateOf(
    Array.from({ length: games }, (_, i) => game('2026-10-01', i < aiWins ? 10 : 40, i < aiWins ? 40 : 10)),
    'AI-Modular', '',
  );

  test('is undecided below the minimum games', () => {
    expect(verdictOf(rate(10, 10), 0.3, 30)).toBe('undecided');
  });

  test('is met when the lower bound reaches the target', () => {
    expect(verdictOf(rate(80, 100), 0.3, 30)).toBe('met');
  });

  test('is not met when the upper bound is below the target', () => {
    expect(verdictOf(rate(2, 100), 0.3, 30)).toBe('not-met');
  });

  test('is undecided when the interval straddles the target', () => {
    expect(verdictOf(rate(12, 48), 0.3, 30)).toBe('undecided');
  });

  test('changes with the target and the minimum', () => {
    expect(verdictOf(rate(12, 48), 0.1, 30)).toBe('met');
    expect(verdictOf(rate(12, 48), 0.6, 30)).toBe('not-met');
    expect(verdictOf(rate(12, 48), 0.1, 60)).toBe('undecided');
  });
});

describe('categoryTable', () => {
  test('counts the AI games scoring nothing in a category', () => {
    const item = categoryTable([game('2026-10-01', 40, 10), game('2026-10-02', 20, 30)])
      .find(row => row.category === 'item');
    expect(item).toMatchObject({ humanMedian: 30, humanMean: 30, aiMedian: 0, aiZero: 2 });
  });
});

describe('paceTable', () => {
  const pace = (points: number): Pace => new Map([[2, { human: points, ai: 1 }]]);

  test('reports the median of the games reaching a turn', () => {
    expect(paceTable([1, 2, 3, 4, 5].map(pace))).toEqual([{ turn: 2, human: 3, ai: 1, games: 5 }]);
  });

  test('stops where too few games remain', () => {
    expect(paceTable([pace(1), pace(2)])).toEqual([]);
  });
});
