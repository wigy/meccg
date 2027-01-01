/**
 * @module ai/h2/modules/travel/travel
 *
 * The `travel` module — where a company should go.
 *
 * Plan §3.3 describes this as a recommendation engine over the site deck whose
 * destination value is *assembled from the acquisition modules*: `travel` asks
 * what `items` / `factions` / `allies` would pay to be standing somewhere, and
 * subtracts the cost of getting there. None of those modules exist yet, so
 * this version computes the part it can compute honestly and declares the rest
 * missing rather than inventing it.
 *
 * What it can compute honestly is the half that matters most and that H1 gets
 * wrong. H1 scores a destination by `max(10, mp * 20)` per playable hand card
 * — a linear weight in marshalling points. H2 values the same card through
 * `standing`, which knows what a point in that *source* is actually worth
 * right now: 2 if the opponent has none and ours double, 1 ordinarily, and
 * **0** if the source already sits at the half-total cap. A faction worth
 * nothing is worth nothing, and that is invisible to a linear weight — it is
 * the single clearest case in the whole design (§2.1).
 *
 * What is missing is stated on every evaluation: only cards already in hand
 * count toward what a destination banks on arrival. The rest of the deck —
 * known to its owner by subtraction — counts only as *reach*: how much of the
 * points still to play stay within one movement of the destination (see
 * `services/deck-reach`), which keeps a company near the cluster its deck is
 * built around instead of wandering between havens. Hazards en route *are* priced now, though only as the
 * likelihood that the opponent holds a creature at all — `beliefs` estimates
 * kinds, not cards. A destination's own printed automatic attacks are priced
 * too, against the roster that would face them, the same way
 * `evaluateEnterSite` already prices entering — a "realized" item behind a
 * shadow-hold's strikes was never free to reach, and a company already
 * carrying wounded characters prices worse against those strikes than a
 * fresh one, through `character-value`.
 *
 * Four action types, one model. `plan-movement` asks what a destination is
 * worth; `cancel-movement` is that same number with the sign flipped, because
 * cancelling gives up exactly what travelling would have gained;
 * `declare-path` prices the route to a destination already fixed, so it is the
 * travel cost alone; and `select-company` orders companies within a phase.
 * `pay-movement-tax` (Enchanted Stream) buys the right to plan a movement at
 * all, so it is priced as the best destination it unlocks — `destinationValue`
 * again.
 * Sharing one `destinationValue` between the first two is deliberate — two
 * models of the same choice would eventually disagree about it, and nothing in
 * the output would say which was wrong.
 */

import { BASE_MAX_REGION_DISTANCE, CardStatus, Phase, isSiteCard } from '@meccg/shared';
import type { CardInstanceId, CompanyId, GameAction, PlayerView, RegionType } from '@meccg/shared';
import type { Evaluation, H2Module, ModuleContext, Outcome, Rationale } from '../../core/types.js';
import type { Plan, PlanStep } from '../../core/plan.js';
import { ROUTE_STEP, reachProbability } from '../../core/plan.js';
import type { MpSource } from '../../core/tsd.js';
import { netTsdDelta } from '../../core/tsd.js';
import { leaf, node } from '../../core/rationale.js';
import { scoredEvaluation } from '../../core/evaluation.js';
import { computeBudget } from '../../services/budget.js';
import { computeExposure } from '../../services/exposure.js';
import { computeBeliefs } from '../../services/beliefs.js';
import type { Beliefs } from '../../services/beliefs.js';
import { automaticAttacksOf, computeDefence } from '../../services/defence.js';
import { rosterOf } from '../../services/strike/prowess.js';
import type { AttackProfile } from '../../services/strike/sequence.js';
import { likelyTaps, playsNetOfRisk, untappedAfterAttacks } from '../../services/strike/taps.js';
import { computeReach } from '../../services/reach.js';
import { computeDrawValue } from '../../services/draw-value.js';
import type { SiteExposure } from '../../services/exposure.js';
import { resourcePlayableAt } from '../../../evaluators/common.js';
import { storedValue } from '../../services/stored-value.js';
import { playFloorTsd, windowOf } from '../../services/deck-plan.js';
import { companyMayPlay } from '../../services/named-target.js';
import { computeDeckReach } from '../../services/deck-reach.js';
import { allyLossOnArrival } from '../../services/ally-restriction.js';

/** Action types this module scores. */
const OWNED_ACTION_TYPES = [
  'plan-movement', 'cancel-movement', 'declare-path', 'select-company', 'enter-site', 'pass',
  'pay-movement-tax',
] as const;

/** What a hand card would be worth if the company stood at a destination. */
interface PlayableCard {
  readonly name: string;
  readonly source: MpSource;
  readonly marshallingPoints: number;
  /** TSD the card would add, valued through the standing rather than linearly. */
  readonly tsd: number;
}

/** Everything the module needs about one candidate destination. */
interface Destination {
  readonly action: GameAction;
  readonly site: SiteExposure;
  /**
   * Definition ID of the site itself. Set explicitly by every caller rather
   * than re-derived from `action` inside `destinationValue` — `cancel-movement`
   * carries a `companyId`, not a `destinationSite`, and re-deriving it from the
   * action shape silently returned nothing for that action type, which made
   * cancelling disagree with the travel it was supposed to be the exact
   * inverse of.
   */
  readonly arrivingDefinitionId: string;
  readonly playable: readonly PlayableCard[];
  /** Untapped characters available to tap for those plays. */
  readonly tapsAvailable: number;
}

/** Certainty of exactly `taps` taps. */
function certainTaps(taps: number): readonly number[] {
  const odds = new Array<number>(Math.max(0, taps) + 1).fill(0);
  odds[Math.max(0, taps)] = 1;
  return odds;
}

/**
 * What `playable` is worth to a company that must face `attacks` first, with at
 * most `cap` taps to spend: the plays net of the extra risk the defence takes
 * to keep taps for them (`playsNetOfRisk`), and the odds of the taps left.
 * With no attacks it is the first `cap` cards, for certain.
 *
 * The harm of facing the attacks *at all* is not in here — the callers charge
 * it separately with `Defence.harmFrom`, on the same scale.
 */
function playsBehind(
  context: ModuleContext,
  company: { readonly characters: readonly CardInstanceId[] } | undefined,
  attacks: readonly AttackProfile[],
  cap: number,
  playable: readonly PlayableCard[],
): { readonly credited: number; readonly odds: readonly number[] } {
  const taps = Math.max(0, cap);
  if (company === undefined || attacks.length === 0) {
    return { credited: tsdOf(playable.slice(0, taps)), odds: certainTaps(taps) };
  }
  if (context.tunables.exactTapOdds === 0) {
    const left = Math.min(taps, untappedAfterAttacks(
      rosterOf(company, context.view.self.characters, context.cardPool), attacks));
    return { credited: tsdOf(playable.slice(0, left)), odds: certainTaps(left) };
  }
  const playValues = Array.from({ length: taps + 1 }, (_, k) => tsdOf(playable.slice(0, k)));
  const defence = computeDefence(context.view, context.cardPool, context.standing, context.tunables);
  return playsNetOfRisk(
    rosterOf(company, context.view.self.characters, context.cardPool),
    attacks, context.cardPool, playValues, defence.harmOf,
  );
}

/** Total TSD of a run of playable cards. */
function tsdOf(cards: readonly PlayableCard[]): number {
  return cards.reduce((sum, c) => sum + c.tsd, 0);
}

/** The window a card is played in once its company stands on the site. */
const SITE_WINDOW = windowOf({ phaseState: { phase: Phase.Site }, activePlayer: 'self' }, 'self');

/**
 * Cards in hand that could be played at a site, valued through the standing.
 *
 * With `companyId`, only cards that company may play: a card restricted to a
 * named character (Return of the King, "Aragorn II only") or needing a card to
 * discard (The White Tree) is worth nothing to a company without them, however
 * right the site. See `services/named-target`.
 */
function playableAt(
  context: ModuleContext,
  siteDefinitionId: string,
  companyId?: string,
): PlayableCard[] {
  const { view, cardPool, standing } = context;
  const siteDef = cardPool[siteDefinitionId];
  if (!siteDef) return [];
  const company = companyId === undefined
    ? undefined
    : view.self.companies.find(c => (c.id as string) === companyId);
  const cards: PlayableCard[] = [];
  for (const card of view.self.hand) {
    const def = cardPool[card.definitionId];
    if (!def) continue;
    // Playability is the engine's rule, not a heuristic: reuse the predicate
    // rather than restate which site types accept which item classes.
    if (!resourcePlayableAt(def, siteDef as never, view.self.alignment)) continue;
    if (company && !companyMayPlay(def, company.characters, company.id, view, cardPool)) continue;
    const record = def as unknown as { name?: string; marshallingPoints?: number; marshallingCategory?: string };
    const source = (record.marshallingCategory ?? 'misc') as MpSource;
    const points = record.marshallingPoints ?? 0;
    // The whole point: a point in this source, priced by the tournament
    // scorer at the current standing, not by a constant.
    const priced = (points > 0 ? standing.tsdAfter({ [source]: points }) - standing.tsd : 0)
      // A card worth more stored than printed (Earth of Galadriel's Orchard)
      // is worth playing for that too, discounted as potential.
      + context.tunables.potentialDiscount * storedValue(def, standing).potentialTsd;
    // A card winners reliably play at a site is worth the trip even where this
    // price is nothing: Rescue Prisoners was on offer 17 times to their 113, and
    // an item in a capped source drew no company at all. The floor is what they
    // do once they are standing there.
    const floor = playFloorTsd(card.definitionId as string, SITE_WINDOW, context.ownDeck, context.tunables);
    cards.push({
      name: record.name ?? (card.definitionId as string),
      source,
      marshallingPoints: points,
      tsd: Math.max(priced, floor?.tsd ?? 0),
    });
  }
  return cards;
}

/**
 * The site a `plan-movement` action would send the company to.
 *
 * The instance is looked up directly for its definition ID rather than
 * resolving a definition object and scanning the card pool for its identity —
 * that scan was O(pool) per candidate and, worse, silently returned null
 * whenever the definition did not come from the same pool object, which made
 * the whole module decline every movement it was offered.
 */
function destinationOf(view: PlayerView, action: GameAction): { definitionId: string } | null {
  const siteInstanceId = (action as unknown as { destinationSite?: CardInstanceId }).destinationSite;
  if (!siteInstanceId) return null;
  const fromDeck = view.self.siteDeck.find(c => c.instanceId === siteInstanceId);
  if (fromDeck) return { definitionId: fromDeck.definitionId };
  for (const company of view.self.companies) {
    for (const site of [company.currentSite, company.destinationSite]) {
      if (site && site.instanceId === siteInstanceId) return { definitionId: site.definitionId };
    }
  }
  return null;
}

/** The region types a path can cross. */
const REGION_TYPES = ['wilderness', 'shadow', 'dark', 'coastal', 'free', 'border'] as const;

/**
 * Creatures seen before a region's danger is read mostly off their deck rather
 * than charged flat. Shrinkage, like `beliefs`' own: four creatures shown are
 * enough to see a theme — a spider deck, an orc deck — without betting the
 * route on one card.
 */
const CREATURE_THEME_HALF_LIFE = 4;

/**
 * How dangerous a region of this type is, relative to the average region.
 *
 * A deck repeats its creatures by theme, and a creature can only be played
 * where it can be keyed. So a region type none of their shown creatures can
 * be keyed to is safer than the flat per-region charge says, and one they
 * nearly all key to is worse. The factor redistributes the same total charge
 * across region types by the share of their shown creatures keyable there,
 * averaging 1 over the six types, and is shrunk toward 1 while they have shown
 * few creatures — so with no memory it is exactly the old flat charge.
 */
function regionDanger(beliefs: Beliefs, regionType: string): number {
  const share = beliefs.creatureKeyShare(regionType);
  if (share === null) return 1;
  const mean = REGION_TYPES.reduce((sum, type) => sum + (beliefs.creatureKeyShare(type) ?? 0), 0)
    / REGION_TYPES.length;
  if (mean <= 0) return 1;
  const confidence = beliefs.creaturesSeen / (beliefs.creaturesSeen + CREATURE_THEME_HALF_LIFE);
  return (1 - confidence) + confidence * (share / mean);
}

/** The charge for crossing these regions: one per region, scaled by its danger. */
function crossingCost(beliefs: Beliefs, regionTypes: readonly string[], tunables: ModuleContext['tunables']): number {
  const threat = beliefs.holdsAtLeastOne('creature');
  return regionTypes.reduce((sum, type) => sum + regionDanger(beliefs, type), 0)
    * tunables.regionCrossingCost * (1 + threat);
}

/**
 * Score the choice of which company to resolve next.
 *
 * The criterion differs by phase, and the difference is domain knowledge
 * rather than anything the module could derive:
 *
 * - **Movement/hazard**: how many resource cards the *phase* will let us see,
 *   which depends on which company goes first rather than on any one of them
 *   alone. A company that is not moving draws nothing of its own, and is for
 *   that exact reason usually the right company to resolve first: the free
 *   top-up to hand size that follows every company is worth most when the
 *   company it follows has not already drawn past it. See `draw-value`.
 * - **Site phase**: the biggest marshalling-point expectation, so that the
 *   cards and taps that help a company through its site are spent where the
 *   points actually are rather than on a weaker chance of them.
 */
function evaluateSelectCompany(context: ModuleContext, action: GameAction): Evaluation | null {
  const companyId = (action as unknown as { companyId?: string }).companyId;
  if (!companyId) return null;
  const company = context.view.self.companies.find(c => (c.id as string) === companyId);
  if (!company) return null;
  const { standing, tunables, cardPool } = context;
  const exposure = computeExposure(context.view, cardPool);
  const budget = computeBudget(context.view, cardPool);

  const site = exposure.destination(company.id) ?? exposure.currentSite(company.id);
  const inMovement = context.view.phaseState.phase === 'movement-hazard';

  let dtsd: number;
  let label: string;
  const detail: Rationale[] = [leaf('company', companyId), leaf('site', site?.name ?? 'unknown')];

  if (inMovement) {
    // Ordering companies by what each one draws is the wrong criterion, and it
    // gets the order exactly backwards. Step 8b tops the hand back up to hand
    // size after *every* company, so the free top-up goes to whichever company
    // is resolved first — minus whatever that company's own site draws already
    // covered. The phase therefore yields `ΣN + max(0, deficit − N_first)`
    // cards, `ΣN` is the same however they are ordered, and the company to take
    // first is the one drawing *least*. A stationary company, which draws
    // nothing of its own, banks the whole deficit; picking it last throws it
    // away. See `draw-value` for the derivation and the engine check.
    const drawValue = computeDrawValue(context.view, cardPool, tunables);
    const own = drawValue.siteDraws(company.id);
    const deficit = drawValue.handDeficit();
    const banked = Math.max(0, deficit - own);
    const draws = drawValue.phaseDrawsIfFirst(company.id);
    dtsd = draws * tunables.resourceDrawValue;
    label = `resolve this company first — ${draws} card(s) seen this phase`;
    detail.push(leaf('this company draws', own, {
      note: exposure.destination(company.id) ? 'on arrival' : 'not moving — draws nothing of its own',
    }));
    detail.push(leaf('hand below hand size by', deficit));
    detail.push(leaf('top-up this pick banks', banked, {
      note: banked > 0
        ? 'its own draws leave the deficit unclaimed, so step 8b pays it'
        : 'its own draws cover the deficit — the top-up pays nothing',
    }));
    detail.push(leaf('cards seen this phase', draws, { note: 'every company\'s draws, plus what this pick banks' }));
    detail.push(leaf('worth per card', tunables.resourceDrawValue, { unit: 'tsd', tunable: 'resourceDrawValue' }));
  } else {
    const playable = site ? playableAt(context, siteDefinitionOf(context, company.id) ?? '', company.id) : [];
    const taps = budget.untappedIn(company.id).length;
    const now = playable.slice(0, Math.max(0, taps));
    dtsd = now.reduce((sum, c) => sum + c.tsd, 0);
    label = now.length > 0
      ? `resolve this company — ${now.map(c => c.name).join(', ')} playable`
      : 'resolve this company — nothing playable here';
    detail.push(leaf('taps available', taps));
    for (const card of now) {
      detail.push(leaf(card.name, card.tsd, { unit: 'tsd', note: `${card.marshallingPoints} ${card.source} MP` }));
    }
  }

  const outcomes: Outcome[] = [{ p: 1, label, dtsd }];
  return scoredEvaluation({
    action,
    module: 'travel',
    outcomes,
    standing,
    headline: label,
    detail: [node('sequencing', dtsd, detail)],
    assumptions: [
      inMovement
        ? 'companies are ordered to see the most cards, which the hand is reset to hand size after '
          + 'each of them makes a question of which goes first; the *hand* is the same size either '
          + 'way, so what the extra cards buy is selection, priced here as though a card seen and '
          + 'discarded were worth as much as one kept. What the opponent will spend on each company '
          + 'is not modelled, which needs the belief half of `exposure`'
        : 'companies are ordered by the points they can bank now; a company kept for later is not '
          + 'credited for what it might do then',
      ...ASSUMPTIONS,
    ],
  });
}

/** The definition ID of the site a company stands on or is heading to. */
function siteDefinitionOf(context: ModuleContext, companyId: string): string | undefined {
  const company = context.view.self.companies.find(c => (c.id as string) === companyId);
  return (company?.destinationSite ?? company?.currentSite)?.definitionId;
}


/** Assumptions every travel evaluation rests on. */
const ASSUMPTIONS: readonly string[] = [
  'hazards en route are priced only as a likelihood that the opponent holds *a* creature, not by '
  + 'which creature or whether it is playable on this path — the belief model estimates kinds, '
  + 'not cards',
  'only cards in hand count toward what a destination banks on arrival; the rest of the deck '
  + 'counts only as whether its points stay within one movement, not as which card comes next',
  'a resource play is assumed to need one tap, and no card is assumed to be playable twice',
  'a destination\'s automatic attacks are priced as printed; a card that suppresses them — a '
  + 'defeated Dragon at its lair, a site effect — is not modelled',
];

/** What travelling to a destination is worth, and the reasoning behind it. */
interface DestinationValue {
  readonly dtsd: number;
  readonly label: string;
  readonly detail: readonly Rationale[];
  readonly playableNow: readonly PlayableCard[];
  readonly playableCount: number;
}

/**
 * The site path a company actually crosses to reach a destination, by the
 * engine's starter-movement rule (`mh-steps`): haven to haven follows the
 * origin's `havenPaths`, haven to site the destination's own `sitePath`, and
 * site to haven the *origin's* `sitePath`.
 *
 * A destination's `sitePath` alone is right only for the middle case. A haven
 * prints none, so every haven-to-haven trip — Dol Guldur to Carn Dûm across
 * four regions — read as "0 regions, already here" and was charged no
 * crossing at all: a free move worth the destination's card draws, which is
 * why the AI shuffled companies between havens that strong players left
 * where they stood. Anything else (region movement between two non-havens)
 * keeps the destination's path as the estimate it always was.
 */
function routed(
  context: ModuleContext,
  site: SiteExposure,
  companyId: string | undefined,
  destinationDefinitionId: string,
): SiteExposure {
  const company = companyId
    ? context.view.self.companies.find(c => (c.id as string) === companyId)
    : undefined;
  const originId = company?.currentSite?.definitionId;
  if (!originId) return site;
  type SiteShape = { siteType?: string; name?: string; sitePath?: readonly RegionType[];
    havenPaths?: Readonly<Record<string, readonly RegionType[]>> };
  const origin = context.cardPool[originId] as unknown as SiteShape | undefined;
  const destination = context.cardPool[destinationDefinitionId] as unknown as SiteShape | undefined;
  if (!origin || !destination) return site;
  const originHaven = origin.siteType === 'haven';
  const destinationHaven = destination.siteType === 'haven';
  let path: readonly RegionType[] | undefined;
  if (originHaven && destinationHaven) path = origin.havenPaths?.[destination.name ?? ''];
  else if (!originHaven && destinationHaven) path = origin.sitePath;
  if (!path) return site;
  return { ...site, sitePath: path, pathLength: path.length };
}

/**
 * The crossing a company standing on a **spent** site cannot avoid by staying.
 *
 * Every destination is measured against staying put, scored 0, and that zero
 * is right where staying is worth something: a haven heals, an untapped site
 * still has a site phase to play at (`forgone` prices it). A non-haven site
 * the company has already tapped has neither. Its next site phase plays
 * nothing, and the company draws nothing for not moving — so staying does not
 * *avoid* the trip out, it only *defers* it: every way off the site crosses
 * regions, now or on a later turn. Charging each move its full crossing
 * against a free "stay" priced the deferral as a saving, and a company whose
 * best exit was a hair below zero sat on the spent site turn after turn.
 *
 * Measured on the live server's recorded human games (60 modular-AI games,
 * November 2026): at a tapped non-haven site with nobody wounded the AI kept
 * the company in place on **51%** of its organization phases, the human
 * players on **12%**. A company once sat on a tapped Mount Doom for two turns
 * running with three untapped characters (game mwk7rt81-7bhvnu, turns 4–6),
 * every move out priced −0.1% to −2% by the region crossing alone.
 *
 * So the cheapest crossing out — over the same destinations
 * `pay-movement-tax` considers, plus a move already declared, less any that
 * cross no region at all — is the part of
 * every move's crossing that staying cannot save, and it is not charged. What
 * is still charged is each route's crossing *beyond* the cheapest exit, which
 * is the real difference between one way out and another. Zero at an untapped
 * site the company can still work.
 *
 * A haven is spent in the same way once it has nothing left to do for the
 * company: nobody aboard is wounded, so staying heals no one, and nothing in
 * hand is playable there. It was exempt outright, and a healthy company with
 * a Scroll of Isildur in hand sat at Edhellond from turn 15 to turn 23 of
 * game mwqhmpk2-y4ho5m — the trip to Tolfalas, one movement away, priced a
 * hair below staying by its three region crossings and the site's automatic
 * attack, every turn. A haven that still heals or plays is charged in full.
 *
 * An untapped site whose own automatic attacks would leave nobody untapped
 * (`nobodyLeftToPlay`) is spent for this company in the same way: entering
 * plays nothing, so staying plays nothing. Pallando's company sat outside
 * Moria — four strikes against a company of two — for ten turns of game
 * mwd349zu-hn5s33, every way out priced below staying by its crossing.
 */
function spentSiteExitCost(
  context: ModuleContext,
  companyId: string,
  beliefs: Beliefs,
  nobodyLeftToPlay: boolean,
): number {
  const company = context.view.self.companies.find(c => (c.id as string) === companyId);
  const origin = company?.currentSite;
  if (!company || !origin) return 0;
  const originId = origin.definitionId as string;
  const originDef = context.cardPool[originId] as unknown as { siteType?: string; name?: string } | undefined;
  if (!originDef) return 0;
  if (originDef.siteType === 'haven') {
    if (!idleAtHaven(context, companyId, originId)) return 0;
  } else if (origin.status === CardStatus.Untapped && !nobodyLeftToPlay) {
    return 0;
  }

  const exposure = computeExposure(context.view, context.cardPool);
  const reach = computeReach(context.cardPool);
  const candidates = context.view.self.siteDeck.map(card => card.definitionId as string);
  if (company.destinationSite) candidates.push(company.destinationSite.definitionId as string);
  let cheapest: number | null = null;
  for (const definitionId of candidates) {
    if (definitionId === originId) continue;
    if (context.cardPool[definitionId]?.name === originDef.name) continue;
    const distance = reach.between(originId, definitionId);
    if (distance === null || distance > BASE_MAX_REGION_DISTANCE) continue;
    const site = exposure.siteExposure(definitionId);
    if (!site) continue;
    // A route that prints no region at all is not a way out by ordinary
    // movement — an Under-deeps site reads as `[]` and would make every exit
    // look free.
    const path = routed(context, site, companyId, definitionId).sitePath;
    if (path.length === 0) continue;
    const cost = crossingCost(beliefs, path, context.tunables);
    if (cheapest === null || cost < cheapest) cheapest = cost;
  }
  return cheapest ?? 0;
}

/**
 * Whether a company standing at a haven has no reason to stay there: nobody
 * aboard is wounded (a haven heals only those who stay) and nothing in hand is
 * playable at the haven itself. See `spentSiteExitCost`.
 */
function idleAtHaven(context: ModuleContext, companyId: string, havenDefinitionId: string): boolean {
  const company = context.view.self.companies.find(c => (c.id as string) === companyId);
  if (!company) return false;
  const wounded = company.characters.some(id => {
    const ch = context.view.self.characters[id];
    return ch !== undefined && ch.status !== CardStatus.Untapped && ch.status !== CardStatus.Tapped;
  });
  if (wounded) return false;
  return playableAt(context, havenDefinitionId, companyId).length === 0;
}

/**
 * The arithmetic of one destination, separated from the evaluation of it.
 *
 * `cancel-movement` needs exactly this number with the sign flipped —
 * cancelling gives up whatever travelling was worth — and computing it twice
 * would let the two answers drift apart, which is the disagreement the whole
 * service pattern exists to prevent.
 */
function destinationValue(context: ModuleContext, destination: Destination): DestinationValue {
  const { tunables, standing } = context;
  const { site, playable } = destination;
  const companyId = (destination.action as unknown as { companyId?: string }).companyId ?? '';
  const arriving = destination.arrivingDefinitionId;
  const company = context.view.self.companies.find(c => (c.id as string) === companyId);
  const automatic = automaticAttacksOf(context.cardPool, arriving);

  // Cards that can actually be played are bounded by taps available: a company
  // standing on a pile of playable cards with everyone tapped scores none of
  // them. `budget` supplies the constraint rather than the module guessing it,
  // less the characters the site's own automatic attacks will tap. Those are
  // odds, not a count, and keeping a tap has a price: see `playsBehind`. The
  // likely count only names the plays.
  const there = playsBehind(context, company, automatic, destination.tapsAvailable, playable);
  const tapsAvailable = Math.min(destination.tapsAvailable, likelyTaps(there.odds));
  const playableNow = playable.slice(0, Math.max(0, tapsAvailable));
  const realized = there.credited;
  const beyondTaps = playable.length - playableNow.length;
  // Cards that fit the site but not this turn's taps are unlocked, not banked.
  const potential = tunables.travelNoTapShare * tsdOf(playable.slice(playableNow.length));
  // Distance is charged by what is likely to be waiting on it rather than by
  // its length alone: each region crossed is an opportunity for the opponent
  // to answer, and `beliefs` estimates how likely they are to have something
  // to answer with. With nothing shown this falls back to the prior and the
  // charge is close to the old flat one.
  const beliefs = computeBeliefs(context.view, context.cardPool);
  const threat = beliefs.holdsAtLeastOne('creature');
  // …and by *where* it can answer: see `regionDanger`.
  const crossing = crossingCost(beliefs, site.sitePath, tunables);

  // The taps a play *here* would have, counting the ones the origin's own
  // automatic attacks take — used both for what staying banks (`forgone`,
  // below) and for whether the site is workable at all (`spentSiteExitCost`).
  //
  // "The same taps" includes the ones the origin's own automatic attacks take.
  // Staying banks a play only by entering the site again, and entering means
  // facing its attacks first — the bound `tapsAvailable` already applies to a
  // destination above. Left out, a site whose attacks tap the whole company
  // still "banked" its items: Pallando's company sat outside Moria for ten
  // turns (game mwd349zu-hn5s33), every move away charged +4.9 for a
  // Wormsbane that entering would have left nobody untapped to play, while
  // `enter-site` itself priced the same entry at zero taps and declined it.
  const originId = company?.currentSite?.definitionId;
  const originAttacks = originId === undefined ? [] : automaticAttacksOf(context.cardPool, originId as string);
  const tapsHere = originAttacks.length > 0 && company !== undefined
    ? Math.min(destination.tapsAvailable, likelyTaps(
      playsBehind(context, company, originAttacks, destination.tapsAvailable, []).odds))
    : destination.tapsAvailable;
  // …less the part of it a company on a spent site pays whether it leaves now
  // or later — see `spentSiteExitCost`, scaled by `spentSiteExitShare`.
  // Bounded by this route's own crossing, so no route is credited for being
  // cheaper than the cheapest one.
  const deferredExit = tunables.spentSiteExitShare > 0
    ? Math.min(crossing, tunables.spentSiteExitShare * spentSiteExitCost(context, companyId, beliefs, tapsHere <= 0))
    : 0;
  const tempo = crossing - deferredExit;

  // A site this company has already worked is a site whose *new* options are
  // the ones the hand has drawn since — and `route-compare` says human players
  // treat that as close to disqualifying. Over 64 recorded movement decisions
  // the human returned to a site once and H2 twelve times, and the human never
  // moved to the same region twice running where H2 did on 23.4% of moves.
  //
  // Charged rather than forbidden, because a return is sometimes right: a
  // haven is revisited on purpose, and a site can hold a card the hand did not
  // have the first time. What it should not be is *free*, which is what it was
  // — the destination score is computed from the current hand and the printed
  // site, neither of which changes when the company has been there before.
  //
  // The company's history is not in the game state and cannot be: the site card
  // returns to the site deck rather than to a discard pile, so a worked site is
  // offered again exactly like one never seen. The agent remembers instead —
  // see `ModuleContext.visited`.
  // A haven is the one site a company is *meant* to come back to, and charging
  // the return was a mistake this module made against itself: healing happens
  // at havens, and nowhere else a company can reach on its own.
  const beenHere = site.siteType !== 'haven'
    && (context.visited?.[companyId] ?? []).includes(arriving);
  const revisit = beenHere ? tunables.revisitedSiteCost : 0;

  // The cards the company draws on arrival. Priced at the same
  // `resourceDrawValue` this module already spends on `select-company`, so the
  // two cannot disagree about what a card is worth — and counted as potential
  // rather than realized, because a drawn card is not a point until it is
  // played.
  //
  // Leaving it out was the whole of the "sits still" problem. A destination
  // with nothing playable on it scored *exactly* zero, and `pass` is zero by
  // definition, so every movement tied with staying put and the tie fell
  // wherever it fell: measured against `heuristic`, a move planned on 31% of
  // turns against 42%, and 16.8 site changes a game against 26.6. Movement is
  // how a deck is drawn in this game, and a destination model that ignores the
  // draw cannot see the main reason to go anywhere.
  //
  // The count comes from `draw-value` rather than from the site card, because
  // the printed number is only the base: a company carrying Radagast or Alatar
  // draws more than its site says, A Short Rest in play adds a card for every
  // region short of four, and Smaug at Home across the table takes one away.
  // Reading the printed figure priced every one of those routes as though the
  // cards were not on the table.
  const drawCount = computeDrawValue(context.view, context.cardPool, tunables)
    .drawsAt(companyId as unknown as CompanyId, site);
  const draws = drawCount * tunables.resourceDrawValue;

  // What going home is *for*. A wounded character cannot carry an item, attempt
  // influence or play a resource, so the company arrives able to do less every
  // turn it stays out. Measured over six games, H2 takes fewer wounds than
  // Heuristics 1 (4.3 against 5.7 a game) and recovers from almost none of them
  // — 0.3 recoveries a game against 3.5 — because it is at a haven on 24.1% of
  // its decisions against H1's 46.4%. The damage was never the problem; not
  // going home was.
  //
  // Priced at `woundTempoCost`, which is the same number the modules already
  // charge for *inflicting* a wound: "out of action until healed, fights at −2
  // meanwhile, and usually costs the company a trip to a haven". Healing undoes
  // exactly that, so it is worth exactly that, and no new constant is invented
  // to say so.
  //
  // Counted as **realized**, not potential, and that is the whole of what was
  // wrong with the first version. `potentialDiscount` exists because "a card in
  // hand is a card that might never be playable" — it charges for the chance
  // that a modelled gain never happens. A haven has no such contingency: the
  // company arrives and the wounds are gone. Halving a certainty made the one
  // reason to go home worth less than a speculative play at a scoring site, and
  // it showed: offered a haven on 100% of the moves it made with a wounded
  // character aboard, H2 went there 10.5% of the time against Heuristics 1's
  // 54.3%.
  const woundedHere = site.siteType === 'haven'
    ? (company?.characters ?? [])
      .map(id => context.view.self.characters[id])
      .filter(ch => ch !== undefined
        && ch.status !== CardStatus.Untapped && ch.status !== CardStatus.Tapped).length
    : 0;
  const healing = woundedHere * tunables.woundTempoCost;

  // What arriving is printed to cost. `evaluateEnterSite` already prices a
  // site's automatic attacks against the roster that would face them — the
  // real thing, not a guess, since the site card is public once it is a
  // candidate destination at all. Pricing it only there let a destination's
  // "realized" item value stand as if entering were free: the trip crosses
  // the regions, the hand plays the card, and the strikes that gate both
  // never show up in what the *destination* was worth, only in the separate
  // decision of whether to walk through the door once the trip is already
  // spent. A company that would take real harm from those strikes — most of
  // all one already carrying wounded characters, who price *worse* against
  // them through `character-value` — is the company least able to afford a
  // destination that dangles a card behind them.
  const attackHarm = company !== undefined && automatic.length > 0
    ? computeDefence(context.view, context.cardPool, context.standing, tunables)
      .harmFrom(rosterOf(company, context.view.self.characters, context.cardPool), automatic)
    : 0;

  // Allies who are discarded outright by arriving here — see
  // `services/ally-restriction`. Undetected, these scored like any other
  // destination: nothing charged an unnecessary Treebeard trip to Rivendell
  // any differently from a trip that only crossed a region, so the module
  // could — and did — route a restricted ally to his own discard for a card
  // draw a safe site offered just as well. Priced the way `character-value`
  // prices losing a character: the marshalling points leaving with it, plus
  // the flat `eliminationTempoCost` every loss carries.
  const allyLoss = company === undefined
    ? { allyDefinitionIds: [], harmTsd: 0 }
    : allyLossOnArrival(context.view, context.cardPool, company.characters, arriving, standing, tunables);
  const allyLossHarm = allyLoss.harmTsd;
  const arrivalDef = context.cardPool[arriving];
  const regionOfArrival = arrivalDef && isSiteCard(arrivalDef) ? arrivalDef.region : undefined;

  // Where the deck can still score. A deck keeps its marshalling-point sites
  // within one movement of each other, and a company inside that cluster is one
  // move from any card it draws; a company that wanders out — to a far haven
  // that heals or draws — is one move from none of them, and nothing above can
  // tell: with no cluster card in hand, the far haven and the near one priced
  // the same. So the move is charged (or credited) by how much of the points
  // still to play — hand plus the unseen deck, which the owner knows by
  // subtraction — it takes out of (or brings into) one-move reach. Potential,
  // not realized: those cards are still to be drawn and played.
  const deckReach = computeDeckReach(context.view, context.cardPool, standing, context.ownDeck);
  const standingOn = company?.currentSite?.definitionId;
  const coverageHere = standingOn === undefined ? null : deckReach.coverage(standingOn);
  const coverageThere = deckReach.coverage(arriving);
  const reachShift = coverageHere === null ? 0 : coverageThere - coverageHere;
  const deckReachGain = reachShift * tunables.deckReachValue;

  // A haven-to-haven move is pointless for its own sake (strong players'
  // rule): the company already heals where it stands, and the destination's
  // card draws do not pay for a turn spent crossing regions. What can justify
  // it is getting nearer the sites the deck still scores at — which
  // `deckReachGain` already measures as a *change* in one-move reach, so it is
  // zero when the origin is near enough already — or a card the destination
  // haven unlocks and the origin does not. So the draws and the healing are
  // not credited; the reach and the plays are. Over 103 winners-only
  // organization decisions the AI moved a company the human left in place,
  // mostly between havens.
  const originDef = standingOn === undefined ? undefined
    : context.cardPool[standingOn] as unknown as { siteType?: string } | undefined;
  const playableHere = standingOn === undefined ? []
    : playableAt(context, standingOn, companyId as string | undefined);
  const unlockedHere = new Set(playableHere.map(c => c.name));
  const havenToHaven = originDef?.siteType === 'haven' && site.siteType === 'haven'
    && playable.every(c => unlockedHere.has(c.name));
  const credited = havenToHaven
    ? { healing: 0, draws: 0, deckReachGain }
    : { healing, draws, deckReachGain };

  // What leaving gives up. A company that stays put still has a site phase at
  // the site it stands on, so the cards in hand playable *there* are banked by
  // not moving at all — and every move is measured against staying, scored 0.
  // Left out, a destination that played one card outranked an origin that
  // played a better one: a Troll-chief at Barad-dûr holding Orcs of Gorgoroth
  // and Orcs of the Red Eye walked off to Mount Doom to play Blasting Fire
  // (game mvdparjz-nnjb3o, turn 4). Bounded by the same taps as the
  // destination's plays, and nothing once the site is tapped.
  //
  //
  // Banking them means entering, and entering means paying for the attacks:
  // what staying forgoes is what `enter-site` would score, never below zero.
  const forgone = company?.currentSite?.status === CardStatus.Untapped
    ? Math.max(0, playsBehind(context, company, originAttacks, destination.tapsAvailable, playableHere).credited
      - (company !== undefined && originAttacks.length > 0 && tunables.exactTapOdds !== 0
        ? computeDefence(context.view, context.cardPool, context.standing, context.tunables).harmFrom(
          rosterOf(company, context.view.self.characters, context.cardPool), originAttacks)
        : 0))
    : 0;

  const dtsd = netTsdDelta(
    {
      realized: realized + credited.healing,
      potential: potential + credited.draws + credited.deckReachGain,
      tempo: tempo + revisit + attackHarm + allyLossHarm + forgone,
    },
    tunables,
  );
  const label = playableNow.length > 0
    ? `arrive at ${site.name} and play ${playableNow.map(c => c.name).join(', ')}`
    : `arrive at ${site.name} with nothing to play`;

  const detail: Rationale[] = [
    leaf('site', `${site.name} (${site.siteType})`),
    leaf('regions crossed', site.pathLength, {
      note: site.pathLength > 0 ? site.sitePath.join(' → ') : 'already here',
    }),
    leaf('travel cost', tempo, {
      unit: 'tsd',
      tunable: 'regionCrossingCost',
      note: `${site.pathLength} region(s), scaled by a ${(threat * 100).toFixed(0)}% chance the `
        + `opponent holds a creature (${(beliefs.confidence * 100).toFixed(0)}% confidence, `
        + `${beliefs.observed} cards seen)`
        + (deferredExit > 0
          ? `; ${deferredExit.toFixed(1)} of a ${crossing.toFixed(1)} crossing not charged — the site is `
            + 'spent, and staying only defers the cheapest way out'
          : ''),
    }),
    leaf('taps available', tapsAvailable, {
      note: tapsAvailable < destination.tapsAvailable
        ? `${destination.tapsAvailable} untapped now, the rest tapped facing the automatic attacks`
        : 'untapped characters to play with',
    }),
    ...(havenToHaven
      ? [leaf('haven to haven', 0, {
        note: 'pointless for its own sake: no draws or healing credited — only reach toward scoring sites and new plays',
      })]
      : []),
    ...(healing > 0 && !havenToHaven
      ? [leaf('wounded characters this haven heals', healing, {
        unit: 'tsd',
        tunable: 'woundTempoCost',
        note: `${woundedHere} wounded — each is a character that cannot carry, influence or play `
          + 'until the company goes home',
      })]
      : []),
    ...(revisit > 0
      ? [leaf('been here before', revisit, {
        unit: 'tsd',
        tunable: 'revisitedSiteCost',
        note: 'this company has already worked this site; only what the hand has drawn since is new',
      })]
      : []),
    ...(attackHarm > 0
      ? [leaf('automatic attacks on arrival', attackHarm, {
        unit: 'tsd',
        note: automatic.map(a => `${a.strikes} strike(s) at prowess ${a.strikeProwess}`).join('; '),
      })]
      : []),
    ...(allyLossHarm > 0
      ? [leaf('allies discarded on arrival', allyLossHarm, {
        unit: 'tsd',
        tunable: 'eliminationTempoCost',
        note: `${allyLoss.allyDefinitionIds.map(id => context.cardPool[id]?.name ?? id).join(', ')} `
          + `would be discarded — ${regionOfArrival ?? '?'} is outside the region(s) they may travel to`,
      })]
      : []),
    ...(forgone > 0
      ? [leaf('plays given up here', forgone, {
        unit: 'tsd',
        note: `${playableHere.slice(0, Math.max(1, destination.tapsAvailable)).map(c => c.name).join(', ')} `
          + 'playable where the company stands — staying banks them, net of the risk taken to keep '
          + 'a tap through its automatic attacks',
      })]
      : []),
    ...(havenToHaven ? [] : [leaf('resource draws', draws, {
      unit: 'tsd',
      tunable: 'resourceDrawValue',
      note: drawCount === site.resourceDraws
        ? `${drawCount} card(s) printed on the site, discounted as potential`
        : `${drawCount} card(s) drawn — ${site.resourceDraws} printed, adjusted by the `
          + 'draw-modifiers in play; discounted as potential',
    })]),
  ];
  for (const card of playableNow) {
    detail.push(leaf(card.name, card.tsd, {
      unit: 'tsd',
      note: `${card.marshallingPoints} ${card.source} MP, priced at the current standing`,
    }));
  }
  if (beyondTaps > 0) {
    detail.push(leaf(`${beyondTaps} more playable but no tap left`, potential, {
      unit: 'tsd',
      tunable: 'potentialDiscount',
      note: 'unlocked, not banked',
    }));
  }
  if (reachShift !== 0) {
    const pct = (share: number): string => `${(share * 100).toFixed(0)}%`;
    detail.push(leaf('deck points within one move', deckReachGain, {
      unit: 'tsd',
      tunable: 'deckReachValue',
      note: `${pct(coverageThere)} of the ${deckReach.cards.length} MP card(s) still to play `
        + `(hand + unseen deck) within ${BASE_MAX_REGION_DISTANCE} regions of the destination, `
        + `against ${pct(coverageHere ?? 0)} from here; discounted as potential`,
    }));
  }

  return { dtsd, label, detail, playableNow, playableCount: playable.length };
}

/** Build the evaluation for one destination. */
function evaluateDestination(context: ModuleContext, destination: Destination): Evaluation {
  const { standing } = context;
  const value = destinationValue(context, destination);
  const outcomes: Outcome[] = [{ p: 1, label: value.label, dtsd: value.dtsd }];

  return scoredEvaluation({
    action: destination.action,
    module: 'travel',
    outcomes,
    standing,
    headline: `travel to ${destination.site.name}`,
    detail: [node('destination', value.playableCount, [...value.detail])],
    assumptions: ASSUMPTIONS,
  });
}


/**
 * Score entering the site the company is standing on.
 *
 * The one decision in the game where both halves are published. Entering
 * commits the company to the site's **automatic attacks** and to whatever was
 * placed on guard, before a single resource can be played (CoE 341–343) — and
 * the site card prints those attacks, with their strikes, prowess and body. So
 * this is not a guess about danger: it is `defence` run against the real thing.
 *
 * The other half is what entering unlocks, which `travel` already computes for
 * destinations: the cards in hand playable here, bounded by the characters left
 * to tap. Passing forgoes both, which is the zero this is measured against.
 *
 * On-guard cards are the estimated part. They are face down, so what is priced
 * is the chance each one is a creature at all — `beliefs`, again estimating
 * kinds rather than cards.
 */
function evaluateEnterSite(context: ModuleContext, action: GameAction): Evaluation | null {
  const companyId = (action as unknown as { companyId?: string }).companyId;
  if (!companyId) return null;
  const company = context.view.self.companies.find(c => (c.id as string) === companyId);
  if (!company) return null;
  const siteDefinitionId = company.currentSite?.definitionId;
  if (!siteDefinitionId) return null;

  const { standing, cardPool, tunables, view } = context;
  const exposure = computeExposure(view, cardPool);
  const budget = computeBudget(view, cardPool);
  const site = exposure.siteExposure(siteDefinitionId);
  if (!site) return null;

  // What entering unlocks: the cards that become playable, capped by taps.
  // Capped by the taps left once the automatic attacks have been faced: a
  // character who tapped to fight cannot then tap to play.
  const roster = rosterOf(company, view.self.characters, cardPool);
  const automatic = automaticAttacksOf(cardPool, siteDefinitionId);
  const playable = playableAt(context, siteDefinitionId, company.id);
  const untappedNow = budget.untappedIn(company.id).length;
  const behind = playsBehind(context, company, automatic, untappedNow, playable);
  const taps = Math.min(untappedNow, likelyTaps(behind.odds));
  const playableNow = playable.slice(0, Math.max(0, taps));
  const realized = behind.credited;

  // What entering costs: the site's own attacks, priced against this roster.
  const defence = computeDefence(view, cardPool, standing, tunables);
  const attackHarm = defence.harmFrom(roster, automatic);

  // And the on-guard cards, which are face down: only the chance each is a
  // creature can be priced, not which creature it is.
  const beliefs = computeBeliefs(view, cardPool);
  const onGuard = company.onGuardCards?.length ?? 0;
  const creatureShare = beliefs.share('creature');
  const guardHarm = onGuard > 0
    ? creatureShare * defence.expectedHarm(roster, onGuard)
    : 0;

  const dtsd = netTsdDelta({ realized, tempo: attackHarm + guardHarm }, tunables);
  const outcomes: Outcome[] = [{
    p: 1,
    label: playableNow.length > 0
      ? `enter ${site.name} and play ${playableNow.map(c => c.name).join(', ')}`
      : `enter ${site.name} with nothing to play`,
    dtsd,
  }];
  const detail: Rationale[] = [
    leaf('site', `${site.name} (${site.siteType})`),
    leaf('automatic attacks', automatic.length, {
      note: automatic.length > 0
        ? automatic.map(a => `${a.strikes} strike(s) at prowess ${a.strikeProwess}`).join('; ')
        : 'none printed on the site',
    }),
    leaf('what they would cost', attackHarm, { unit: 'tsd', note: 'priced against this company' }),
    leaf('on-guard cards', onGuard, {
      note: onGuard > 0
        ? `each a ${(creatureShare * 100).toFixed(0)}% chance of being a creature`
        : 'nothing was placed',
    }),
    leaf('taps available', taps, {
      note: automatic.length > 0
        ? `likely untapped once the automatic attacks have been faced; plays worth ${realized.toFixed(1)} tsd `
          + 'net of the risk taken to keep the taps'
        : 'untapped characters to play with',
    }),
  ];
  for (const card of playableNow) {
    detail.push(leaf(card.name, card.tsd, {
      unit: 'tsd',
      note: `${card.marshallingPoints} ${card.source} MP, priced at the current standing`,
    }));
  }

  return scoredEvaluation({
    action,
    module: 'travel',
    outcomes,
    standing,
    headline: `enter ${site.name}`,
    detail: [node('what entering buys and costs', dtsd, detail)],
    assumptions: [
      'the automatic attacks are priced as printed; a card that suppresses them — a defeated '
      + 'Dragon at its lair, a site effect — is not modelled',
      'an on-guard card is priced only as a chance of being a creature at all, at the average '
      + 'creature: which creature, and whether it is playable here, is not known',
      ...ASSUMPTIONS,
    ],
  });
}

/**
 * Score cancelling a planned movement.
 *
 * Cancelling is the exact inverse of travelling: the company stays where it
 * stands, so what it gives up is what the destination was worth. That number is
 * `destinationValue`, negated — not a separate model of staying put, because
 * two models of the same choice would eventually disagree about it.
 *
 * A regressive cancel (undoing a plan made earlier this phase) is scored the
 * same way. The engine distinguishes them because the phase state has to; the
 * position they leave the company in is identical.
 */
function evaluateCancelMovement(context: ModuleContext, action: GameAction): Evaluation | null {
  const companyId = (action as unknown as { companyId?: string }).companyId;
  if (!companyId) return null;
  const company = context.view.self.companies.find(c => (c.id as string) === companyId);
  const planned = company?.destinationSite;
  if (!company || !planned) return null;

  const exposure = computeExposure(context.view, context.cardPool);
  const budget = computeBudget(context.view, context.cardPool);
  const site = exposure.siteExposure(planned.definitionId);
  if (!site) return null;

  const value = destinationValue(context, {
    action,
    site: routed(context, site, companyId, planned.definitionId as string),
    arrivingDefinitionId: planned.definitionId,
    playable: playableAt(context, planned.definitionId, company.id),
    tapsAvailable: budget.untappedIn(company.id).length,
  });

  const dtsd = -value.dtsd;
  const outcomes: Outcome[] = [{
    p: 1,
    label: `stay at the current site instead of ${site.name}`,
    dtsd,
  }];
  return scoredEvaluation({
    action,
    module: 'travel',
    outcomes,
    standing: context.standing,
    headline: `cancel the move to ${site.name}`,
    detail: [
      node('what travelling was worth', value.dtsd, [...value.detail], {
        unit: 'tsd',
        note: 'cancelling gives up exactly this — the same number, with the sign flipped',
      }),
    ],
    assumptions: [
      'cancelling is priced as forgoing the destination; a company kept home because it is safer '
      + 'there is not credited for the hazards it avoids beyond the travel cost already counted',
      ...ASSUMPTIONS,
    ],
  });
}

/**
 * Score one declared path to an already-chosen destination.
 *
 * By this point the destination is fixed — it was planned during organization —
 * so nothing about where the company is going is still in play. What is left is
 * how much of the map it crosses to get there, and every region crossed is
 * another chance for the opponent to answer. So the whole evaluation is the
 * travel cost, and the shortest safe path wins.
 */
function evaluateDeclarePath(context: ModuleContext, action: GameAction): Evaluation | null {
  const declared = action as unknown as {
    movementType?: string;
    regionPath?: readonly string[];
  };
  const { tunables, standing } = context;
  const regions = declared.regionPath ?? [];
  const beliefs = computeBeliefs(context.view, context.cardPool);
  const threat = beliefs.holdsAtLeastOne('creature');
  const regionTypes = regions.map(id =>
    (context.cardPool[id] as unknown as { regionType?: string } | undefined)?.regionType ?? 'wilderness');
  const dtsd = -crossingCost(beliefs, regionTypes, tunables);

  const outcomes: Outcome[] = [{
    p: 1,
    label: regions.length > 0
      ? `move by ${declared.movementType ?? 'movement'} across ${regions.length} region(s)`
      : `move by ${declared.movementType ?? 'movement'} with no region crossed`,
    dtsd,
  }];
  return scoredEvaluation({
    action,
    module: 'travel',
    outcomes,
    standing,
    headline: 'declare the path',
    detail: [
      node('exposure of the route', dtsd, [
        leaf('movement type', declared.movementType ?? 'unknown'),
        leaf('regions crossed', regions.length, {
          note: regions.length > 0 ? regions.join(' → ') : 'none',
        }),
        leaf('cost per region', tunables.regionCrossingCost * (1 + threat), {
          unit: 'tsd',
          tunable: 'regionCrossingCost',
          note: `scaled by a ${(threat * 100).toFixed(0)}% chance the opponent holds a creature`,
        }),
        leaf('danger of these regions', regionTypes.reduce((sum, t) => sum + regionDanger(beliefs, t), 0), {
          note: beliefs.creaturesSeen > 0
            ? `by where the ${beliefs.creaturesSeen} creature(s) they have shown can be keyed `
              + `(${regionTypes.map(t => `${t} ×${regionDanger(beliefs, t).toFixed(2)}`).join(', ')})`
            : 'no creature shown yet — every region charged alike',
        }),
      ], { unit: 'tsd' }),
    ],
    assumptions: [
      'the destination is already fixed by this point, so only the route is priced — what differs '
      + 'between movement types beyond the regions they cross is not modelled',
      'regions are ranked only by the opponent\'s own shown creatures and where they can be keyed, '
      + 'never by a hand-tuned region-danger table; region-name keyings are not read',
      ...ASSUMPTIONS,
    ],
  });
}

/**
 * How many more characters a company must still tap toward an Enchanted
 * Stream (as-27) `company-movement-tax` before it may move this organization
 * phase — the engine's `isMovementTaxSatisfied` read from the view. The hazard
 * is the opponent's card attached to our company, so both players' cards in
 * play are scanned; the largest tax bound to the company wins.
 */
function movementTaxOwed(context: ModuleContext, companyId: string, untapped: number): number {
  let tax = 0;
  for (const card of [...context.view.self.cardsInPlay, ...context.view.opponent.cardsInPlay]) {
    if ((card.companyId as unknown as string | undefined) !== companyId) continue;
    const effects = (context.cardPool[card.definitionId] as unknown as {
      readonly effects?: readonly { readonly type?: string; readonly taxTapCharacters?: number }[];
    } | undefined)?.effects ?? [];
    for (const effect of effects) {
      if (effect.type === 'company-movement-tax') tax = Math.max(tax, effect.taxTapCharacters ?? 0);
    }
  }
  const phaseState = context.view.phaseState as { readonly movementTaxPaid?: Readonly<Record<string, number>> };
  const paid = phaseState.movementTaxPaid?.[companyId] ?? 0;
  return Math.min(untapped, Math.max(0, tax - paid));
}

/**
 * Score tapping one character toward a company's Enchanted Stream movement tax.
 *
 * While the tax is unpaid the engine offers no `plan-movement` for the
 * company at all, so declining it is not "stay this turn" but "stay until the
 * hazard is discarded" — which, away from a haven, is never. Passing used to
 * be the only thing this module could say here (it did not own the action),
 * and both of a company's tax payments went to the fallback, which passed:
 * the AI's companies sat under the hazard for the rest of the game (game
 * mvkp0egj-gbczgp, turns 14 and 16).
 *
 * Paying buys exactly the movement it unlocks, so it is priced as the best
 * destination the company could then plan — the same `destinationValue`
 * `plan-movement` uses — over its site deck within one movement of where it
 * stands, with the taps the *whole* tax will take already removed: one
 * payment of a two-character tax unlocks nothing alone, so each payment is
 * credited with the journey the full payment buys. Nowhere worth going leaves
 * it at or below the `pass` zero, and the company stays put.
 */
function evaluatePayMovementTax(context: ModuleContext, action: GameAction): Evaluation | null {
  const companyId = (action as unknown as { companyId?: string }).companyId;
  if (!companyId) return null;
  const company = context.view.self.companies.find(c => (c.id as string) === companyId);
  const originId = company?.currentSite?.definitionId;
  if (!company || !originId) return null;

  const budget = computeBudget(context.view, context.cardPool);
  const exposure = computeExposure(context.view, context.cardPool);
  const reach = computeReach(context.cardPool);
  const untapped = budget.untappedIn(company.id).length;
  const tapsAfterTax = untapped - movementTaxOwed(context, companyId, untapped);

  // Another printing of the site the company already stands on (a Fallen-
  // wizard's haven Isengard against the ruins it is at) is not a journey.
  const originName = context.cardPool[originId]?.name;
  let best: { name: string; value: DestinationValue } | null = null;
  for (const card of context.view.self.siteDeck) {
    const definitionId = card.definitionId as string;
    if (definitionId === (originId as string)) continue;
    if (context.cardPool[definitionId]?.name === originName) continue;
    const distance = reach.between(originId as string, definitionId);
    if (distance === null || distance > BASE_MAX_REGION_DISTANCE) continue;
    const site = exposure.siteExposure(card.definitionId);
    if (!site) continue;
    const value = destinationValue(context, {
      action,
      site: routed(context, site, companyId, definitionId),
      arrivingDefinitionId: definitionId,
      playable: playableAt(context, definitionId, companyId),
      tapsAvailable: tapsAfterTax,
    });
    if (!best || value.dtsd > best.value.dtsd) best = { name: site.name, value };
  }
  if (!best) return null;

  return scoredEvaluation({
    action,
    module: 'travel',
    outcomes: [{ p: 1, label: `free the company to travel to ${best.name}`, dtsd: best.value.dtsd }],
    standing: context.standing,
    headline: `pay the movement tax to reach ${best.name}`,
    detail: [
      node('best destination it unlocks', best.value.dtsd, [...best.value.detail], {
        unit: 'tsd',
        note: `${tapsAfterTax} untapped left after the tax — the taps the destination is priced with`,
      }),
    ],
    assumptions: [
      'the tax is priced as the movement it unlocks; the tapped characters\' weaker defence '
      + 'against hazards on the way is not charged beyond what the destination already counts',
      'destinations are the site deck within one movement of the current site, by the map rather '
      + 'than by the engine\'s movement rules',
      ...ASSUMPTIONS,
    ],
  });
}

/**
 * The travel module. Claims a decision only when every candidate is a movement
 * plan or the option to make none — which is the organization-phase movement
 * window and nothing else.
 */
export const travelModule: H2Module = {
  name: 'travel',
  ownedActionTypes: OWNED_ACTION_TYPES,

  claims(context: ModuleContext): boolean {
    // A context gate, not a coverage check. Requiring the module to own every
    // candidate was the all-or-nothing rule restated inside the module, and it
    // silenced `travel` on every real organization phase — where movement is
    // always offered alongside transfers and influence changes.
    //
    // What it does gate on: a `pass` here means "decline to move", which is
    // only an opinion worth having when there is somewhere to go.
    return context.legalActions.some(a => a.type === 'plan-movement'
      || a.type === 'pay-movement-tax'
      || a.type === 'cancel-movement'
      || a.type === 'declare-path'
      || a.type === 'enter-site'
      || a.type === 'select-company');
  },

  /**
   * The plan layer's first consumer: whether anything is actually going there.
   *
   * `travel` owns every `route` step because reaching a site is a movement
   * question, and a proposer that answered it would be a second model of
   * movement — the thing this module's own header refuses on `plan-movement`
   * and `cancel-movement`. The proposer names the requirement; this decides
   * what a candidate does to it.
   *
   * Two answers. Planning the required company's movement to the plan's site
   * makes reaching it certain; entering that site completes the journey.
   * Everything else — including moving that company somewhere else — leaves
   * the step alone, because a detour delays a plan rather than killing it.
   *
   * The gap between the unrouted prior and the certainty a movement buys is
   * exactly the value of the trip — which is the number
   * `evaluateEnterSite` has never had. It prices entering as what becomes
   * playable now minus the site's attacks now, so with nothing in hand it is
   * strictly negative against `pass`, and it was measured ranking dead last on
   * every decline. The model was never wrong; it was being asked after the
   * decision that would have justified the journey was already lost.
   */
  planStepDelta(
    action: GameAction,
    plan: Plan,
    step: PlanStep,
    _stepIndex: number,
    context: ModuleContext,
  ): number | null {
    if (step.tag !== ROUTE_STEP) return null;
    const required = plan.requirements.find(r => r.kind === 'company-at-site');
    if (!required || required.kind !== 'company-at-site') return null;
    const named = (action as unknown as { companyId?: string }).companyId;
    if (named !== (required.companyId as unknown as string)) return null;

    // Entering is the moment the play becomes possible, and it was invisible
    // to the first version of this: a company standing on the plan's site
    // counted as "routed" at probability 1, so entering moved nothing, earned
    // nothing, and was priced by `evaluateEnterSite` alone — what becomes
    // playable *now* minus the site's attacks *now*, which is negative
    // whenever the hand is not already holding the card. It ranked dead last
    // on every decline, measured at a mean fractional rank of 1.00 both before
    // the plan layer and after it, which is what gave the defect away: a
    // number that does not move when you add a mechanism is a number the
    // mechanism never reached.
    //
    // …but only when someone is left to make the play. A commitment is made at
    // the start of the turn, while the company is still untapped, and its
    // carrier step is not re-read inside the turn; a company that tapped
    // everyone in movement/hazard combat would otherwise be credited with the
    // whole plan for walking into the site's attacks with nobody able to tap
    // for the card — entering then is pure risk, and staying lets it enter
    // after the next untap (game mv39kkpr-e3uq7f, turns 36 and 38).
    if (action.type === 'enter-site') {
      const company = context.view.self.companies.find(
        c => (c.id as unknown as string) === named,
      );
      if (company?.currentSite?.definitionId !== required.siteDefinitionId) return null;
      const budget = computeBudget(context.view, context.cardPool);
      return budget.untappedIn(company.id).length > 0 ? 1 : null;
    }

    if (action.type !== 'plan-movement') return null;
    const destination = destinationOf(context.view, action);
    if (!destination) return null;
    if (destination.definitionId === required.siteDefinitionId) return 1;

    // Not the plan's site, but possibly nearer to it. Progress is the whole
    // point: the engine only offers destinations reachable this turn, so a
    // commitment to anywhere further can *only* be served by a staging move,
    // and a step that recognised nothing but the final hop credited none of
    // them. Recomputed with the same service and the same rate the proposer
    // used, so the two cannot disagree about the map. A stop the held sites
    // join to no route leaves the step alone: a detour delays a plan.
    const moves = computeReach(context.cardPool).movesBetween(
      destination.definitionId,
      required.siteDefinitionId,
      context.view.self.siteDeck.map(site => site.definitionId as string),
    );
    if (moves === null) return null;
    return reachProbability(moves, context.tunables.planUnroutedReachProbability);
  },

  evaluate(action: GameAction, context: ModuleContext): Evaluation | null {
    if (action.type === 'select-company') return evaluateSelectCompany(context, action);
    if (action.type === 'enter-site') return evaluateEnterSite(context, action);
    if (action.type === 'cancel-movement') return evaluateCancelMovement(context, action);
    if (action.type === 'declare-path') return evaluateDeclarePath(context, action);
    if (action.type === 'pay-movement-tax') return evaluatePayMovementTax(context, action);
    const budget = computeBudget(context.view, context.cardPool);
    const exposure = computeExposure(context.view, context.cardPool);

    if (action.type === 'pass') {
      // Staying put banks nothing and costs nothing — the baseline every
      // destination is measured against.
      const outcomes: Outcome[] = [{ p: 1, label: 'stay where the company stands', dtsd: 0 }];
      return scoredEvaluation({
        action,
        module: 'travel',
        outcomes,
        standing: context.standing,
        headline: 'stay put',
        detail: [leaf('moved', 0, { note: 'no travel tempo spent, nothing unlocked' })],
        assumptions: ASSUMPTIONS,
      });
    }

    const destination = destinationOf(context.view, action);
    if (!destination) return null;
    const site = exposure.siteExposure(destination.definitionId);
    if (!site) return null;

    const companyId = (action as unknown as { companyId?: string }).companyId;
    const taps = companyId
      ? budget.untappedIn(companyId as never).length
      : budget.tapsAvailable;

    return evaluateDestination(context, {
      action,
      site: routed(context, site, companyId, destination.definitionId),
      arrivingDefinitionId: destination.definitionId,
      playable: playableAt(context, destination.definitionId, companyId),
      tapsAvailable: taps,
    });
  },
};
