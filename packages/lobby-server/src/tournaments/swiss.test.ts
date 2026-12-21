/**
 * @module tournaments/swiss.test
 *
 * Unit tests for the pure Swiss pairing and standings rules.
 */

import { describe, test, expect } from 'vitest';
import { computeStandings, pairRound, defaultRounds, type SwissMatch, type SwissPlayer } from './swiss.js';

const mk = (names: string[], ratings: (number | null)[] = []): SwissPlayer[] =>
  names.map((name, i) => ({ name, rating: ratings[i] ?? null }));
const m = (round: number, a: string, b: string | null, winner: string | null): SwissMatch => ({ round, a, b, winner });
const pairKey = (x: SwissMatch): string => [x.a, x.b ?? ''].sort().join('|');

describe('computeStandings', () => {
  test('counts wins, losses and byes as wins', () => {
    const s = computeStandings(mk(['A', 'B', 'C']), [m(1, 'A', 'B', 'A'), m(1, 'C', null, 'C'), m(2, 'A', 'C', null)]);
    const get = (n: string) => s.find(x => x.name === n)!;
    expect(get('A')).toMatchObject({ wins: 1, losses: 0, byes: 0 });
    expect(get('B')).toMatchObject({ wins: 0, losses: 1 });
    expect(get('C')).toMatchObject({ wins: 1, losses: 0, byes: 1 });
  });

  test('opponent win percentage breaks ties, then rating, then name', () => {
    const players = mk(['A', 'B', 'C', 'D', 'E', 'F'], [null, 1500, 1600, null, null, null]);
    // A beat D (D has 1 win elsewhere), B beat E (0 wins), C beat F (0 wins)
    const matches = [m(1, 'A', 'D', 'A'), m(1, 'B', 'E', 'B'), m(1, 'C', 'F', 'C'), m(2, 'D', 'E', 'D')];
    const s = computeStandings(players, matches);
    expect(s.slice(0, 4).map(x => x.name)).toEqual(['A', 'D', 'C', 'B']); // OMW 0.5 (name), then rating 1600 > 1500
    expect(s.map(x => x.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    const t = computeStandings(mk(['bob', 'Alice', 'carl']), []);
    expect(t.map(x => x.name)).toEqual(['Alice', 'bob', 'carl']);
  });

  test('unrated players rank last and does not mutate input', () => {
    const players = mk(['A', 'B'], [null, 1200]);
    const copy = JSON.stringify(players);
    expect(computeStandings(players, [])[0].name).toBe('B');
    expect(JSON.stringify(players)).toBe(copy);
  });
});

describe('pairRound', () => {
  test('round 1 with 8 players: 4 matches, no byes, top v bottom half', () => {
    const players = mk(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    const r = pairRound(players, [], 1);
    expect(r).toHaveLength(4);
    expect(r.every(x => x.b !== null && x.winner === null && x.round === 1)).toBe(true);
    expect(r.map(pairKey)).toEqual(['A|E', 'B|F', 'C|G', 'D|H']);
  });

  test('7 players give exactly one bye', () => {
    const r = pairRound(mk(['A', 'B', 'C', 'D', 'E', 'F', 'G']), [], 1);
    expect(r).toHaveLength(4);
    expect(r.filter(x => x.b === null)).toHaveLength(1);
    expect(r.find(x => x.b === null)!.a).toBe('G');
  });

  test('winners meet winners, losers meet losers', () => {
    const players = mk(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    const r1 = pairRound(players, [], 1).map(x => ({ ...x, winner: x.a }));
    const winners = new Set(r1.map(x => x.a));
    const r2 = pairRound(players, r1, 2);
    for (const x of r2) expect(winners.has(x.a)).toBe(winners.has(x.b as string));
  });

  test('odd group floats its lowest player down', () => {
    const players = mk(['A', 'B', 'C', 'D', 'E', 'F']);
    // A, B, C win; D, E, F lose -> 3-0 group is odd
    const r1 = [m(1, 'A', 'D', 'A'), m(1, 'B', 'E', 'B'), m(1, 'C', 'F', 'C')];
    const r2 = pairRound(players, r1, 2);
    expect(r2).toHaveLength(3);
    const floated = r2.map(pairKey);
    // C is lowest of the winners and meets the top loser; A v B pair together
    expect(floated).toContain('A|B');
    expect(floated.some(k => k.includes('C') && /D|E|F/.test(k))).toBe(true);
  });

  test('bye goes to a player without one, and is not repeated', () => {
    const players = mk(['A', 'B', 'C']);
    const r1 = pairRound(players, [], 1);
    expect(r1.find(x => x.b === null)!.a).toBe('C');
    const done = r1.map(x => ({ ...x, winner: x.a }));
    const r2 = pairRound(players, done, 2);
    expect(r2.find(x => x.b === null)!.a).not.toBe('C');
  });

  test('avoids rematches when possible', () => {
    const players = mk(['A', 'B', 'C', 'D']);
    const prior = [m(1, 'A', 'C', 'A'), m(1, 'B', 'D', 'B')];
    const r2 = pairRound(players, prior, 2);
    expect(r2.map(pairKey)).toEqual(['A|B', 'C|D']);
  });

  test('swaps to the nearest partner when top v bottom would be a rematch', () => {
    const players = mk(['A', 'B', 'C', 'D']);
    // After two rounds everyone is 1-1; A met C and D, B met C and D.
    const prior = [m(1, 'A', 'C', 'A'), m(1, 'B', 'D', 'B'), m(2, 'A', 'D', 'D'), m(2, 'B', 'C', 'C')];
    // Plain pairing would be A|C and B|D (both rematches).
    expect(pairRound(players, prior, 3).map(pairKey)).toEqual(['A|B', 'C|D']);
  });

  test('allows a rematch when unavoidable', () => {
    const players = mk(['A', 'B']);
    const r = pairRound(players, [m(1, 'A', 'B', 'A')], 2);
    expect(r.map(pairKey)).toEqual(['A|B']);
  });

  test('is deterministic and does not mutate inputs', () => {
    const players = mk(['d', 'A', 'c', 'B', 'e']);
    const prior = [m(1, 'A', 'B', 'A')];
    const snap = JSON.stringify([players, prior]);
    expect(pairRound(players, prior, 2)).toEqual(pairRound(players, prior, 2));
    expect(JSON.stringify([players, prior])).toBe(snap);
  });
});

describe('simulated event', () => {
  test('12 players over 5 rounds stay complete and consistent', () => {
    const names = Array.from({ length: 12 }, (_, i) => `P${String(i + 1).padStart(2, '0')}`);
    const players = mk(names);
    let seed = 12345;
    const rnd = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    let all: SwissMatch[] = [];
    for (let round = 1; round <= 5; round++) {
      const r = pairRound(players, all, round);
      const st = new Map(computeStandings(players, all).map(x => [x.name, `${x.wins}-${x.losses}`]));
      const cross = r.filter(x => x.b !== null && st.get(x.a) !== st.get(x.b));
      expect(cross.length).toBeLessThanOrEqual(new Set(st.values()).size - 1);
      for (const x of r) {
        if (x.b === null || st.get(x.a) !== st.get(x.b)) continue; // floaters may be forced into a rematch
        expect(all.some(o => o.b !== null && pairKey(o) === pairKey(x))).toBe(false);
      }
      const seen = r.flatMap(x => (x.b === null ? [x.a] : [x.a, x.b]));
      expect(seen.sort()).toEqual([...names].sort());
      expect(new Set(seen).size).toBe(12);
      all = all.concat(r.map(x => ({ ...x, winner: x.b === null || rnd() < 0.5 ? x.a : x.b })));
    }
    const s = computeStandings(players, all);
    expect(s.reduce((n, x) => n + x.wins + x.losses, 0)).toBe(60);
  });
});

describe('defaultRounds', () => {
  test('boundaries', () => {
    expect([defaultRounds(4), defaultRounds(8), defaultRounds(9), defaultRounds(32), defaultRounds(33), defaultRounds(64)]).toEqual([3, 3, 5, 5, 7, 7]);
  });
});
