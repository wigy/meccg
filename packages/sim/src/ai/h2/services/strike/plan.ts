/**
 * @module ai/h2/services/strike/plan
 *
 * Exact outcome distributions for one attack under an explicit **defence plan**,
 * and the search for the best plan under a caller-chosen objective.
 *
 * `sequence.ts` answers "what is this attack worth to the attacker?" and folds
 * the defence's choices into a single pricer. This module answers the
 * defender's own questions instead, which have a different shape:
 *
 * - P(at least k characters are still untapped afterwards) — can the company
 *   still play what the site offers?
 * - P(a named character is still untapped) — the one with the skill or the
 *   influence is the one who matters, not the count.
 * - P(creature killed), P(character eliminated), E[MP swing].
 *
 * All of these are folds over one joint distribution, so the module produces
 * that distribution and leaves the question to the caller.
 *
 * Scope of this first version (the "minimal setup"):
 * - no cards in hand on either side: no cancels, dodges, strike events or
 *   rerolls — the numbers are a baseline, not a forecast;
 * - a single attack at a time (`attacksOutcomes` chains several greedily);
 * - within one attack each character faces at most one strike (CoE 3.iii), so
 *   once the assignment, modes and supports are fixed the strikes are
 *   independent and the joint distribution is an exact product.
 *
 * The attacker is modelled as an adversary: whatever the defence leaves open
 * (strikes beyond the untapped characters, excess-strike −1s) is completed in
 * the way that minimises the defender's objective.
 */

import { CardStatus } from '@meccg/shared';
import type { CardDefinition } from '@meccg/shared';
import { strikeOutcomes } from './strike-model.js';
import type { CharacterFate, StrikeOutcome } from './strike-model.js';
import type { StrikeTarget } from './prowess.js';
import { bodyOf, needAgainst } from './prowess.js';
import type { AttackProfile } from './sequence.js';

type CardPool = Readonly<Record<string, CardDefinition>>;

/** How a character faces the strike assigned to it. */
export type FaceMode =
  /** Tap to fight at full prowess. */
  | 'fight'
  /** Take −3 (−1 for the Balrog) to stay untapped (CoE 3.iv.3). Untapped characters only. */
  | 'stay-untapped';

/** One strike the defence assigns, and how it is answered. */
export interface StrikeAssignment {
  /** The character or ally facing the strike. */
  readonly characterId: string;
  /** Fight or stay untapped. */
  readonly mode: FaceMode;
  /** Untapped company-mates not facing a strike who tap for +1 each (CoE 3.iv.4). */
  readonly supporters: readonly string[];
}

/** Everything the defence decides about one attack before any dice are rolled. */
export interface DefencePlan {
  readonly assignments: readonly StrikeAssignment[];
}

/** One joint outcome of the whole attack. */
export interface AttackOutcome {
  readonly p: number;
  /** Every resolved strike was defeated — the kill-MP condition. */
  readonly killed: boolean;
  /** Final condition of every roster member. */
  readonly fates: Readonly<Record<string, CharacterFate>>;
  /** Untapped non-ally characters afterwards — the taps left to play resources. */
  readonly untapped: number;
}

/** What the defence maximises; the attacker completes the plan to minimise it. */
export type Objective = (outcomes: readonly AttackOutcome[]) => number;

/** Limits on the defence plans searched. */
export interface PlanSearch {
  /**
   * Whether spare characters may tap to support (default true). A support tap
   * is a certain tap traded for a better roll, so it never raises the number
   * of characters left untapped: objectives that only count taps can skip it,
   * which shrinks the search from (n+1)^spare to 1 per assignment.
   */
  readonly support?: boolean;
}

// ---------------------------------------------------------------------------
// Queries — every question is a fold over the distribution.
// ---------------------------------------------------------------------------

/** Total probability of the outcomes matching `predicate`. */
export function probability(outcomes: readonly AttackOutcome[], predicate: (o: AttackOutcome) => boolean): number {
  return outcomes.reduce((sum, o) => sum + (predicate(o) ? o.p : 0), 0);
}

/** P(creature defeated). Detainment attacks still count here; they just award no MP. */
export const pKill = (outcomes: readonly AttackOutcome[]): number => probability(outcomes, o => o.killed);

/** P(at least `k` non-ally characters are untapped after the attack). */
export const pAtLeastUntapped = (k: number) => (outcomes: readonly AttackOutcome[]): number =>
  probability(outcomes, o => o.untapped >= k);

/** P(the named character is still untapped). */
export const pUntapped = (characterId: string) => (outcomes: readonly AttackOutcome[]): number =>
  probability(outcomes, o => o.fates[characterId] === 'untapped');

/** P(the named character is eliminated). */
export const pEliminated = (characterId: string) => (outcomes: readonly AttackOutcome[]): number =>
  probability(outcomes, o => o.fates[characterId] === 'eliminated');

/** Distribution of the untapped count: index k holds P(exactly k untapped). */
export function untappedDistribution(outcomes: readonly AttackOutcome[]): number[] {
  const dist: number[] = [];
  for (const o of outcomes) dist[o.untapped] = (dist[o.untapped] ?? 0) + o.p;
  return Array.from(dist, p => p ?? 0);
}

/** What the MP swing is made of. */
export interface MpValuation {
  /** Kill MP the creature awards the defender (0 for detainment). */
  readonly creatureMp: number;
  /** MP the defender loses when this character is eliminated (its own + items). */
  readonly lossOnElimination: (characterId: string) => number;
  /**
   * Value of having k untapped characters left: what those taps can play at
   * the site. Optional; omit to price combat alone.
   */
  readonly valueOfTaps?: (untapped: number) => number;
}

/** E[MP swing for the defender] = kill MP − losses + option value of taps left. */
export function expectedMp(outcomes: readonly AttackOutcome[], valuation: MpValuation): number {
  let total = 0;
  for (const o of outcomes) {
    let v = o.killed ? valuation.creatureMp : 0;
    for (const [id, fate] of Object.entries(o.fates)) {
      if (fate === 'eliminated') v -= valuation.lossOnElimination(id);
    }
    v += valuation.valueOfTaps?.(o.untapped) ?? 0;
    total += o.p * v;
  }
  return total;
}

// ---------------------------------------------------------------------------
// Resolving a fully specified attack.
// ---------------------------------------------------------------------------

const SEVERITY: Readonly<Record<CharacterFate, number>> = { untapped: 0, tapped: 1, wounded: 2, eliminated: 3 };

/** A strike outcome never improves a character: a wounded character who parries stays wounded. */
function worse(a: CharacterFate, b: CharacterFate): CharacterFate {
  return SEVERITY[a] >= SEVERITY[b] ? a : b;
}

function fateOf(status: CardStatus): CharacterFate {
  if (status === CardStatus.Untapped) return 'untapped';
  if (status === CardStatus.Inverted) return 'wounded';
  return 'tapped';
}

/** One strike with every modifier fixed: who, how, supports and allocated excess −1s. */
interface ResolvedStrike {
  readonly target: StrikeTarget;
  readonly mode: FaceMode;
  readonly supportCount: number;
  readonly excessStrikes: number;
}

function strikeDistribution(strike: ResolvedStrike, profile: AttackProfile, cardPool: CardPool): StrikeOutcome[] {
  const stay = strike.mode === 'stay-untapped';
  return strikeOutcomes(
    {
      need: needAgainst(strike.target, cardPool, profile.strikeProwess, {
        stayUntapped: stay,
        supportCount: strike.supportCount,
        excessStrikes: strike.excessStrikes,
      }),
      tapMode: stay ? 'tie-only' : 'always',
      bestOfTwo: false,
      bodyPenalty: 0,
    },
    {
      creatureBody: profile.creatureBody,
      detainment: profile.detainment,
      characterBody: bodyOf(strike.target, cardPool),
      alreadyWounded: strike.target.status === CardStatus.Inverted,
      bodyCheckModifier: profile.bodyCheckModifier,
    },
  );
}

/** Exact product distribution over independent strikes, merged by joint state. */
function resolve(
  roster: readonly StrikeTarget[],
  profile: AttackProfile,
  cardPool: CardPool,
  strikes: readonly ResolvedStrike[],
  supporters: ReadonlySet<string>,
): AttackOutcome[] {
  const allies = new Set(roster.filter(t => t.isAlly).map(t => t.instanceId as string));
  const base: Record<string, CharacterFate> = {};
  for (const t of roster) {
    const id = t.instanceId as string;
    base[id] = supporters.has(id) ? worse(fateOf(t.status), 'tapped') : fateOf(t.status);
  }

  let states = new Map<string, { p: number; killed: boolean; fates: Record<string, CharacterFate> }>();
  states.set('', { p: 1, killed: true, fates: base });
  for (const strike of strikes) {
    const id = strike.target.instanceId as string;
    const dist = strikeDistribution(strike, profile, cardPool);
    const next = new Map<string, { p: number; killed: boolean; fates: Record<string, CharacterFate> }>();
    for (const state of states.values()) {
      for (const o of dist) {
        const fates = { ...state.fates, [id]: worse(state.fates[id], o.character) };
        const killed = state.killed && o.strike === 'defeated';
        const key = `${killed ? 1 : 0}|${Object.values(fates).join(',')}`;
        const prior = next.get(key);
        if (prior) prior.p += state.p * o.p;
        else next.set(key, { p: state.p * o.p, killed, fates });
      }
    }
    states = next;
  }

  return [...states.values()].map(s => ({
    ...s,
    untapped: Object.entries(s.fates).filter(([id, f]) => f === 'untapped' && !allies.has(id)).length,
  }));
}

// ---------------------------------------------------------------------------
// The attacker's completion of a defence plan.
// ---------------------------------------------------------------------------

/** All k-element subsets of `items`. */
function combinations<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (items.length < k) return [];
  const [head, ...tail] = items;
  return [...combinations(tail, k - 1).map(c => [head, ...c]), ...combinations(tail, k)];
}

/**
 * The outcome distribution of `plan`, with whatever the defence left open
 * completed by the attacker to minimise `objective`.
 *
 * Left open are (CoE 3.ii–3.iv.2):
 * - strikes beyond the defence's assignments, which the attacker places on
 *   unassigned characters — untapped ones first, then tapped or wounded;
 * - excess strikes (more strikes than characters), each a −1 the attacker
 *   allocates to a strike. TODO: the attacker may split them; this version
 *   puts them all on one strike, which is usually what hurts most.
 */
export function attackOutcomes(
  roster: readonly StrikeTarget[],
  profile: AttackProfile,
  plan: DefencePlan,
  cardPool: CardPool,
  objective: Objective,
): AttackOutcome[] {
  const byId = new Map(roster.map(t => [t.instanceId as string, t]));
  const assigned = new Set(plan.assignments.map(a => a.characterId));
  const supporters = new Set(plan.assignments.flatMap(a => a.supporters));

  const defended: Omit<ResolvedStrike, 'excessStrikes'>[] = plan.assignments.map(a => ({
    target: byId.get(a.characterId)!,
    mode: a.mode,
    supportCount: a.supporters.length,
  }));

  const open = roster.filter(t => !assigned.has(t.instanceId as string) && !supporters.has(t.instanceId as string));
  const openUntapped = open.filter(t => t.status === CardStatus.Untapped);
  const openOther = open.filter(t => t.status !== CardStatus.Untapped);
  const remaining = Math.max(0, profile.strikes - plan.assignments.length);
  const excess = Math.max(0, profile.strikes - roster.length);
  const placed = Math.min(remaining, open.length);

  // The attacker must strike untapped characters before tapped ones.
  const fromUntapped = Math.min(placed, openUntapped.length);
  const fromOther = placed - fromUntapped;
  const untappedPicks = combinations(openUntapped, fromUntapped);
  const otherPicks = combinations(openOther, fromOther);

  let worst: AttackOutcome[] | null = null;
  let worstValue = Infinity;
  for (const u of untappedPicks) {
    for (const o of otherPicks) {
      // An attacker-assigned untapped character still chooses fight or stay; the
      // defence would pick per objective. TODO: enumerate; fight is the default.
      const attackerStrikes = [...u, ...o].map(target => ({ target, mode: 'fight' as FaceMode, supportCount: 0 }));
      const all = [...defended, ...attackerStrikes];
      const excessTargets = excess > 0 ? all.map((_, i) => i) : [-1];
      for (const onto of excessTargets) {
        const strikes = all.map((s, i) => ({ ...s, excessStrikes: i === onto ? excess : 0 }));
        const outcomes = resolve(roster, profile, cardPool, strikes, supporters);
        const value = objective(outcomes);
        if (value < worstValue) {
          worstValue = value;
          worst = outcomes;
        }
      }
    }
  }
  return worst ?? resolve(roster, profile, cardPool, [], supporters);
}

// ---------------------------------------------------------------------------
// The defence's search.
// ---------------------------------------------------------------------------

/**
 * Every defence plan worth considering for one attack.
 *
 * The defence assigns strikes to as many untapped characters and allies as it
 * can (leaving a strike to the attacker is never better in the minimal setup),
 * picks fight or stay-untapped for each untapped character, and lets each spare
 * untapped character either sit out or support one assigned strike.
 *
 * Size: C(untapped, n) · 2ⁿ · (n+1)^spare — tens of thousands for a large
 * company, so `bestPlan` only enumerates it whole within
 * {@link EXHAUSTIVE_PLAN_BUDGET} and places support greedily beyond that.
 */
export function defencePlans(
  roster: readonly StrikeTarget[],
  profile: AttackProfile,
  search: PlanSearch = {},
): DefencePlan[] {
  const untapped = roster.filter(t => t.status === CardStatus.Untapped);
  const n = Math.min(profile.strikes, untapped.length);
  const plans: DefencePlan[] = [];

  for (const facing of combinations(untapped, n)) {
    const facingIds = new Set(facing.map(t => t.instanceId as string));
    // TODO(rules): confirm whether allies may support; characters only for now.
    const spare = search.support === false
      ? []
      : untapped.filter(t => !facingIds.has(t.instanceId as string) && !t.isAlly);

    for (let modeMask = 0; modeMask < 1 << n; modeMask++) {
      // Allies cannot take the stay-untapped option (mirrors `sequence.ts`).
      if (facing.some((t, i) => t.isAlly && (modeMask >> i) & 1)) continue;

      // Each spare character: −1 = sits out, i = supports facing[i].
      const choices = spare.map(() => -1);
      for (;;) {
        plans.push({
          assignments: facing.map((t, i) => ({
            characterId: t.instanceId as string,
            mode: (modeMask >> i) & 1 ? 'stay-untapped' : 'fight',
            supporters: spare.filter((_, s) => choices[s] === i).map(s => s.instanceId as string),
          })),
        });
        let s = 0;
        while (s < choices.length && choices[s] === n - 1) choices[s++] = -1;
        if (s === choices.length) break;
        choices[s]++;
      }
    }
  }
  return plans;
}

/** Identity of a joint state, for merging equal branches. */
function stateKey(o: AttackOutcome): string {
  return `${o.killed ? 1 : 0}|${Object.entries(o.fates).map(([id, f]) => `${id}:${f}`).join(',')}`;
}

/**
 * Most defence plans `bestPlan` enumerates exhaustively. Beyond it the support
 * taps are placed greedily instead (see {@link bestPlan}).
 *
 * The exhaustive search grows as (n+1)^spare: seven untapped characters facing
 * a four-strike attack is 35 · 16 · 5³ = 70 000 plans, and `attacksOutcomes`
 * re-plans every reachable condition of the company for each further attack.
 * That made one organization decision of a large company take minutes and
 * the AI look hung (game my75cn8o-vbz2wg, turn 7).
 */
export const EXHAUSTIVE_PLAN_BUDGET = 2000;

/** How many plans {@link defencePlans} would return, without building them. */
export function defencePlanCount(
  roster: readonly StrikeTarget[],
  profile: AttackProfile,
  search: PlanSearch = {},
): number {
  const untapped = roster.filter(t => t.status === CardStatus.Untapped);
  const n = Math.min(profile.strikes, untapped.length);
  let count = 0;
  for (const facing of combinations(untapped, n)) {
    const facingIds = new Set(facing.map(t => t.instanceId as string));
    const spare = search.support === false
      ? 0
      : untapped.filter(t => !facingIds.has(t.instanceId as string) && !t.isAlly).length;
    const allies = facing.filter(t => t.isAlly).length;
    count += 2 ** (n - allies) * (n + 1) ** spare;
  }
  return count;
}

type Scored = { plan: DefencePlan; outcomes: AttackOutcome[]; value: number };

/**
 * The defence plan that maximises `objective` against an adversarial completion.
 *
 * Exhaustive while the plan space fits {@link EXHAUSTIVE_PLAN_BUDGET}. Above
 * it, the assignments and fight/stay modes are still searched exactly, but
 * without support; each spare untapped character is then offered, one at a
 * time, as a supporter of every assigned strike and kept where it raises the
 * objective most (or left sitting out). That is (n+1) evaluations per spare
 * character instead of a factor of (n+1).
 */
export function bestPlan(
  roster: readonly StrikeTarget[],
  profile: AttackProfile,
  cardPool: CardPool,
  objective: Objective,
  search: PlanSearch = {},
): { readonly plan: DefencePlan; readonly outcomes: AttackOutcome[]; readonly value: number } {
  const score = (plan: DefencePlan): Scored => {
    const outcomes = attackOutcomes(roster, profile, plan, cardPool, objective);
    return { plan, outcomes, value: objective(outcomes) };
  };
  const exhaustive = (plans: readonly DefencePlan[]): Scored => {
    let best: Scored | null = null;
    for (const plan of plans) {
      const scored = score(plan);
      if (!best || scored.value > best.value) best = scored;
    }
    return best!;
  };

  if (search.support === false || defencePlanCount(roster, profile, search) <= EXHAUSTIVE_PLAN_BUDGET) {
    return exhaustive(defencePlans(roster, profile, search));
  }

  let best = exhaustive(defencePlans(roster, profile, { ...search, support: false }));
  const facing = new Set(best.plan.assignments.map(a => a.characterId));
  const spare = roster.filter(t =>
    t.status === CardStatus.Untapped && !t.isAlly && !facing.has(t.instanceId as string));
  for (const supporter of spare) {
    const id = supporter.instanceId as string;
    let improved: Scored | null = null;
    for (let i = 0; i < best.plan.assignments.length; i++) {
      const candidate = score({
        assignments: best.plan.assignments.map((a, j) =>
          j === i ? { ...a, supporters: [...a.supporters, id] } : a),
      });
      if (candidate.value > (improved?.value ?? best.value)) improved = candidate;
    }
    if (improved) best = improved;
  }
  return best;
}

/**
 * Several attacks in order (a site's automatic attacks), re-planning each one
 * from every reachable condition of the company.
 *
 * Greedy across attacks: each attack's plan maximises `objective` on its own
 * outcomes, not on the end state. Eliminated characters leave the roster;
 * the others carry their tapped/wounded status into the next attack. `killed`
 * means every attack was defeated.
 */
export function attacksOutcomes(
  roster: readonly StrikeTarget[],
  attacks: readonly AttackProfile[],
  cardPool: CardPool,
  objective: Objective,
  search: PlanSearch = {},
): AttackOutcome[] {
  const STATUS: Record<Exclude<CharacterFate, 'eliminated'>, CardStatus> = {
    untapped: CardStatus.Untapped,
    tapped: CardStatus.Tapped,
    wounded: CardStatus.Inverted,
  };
  const initial: AttackOutcome = {
    p: 1,
    killed: true,
    fates: Object.fromEntries(roster.map(t => [t.instanceId as string, fateOf(t.status)])),
    untapped: roster.filter(t => !t.isAlly && t.status === CardStatus.Untapped).length,
  };
  let states: AttackOutcome[] = [initial];
  for (const profile of attacks) {
    const next = new Map<string, AttackOutcome>();
    for (const state of states) {
      const living = roster
        .filter(t => state.fates[t.instanceId as string] !== 'eliminated')
        .map(t => ({ ...t, status: STATUS[state.fates[t.instanceId as string] as keyof typeof STATUS] }));
      if (living.length === 0) {
        next.set(stateKey(state), state);
        continue;
      }
      const { outcomes } = bestPlan(living, profile, cardPool, objective, search);
      for (const o of outcomes) {
        const merged: AttackOutcome = {
          p: state.p * o.p,
          killed: state.killed && o.killed,
          fates: { ...state.fates, ...o.fates },
          untapped: o.untapped,
        };
        const key = stateKey(merged);
        const prior = next.get(key);
        next.set(key, prior ? { ...prior, p: prior.p + merged.p } : merged);
      }
    }
    states = [...next.values()];
  }
  return states;
}
