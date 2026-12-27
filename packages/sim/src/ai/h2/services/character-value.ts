/**
 * @module ai/h2/services/character-value
 *
 * What tapping or losing a character forgoes, beyond the marshalling points
 * that leave with it.
 *
 * This is the `hand` shadow-price pattern of §3.5 generalised to characters:
 * one number, one owner, subtracted by every consumer. The argument transfers
 * exactly — if `combat` privately guesses what a character is worth while
 * `factions` privately guesses whether he is available, the two will answer
 * inconsistently, and that inconsistency *is* the weight soup this design
 * exists to remove.
 *
 * It fixes a defect that has been recorded on every `combat` evaluation since
 * P1: a tap cost 0.3 for everyone. An influence attempt requires an **untapped**
 * character with enough free direct influence (`reducer-site.ts` validates
 * exactly that), so tapping the one character who could have attempted a
 * faction forfeits the whole attempt — which is worth far more than 0.3.
 *
 * The same understatement applies to the company's *last* untapped body. A
 * resource play — item, ally, faction, permanent event — needs an untapped
 * character to carry or control it (`reducer-site.ts` gates every one of
 * them on it), so tapping the character who would have been the company's
 * only remaining actor forfeits every resource still in hand, not one tap's
 * worth of tempo. `denial` already prices exactly this from the *attacking*
 * seat — tapping an opponent's characters out of their site phase — through
 * `deniedPlayMp`; this is the same accounting turned on the player's own
 * roster and hand, which the attacking side never gets to see.
 *
 * The price is a **reservation value**: computed from the standing and the
 * roster, never from the consumer's decision. That is what keeps the services
 * a DAG — `combat` subtracts this number without `factions` ever being asked
 * about the combat.
 */

import { CardStatus, Phase } from '@meccg/shared';
import type { CardDefinition, CardInstanceId, CompanyId, PlayerView } from '@meccg/shared';
import { memoizeOnFirst } from '../core/memo.js';
import { pAtLeast, pAtMost } from '../core/dice.js';
import type { MpDelta, MpSource } from '../core/tsd.js';
import type { Tunables } from '../core/tunables.js';
import type { Standing } from './standing.js';
import type { Budget, CharacterBudget } from './budget.js';
import { computeBudget } from './budget.js';
import { kindOf } from './beliefs.js';

/** A price with the reason it is what it is. */
export interface CharacterPrice {
  /** The cost in TSD. */
  readonly tsd: number;
  /** Why, for the rationale that spends it. */
  readonly reason: string;
}

/** What a character is worth keeping untapped and alive. */
export interface CharacterValue {
  /** What tapping this character forgoes this turn. */
  tapCost(instanceId: CardInstanceId): CharacterPrice;
  /** What losing it forgoes beyond its own marshalling points. */
  lossCost(instanceId: CardInstanceId): CharacterPrice;
  /**
   * What removing it from play costs in full, as a positive TSD magnitude:
   * the marshalling points that leave with it (its own, its items' and its
   * allies', through `standing`) plus {@link lossCost}. The price a forced
   * removal — the CoE 3.47 general-influence overflow — charges.
   */
  removalCost(instanceId: CardInstanceId): number;
  /**
   * What handing this character `added` more corruption points is worth, in
   * TSD — the rise in the odds of failing a check, times what failing costs.
   */
  corruptionRisk(instanceId: CardInstanceId, added: number): CharacterPrice;
  /**
   * What taking `removed` corruption points *off* this character is worth.
   *
   * The mirror of {@link corruptionRisk} and deliberately a separate method
   * rather than a negative argument: both return a positive magnitude, so a
   * caller reading one cannot accidentally spend the other with the wrong sign.
   */
  corruptionRelief(instanceId: CardInstanceId, removed: number): CharacterPrice;
  /**
   * What forcing a corruption check on this character *right now*, at its
   * current corruption total, costs — the odds of failing it as it stands,
   * times what failing costs. Unlike {@link corruptionRisk}, this is not a
   * delta: transferring or storing an item (CoE 2.II.4.1, 2.II.5) enqueues a
   * check on the bearer whether or not the action changed how many
   * corruption points they carry, so the whole failing band is chargeable,
   * not just a widening of it.
   *
   * `modifier` is the check's own modifier as the card declares it (Vilya
   * tw-358: "Elrond makes a corruption check modified by -3"): a check fails
   * on a roll that, *plus* the modifier, is at most the corruption total, so a
   * negative modifier widens the failing band by its size.
   */
  checkRisk(instanceId: CardInstanceId, modifier?: number): CharacterPrice;
  /**
   * What a +`boost` on a corruption check already pending against this
   * character is worth, when the engine publishes its 2d6 `need` (the roll
   * must be at least that): the mass the bonus moves out of the failing band,
   * times what failing costs. The support tap and A Friend or Three (tw-189)
   * are both this question.
   */
  checkBoost(instanceId: CardInstanceId, need: number, boost: number): CharacterPrice;
}

/** The company a character belongs to, if any. */
function companyOf(view: PlayerView, instanceId: CardInstanceId): CompanyId | null {
  const company = view.self.companies.find(c => c.characters.includes(instanceId));
  return company ? company.id : null;
}

/**
 * Build the service.
 *
 * Two things are priced beyond the flat tempo, and both are rule-derived
 * rather than tuned:
 *
 * - **Influence forfeited by tapping.** Only an untapped character may attempt
 *   an influence check, so tapping the company's best influencer costs what
 *   that attempt was worth. The attempt's value is bounded by what a faction
 *   point is worth *in this standing* — zero at the half-total cap, in which
 *   case tapping him costs nothing extra after all.
 * - **Followers lost with their holder.** A character carrying followers holds
 *   them with direct influence; losing him reverts them to the general
 *   influence pool, and the mind that reverts is a hard number the budget
 *   already knows.
 * - **Resource plays forfeited by emptying the company.** Tapping the
 *   company's last untapped body forfeits every resource card still in hand
 *   that needed one, not only an influence attempt — priced the same way
 *   `denial` prices it from the other side of the table, through the shared
 *   `deniedPlayMp` tunable so the two seats never disagree about what a site
 *   phase is worth.
 */
function buildComputeCharacterValue(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  standing: Standing,
  tunables: Tunables,
  budget: Budget = computeBudget(view, cardPool),
): CharacterValue {
  /**
   * Whether this company's site phase is still ahead of it this turn — the only
   * window a tap can take an influence attempt or a resource play out of.
   *
   * Outside it, a tap forfeits neither: on the opponent's turn and at the end
   * of our own, the untap phase comes before our next site phase; and once the
   * company's site is tapped, its play there has already been made. Charging
   * the site phase anyway priced a corruption-check support at a whole denied
   * resource play, and the agent supported 0–31% of the checks humans
   * supported 36–63% of (need 4–7).
   */
  const sitePhaseAhead = (companyId: CompanyId): boolean => {
    if (tunables.selfDenialSitePhaseOnly <= 0) return true;
    if (view.activePlayer !== view.self.id) return false;
    const phase = view.phaseState.phase;
    if (phase === Phase.EndOfTurn) return false;
    if (phase !== Phase.Site) return true;
    const company = view.self.companies.find(c => c.id === companyId);
    return company?.currentSite?.status !== CardStatus.Tapped;
  };

  const priceOfInfluence = (character: CharacterBudget): number => {
    if (character.freeDirectInfluence <= 0) return 0;
    const companyId = companyOf(view, character.instanceId);
    if (!companyId || !sitePhaseAhead(companyId)) return 0;
    // Only the best influencer's tap forfeits an attempt — if someone else can
    // make the same check, tapping this one costs the tempo and no more.
    const best = budget.bestInfluencerIn(companyId);
    if (!best || best.instanceId !== character.instanceId) return 0;
    // And the attempt is only worth forfeiting if faction points are worth
    // anything: at the half-total cap this whole term is correctly zero.
    return standing.marginal.faction * tunables.influenceTapCost;
  };

  // Resource cards actually held — known exactly, unlike `denial`'s belief
  // about the opponent's hand, because this is our own.
  const heldResourceCards = view.self.hand
    .filter(card => kindOf(cardPool[card.definitionId]) === 'resource')
    .length;

  /**
   * What tapping this character costs in resource plays it takes with it.
   *
   * Marginal, the same way `denial` is: tapping the third of four untapped
   * characters when only one resource card is held denies nothing, because
   * the other two are still free to play it. Only the tap that actually
   * drops the company's untapped count below what is held in hand is
   * charged — which is exactly the tap that leaves nobody free to act.
   */
  const priceOfSelfDenial = (character: CharacterBudget): number => {
    if (heldResourceCards <= 0) return 0;
    const companyId = companyOf(view, character.instanceId);
    if (!companyId || !sitePhaseAhead(companyId)) return 0;
    const untappedBefore = budget.untappedIn(companyId).length;
    const denied = Math.min(untappedBefore, heldResourceCards) - Math.min(untappedBefore - 1, heldResourceCards);
    if (denied <= 0) return 0;
    // What forfeiting `deniedPlayMp` of our own resource points costs, through
    // `standing` so it picks up the doubling and the diversity cap — denying
    // ourselves a play in a source already capped is correctly worth nothing.
    return standing.tsd - standing.tsdAfter({ item: -tunables.deniedPlayMp });
  };

  /** Everything that leaves play with a character: its points and its items'. */
  const lossDelta = (instanceId: CardInstanceId): MpDelta => {
    const delta: Record<string, number> = {};
    const character = view.self.characters[instanceId];
    if (!character) return delta;
    const add = (definitionId: string): void => {
      const fields = cardPool[definitionId] as unknown as
        { marshallingPoints?: number; marshallingCategory?: string } | undefined;
      const points = fields?.marshallingPoints ?? 0;
      if (points === 0) return;
      const source = (fields?.marshallingCategory ?? 'misc') as MpSource;
      delta[source] = (delta[source] ?? 0) - points;
    };
    add(character.definitionId);
    for (const item of character.items) add(item.definitionId);
    for (const ally of character.allies) add(ally.definitionId);
    return delta;
  };

  /** The flat cost of losing a character, shared by both consumers below. */
  const lossCostOf = (instanceId: CardInstanceId): CharacterPrice => {
    const character = budget.characters[instanceId as string];
    if (!character) return { tsd: tunables.eliminationTempoCost, reason: 'flat cost — character not in play' };
    const inPlay = view.self.characters[instanceId];
    const followerMind = (inPlay?.followers ?? []).reduce((sum, id) => {
      const follower = budget.characters[id as string];
      return sum + (follower ? follower.mind : 0);
    }, 0);
    if (followerMind === 0) {
      return { tsd: tunables.eliminationTempoCost, reason: 'flat cost — no followers revert' };
    }
    return {
      tsd: tunables.eliminationTempoCost + followerMind * tunables.revertedMindCost,
      reason: `flat cost plus ${followerMind} mind of followers reverting to the general influence pool`,
    };
  };

  // A positive magnitude, like every other price this service returns: the
  // marshalling points that would leave play plus what losing the character
  // costs beyond them.
  const onFailureOf = (instanceId: CardInstanceId): number =>
    (standing.tsd - standing.tsdAfter(lossDelta(instanceId))) + lossCostOf(instanceId).tsd;

  return {
    corruptionRisk(instanceId: CardInstanceId, added: number): CharacterPrice {
      const character = view.self.characters[instanceId];
      if (!character || added <= 0) return { tsd: 0, reason: 'no corruption added' };
      // A corruption check succeeds on a roll *above* the character's
      // corruption points (`corruption-check`, CoE 7.1), so more points means
      // a wider failing band. The rise is what carrying this card costs.
      const before = character.effectiveStats.corruptionPoints;
      const deltaFail = pAtMost(before + added) - pAtMost(before);
      if (deltaFail <= 0) return { tsd: 0, reason: 'the failing band is already as wide as it gets' };
      const onFailure = onFailureOf(instanceId);
      // The widening costs only on checks that actually come, so it is
      // weighted by how many the bearer is expected to face
      // (`corruptionCheckExposure`). At one certain check, Orcrist on Círdan
      // (4 → 6) cost 11.2 against a 6.0 gain, and the AI passed on item plays
      // the human made in 42 recorded site windows (mvjfm7kj-gi2ve3 seq 455).
      const exposure = tunables.corruptionCheckExposure;
      return {
        tsd: deltaFail * onFailure * exposure,
        reason: `corruption ${before} → ${before + added} widens the failing band by `
          + `${(deltaFail * 100).toFixed(1)}%, against ${onFailure.toFixed(1)} tsd lost if it fails`
          + (exposure !== 1 ? `, at ${exposure} expected check(s)` : ''),
      };
    },

    corruptionRelief(instanceId: CardInstanceId, removed: number): CharacterPrice {
      const character = view.self.characters[instanceId];
      if (!character || removed <= 0) return { tsd: 0, reason: 'no corruption removed' };
      const before = character.effectiveStats.corruptionPoints;
      const after = Math.max(0, before - removed);
      const deltaFail = pAtMost(before) - pAtMost(after);
      if (deltaFail <= 0) return { tsd: 0, reason: 'he was not going to fail a check on this' };
      const onFailure = onFailureOf(instanceId);
      return {
        tsd: deltaFail * onFailure,
        reason: `corruption ${before} → ${after} narrows the failing band by `
          + `${(deltaFail * 100).toFixed(1)}%, against ${onFailure.toFixed(1)} tsd lost if it fails`,
      };
    },

    checkRisk(instanceId: CardInstanceId, modifier = 0): CharacterPrice {
      const character = view.self.characters[instanceId];
      if (!character) return { tsd: 0, reason: 'character not in play' };
      const corruption = character.effectiveStats.corruptionPoints;
      const pFail = pAtMost(corruption - modifier);
      if (pFail <= 0) return { tsd: 0, reason: 'corruption is low enough that the check cannot fail' };
      const onFailure = onFailureOf(instanceId);
      const at = modifier === 0 ? `${corruption}` : `${corruption}, modified by ${modifier},`;
      return {
        tsd: pFail * onFailure,
        reason: `a check at corruption ${at} fails ${(pFail * 100).toFixed(1)}% of the time, `
          + `against ${onFailure.toFixed(1)} tsd lost if it fails`,
      };
    },

    checkBoost(instanceId: CardInstanceId, need: number, boost: number): CharacterPrice {
      if (!view.self.characters[instanceId]) return { tsd: 0, reason: 'character not in play' };
      const averted = pAtLeast(need - boost) - pAtLeast(need);
      if (averted <= 0) return { tsd: 0, reason: `a check needing ${need} cannot be helped by +${boost}` };
      const onFailure = onFailureOf(instanceId);
      return {
        tsd: averted * onFailure,
        reason: `+${boost} on a check needing ${need} saves ${(averted * 100).toFixed(1)}% of the time, `
          + `against ${onFailure.toFixed(1)} tsd lost if it fails`,
      };
    },

    tapCost(instanceId: CardInstanceId): CharacterPrice {
      const character = budget.characters[instanceId as string];
      if (!character) return { tsd: tunables.tapTempoCost, reason: 'flat tempo — character not in play' };
      if (!character.untapped) return { tsd: 0, reason: 'already tapped or wounded — nothing more is forgone' };
      const influence = priceOfInfluence(character);
      const denial = priceOfSelfDenial(character);
      if (influence <= 0 && denial <= 0) {
        return { tsd: tunables.tapTempoCost, reason: 'flat tempo — no influence attempt or resource play is forfeited' };
      }
      const reasons: string[] = [];
      if (influence > 0) {
        reasons.push(`the influence attempt forfeited — ${character.freeDirectInfluence} free direct influence, `
          + `and a faction point is worth ${standing.marginal.faction} here`);
      }
      if (denial > 0) {
        reasons.push(`the last untapped company member able to play a resource card, of ${heldResourceCards} held`);
      }
      return {
        tsd: tunables.tapTempoCost + influence + denial,
        reason: `flat tempo plus ${reasons.join(' and ')}`,
      };
    },

    lossCost: lossCostOf,
    removalCost: onFailureOf,
  };
}

/**
 * Build the service, once per position.
 *
 * The registry asks every module about every candidate on a decision and hands
 * them all the same view, so this would otherwise be rebuilt once per
 * candidate for an answer that cannot differ. See `core/memo`.
 */
export const computeCharacterValue = memoizeOnFirst(buildComputeCharacterValue);
