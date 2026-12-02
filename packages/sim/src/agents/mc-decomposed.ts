/**
 * @module agents/mc-decomposed
 *
 * Decomposed root search for the flat Monte-Carlo agent (item B1b of
 * specs/2026-12-01-ai-player-improvement-plan.md).
 *
 * A flat root spreads its playouts over a list of candidates that can run
 * past a thousand, so the agent has to cut that list to a handful by a
 * heuristic prior before it searches at all. Decomposition searches the
 * root in levels instead — **action type → card → action** — with
 * Sequential Halving at each level. A group's value is the pooled mean of
 * every playout of its members, so "play card X" is judged on all of X's
 * targets at once rather than on each target's few playouts.
 *
 * In simplified Magic: The Gathering, binary decomposition of compound moves
 * was the strongest enhancement, 3–5× faster per move, and the only one under
 * which a 10× budget helped (Cowling, Ward & Powley 2012; see
 * docs/ai/research/notes/imperfect_info_search.md).
 *
 * The search is written against a `playRound` callback so it stays a pure
 * allocation policy: the caller owns worlds, playouts and tallies.
 */

import type { GameAction } from '@meccg/shared';
import { halvingSchedule } from './mc-halving.js';

/**
 * Fields that name the card an action is about, most specific first. The
 * first one an action carries is its "card" level key.
 */
const PRIMARY_CARD_FIELDS: readonly string[] = [
  'cardInstanceId',
  'characterInstanceId',
  'itemInstanceId',
  'creatureInstanceId',
  'allyInstanceId',
  'factionInstanceId',
  'goldRingInstanceId',
  'sideboardCardInstanceId',
  'sourceCardInstanceId',
  'sourceInstanceId',
  'siteInstanceId',
  'characterId',
  'companyId',
];

/** The card an action is about, or '' when it names none. */
export function primaryCardKey(action: GameAction): string {
  const record = action as unknown as Record<string, unknown>;
  for (const field of PRIMARY_CARD_FIELDS) {
    const value = record[field];
    if (typeof value === 'string' || typeof value === 'number') return `${field}=${value}`;
  }
  return '';
}

/** Per-action playout totals, owned by the caller. */
export interface DecomposedTally {
  sum: number;
  count: number;
}

/** Inputs to {@link decomposedSearch}. */
export interface DecomposedSearchOptions {
  readonly actions: readonly GameAction[];
  /** Prior per action, higher = better (the fallback's weights). */
  readonly prior: readonly number[];
  /** Total playouts to spend. */
  readonly budget: number;
  /** Most groups searched at one level; the rest are cut by prior. */
  readonly groupCap: number;
  /** Per-action tallies, updated by `playRound`. */
  readonly tallies: readonly DecomposedTally[];
  /**
   * Plays one CRN round: one world and one playout seed for every listed
   * action, recording each result into `tallies`.
   */
  readonly playRound: (indices: readonly number[], round: number) => void;
}

/** Result of a decomposed search. */
export interface DecomposedSearchResult {
  /** The chosen action's index. */
  readonly best: number;
  /** Rounds played (each one world). */
  readonly rounds: number;
  /** Groups searched per level, for the transcript. */
  readonly widths: readonly number[];
}

interface Group {
  readonly members: readonly number[];
  cursor: number;
}

/** Playouts a halving over `groups` costs at one round per phase. */
function minimumCost(groups: number): number {
  let cost = 0;
  for (let survivors = groups; survivors > 1; survivors = Math.ceil(survivors / 2)) cost += survivors;
  return cost;
}

/** Pooled mean of a group's playouts, or -Infinity with none. */
function groupMean(group: Group, tallies: readonly DecomposedTally[]): number {
  let sum = 0;
  let count = 0;
  for (const i of group.members) {
    sum += tallies[i].sum;
    count += tallies[i].count;
  }
  return count === 0 ? -Infinity : sum / count;
}

/**
 * Splits `pool` (already in prior order) into groups by `key`, keeping
 * first-appearance order — so groups come out ordered by their best
 * member's prior, and members within a group by prior too.
 */
function groupBy(pool: readonly number[], key: (index: number) => string): Group[] {
  const byKey = new Map<string, number[]>();
  for (const i of pool) {
    const k = key(i);
    const members = byKey.get(k);
    if (members) members.push(i); else byKey.set(k, [i]);
  }
  return [...byKey.values()].map(members => ({ members, cursor: 0 }));
}

/**
 * Searches the root level by level and returns the chosen action.
 *
 * Each level gets an equal share of what is left of the budget (the last
 * level takes the rest; a level that does not branch spends nothing), spent
 * by Sequential Halving over that level's groups, narrowed by prior to as
 * many as the share can afford. A round samples one member of every surviving
 * group — the next one in prior order, cycling — so a group is measured
 * across its members, best-ranked first. The surviving group's members
 * become the next level's pool.
 */
export function decomposedSearch(options: DecomposedSearchOptions): DecomposedSearchResult {
  const { actions, prior, tallies, playRound } = options;
  const keys: ((index: number) => string)[] = [
    i => actions[i].type,
    i => primaryCardKey(actions[i]),
    i => String(i),
  ];

  // Prior order, ties by index: the fallback's ranking drives which groups
  // survive the cap and which members are sampled first.
  let pool = actions.map((_, i) => i).sort((a, b) => prior[b] - prior[a] || a - b);
  let remaining = options.budget;
  let round = 0;
  const widths: number[] = [];

  for (let level = 0; level < keys.length; level++) {
    let groups = groupBy(pool, keys[level]);
    const levelsLeft = keys.length - level;
    const share = level === keys.length - 1 ? remaining : Math.floor(remaining / levelsLeft);
    // Narrow by prior to what the share can afford at one round per phase,
    // so a wide level cannot overspend; below two groups' worth the prior
    // decides alone.
    let width = Math.min(groups.length, options.groupCap);
    while (width > 2 && minimumCost(width) > share) width--;
    if (share < 2) width = 1;
    groups = groups.slice(0, width);
    widths.push(groups.length);
    if (groups.length === 1) {
      pool = [...groups[0].members];
      continue;
    }

    let survivors = groups;
    for (const phase of halvingSchedule(survivors.length, share)) {
      for (let r = 0; r < phase.rounds; r++) {
        const indices = survivors.map(group => group.members[group.cursor++ % group.members.length]);
        playRound(indices, round++);
        remaining -= indices.length;
      }
      // Keep the better half; ties keep prior order.
      const ranked = survivors
        .map((group, order) => ({ group, order, mean: groupMean(group, tallies) }))
        .sort((a, b) => b.mean - a.mean || a.order - b.order);
      survivors = ranked.slice(0, Math.ceil(survivors.length / 2)).map(entry => entry.group);
    }
    pool = [...survivors[0].members];
  }

  return { best: pool[0], rounds: round, widths };
}
