/**
 * @module ai/h2/services/organization
 *
 * One potential `Φ` over the whole **arrangement** — the partition of
 * characters into companies plus the follower assignment — per
 * `specs/2026-08-20-h2-organization-phase.md`.
 *
 * The `characters` module prices every shape action as a difference of one
 * scored number per arrangement:
 *
 * ```text
 * Φ(arrangement) = − Σ_c expectedHarm(roster_c, hazardSlots(|roster_c|))   (existing)
 *                + OpportunityValue(arrangement)              (new)
 * u(arrangement) = E[ W(tsd + X(arrangement), turn) ] − W(tsd, turn)
 * ```
 *
 * where `X(arrangement)` is the arrangement's outcome distribution: a
 * deterministic `−Σ harm` shift folded with one Bernoulli per assigned goal.
 * Because every arrangement maps to exactly one number `u`, the ranking over
 * shape actions is a potential *at the utility level*: any accepted change
 * strictly increases `u`, arrangements are finite, so no cycle is possible —
 * at any risk posture. The obvious alternative — scoring the *delta*
 * distribution through `standing.score` — provably cycles under a convex
 * (trailing) posture: a split has `E[Δ] ≈ 0` and `σ > 0`, so Jensen prices
 * the split *and* the merge back positive, a strict cycle created by the
 * risk machinery itself.
 *
 * Two conditions make `u` single-valued, both pinned by test: `valueOf` is
 * canonical — a function of the arrangement as a *set*, no dependence on
 * construction order or on which action asked — and both sides of every
 * comparison read the same position-fixed inputs (same typical attack, same
 * goal list, same commitment, same hand), guaranteed by `memoizeOnFirst`
 * producing one `Organization` per position.
 *
 * The goals are real, playable cards only — committed plans first, then
 * unserved hand opportunities from `services/opportunities` — and the
 * matching is injective over distinct cards. A spun-off company with no
 * distinct playable card behind it therefore adds exactly zero opportunity
 * while still moving the harm term: the "resources to play for all" gate
 * falls out as arithmetic, with no counting rule to tune.
 */

import { CardStatus, GENERAL_INFLUENCE, Race, isAvatarCharacter, isCharacterCard, isFactionCard, matchesContext } from '@meccg/shared';
import type { CardDefinition, CardInstanceId, FactionCard, PlayerView } from '@meccg/shared';
import { memoizeOnFirst } from '../core/memo.js';
import type { Outcome, Rationale, Standing } from '../core/types.js';
import type { Commitment } from '../core/plan.js';
import type { Tunables } from '../core/tunables.js';
import type { MpSource } from '../core/tsd.js';
import { pAtLeast } from '../core/dice.js';
import { leaf, node } from '../core/rationale.js';
import { automaticAttacksOf, computeDefence, hazardSlots } from './defence.js';
import { computeReach } from './reach.js';
import { enumerateGoalCandidates, routeProbabilityFor } from './opportunities.js';
import { rosterOf } from './strike/prowess.js';
import { likelyTaps, untappedAfterAttacks, untappedOdds } from './strike/taps.js';
import { allyLossOnArrival } from './ally-restriction.js';
import { unseenDeckCards } from './deck-reach.js';
import { computeCharacterValue } from './character-value.js';
import type { OwnDeckList } from '../../../types.js';

/**
 * Target assumed for a faction whose definition does not print one — the same
 * stand-in for missing card data `factions` uses, not a tunable.
 */
const DEFAULT_INFLUENCE_TARGET = 8;

/**
 * Faction context fields a character's own conditional direct-influence
 * effects gate on — the same shape `buildFactionCheckContext` builds in
 * `reducer-utils.ts`, minus the state-dependent `playableRegions`, which the
 * sim's `PlayerView` has no `GameState` to resolve.
 */
interface FactionCheckContext {
  readonly name: string;
  readonly race: string;
  readonly playableAt: readonly string[];
}

/**
 * Flattens a faction's `playableAt` entries the same way
 * `buildFactionPlayableAt` does, duplicated here because the sim only
 * imports the public `@meccg/shared` surface and that helper is an internal
 * engine function.
 */
function factionCheckContextOf(def: FactionCard): FactionCheckContext {
  return {
    name: def.name,
    race: def.race,
    playableAt: def.playableAt.map(entry =>
      ('region' in entry ? `region:${entry.region}`
        : 'any' in entry ? 'any'
          : 'site' in entry ? entry.site
            : entry.siteType)),
  };
}

/**
 * A character's own conditional direct-influence bonus against a specific
 * faction — Beorn (tw-126) "+2 direct influence against the Beornings
 * faction", Legolas (tw-168) the same against the Wood-elves.
 * `effectiveStats.directInfluence` never carries this: the engine resolves it
 * only once the faction being checked is known
 * (`legal-actions/site.ts`'s `dslDI`), so without asking for it separately
 * two DI-2 characters look interchangeable to the matching even when only
 * one of them actually fits the faction on offer — which is how a split can
 * send the wrong character to the wrong faction's site. Only the bearer's own
 * `stat-modifier` effects are read; ally- and player-scoped influence bonuses
 * are out of scope here, as they already are for `freeDirectInfluence`, and a
 * non-numeric (MathJS expression) value is skipped rather than evaluated.
 */
function factionDirectInfluenceBonus(charDef: CardDefinition, faction: FactionCheckContext): number {
  if (!isCharacterCard(charDef)) return 0;
  let bonus = 0;
  for (const effect of charDef.effects ?? []) {
    if (effect.type !== 'stat-modifier' || effect.stat !== 'direct-influence' || !effect.when) continue;
    if (typeof effect.value !== 'number') continue;
    if (matchesContext(effect.when, { reason: 'faction-influence-check', faction })) bonus += effect.value;
  }
  return bonus;
}

/**
 * Whether a roster is a company the engine will never let declare movement —
 * the shapes that are legal only while standing at a haven:
 *
 * - more than one leader (CoE 2.II.3.1.3, rule 3.26): a company holding two
 *   leaders cannot even declare haven-to-haven movement
 *   (`wouldViolateLeaderRestriction` in `organization-companies.ts`);
 * - a Ringwraith mixed with any non-Ringwraith character (CoE 2.II.2.1.R3,
 *   rule 3.07): moving takes the company away from its Darkhaven, so no
 *   destination is ever offered (`wouldViolateRingwraithComposition`).
 *
 * Such a company serves no goal anywhere but where it stands, which is what
 * makes the split that dissolves it worth something; without this the
 * matching credited a stranded company with every route it could never walk
 * and the agent kept it together for the whole game. Leadership is read from
 * the character's printed keywords and any item granting the `leader`
 * keyword, as the engine reads it; the permanent events that open extra
 * leader slots are not in the view and are not modelled.
 */
function isImmobileRoster(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  characterIds: readonly string[],
): boolean {
  let leaders = 0;
  let ringwraiths = 0;
  let others = 0;
  for (const id of characterIds) {
    const character = view.self.characters[id as CardInstanceId];
    const def = character ? cardPool[character.definitionId] : undefined;
    if (!def || !isCharacterCard(def)) continue;
    if (def.race === Race.Ringwraith) ringwraiths++;
    else others++;
    const grantsLeader = character.items.some(item => {
      const effects = (cardPool[item.definitionId] as unknown as
        { effects?: readonly { type: string; keyword?: string }[] } | undefined)?.effects ?? [];
      return effects.some(e => e.type === 'grant-keyword' && e.keyword === 'leader');
    });
    if ((def.keywords ?? []).includes('leader') || grantsLeader) leaders++;
  }
  return leaders > 1 || (ringwraiths > 0 && others > 0);
}

/**
 * The groups one `split-company` can peel off a roster: each character
 * together with everyone he holds by direct influence, transitively, as the
 * reducer moves them. Deduplicated, and excluding a group that is the whole
 * roster — splitting that off leaves the source empty, which the engine never
 * offers.
 */
function splitGroups(
  characterIds: readonly string[],
  controllerOf: (id: string) => string,
): Set<string>[] {
  const groups: Set<string>[] = [];
  const seen = new Set<string>();
  for (const splitter of characterIds) {
    const group = new Set<string>([splitter]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const id of characterIds) {
        if (!group.has(id) && group.has(controllerOf(id))) {
          group.add(id);
          grew = true;
        }
      }
    }
    if (group.size === characterIds.length) continue;
    const key = characterIds.filter(id => group.has(id)).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    groups.push(group);
  }
  return groups;
}

/** One MP-bearing thing the arrangement could be serving. */
export interface OrganizationGoal {
  /** Stable identity: the plan's own ID, or `opportunity/<card>@<site>`. */
  readonly id: string;
  /** Human-readable, e.g. `"play Hauberk at Isengard"`. */
  readonly label: string;
  /** The card whose play is the goal. */
  readonly cardInstanceId?: CardInstanceId;
  /** Where it has to happen. */
  readonly siteDefinitionId?: string;
  /**
   * Marginal TSD through `standing`. For a committed goal this is the plan's
   * own payoff, already net of site harm at commit time and frozen for the
   * turn. For an opportunity it is **gross**: the site's toll depends on who
   * walks in, so it is netted inside the matching against the serving
   * company's roster — shape-dependence belongs to the arrangement, never to
   * the goal list, or the potential stops being one.
   */
  readonly payoffTsd: number;
  /** Whether the portfolio is committed to it. */
  readonly committed: boolean;
  /** Whether collecting it needs an influence check. */
  readonly faction: boolean;
  /** Printed influence target, when the goal is a faction. */
  readonly influenceTarget?: number;
  /**
   * The faction's own name/race/playableAt, when the goal is a faction —
   * what a bearer's conditional direct-influence bonus is matched against.
   * Undefined when the card is not a faction or its definition could not be
   * resolved.
   */
  readonly factionContext?: FactionCheckContext;
  /** `payoffTsd`, discounted unless committed — the matching's currency. */
  readonly discountedPayoffTsd: number;
}

/** One company of a candidate arrangement. */
export interface ArrangedCompany {
  /** Who stands in it. Order is irrelevant; `valueOf` canonicalises. */
  readonly characterIds: readonly CardInstanceId[];
  /** Where it stands, as a site definition ID. */
  readonly currentSiteDefinitionId?: string;
  /** Where its committed movement is already taking it. */
  readonly destinationSiteDefinitionId?: string;
}

/**
 * A whole-board candidate: the partition into companies, plus any follower
 * reassignments relative to the view.
 */
export interface Arrangement {
  readonly companies: readonly ArrangedCompany[];
  /**
   * Follower-assignment overrides, character → `'general'` or the holder's
   * instance ID. Characters not named keep the controller the view records.
   * `valueOf` reads the *effective* mapping, so two spellings of the same
   * assignment are the same arrangement.
   */
  readonly controllers?: Readonly<Record<string, string>>;
  /**
   * A character from hand imagined already in play, held by `controlledBy`
   * (`'general'` or the instance ID of the character whose direct influence
   * holds him). He joins no roster — `play-character` prices only the
   * influence his control spends, which is the whole difference between its
   * general-influence and direct-influence variants: the general pool's
   * headroom and Muster Disperses exposure, or the holder's free direct
   * influence for faction checks. He is dropped from the hand's headroom
   * candidates, since a card cannot be played into the room it fills.
   */
  readonly played?: PlayedCharacter;
}

/** A hand character imagined in play for {@link Arrangement.played}. */
export interface PlayedCharacter {
  readonly characterInstanceId: CardInstanceId;
  /** His mind — the influence that holds him. */
  readonly mind: number;
  readonly controlledBy: 'general' | CardInstanceId;
}

/** One goal the matching gave to one company. */
export interface GoalAssignment {
  readonly goal: OrganizationGoal;
  /** Index into the canonical company order of the arrangement. */
  readonly companyIndex: number;
  /** Short description of the serving company, for the rationale. */
  readonly companyLabel: string;
  /** P(the goal pays): reach × the influence check where one is needed. */
  readonly p: number;
  /**
   * What paying off is worth: the payoff net of the serving company's toll at
   * the site (committed goals were netted at commit time), discounted unless
   * committed. The Bernoulli's success value.
   */
  readonly valueTsd: number;
  /** `p × valueTsd` — the weight the matching maximised. */
  readonly weightTsd: number;
}

/** Everything `valueOf` computes about one arrangement. */
export interface ArrangementValue {
  /** `Σ expectedHarm(roster, hazardSlots(|roster|))`, as a positive quantity. */
  readonly harmTsd: number;
  /** The matching's total weight plus the general-influence headroom. */
  readonly opportunityTsd: number;
  /** The general-influence headroom term alone. */
  readonly headroomTsd: number;
  /**
   * The expected loss of own factions to Muster Disperses at the
   * arrangement's unused general influence, as a positive quantity — see
   * {@link musterDispersesExposure}.
   */
  readonly exposureTsd: number;
  /**
   * What the CoE 3.47 general-influence overflow will take when the
   * organization phase ends, as a positive quantity — the cheapest set of
   * characters whose removal covers the arrangement's deficit (see
   * {@link cheapestOverflowCover}); zero when the arrangement is within the
   * pool.
   */
  readonly overflowTsd: number;
  /** The unused general influence the arrangement leaves. */
  readonly freeGeneralInfluence: number;
  /** `E[X] = −harm + opportunity − exposure − overflow`. */
  readonly expectedTsd: number;
  /** The outcome distribution `X`: a shift folded with one Bernoulli per goal. */
  readonly outcomes: readonly Outcome[];
  /** Which goal each company serves, at what probability. */
  readonly assignments: readonly GoalAssignment[];
  /** `E[W(tsd + X, turn)] − W(tsd, turn)` — the scored number per arrangement. */
  readonly u: number;
  /** The derivation, naming which goal each company serves and why. */
  readonly rationale: Rationale;
}

/** The organization potential of one position. */
export interface Organization {
  /** The goal list, most valuable first, truncated to `organizationGoalCap`. */
  readonly goals: readonly OrganizationGoal[];
  /** True when the cap dropped real goals — reported in the rationale. */
  readonly capBound: boolean;
  /** Score one whole-board arrangement. A function of the arrangement as a set. */
  valueOf(arrangement: Arrangement): ArrangementValue;
  /** The arrangement the view is actually in. */
  current(): Arrangement;
}

/** A character's printed name, for labels. */
function nameOf(
  cardPool: Readonly<Record<string, CardDefinition>>,
  view: PlayerView,
  instanceId: string,
): string {
  const definitionId = view.self.characters[instanceId as CardInstanceId]?.definitionId;
  const name = definitionId
    ? cardPool[definitionId]?.name
    : undefined;
  return name ?? instanceId;
}

/** Mind cost of a character in play; avatars print none and cost nothing. */
function mindOf(
  cardPool: Readonly<Record<string, CardDefinition>>,
  view: PlayerView,
  instanceId: string,
): number {
  const definitionId = view.self.characters[instanceId as CardInstanceId]?.definitionId;
  const def = definitionId ? cardPool[definitionId] : undefined;
  if (!def || !isCharacterCard(def)) return 0;
  return def.mind ?? 0;
}

/** The goal list of a position: committed plans first, then hand opportunities. */
function goalList(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  standing: Standing,
  tunables: Tunables,
  commitment: Commitment | undefined,
): { goals: OrganizationGoal[]; capBound: boolean } {
  const goals: OrganizationGoal[] = [];
  const committedCards = new Set<string>();

  for (const plan of commitment?.plans ?? []) {
    if (plan.goal.mp <= 0) continue;
    if (plan.goal.cardInstanceId !== undefined) {
      committedCards.add(plan.goal.cardInstanceId as string);
    }
    const inHand = view.self.hand.find(c => c.instanceId === plan.goal.cardInstanceId);
    const def = inHand ? cardPool[inHand.definitionId] : undefined;
    const influenceTarget = (def as unknown as { influenceTarget?: number } | undefined)?.influenceTarget;
    goals.push({
      id: plan.id,
      label: plan.goal.label,
      cardInstanceId: plan.goal.cardInstanceId,
      siteDefinitionId: plan.goal.siteDefinitionId,
      // Already marginal and net of site harm — the proposer computed it.
      payoffTsd: plan.payoffTsd,
      committed: true,
      faction: plan.goal.source === 'faction',
      influenceTarget,
      factionContext: def && isFactionCard(def) ? factionCheckContextOf(def) : undefined,
      discountedPayoffTsd: plan.payoffTsd,
    });
  }

  // Unserved hand opportunities, deduplicated by card — a committed card is
  // not also an opportunity, and a card playable at several sites is one goal
  // at its best site. "Best" must not read the company partition (the goal
  // list has to survive an undo unchanged), so the site is chosen by the
  // pool-only proxy for its toll: fewest automatic attacks, then fewest
  // printed strikes, then site ID.
  const bestByCard = new Map<string, ReturnType<typeof enumerateGoalCandidates>[number]>();
  for (const candidate of enumerateGoalCandidates(view, cardPool, standing)) {
    if (committedCards.has(candidate.cardInstanceId as string)) continue;
    const held = bestByCard.get(candidate.cardInstanceId as string);
    const better = !held
      || candidate.automaticAttackCount < held.automaticAttackCount
      || (candidate.automaticAttackCount === held.automaticAttackCount
        && (candidate.automaticAttackStrikes < held.automaticAttackStrikes
          || (candidate.automaticAttackStrikes === held.automaticAttackStrikes
            && candidate.siteDefinitionId < held.siteDefinitionId)));
    if (better) bestByCard.set(candidate.cardInstanceId as string, candidate);
  }
  for (const candidate of bestByCard.values()) {
    const def = cardPool[candidate.cardDefinitionId];
    goals.push({
      id: `opportunity/${candidate.cardInstanceId as string}@${candidate.siteDefinitionId}`,
      label: `play ${candidate.cardName} at ${candidate.siteName}`,
      cardInstanceId: candidate.cardInstanceId,
      siteDefinitionId: candidate.siteDefinitionId,
      payoffTsd: candidate.grossPayoffTsd,
      committed: false,
      faction: candidate.source === 'faction',
      influenceTarget: candidate.influenceTarget,
      factionContext: def && isFactionCard(def) ? factionCheckContextOf(def) : undefined,
      // Unbanked and uncommitted, in exactly the §2.3 sense.
      discountedPayoffTsd: candidate.grossPayoffTsd * tunables.potentialDiscount,
    });
  }

  // Deterministic order: by discounted payoff, ties by goal id — and the
  // performance cap, reported when it binds.
  goals.sort((a, b) => b.discountedPayoffTsd - a.discountedPayoffTsd
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const capBound = goals.length > tunables.organizationGoalCap;
  return { goals: goals.slice(0, tunables.organizationGoalCap), capBound };
}

/**
 * The total a Muster Disperses roll must reach for the faction to stay: the
 * faction is discarded unless 2d6 plus its player's unused general influence
 * is at least 11 (tw and le printings alike).
 */
const MUSTER_DISPERSES_SURVIVES_AT = 11;

/**
 * Expected TSD lost to Muster Disperses on the player's own factions, given
 * the unused general influence `freeGi`.
 *
 * Each faction in play is lost with P(2d6 + freeGi < 11) if the opponent plays
 * the card on it; that is weighted by the faction's own marshalling-point
 * worth and by `giExposureWeight`, the stand-in belief that the opponent holds
 * such a hazard. Monotone non-increasing in `freeGi`, and zero from 9 free —
 * which is what the strong players' "keep 9 free once factions are out" rule
 * buys. Mirrors the opponent-side pricing in `hazards/event-families.ts`.
 */
export function musterDispersesExposure(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  standing: Standing,
  tunables: Tunables,
  freeGi: number,
): number {
  if (tunables.giExposureWeight <= 0) return 0;
  const pLost = 1 - pAtLeast(MUSTER_DISPERSES_SURVIVES_AT - freeGi);
  if (pLost <= 0) return 0;
  let worth = 0;
  for (const card of view.self.cardsInPlay ?? []) {
    const def = cardPool[card.definitionId];
    if (!def || !isFactionCard(def)) continue;
    const mp = def.marshallingPoints ?? 0;
    if (mp <= 0) continue;
    worth += Math.max(0, standing.tsd - standing.tsdAfter({ faction: -mp }));
  }
  return worth * pLost * tunables.giExposureWeight;
}

/** A character a CoE 3.47 general-influence overflow could remove. */
export interface OverflowCandidate {
  /** Instance ID of the character. */
  readonly instanceId: string;
  /**
   * The general influence removing him gives back: his mind, less the minds
   * of the followers who revert to the pool when he leaves (CoE 2.II.2.2.3).
   */
  readonly freed: number;
  /** What removing him costs, as a positive TSD magnitude. */
  readonly costTsd: number;
}

/**
 * The cheapest set of `candidates` whose removal gives back at least
 * `deficit` general influence — what the CoE 3.47 overflow takes when a
 * player leaves their organization phase above the pool. The rule removes
 * characters one at a time until the player is within it again, the player
 * choosing among the free-choice tier, so a sensible player's loss is
 * exactly this minimum.
 *
 * Exact: a roster is a handful of characters, so the search enumerates
 * subsets with a branch-and-bound on cost. When even removing everyone
 * cannot cover the deficit, the whole candidate list is the answer (the
 * resolution stops once nothing removable is left).
 */
export function cheapestOverflowCover(
  deficit: number,
  candidates: readonly OverflowCandidate[],
): { costTsd: number; instanceIds: readonly string[] } {
  if (deficit <= 0) return { costTsd: 0, instanceIds: [] };
  const useful = candidates.filter(c => c.freed > 0);
  let best: { costTsd: number; instanceIds: string[] } = {
    costTsd: useful.reduce((sum, c) => sum + c.costTsd, 0),
    instanceIds: useful.map(c => c.instanceId),
  };
  const chosen: string[] = [];
  const search = (index: number, freed: number, cost: number): void => {
    if (cost >= best.costTsd) return;
    if (freed >= deficit) {
      best = { costTsd: cost, instanceIds: [...chosen] };
      return;
    }
    if (index === useful.length) return;
    const candidate = useful[index];
    chosen.push(candidate.instanceId);
    search(index + 1, freed + candidate.freed, cost + candidate.costTsd);
    chosen.pop();
    search(index + 1, freed, cost);
  };
  search(0, 0, 0);
  return best;
}

/** A hand character the general-influence headroom could unlock. */
interface HeadroomCandidate {
  /** The hand card, for hand candidates; absent for deck candidates. */
  readonly instanceId?: CardInstanceId;
  readonly name: string;
  readonly mind: number;
  /** `potentialDiscount ×` his marginal-MP TSD. */
  readonly creditTsd: number;
}

/**
 * MP-bearing characters the headroom term could unlock: those in hand, and —
 * at `deckHeadroomWeight` times their chance of being drawn — those still in
 * the play deck.
 *
 * Counting only the hand made a follower worth stacking only while a
 * character waited for the room, so the AI stacked in 63 recorded windows
 * where humans stacked in 735 — mostly just before planning movement or
 * passing, with no character to play: they keep the pool free for the next
 * one they draw. A deck character is credited by the chance it is drawn over
 * `planHorizonTurns` at two draws a turn, the same discount `event-value`'s
 * enabler term uses.
 */
function headroomCandidates(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  standing: Standing,
  tunables: Tunables,
  ownDeck?: OwnDeckList,
): { hand: HeadroomCandidate[]; deck: HeadroomCandidate[] } {
  const deck: HeadroomCandidate[] = [];
  if (ownDeck && tunables.deckHeadroomWeight > 0) {
    const unseen = unseenDeckCards(view, ownDeck);
    const draws = 2 * tunables.planHorizonTurns;
    const copies = new Map<string, number>();
    for (const id of unseen) copies.set(id, (copies.get(id) ?? 0) + 1);
    for (const [id, count] of copies) {
      const pDrawn = Math.min(1, count * draws / unseen.length);
      const found = headroomCandidate(id, cardPool, standing, tunables, pDrawn * tunables.deckHeadroomWeight);
      if (found) deck.push(found);
    }
  }
  const hand = view.self.hand
    .map((card): HeadroomCandidate | null => {
      const found = headroomCandidate(card.definitionId as string, cardPool, standing, tunables, 1);
      return found ? { ...found, instanceId: card.instanceId } : null;
    })
    .filter((found): found is HeadroomCandidate => found !== null);
  return { hand, deck };
}

/** One character the headroom could unlock, its credit scaled by `scale`; null if it scores nothing. */
function headroomCandidate(
  definitionId: string,
  cardPool: Readonly<Record<string, CardDefinition>>,
  standing: Standing,
  tunables: Tunables,
  scale: number,
): HeadroomCandidate | null {
  const def = cardPool[definitionId];
  if (!def || !isCharacterCard(def)) return null;
  const fields = def as unknown as {
    name?: string; marshallingPoints?: number; marshallingCategory?: string; mind?: number | null;
  };
  const mp = fields.marshallingPoints ?? 0;
  if (mp <= 0) return null;
  const source = (fields.marshallingCategory ?? 'character') as MpSource;
  const marginal = standing.tsdAfter({ [source]: mp }) - standing.tsd;
  if (marginal <= 0) return null;
  return {
    name: fields.name ?? definitionId,
    mind: fields.mind ?? 0,
    creditTsd: marginal * tunables.potentialDiscount * scale,
  };
}

/** Build the organization potential for one position. */
function buildComputeOrganization(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  standing: Standing,
  tunables: Tunables,
  commitment?: Commitment,
  ownDeck?: OwnDeckList,
): Organization {
  const defence = computeDefence(view, cardPool, standing, tunables);
  const reach = computeReach(cardPool);
  const waypoints = view.self.siteDeck.map(site => site.definitionId as string);
  const { goals, capBound } = goalList(view, cardPool, standing, tunables, commitment);
  const { hand: headroom, deck: deckHeadroom } = headroomCandidates(view, cardPool, standing, tunables, ownDeck);

  // The view's baseline follower assignment: who controls whom, and what the
  // general-influence pool has free. Controller overrides are priced as
  // adjustments against this baseline, with control cost taken as effective
  // mind — the engine's control-cost overrides are not in the view, recorded
  // rather than guessed.
  const baselineController = new Map<string, string>();
  for (const character of Object.values(view.self.characters)) {
    for (const follower of character.followers) {
      baselineController.set(follower as string, character.instanceId as string);
    }
  }
  const baselineFreeGi = (view.self.generalInfluence ?? GENERAL_INFLUENCE)
    - view.self.generalInfluenceUsed;

  // CoE 3.47: leaving the organization phase above the general-influence
  // pool forces characters out of play until the player is back within it.
  // An arrangement that leaves a deficit is charged the cheapest removal that
  // covers it, so an influence move or a shape change that settles the
  // overflow is credited with the characters it saves. Without this term
  // stacking a character under an avatar's spare direct influence scored as
  // neutral at 24 of 20, and the agent lost Thorin II with Durin's Axe to the
  // overflow (bug report on game my3pnord-6i2age).
  const characterValue = computeCharacterValue(view, cardPool, standing, tunables);
  const removalCostCache = new Map<string, number>();
  const removalCostOf = (id: string): number => {
    let cost = removalCostCache.get(id);
    if (cost === undefined) {
      cost = Math.max(0, characterValue.removalCost(id as CardInstanceId));
      removalCostCache.set(id, cost);
    }
    return cost;
  };
  const overflowCache = new Map<string, { costTsd: number; instanceIds: readonly string[] }>();
  const overflowOf = (
    deficit: number,
    controllerOf: (id: string) => string,
  ): { costTsd: number; instanceIds: readonly string[] } => {
    if (deficit <= 0) return { costTsd: 0, instanceIds: [] };
    const candidates: OverflowCandidate[] = [];
    for (const character of Object.values(view.self.characters)) {
      const id = character.instanceId as string;
      if (controllerOf(id) !== 'general') continue;
      const def = cardPool[character.definitionId];
      // Avatars are never removed by the overflow (CoE 3.22), and a
      // character without a mind costs the pool nothing.
      if (!def || !isCharacterCard(def) || isAvatarCharacter(def) || def.mind === null) continue;
      const followerMind = Object.values(view.self.characters)
        .filter(other => controllerOf(other.instanceId as string) === id)
        .reduce((sum, other) => sum + mindOf(cardPool, view, other.instanceId as string), 0);
      candidates.push({ instanceId: id, freed: def.mind - followerMind, costTsd: removalCostOf(id) });
    }
    const key = `${deficit}#${candidates.map(c => `${c.instanceId}:${c.freed}`).join('|')}`;
    let cover = overflowCache.get(key);
    if (cover === undefined) {
      cover = cheapestOverflowCover(deficit, candidates);
      overflowCache.set(key, cover);
    }
    return cover;
  };

  // Per-roster immobility, cached by canonical roster signature.
  const immobileCache = new Map<string, boolean>();
  const immobileOf = (characterIds: readonly string[]): boolean => {
    const key = characterIds.join('|');
    let immobile = immobileCache.get(key);
    if (immobile === undefined) {
      immobile = isImmobileRoster(view, cardPool, characterIds);
      immobileCache.set(key, immobile);
    }
    return immobile;
  };

  // Per-roster harm, cached by canonical roster signature plus who controls
  // whom inside it — the same rosters recur across every candidate this
  // position offers.
  //
  // An immobile roster (see `isImmobileRoster`) is priced at the cheapest
  // sequence of splits that leaves every piece free to move. One split action
  // peels one character off *together with everyone he holds by direct
  // influence* (the reducer moves followers with their controller), so the
  // recursion peels follower groups under the arrangement's effective
  // controllers — the shapes the agent can actually reach. Peeling single
  // characters instead priced a Ringwraith company at a floor no split could
  // reach whenever the Ringwraith held a follower (Dwar with Bûrat, game
  // mw4o7cmo-95owwb): every real split then scored below standing still and
  // the company never left Dol Guldur. Un-stacking that follower is what
  // makes the floor reachable, and because the controller mapping is part of
  // the key, `move-to-influence` is now credited for exactly that.
  //
  // Pricing an immobile roster at its own hazard limit instead made a stranded
  // company *cheaper* than every first step out of it (a lone character still
  // invites two hazards), so the agent never took that step and the company
  // sat at its haven for the whole game. With this, staying stranded costs
  // what resolving it costs and serves nothing, and the goals the freed
  // companies can reach decide.
  const harmCache = new Map<string, number>();
  const harmOf = (characterIds: readonly string[], controllerOf: (id: string) => string): number => {
    const key = `${characterIds.join('|')}#${characterIds.map(controllerOf).join('|')}`;
    let harm = harmCache.get(key);
    if (harm === undefined) {
      if (characterIds.length > 1 && immobileOf(characterIds)) {
        harm = Infinity;
        const peels = splitGroups(characterIds, controllerOf);
        for (const group of peels) {
          const rest = characterIds.filter(id => !group.has(id));
          harm = Math.min(harm, harmOf([...group], controllerOf) + harmOf(rest, controllerOf));
        }
        // Everyone held, directly or not, by one character: no split can
        // break the roster up, only an influence move can. Fall back to
        // single-character peels so the price stays finite.
        if (peels.length === 0) {
          for (const peeled of characterIds) {
            const rest = characterIds.filter(id => id !== peeled);
            harm = Math.min(harm, harmOf([peeled], controllerOf) + harmOf(rest, controllerOf));
          }
        }
      } else {
        const roster = rosterOf({ characters: characterIds as unknown as CardInstanceId[] },
          view.self.characters, cardPool);
        harm = defence.expectedHarm(roster, hazardSlots(roster.length));
      }
      harmCache.set(key, harm);
    }
    return harm;
  };

  // A site's toll on a roster — the netting inside the matching weight.
  // Cached by (roster, site): the same rosters recur across candidates.
  const siteHarmCache = new Map<string, number>();
  const siteHarmOf = (characterIds: readonly string[], siteDefinitionId: string): number => {
    const key = `${characterIds.join('|')}@${siteDefinitionId}`;
    let harm = siteHarmCache.get(key);
    if (harm === undefined) {
      const roster = rosterOf({ characters: characterIds as unknown as CardInstanceId[] },
        view.self.characters, cardPool);
      harm = defence.harmFrom(roster, automaticAttacksOf(cardPool, siteDefinitionId));
      siteHarmCache.set(key, harm);
    }
    return harm;
  };

  // Whether a roster still has a character to tap once the site's automatic
  // attacks have been faced — playing the card or making the influence
  // attempt is a tap. Tapped-ness-blind like the rest of the matching: the
  // question is the shape, every member fresh. Without it a lone Old Troll
  // was credited with Framsburg's item behind its own automatic attack, so
  // splitting him off cost nothing and merging two companies into one that
  // could actually work the site was worth exactly nothing.
  const workableCache = new Map<string, boolean>();
  const workableBy = (characterIds: readonly string[], siteDefinitionId: string): boolean => {
    const key = `${characterIds.join('|')}@${siteDefinitionId}`;
    let workable = workableCache.get(key);
    if (workable === undefined) {
      const attacks = automaticAttacksOf(cardPool, siteDefinitionId);
      if (attacks.length === 0) {
        workable = true;
      } else {
        const roster = rosterOf({ characters: characterIds as unknown as CardInstanceId[] },
          view.self.characters, cardPool)
          .map(target => ({ ...target, status: CardStatus.Untapped }));
        // Workable when a tap is more likely than not to survive the attacks,
        // the defence facing them with that as its only goal.
        workable = tunables.exactTapOdds === 0
          ? untappedAfterAttacks(roster, attacks) > 0
          : likelyTaps(untappedOdds(roster, attacks, cardPool, 'any-tap')) > 0;
      }
      workableCache.set(key, workable);
    }
    return workable;
  };

  const valueOf = (arrangement: Arrangement): ArrangementValue => {
    // Canonical form: rosters sorted, empty companies dropped, companies
    // ordered by their lowest member. This is condition one of the potential:
    // the answer is a function of the arrangement as a set.
    const companies = arrangement.companies
      .map(company => ({
        ...company,
        characterIds: [...company.characterIds].map(id => id as string).sort(),
      }))
      .filter(company => company.characterIds.length > 0)
      .sort((a, b) => (a.characterIds[0] < b.characterIds[0] ? -1
        : a.characterIds[0] > b.characterIds[0] ? 1 : 0));

    // The effective controller of every character, overrides applied.
    const controllerOf = (id: string): string =>
      arrangement.controllers?.[id] ?? baselineController.get(id) ?? 'general';
    // Free direct influence under this assignment: printed DI less the mind
    // of everyone held with it.
    const heldMind = new Map<string, number>();
    let freeGi = baselineFreeGi;
    for (const character of Object.values(view.self.characters)) {
      const id = character.instanceId as string;
      const controller = controllerOf(id);
      const baseline = baselineController.get(id) ?? 'general';
      if (controller !== 'general') {
        heldMind.set(controller, (heldMind.get(controller) ?? 0) + mindOf(cardPool, view, id));
      }
      // Stacking a follower releases the general influence that held him;
      // un-stacking charges it again.
      if (controller !== 'general' && baseline === 'general') freeGi += mindOf(cardPool, view, id);
      if (controller === 'general' && baseline !== 'general') freeGi -= mindOf(cardPool, view, id);
    }
    const played = arrangement.played;
    if (played) {
      if (played.controlledBy === 'general') freeGi -= played.mind;
      else {
        const holder = played.controlledBy as string;
        heldMind.set(holder, (heldMind.get(holder) ?? 0) + played.mind);
      }
    }
    const freeDirectInfluence = (id: string): number => {
      const character = view.self.characters[id as CardInstanceId];
      if (!character) return 0;
      return character.effectiveStats.directInfluence - (heldMind.get(id) ?? 0);
    };

    // The best untapped influencer's free direct influence against a
    // specific faction, per (roster, faction) — what `checkP` for a faction
    // goal is recomputed from. This has to be asked per goal rather than
    // once per company: a character's conditional stat-modifier bonus
    // (Beorn tw-126 v. the Beornings, Legolas tw-168 v. the Wood-elves) only
    // fires against the matching faction, so two DI-2 characters are not
    // interchangeable the way a company-wide constant would treat them.
    // Cached by roster + faction name, since the search below revisits the
    // same (company, goal) pairs across branches.
    const factionFreeDiCache = new Map<string, number>();
    const bestFreeDiFor = (characterIds: readonly string[], faction: FactionCheckContext | undefined): number => {
      const untapped = characterIds.filter(
        id => view.self.characters[id as CardInstanceId]?.status === CardStatus.Untapped,
      );
      if (!faction) return Math.max(0, ...untapped.map(freeDirectInfluence));
      const key = `${characterIds.join('|')}@${faction.name}`;
      const cached = factionFreeDiCache.get(key);
      if (cached !== undefined) return cached;
      const best = Math.max(0, ...untapped.map(id => {
        const definitionId = view.self.characters[id as CardInstanceId]?.definitionId;
        const charDef = definitionId ? cardPool[definitionId] : undefined;
        const bonus = charDef ? factionDirectInfluenceBonus(charDef, faction) : 0;
        return freeDirectInfluence(id) + bonus;
      }));
      factionFreeDiCache.set(key, best);
      return best;
    };

    const harmPerCompany = companies.map(company => harmOf(company.characterIds, controllerOf));
    const harmTsd = harmPerCompany.reduce((sum, harm) => sum + harm, 0);

    // The weight matrix of the matching:
    //
    //   w(g, c) = netPayoff(g, c) × discount × reach × checkP
    //
    // where the net payoff subtracts the site's toll on the *serving* roster
    // for an opportunity (a committed plan's payoff was netted at commit
    // time), `checkP` for a faction is recomputed from the arrangement's best
    // untapped influencer, and the discount applies unless committed.
    const weightOf = (
      goal: OrganizationGoal,
      companyIndex: number,
    ): { p: number; valueTsd: number; weightTsd: number } => {
      const company = companies[companyIndex];
      // A company that cannot declare movement only serves goals where it
      // already stands.
      if (goal.siteDefinitionId !== undefined
        && goal.siteDefinitionId !== company.currentSiteDefinitionId
        && immobileOf(company.characterIds)) {
        return { p: 0, valueTsd: 0, weightTsd: 0 };
      }
      if (goal.siteDefinitionId !== undefined && !workableBy(company.characterIds, goal.siteDefinitionId)) {
        return { p: 0, valueTsd: 0, weightTsd: 0 };
      }
      const liveHarm = goal.committed || goal.siteDefinitionId === undefined
        ? 0
        : siteHarmOf(company.characterIds, goal.siteDefinitionId);
      // Serving this goal from a site that discards the company's Treebeard
      // costs Treebeard, whichever kind of goal it is: a committed plan's
      // payoff was netted without knowing which roster would serve it. This
      // is what makes leaving him behind worth a split, because the half that
      // walks away no longer carries the loss.
      const allyHarm = goal.siteDefinitionId === undefined
        || goal.siteDefinitionId === company.currentSiteDefinitionId
        ? 0
        : allyLossOnArrival(view, cardPool, company.characterIds, goal.siteDefinitionId, standing, tunables).harmTsd;
      const netPayoffTsd = goal.payoffTsd - liveHarm - allyHarm;
      if (netPayoffTsd <= 0) return { p: 0, valueTsd: 0, weightTsd: 0 };
      const route = goal.siteDefinitionId === undefined
        ? { routeProbability: 1 }
        : routeProbabilityFor(
          {
            currentSite: company.currentSiteDefinitionId === undefined
              ? null : { definitionId: company.currentSiteDefinitionId },
            destinationSite: company.destinationSiteDefinitionId === undefined
              ? null : { definitionId: company.destinationSiteDefinitionId },
          },
          goal.siteDefinitionId, reach, tunables, waypoints,
        );
      const checkP = goal.faction
        ? pAtLeast(Math.max(2, (goal.influenceTarget ?? DEFAULT_INFLUENCE_TARGET)
          - bestFreeDiFor(company.characterIds, goal.factionContext)))
        : 1;
      const p = route.routeProbability * checkP;
      const valueTsd = netPayoffTsd * (goal.committed ? 1 : tunables.potentialDiscount);
      return { p, valueTsd, weightTsd: p * valueTsd };
    };

    // Exact maximum-weight assignment: at most one goal per company, each
    // card used at most once. The board is a handful of companies against at
    // most `organizationGoalCap` goals, so brute force over the goal list is
    // exact — and deterministic, because goals are visited in list order and
    // companies in canonical order, and only a strictly better total
    // displaces the incumbent.
    let best: { total: number; picks: (number | null)[] } = {
      total: 0, picks: goals.map(() => null),
    };
    const picks: (number | null)[] = goals.map(() => null);
    const usedCompanies = new Set<number>();
    const usedCards = new Set<string>();
    const search = (goalIndex: number, total: number): void => {
      if (goalIndex === goals.length) {
        if (total > best.total + 1e-12) best = { total, picks: [...picks] };
        return;
      }
      const goal = goals[goalIndex];
      const card = goal.cardInstanceId as string | undefined;
      if (card === undefined || !usedCards.has(card)) {
        for (let companyIndex = 0; companyIndex < companies.length; companyIndex++) {
          if (usedCompanies.has(companyIndex)) continue;
          const { weightTsd } = weightOf(goal, companyIndex);
          if (weightTsd <= 0) continue;
          usedCompanies.add(companyIndex);
          if (card !== undefined) usedCards.add(card);
          picks[goalIndex] = companyIndex;
          search(goalIndex + 1, total + weightTsd);
          picks[goalIndex] = null;
          usedCompanies.delete(companyIndex);
          if (card !== undefined) usedCards.delete(card);
        }
      }
      search(goalIndex + 1, total);
    };
    search(0, 0);

    const assignments: GoalAssignment[] = [];
    best.picks.forEach((companyIndex, goalIndex) => {
      if (companyIndex === null) return;
      const goal = goals[goalIndex];
      const { p, valueTsd, weightTsd } = weightOf(goal, companyIndex);
      const names = companies[companyIndex].characterIds.map(id => nameOf(cardPool, view, id));
      assignments.push({
        goal,
        companyIndex,
        companyLabel: names.length > 2 ? `${names[0]} +${names.length - 1}` : names.join(', '),
        p,
        valueTsd,
        weightTsd,
      });
    });

    // The general-influence headroom: what stacking a follower buys. The best
    // MP-bearing character in hand the pool could now fit, credited at his
    // discounted marginal TSD. A function of `freeGeneralInfluence` alone,
    // hence part of Φ.
    const fitting = headroom.filter(candidate => candidate.mind <= freeGi
      && candidate.instanceId !== played?.characterInstanceId);
    const unlocked = fitting.reduce<HeadroomCandidate | null>(
      (bestSoFar, candidate) => (bestSoFar === null || candidate.creditTsd > bestSoFar.creditTsd
        ? candidate : bestSoFar),
      null);
    // The deck's characters add to it, each discounted by its draw chance —
    // a sum, since any of them may be the one drawn into the free room.
    const deckFitting = deckHeadroom.filter(candidate => candidate.mind <= freeGi);
    const deckHeadroomTsd = deckFitting.reduce((sum, candidate) => sum + candidate.creditTsd, 0);
    const headroomTsd = (unlocked?.creditTsd ?? 0) + deckHeadroomTsd;

    const opportunityTsd = best.total + headroomTsd;
    // What the unused pool shields: own factions against Muster Disperses.
    // A function of `freeGeneralInfluence` alone, like the headroom.
    const exposureTsd = musterDispersesExposure(view, cardPool, standing, tunables, freeGi);
    // What the end-of-organization overflow (CoE 3.47) will take from this
    // arrangement, if it leaves the pool overdrawn.
    const overflow = overflowOf(-freeGi, controllerOf);
    const overflowTsd = overflow.costTsd;
    const shift = -harmTsd + headroomTsd - exposureTsd - overflowTsd;

    // Fold the Bernoullis onto the deterministic shift, in goal-list order —
    // an order fixed by the position, not by the arrangement.
    let distribution: { p: number; dtsd: number; served: string[] }[] = [{
      p: 1, dtsd: shift, served: [],
    }];
    for (const assignment of assignments) {
      const value = assignment.valueTsd;
      distribution = distribution.flatMap(outcome => [
        {
          p: outcome.p * assignment.p,
          dtsd: outcome.dtsd + value,
          served: [...outcome.served, assignment.goal.label],
        },
        { p: outcome.p * (1 - assignment.p), dtsd: outcome.dtsd, served: outcome.served },
      ]).filter(outcome => outcome.p > 0);
    }
    const outcomes: Outcome[] = distribution.map(outcome => ({
      p: outcome.p,
      dtsd: outcome.dtsd,
      label: outcome.served.length > 0
        ? `the shape serves: ${outcome.served.join('; ')}`
        : 'the shape pays off no goal',
    }));

    const expectedTsd = -harmTsd + opportunityTsd - exposureTsd - overflowTsd;
    const scored = standing.score(outcomes);

    const detail: Rationale[] = companies.map((company, index) => {
      const serving = assignments.find(a => a.companyIndex === index);
      const names = company.characterIds.map(id => nameOf(cardPool, view, id)).join(', ');
      return leaf(`company: ${names}`, -harmPerCompany[index], {
        unit: 'tsd',
        note: serving
          ? `serves "${serving.goal.label}" at ${(serving.p * 100).toFixed(0)}% `
            + `for ${serving.weightTsd.toFixed(2)} tsd`
          : immobileOf(company.characterIds)
            ? 'serves no goal — it cannot declare movement (two leaders, or a Ringwraith '
              + 'with non-Ringwraiths); harm priced at the cheapest splits that free it'
            : 'serves no goal — it only carries harm',
      });
    });
    detail.push(leaf('general-influence headroom', headroomTsd, {
      unit: 'tsd',
      tunable: 'potentialDiscount',
      note: unlocked
        ? `${freeGi} free fits ${unlocked.name} (mind ${unlocked.mind})`
        : `${freeGi} free fits no marshalling-point character waiting in hand`,
    }));
    if (exposureTsd > 0) {
      detail.push(leaf('faction exposure to Muster Disperses', -exposureTsd, {
        unit: 'tsd',
        tunable: 'giExposureWeight',
        note: `${freeGi} general influence unused — a faction survives only on 2d6 + unused ≥ 11`,
      }));
    }
    if (overflowTsd > 0) {
      detail.push(leaf('characters the influence overflow removes', -overflowTsd, {
        unit: 'tsd',
        note: `${-freeGi} general influence over the pool when the organization phase ends — `
          + `CoE 3.47 removes the cheapest cover: `
          + overflow.instanceIds.map(id => nameOf(cardPool, view, id)).join(', '),
      }));
    }
    if (deckHeadroomTsd > 0) {
      detail.push(leaf('room for characters still in the deck', deckHeadroomTsd, {
        unit: 'tsd',
        tunable: 'deckHeadroomWeight',
        note: `${deckFitting.length} of them would fit, each at its chance of being drawn`,
      }));
    }
    if (capBound) {
      detail.push(leaf('goal list truncated', tunables.organizationGoalCap, {
        tunable: 'organizationGoalCap',
        note: 'a performance bound like hazardBeamWidth — lower-value goals were dropped',
      }));
    }

    return {
      harmTsd,
      opportunityTsd,
      headroomTsd,
      exposureTsd,
      overflowTsd,
      freeGeneralInfluence: freeGi,
      expectedTsd,
      outcomes,
      assignments,
      u: scored.utility,
      rationale: node('arrangement', scored.utility, [
        leaf('harm the shapes invite', -harmTsd, { unit: 'tsd' }),
        leaf('opportunity the shapes serve', opportunityTsd, { unit: 'tsd' }),
        ...detail,
        scored.rationale,
      ], { unit: 'winprob' }),
    };
  };

  return {
    goals,
    capBound,
    valueOf,
    current(): Arrangement {
      return {
        companies: view.self.companies.map(company => ({
          characterIds: company.characters,
          currentSiteDefinitionId: company.currentSite?.definitionId,
          destinationSiteDefinitionId: company.destinationSite?.definitionId,
        })),
      };
    },
  };
}

/**
 * Build the service, once per position.
 *
 * One `Organization` per view is condition two of the potential: both sides
 * of every comparison must read the same goal list, typical attack and
 * commitment, or `utility(change) + utility(undo)` stops being zero.
 */
export const computeOrganization = memoizeOnFirst(buildComputeOrganization);
