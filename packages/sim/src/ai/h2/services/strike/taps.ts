/**
 * @module ai/h2/services/strike/taps
 *
 * What a site's automatic attacks leave of a company's taps — shared by
 * `travel` (is the site worth entering?) and `organization` (can this roster
 * serve a goal there at all?).
 *
 * A character who faces a strike taps to fight it unless he takes the −3 for
 * staying untapped (CoE 3.iv), and the attacker assigns whatever strikes the
 * defender leaves over, so every strike lands on an untapped character while
 * one remains. Without this, a lone Boromir II at The Lonely Mountain priced
 * his Enruned Shield as playable behind the Dragon's single strike — but the
 * only character who could tap for it had to tap to face the Dragon first, so
 * entering was all risk and no reward (game mvj4blbj-kkinem, turn 64).
 *
 * The answer is a distribution, not a count. The first version kept a tap
 * only when even a roll of 2 at −3 could not lose the strike, which priced a
 * 58% chance of keeping a tap as 0%. Here the defence picks, per attack, the
 * plan (who faces which strike, fight or stay untapped) that maximises its
 * goal, and `plan.ts` gives the exact odds of every number of taps left.
 *
 * Keeping a tap is not free: staying untapped is −3, and the character who
 * takes it is wounded more often. `playsNetOfRisk` is the form a valuation
 * should use — it picks the plan on plays *minus* harm, and credits only what
 * that plan gains over facing the attacks purely to limit harm.
 */

import { CardStatus } from '@meccg/shared';
import type { CardDefinition } from '@meccg/shared';
import { attacksOutcomes, pAtLeastUntapped, untappedDistribution } from './plan.js';
import type { AttackOutcome, Objective } from './plan.js';
import type { CharacterFate } from './strike-model.js';
import type { StrikeTarget } from './prowess.js';
import type { AttackProfile } from './sequence.js';

/** What the defence plays the automatic attacks for. */
export type TapGoal =
  /** As many taps left as possible on average: the plays a site offers, in value order. */
  | 'most-taps'
  /** At least one tap left: a site worked by a single play or influence attempt. */
  | 'any-tap';

const OBJECTIVES: Readonly<Record<TapGoal, Objective>> = {
  'most-taps': (outcomes: readonly AttackOutcome[]) => outcomes.reduce((sum, o) => sum + o.p * o.untapped, 0),
  'any-tap': pAtLeastUntapped(1),
};

/** Bounded memo: the same roster meets the same site many times in one decision. */
const cache = new Map<string, readonly number[]>();
const netCache = new Map<string, NetPlays>();
const CACHE_LIMIT = 2000;

function keyOf(roster: readonly StrikeTarget[], attacks: readonly AttackProfile[], goal: TapGoal): string {
  const who = roster.map(t => `${t.definitionId}:${t.prowess}:${t.status}:${t.isAlly ? 1 : 0}`).join('|');
  const what = attacks
    .map(a => `${a.strikes}x${a.strikeProwess}/${a.creatureBody ?? '-'}/${a.detainment ? 1 : 0}/${a.bodyCheckModifier}`)
    .join('|');
  return `${goal}#${who}#${what}`;
}

/**
 * The odds of each number of untapped characters (allies not counted) once
 * `attacks` have been faced in order: index k holds P(exactly k untapped).
 *
 * With no attacks this is certainty at the roster's current untapped count.
 */
export function untappedOdds(
  roster: readonly StrikeTarget[],
  attacks: readonly AttackProfile[],
  cardPool: Readonly<Record<string, CardDefinition>>,
  goal: TapGoal = 'most-taps',
): readonly number[] {
  const key = keyOf(roster, attacks, goal);
  const hit = cache.get(key);
  if (hit) return hit;
  // Support never adds an untapped character, so neither goal searches it.
  const odds = untappedDistribution(attacksOutcomes(roster, attacks, cardPool, OBJECTIVES[goal], { support: false }));
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, odds);
  return odds;
}

/**
 * The old rule, kept for the `exactTapOdds = 0` A/B arm: a tap survives only
 * when even a roll of 2 at −3 cannot lose the strike. The defender puts his
 * strongest characters up first; a character tapped by an earlier attack
 * stays tapped.
 */
export function untappedAfterAttacks(
  roster: readonly StrikeTarget[],
  attacks: readonly AttackProfile[],
): number {
  let untapped = roster
    .filter(t => !t.isAlly && t.status === CardStatus.Untapped)
    .map(t => t.prowess)
    .sort((a, b) => b - a);
  for (const attack of attacks) {
    const facing = untapped.slice(0, attack.strikes);
    const keepsTap = facing.filter(prowess => prowess - 3 + 2 >= attack.strikeProwess);
    untapped = [...keepsTap, ...untapped.slice(attack.strikes)].sort((a, b) => b - a);
  }
  return untapped.length;
}

/** P(at least `k` taps left). */
export function pTapsAtLeast(odds: readonly number[], k: number): number {
  return odds.slice(Math.max(0, k)).reduce((a, b) => a + b, 0);
}

/**
 * The likely number of taps left — the largest k reached at least half the
 * time. For labels, explanations and the yes/no questions that need one count.
 */
export function likelyTaps(odds: readonly number[]): number {
  for (let k = odds.length - 1; k > 0; k--) {
    if (pTapsAtLeast(odds, k) >= 0.5) return k;
  }
  return 0;
}

/** E[valueOf(k)] over the taps left, with k capped at `cap` (the taps the company has to spend). */
export function expectedOverTaps(odds: readonly number[], cap: number, valueOf: (taps: number) => number): number {
  return odds.reduce((sum, p, k) => sum + p * valueOf(Math.min(k, Math.max(0, cap))), 0);
}

/** Positive TSD cost of a character ending the attacks in `fate` (see `Defence.harmOf`). */
export type HarmPricer = (fate: CharacterFate, target: StrikeTarget) => number;

/** What the plays behind a site's attacks are worth once the risk of keeping taps is paid for. */
export interface NetPlays {
  /**
   * TSD to credit for the plays: E[plays − harm] under the best plan, less
   * E[−harm] under the plan that only limits harm. Never negative — the
   * harm-limiting plan is always available — and on the same footing as a
   * separately charged `Defence.harmFrom`, which prices that harm-limiting
   * plan, so `credited − harmFrom` is the value of entering.
   */
  readonly credited: number;
  /** Odds of each number of taps left under the chosen plan. */
  readonly odds: readonly number[];
}

/**
 * The plays a company can make behind `attacks`, net of the extra risk the
 * defence takes to keep the taps for them.
 *
 * `playValues[k]` is what k taps play (non-decreasing, `playValues[0] = 0`);
 * k beyond the array plays what the last entry does.
 */
export function playsNetOfRisk(
  roster: readonly StrikeTarget[],
  attacks: readonly AttackProfile[],
  cardPool: Readonly<Record<string, CardDefinition>>,
  playValues: readonly number[],
  harmOf: HarmPricer,
): NetPlays {
  const key = `${keyOf(roster, attacks, 'most-taps')}#${playValues.map(v => v.toFixed(4)).join(',')}`
    + `#${roster.map(t => ['tapped', 'wounded', 'eliminated'].map(f => harmOf(f as CharacterFate, t).toFixed(4)).join('/')).join('|')}`;
  const hit = netCache.get(key);
  if (hit) return hit;

  const byId = new Map(roster.map(t => [t.instanceId as string, t]));
  const initial = new Map(roster.map(t => [t.instanceId as string, fateOfStatus(t.status)]));
  const harmIn = (o: AttackOutcome): number => {
    let harm = 0;
    for (const [id, fate] of Object.entries(o.fates)) {
      if (fate !== initial.get(id)) harm += harmOf(fate, byId.get(id)!);
    }
    return harm;
  };
  const playsIn = (o: AttackOutcome): number =>
    playValues.length === 0 ? 0 : playValues[Math.min(o.untapped, playValues.length - 1)];

  const net: Objective = outcomes => outcomes.reduce((sum, o) => sum + o.p * (playsIn(o) - harmIn(o)), 0);
  const safe: Objective = outcomes => outcomes.reduce((sum, o) => sum - o.p * harmIn(o), 0);

  // Support can lower harm (a better roll for the struck character), so both
  // searches include it here.
  const best = attacksOutcomes(roster, attacks, cardPool, net);
  const safest = attacksOutcomes(roster, attacks, cardPool, safe);
  const result: NetPlays = {
    credited: Math.max(0, net(best) - safe(safest)),
    odds: untappedDistribution(best),
  };
  if (netCache.size >= CACHE_LIMIT) netCache.clear();
  netCache.set(key, result);
  return result;
}

function fateOfStatus(status: CardStatus): CharacterFate {
  if (status === CardStatus.Untapped) return 'untapped';
  if (status === CardStatus.Inverted) return 'wounded';
  return 'tapped';
}
