/**
 * @module tournaments/swiss
 *
 * Pure Swiss pairing and standings rules for organised events. Players are
 * grouped by win-loss record (7-0, 6-0, 5-1, ...) and paired only within their
 * group; an odd group floats its lowest-ranked player into the next group.
 * No I/O: every function is deterministic and never mutates its inputs.
 */

/** A registered player; `rating` is the scoreboard Elo, null when unrated. */
export interface SwissPlayer {
  readonly name: string;
  readonly rating: number | null;
}

/** One pairing; `b` null is a bye, `winner` null is not played yet. */
export interface SwissMatch {
  readonly round: number;
  readonly a: string;
  readonly b: string | null;
  readonly winner: string | null;
}

/** One row of the standings table. */
export interface Standing {
  readonly name: string;
  readonly wins: number;
  readonly losses: number;
  readonly byes: number;
  readonly opponentWinPct: number;
  readonly rating: number | null;
  readonly rank: number;
}

const MAX_SEARCH_NODES = 200000;

/** Case-insensitive name comparison used as the final tie-break. */
function compareNames(x: string, y: string): number {
  const lx = x.toLowerCase();
  const ly = y.toLowerCase();
  if (lx < ly) return -1;
  if (lx > ly) return 1;
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Order standings: wins, opponents' win percentage, rating, name. */
function compareStandings(x: Standing, y: Standing): number {
  if (x.wins !== y.wins) return y.wins - x.wins;
  if (x.opponentWinPct !== y.opponentWinPct) return y.opponentWinPct - x.opponentWinPct;
  if (x.rating !== y.rating) {
    if (x.rating === null) return 1;
    if (y.rating === null) return -1;
    return y.rating - x.rating;
  }
  return compareNames(x.name, y.name);
}

/** Compute the ranked standings over all completed matches. */
export function computeStandings(players: readonly SwissPlayer[], matches: readonly SwissMatch[]): Standing[] {
  const wins = new Map<string, number>();
  const losses = new Map<string, number>();
  const byes = new Map<string, number>();
  const opponents = new Map<string, string[]>();
  for (const p of players) {
    wins.set(p.name, 0);
    losses.set(p.name, 0);
    byes.set(p.name, 0);
    opponents.set(p.name, []);
  }
  const bump = (m: Map<string, number>, n: string): void => {
    if (m.has(n)) m.set(n, (m.get(n) as number) + 1);
  };
  for (const m of matches) {
    if (m.winner === null) continue;
    if (m.b === null) {
      bump(wins, m.a);
      bump(byes, m.a);
      continue;
    }
    const loser = m.winner === m.a ? m.b : m.a;
    bump(wins, m.winner);
    bump(losses, loser);
    opponents.get(m.a)?.push(m.b);
    opponents.get(m.b)?.push(m.a);
  }
  const pct = (n: string): number => {
    const w = wins.get(n) ?? 0;
    const l = losses.get(n) ?? 0;
    return w + l === 0 ? 0 : w / (w + l);
  };
  const rows: Standing[] = players.map(p => {
    const opps = opponents.get(p.name) ?? [];
    const omw = opps.length === 0 ? 0 : opps.reduce((s, o) => s + pct(o), 0) / opps.length;
    return {
      name: p.name,
      wins: wins.get(p.name) ?? 0,
      losses: losses.get(p.name) ?? 0,
      byes: byes.get(p.name) ?? 0,
      opponentWinPct: omw,
      rating: p.rating,
      rank: 0,
    };
  });
  rows.sort(compareStandings);
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

/**
 * Pair a rank-ordered list of even length, top half against bottom half,
 * swapping to the nearest partner to avoid rematches. Returns null when no
 * pairing satisfies `allowed` (or the search budget runs out).
 */
function pairGroup(list: readonly string[], allowed: (x: string, y: string) => boolean): [string, string][] | null {
  let nodes = 0;
  const solve = (rest: readonly string[]): [string, string][] | null => {
    if (rest.length === 0) return [];
    if (++nodes > MAX_SEARCH_NODES) return null;
    const half = rest.length / 2;
    const order: number[] = [];
    for (let j = 1; j < rest.length; j++) order.push(j);
    order.sort((x, y) => Math.abs(x - half) - Math.abs(y - half) || x - y);
    for (const j of order) {
      if (!allowed(rest[0], rest[j])) continue;
      const remaining = rest.filter((_, k) => k !== 0 && k !== j);
      const sub = solve(remaining);
      if (sub) return [[rest[0], rest[j]], ...sub];
    }
    return null;
  };
  return solve(list);
}

/** Pair `round`: same-record groups, float-down, rematch avoidance, final bye. */
export function pairRound(players: readonly SwissPlayer[], matches: readonly SwissMatch[], round: number): SwissMatch[] {
  const prior = matches.filter(m => m.round < round);
  const standings = computeStandings(players, prior);
  const rankOf = new Map(standings.map(s => [s.name, s.rank]));
  const byRank = (x: string, y: string): number => (rankOf.get(x) as number) - (rankOf.get(y) as number);

  const met = new Set<string>();
  const hadBye = new Set<string>();
  const key = (x: string, y: string): string => (x < y ? `${x}\u0000${y}` : `${y}\u0000${x}`);
  for (const m of prior) {
    if (m.b === null) hadBye.add(m.a);
    else met.add(key(m.a, m.b));
  }

  const groups = new Map<string, Standing[]>();
  for (const s of standings) {
    const k = `${s.wins}-${s.losses}`;
    const g = groups.get(k);
    if (g) g.push(s);
    else groups.set(k, [s]);
  }
  const ordered = [...groups.values()].sort((g, h) => h[0].wins - g[0].wins || g[0].losses - h[0].losses);

  const result: SwissMatch[] = [];
  const emit = (x: string, y: string | null): void => {
    result.push({ round, a: x, b: y, winner: null });
  };

  let floater: string | null = null;
  for (let gi = 0; gi < ordered.length; gi++) {
    const names = ordered[gi].map(s => s.name);
    if (floater !== null) names.push(floater);
    names.sort(byRank);
    floater = null;
    const last = gi === ordered.length - 1;
    if (names.length % 2 === 1) {
      if (!last) {
        floater = names.pop() as string;
      } else {
        const candidate = [...names].reverse().find(n => !hadBye.has(n)) ?? names[names.length - 1];
        names.splice(names.indexOf(candidate), 1);
        emit(candidate, null);
      }
    }
    const pairs =
      pairGroup(names, (x, y) => !met.has(key(x, y))) ?? pairGroup(names, () => true) ?? [];
    if (pairs.length * 2 !== names.length) {
      // Search budget exhausted: fall back to plain top-half v bottom-half.
      const half = names.length / 2;
      pairs.length = 0;
      for (let i = 0; i < half; i++) pairs.push([names[i], names[i + half]]);
    }
    for (const [x, y] of pairs) emit(x, y);
  }
  return result;
}

/** Default number of rounds: 3 up to 8 players, 5 up to 32, else 7. */
export function defaultRounds(playerCount: number): number {
  if (playerCount <= 8) return 3;
  if (playerCount <= 32) return 5;
  return 7;
}
