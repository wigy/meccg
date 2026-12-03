/**
 * @module reducer-site
 *
 * Site phase handlers for the game reducer. Covers company selection at sites,
 * entering sites, automatic attacks, on-guard reveals, resource play,
 * influence attempts, and site phase advancement.
 */

import { hoardFreeItemAtSite, applyHoardItemPlay } from './legendary-hoard.js';
import type { GameState, PlayerState, CardDefinition, CardInstanceId, CardDefinitionId, CompanyId, CharacterInPlay, CardInstance, SitePhaseState, CombatState, OnGuardCard, GameAction, GameEffect, PlayerId, Company, AutomaticAttack, TwoDiceSix } from '../index.js';
import { matchesCondition } from '../effects/condition-matcher.js';
import { formatSignedNumber } from '../format-helpers.js';
import { getPlayerIndex, requirePhaseState } from '../state-utils.js';
import { isCharacterCard, isItemCard, isAllyCard, isFactionCard, isSiteCard, isResourceEventCard } from '../types/cards.js';
import { CardStatus, Race, Alignment } from '../types/common.js';
import { Phase } from '../types/state-phases.js';
import { logDetail } from './legal-actions/log.js';
import { fireEndOfTurnCharacterReturns } from './end-of-turn-return.js';
import { freeOrDiscardFollowers } from './follower-dispersal.js';
import { partitionLeavingTrophies } from './trophy-dispersal.js';
import { buildBearerContext, buildInfluenceTargetContext, collectCharacterEffects, collectCompanyAllyEffects, checkConditionalEffects, resolveCheckModifier, resolveAutoInfluenceFaction, resolveStatModifiers, resolveAttackProwess, resolveAttackStrikes, resolveAttackBody, normalizeCreatureRace, applyWardToBearer, resolveDef } from './effects/index.js';
import type { ResolverContext } from './effects/index.js';
import { allyEffectiveMind } from './ally-stats.js';
import { hasPlayFlag } from '../effects/play-flags.js';
import { matchesContext } from '../effects/index.js';
import { initiateChain } from './chain-reducer.js';
import { availableDI, conditionalDISpentOnFollowers, normalUnusedDI } from './legal-actions/organization.js';
import { crossAlignmentInfluencePenalty } from '../alignment-rules.js';
import type { ReducerResult } from './reducer-utils.js';
import { controlCostOf } from './control-cost.js';
import { collectFactionCardEffects, agentAttackSiteBoost, gateDeckSearchFetch, hasSiteFlag, markPrisonersRescued, makeCombatState, matchesDefinition, companySiteName, resolveAttackerChoosesDefenders, resolveDefenderFreeStrikeAssignment, canAttackAlignment, companyAttemptSupportBonus, companyHasBalrog, companyHasRingwraith, cvccAttackPermitted, siteDeniesCompanyAttack, cardName, characterEntries, cleanupEmptyCompanies, companyEffectiveSize, clonePlayers, collectFactionInfluenceRestriction, collectPlayerInPlayInfluenceEffects, collectGlobalCheckModifier, globalCheckExtraRollSource, roll2d6KeepBetter, influenceModificationsNullified, characterHomeSiteRegions, defById, diceRollEffect, drawCardsExhausting, effectiveGeneralInfluence, findById, findCharacterCompany, getCardEffects, getOnEventEffects, isSelfDiscardMove, getOpponentInfluenceOverride, generalInfluenceSubstitutionValue, companySiteRegion, factionPlayableSiteRegions, influenceRegionPenalty, hazardPlayer, isCovertCompany, leaderControlEligibility, parseHomesiteNames, playerById, companySiteDef, playedAfterFactionMpPin, factionContainerHost, unrevealedOnGuardDiscarded, agentAttackAllowedOnSkip, companySkipsSiteOnGuardCards, siteLockAntiMinion, siteFactionInfluenceModifier, findAttachment, updateAttachment, removeAttachment, removeById, rescuablePrisonersAtSite, roll2d6, siteHasTechnologyItemUnlock, siteHasWarForgesItemUnlock, sweepCharacterLeavesCompanyEvents, sweepCompanyMembershipChangedEvents, sweepLeaderLeavesCompanyEvents, toCardInstance, tapCompanyCardsOnItemPlay, updatePlayer, wrongActionType, siteStartOfPhaseAttacks, buildFactionCheckContext, buildFactionControllerContext, defNamesOf, findCardEffect } from './reducer-utils.js';
import { normalAttackOverride } from './normal-attack-override.js';
import { handlePlayPermanentEvent, handlePlayResourceShortEvent, handlePlayShortEvent, dispatchShortEventByCardType } from './reducer-events.js';
import { goldRingAutoTestModifier, goldRingAutoTestSiteName, handlePlayCharacter, handleManifestationSwap, handleDiscardToRecruit, handleStoreItem } from './reducer-organization.js';
import { handleGrantActionApply } from './grant-action-apply.js';
import { resolveInstanceId, ownerOf } from '../types/state.js';
import { shuffle } from '../rng.js';
import { buildInPlayNames } from './recompute-derived.js';
import { sweepExpired, enqueueResolution, removeConstraint, enqueueCorruptionCheck, characterPossessions, addConstraint, companyStoresAsDarkhaven } from './pending.js';
import { resolveEffective, getEffectiveSiteType, siteAutoAttacksForcedDetainment, siteAttacksCanceled } from './effective.js';
import { parseConstraintScope, buildConstraintKind } from './constraint-kind.js';
import { getActiveAutoAttacks, isReduceAttacksToOneInPlay, consumePendingAttackModifier, installPendingAttackModifier } from './manifestations.js';
import { isDetainmentAttack } from './detainment.js';
import { moveToFetchToDeckPayload } from './reducer-move.js';
import { buildSiteRepeatedAttackCombat, facingAlliesFor } from './site-repeated-attack.js';
import { fireStageCardPlayedTriggers } from './stage-card-played.js';
import { removeItemFromSetAside } from './set-aside.js';
import type { MoveEffect, SiteEntryAttackSpec, SiteEntryRollAttackEffect, SitePhaseRingAutoTestSiteRule } from '../types/effects.js';
import type { PendingEffect, StrikeAssignment } from '../types/state-combat.js';


/**
 * Handle all actions during the site phase.
 *
 * The phase begins with the 'select-company' step where the resource player
 * picks which company to handle next. After all companies are handled, the
 * phase advances to the End-of-Turn phase.
 */
type SiteHandler = (state: GameState, action: GameAction, siteState: SitePhaseState) => ReducerResult;

/**
 * Company-scoped {@link SitePhaseState} flags that record what the *active
 * company* did during its own site phase. A single SitePhaseState spans every
 * company of the active player, so these must be cleared whenever the phase
 * moves on to another company — otherwise one company's play leaks into the
 * next (e.g. a unique faction played at Minas Tirith by one company opening
 * To Fealty Sworn, ba-33, for a Hobbit in a different company).
 */
const COMPANY_SCOPED_SITE_FLAGS_RESET = {
  firstItemNoTapAvailable: undefined,
  hoardKeywordGranted: undefined,
  technologyItemPlayed: undefined,
  warForgesItemPlayed: undefined,
  uniqueHeroFactionPlayedAtFreeHold: undefined,
  prisonersRescuedThisSitePhase: undefined,
  allyOrFactionPlayedAtSite: undefined,
  factionPlayedAtSite: undefined,
  stolenItemUnlocked: undefined,
  stolenItemPlayed: undefined,
  siteLockMinionAttackDone: undefined,
  eddyTaxTapped: undefined,
} as const satisfies Partial<SitePhaseState>;

/**
 * Per-step dispatch for the Site phase. Pending wound corruption checks
 * (Barrow-downs et al.) are intercepted by the unified pending-resolution
 * dispatcher before this table is consulted. Opponent-influence-defend and
 * on-guard-window are likewise produced and consumed through the unified
 * dispatcher.
 */
const SITE_STEP_HANDLERS: Readonly<Partial<Record<SitePhaseState['step'], SiteHandler>>> = {
  'select-company': handleSiteSelectCompany,
  'siege-attacks': handleSiteSiegeAttacks,
  'enter-or-skip': handleSiteEnterOrSkip,
  'skip-site-reveal-on-guard': handleSkipSiteRevealOnGuard,
  'reveal-on-guard-attacks': handleRevealOnGuardAttacks,
  'forewarned-select-attack': handleForewarnedSelectAttack,
  'play-site-auto-attack': handleSitePlaySiteAutoAttack,
  'site-entry-attack': handleSiteEntryAttack,
  'automatic-attacks': handleSiteAutomaticAttacks,
  'troll-purse-attacks': handleSiteTrollPurseAttacks,
  'bells-ringing-attacks': handleSiteBellsRingingAttacks,
  'rescue-attacks': handleSiteRescueAttacks,
  'rescue-tap': handleSiteRescueTap,
  'declare-agent-attack': handleDeclareAgentAttack,
  'resolve-attacks': handleSiteResolveAttacks,
  'play-resources': handleSitePlayResources,
  'declare-company-attack': handleDeclareCompanyAttack,
  // TODO: play-minor-item
};

export function handleSite(state: GameState, action: GameAction): ReducerResult {
  const siteState = requirePhaseState(state, Phase.Site);

  // Granted-action activations (constraint pass-through grants such as River's
  // cancel, any-phase grants such as Cram / Orc-draughts) are offered in every
  // site step, so they are routed here once rather than by each step handler —
  // an offered action must never be rejected by the reducer. The shared generic
  // handler resolves the apply from the active granted-action constraint
  // matching action.sourceCardId + action.actionId.
  if (action.type === 'activate-granted-action') {
    // Hermit's Hill discard-minors-for-major (dm-32) / discard-minors-for-gold-ring
    // (le-382) during play-resources: handled ahead of the generic path because
    // it has no character actor to tap — the cost is discarding two minor items.
    if (siteState.step === 'play-resources'
      && (action.actionId === 'discard-minors-for-major' || action.actionId === 'discard-minors-for-gold-ring')) {
      return handleDiscardMinorsForUnlock(state, action, siteState);
    }
    return handleGrantActionApply(state, action);
  }

  // Character-recruitment events (A Chance Meeting tw-188): offered at the
  // select-company and enter-or-skip steps as well as play-resources, because
  // a company is "at" its site for the whole site phase (rule 2.IV.5, CRF 22).
  // Routed here once for the same reason as the granted actions above — the
  // select-company and enter-or-skip handlers rejected it, which ended 60 of
  // 200 m/p bench games in an engine error. The shared play-character reducer
  // discards the enabling event and skips the one-character-per-turn
  // bookkeeping, and leaves the site step where it was.
  if (action.type === 'play-character' && action.viaEventInstanceId) {
    return handlePlayCharacter(state, action);
  }

  const handler = SITE_STEP_HANDLERS[siteState.step];
  if (handler) {
    const result = handler(state, action, siteState);
    // Chains and pending resolutions open short-event response windows in
    // every step; if a rigid step handler rejected one, fall back to the
    // shared by-card-type dispatch so an advertised action is never refused.
    if (result.error && action.type === 'play-short-event') {
      logDetail(`Site step '${siteState.step}' rejected play-short-event (${result.error}) — dispatching via shared short-event flow`);
      return dispatchShortEventByCardType(state, action);
    }
    return result;
  }

  if (action.type !== 'pass') {
    return { state, error: `Unexpected action '${action.type}' in site phase step '${siteState.step}'` };
  }

  logDetail(`Site: active player ${action.player as string} passed → advancing to End-of-Turn phase`);
  const withFetch = fireEndOfTurnFetchEffects(state);
  const withChecks = fireEndOfTurnCorruptionChecks(withFetch);
  const withPlague = fireEndOfTurnSiteWoundRolls(withChecks);
  const withRingTests = fireEndOfTurnCharacterReturns(fireEndOfTurnGoldRingTests(withPlague));
  return {
    state: {
      ...withRingTests,
      phaseState: { phase: Phase.EndOfTurn, step: 'discard' as const, discardDone: [false, false] as const, resetHandDone: [false, false] as const },
    },
  };
}

/**
 * If the company's current site declares `site-phase-ring-auto-test`,
 * enqueue a `gold-ring-test` pending resolution for every gold-ring item
 * borne by a character in the company. Called at company selection so the
 * tests fire before the enter-or-skip choice — i.e. even if the company
 * never enters the site.
 */
function enqueueSitePhaseRingAutoTests(
  state: GameState,
  actor: PlayerId,
  company: Company,
): GameState {
  if (!company.currentSite) return state;
  const siteDefId = resolveInstanceId(state, company.currentSite.instanceId);
  if (!siteDefId) return state;
  const siteDef = defById(state, siteDefId);
  if (!siteDef || !isSiteCard(siteDef) || !siteDef.effects) return state;
  const rule = siteDef.effects.find(
    (e): e is SitePhaseRingAutoTestSiteRule =>
      e.type === 'site-rule' && 'rule' in e && (e as { rule: string }).rule === 'site-phase-ring-auto-test',
  );
  if (!rule) return state;

  const actorPlayer = state.players.find(p => p.id === actor);
  if (!actorPlayer) return state;

  let result = state;
  for (const charInstId of company.characters) {
    const char = actorPlayer.characters[charInstId];
    if (!char) continue;
    for (const item of char.items) {
      const itemDef = defById(state, item.definitionId);
      if (!itemDef || !('subtype' in itemDef) || (itemDef as { subtype?: string }).subtype !== 'gold-ring') continue;
      logDetail(`Site-phase ring auto-test: ${itemDef.name} held by ${defById(state, char.definitionId)?.name ?? '?'} at ${siteDef.name} (modifier ${formatSignedNumber(rule.rollModifier)})`);
      result = enqueueResolution(result, {
        source: item.instanceId,
        actor,
        scope: { kind: 'phase', phase: Phase.Site },
        kind: {
          type: 'gold-ring-test',
          goldRingInstanceId: item.instanceId,
          rollModifier: rule.rollModifier,
          characterInstanceId: charInstId,
        },
      });
    }
  }
  return result;
}

/**
 * Fire `site-phase-company-begins` on-event effects for the given company.
 *
 * Scans both players' `cardsInPlay` for global permanent events (no companyId)
 * that declare an `on-event: site-phase-company-begins` effect. The condition
 * is evaluated against a context including:
 *   - `company.siteRegionType` — region type of the site the company is at
 *   - `inPlay` — list of card names currently in play
 *
 * When a match is found (currently only `apply: tap-one-character` is supported),
 * a `tap-one-character` pending resolution is enqueued for the resource player.
 * The player must then tap one untapped character in the company (or pass if none).
 */
function fireSitePhaseCompanyBeginsEvents(
  state: GameState,
  actor: PlayerId,
  company: Company,
): GameState {
  if (!company.currentSite) return state;

  const siteDef = state.cardPool[company.currentSite.definitionId];
  if (!siteDef || !isSiteCard(siteDef)) return state;

  // Determine the region type of the company's current site.
  const regionName = siteDef.region;
  let siteRegionType: string | undefined;
  if (regionName) {
    for (const card of Object.values(state.cardPool)) {
      if (card.cardType === 'region' && card.name === regionName) {
        siteRegionType = (card as { regionType: string }).regionType;
        break;
      }
    }
  }

  if (!siteRegionType) return state;

  const inPlayNames = buildInPlayNames(state);
  const ctx: Record<string, unknown> = {
    company: { siteRegionType },
    inPlay: inPlayNames,
  };

  let result = state;
  for (let pi = 0; pi < 2; pi++) {
    const p = result.players[pi];
    for (const card of p.cardsInPlay) {
      // Only global events (no companyId) fire this trigger.
      if (card.companyId) continue;
      const def = result.cardPool[card.definitionId];
      for (const e of getCardEffects(def)) {
        if (e.type !== 'on-event') continue;
        if (e.event !== 'site-phase-company-begins') continue;
        if (e.when && !matchesContext(e.when, ctx)) {
          logDetail(`site-phase-company-begins: skipping "${def?.name ?? card.definitionId}" — condition not met (regionType=${siteRegionType})`);
          continue;
        }
        if (e.apply?.type !== 'tap-one-character') continue;
        logDetail(`site-phase-company-begins: "${def?.name ?? card.definitionId}" fires for company ${company.id as string} (regionType=${siteRegionType})`);
        result = enqueueResolution(result, {
          source: card.instanceId,
          actor,
          scope: { kind: 'company-site-subphase', companyId: company.id },
          kind: {
            type: 'tap-one-character',
            companyId: company.id,
            sourceDefinitionId: card.definitionId,
          },
        });
      }
    }
  }

  return result;
}

/**
 * Handle the 'select-company' action in the site phase: resource player
 * picks which company resolves its site phase next.
 *
 * After selection, the company advances to 'enter-or-skip'. Companies
 * that were returned to their site of origin during M/H are automatically
 * skipped (CoE line 336).
 */
function handleSiteSelectCompany(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {
  // Rule 2.1.1: the resource player may play resource short-events during any
  // phase of their turn, including the select-company step (before any company
  // has been selected). `siteActions` offers these plays here, so the reducer
  // must accept them — otherwise the engine rejects an action it advertised as
  // legal, leaving a client (or AI) with no state update and stuck. The event
  // resolves without changing the site step, so the player then selects a
  // company as normal.
  if (action.type === 'play-short-event') {
    return handlePlayResourceShortEvent(state, action);
  }

  // Rule 2.1.1: resource permanent-events without declared site-phase timing
  // (e.g. Return of the King tw-316) are likewise offered at this step
  // (`siteActions` pushes `playPermanentEventActions` here too) — the
  // reducer must accept them for the same reason as the short-event case
  // above.
  if (action.type === 'play-permanent-event') {
    return handlePlayPermanentEvent(state, action);
  }

  // Pass is only offered (and only accepted) when no unhandled company is
  // left to select — every remaining company dissolved mid-phase (e.g. its
  // last character died to a corruption check), so nothing can advance the
  // phase through the normal per-company flow.
  if (action.type === 'pass') {
    const player = playerById(state, state.activePlayer)!;
    const handledSet = new Set(siteState.handledCompanyIds);
    const unhandled = player.companies.filter(c => !handledSet.has(c.id));
    if (unhandled.length > 0) {
      return { state, error: 'Cannot pass the site phase while companies remain unhandled' };
    }
    logDetail('Site: no companies left to select → ending site phase');
    return endSitePhase(state);
  }

  if (action.type !== 'select-company') {
    return wrongActionType(state, action, 'select-company', 'select-company step');
  }

  const player = playerById(state, state.activePlayer)!;
  const companyIndex = player.companies.findIndex(c => c.id === action.companyId);
  if (companyIndex === -1) return { state, error: 'Company not found' };
  const company = player.companies[companyIndex];

  logDetail(`Site: selected company ${action.companyId} (index ${companyIndex}) → advancing to enter-or-skip`);
  let nextState: GameState = {
    ...state,
    phaseState: {
      ...siteState,
      ...COMPANY_SCOPED_SITE_FLAGS_RESET,
      step: 'enter-or-skip' as const,
      activeCompanyIndex: companyIndex,
      automaticAttacksResolved: 0,
      skippedSiteEntry: undefined,
      siteEntered: false,
      resourcePlayed: false,
      minorItemAvailable: false,
      hoardBountyAvailable: false,
      thoroughSearchAvailable: false,
      // Framsburg (as-146): if the company's current site grants "first minor
      // item does not tap the site each turn", refresh the free-minor-item
      // allowance for this site phase.
      firstMinorItemNoTapAvailable: siteFirstMinorItemNoTap(state, company.currentSite),
      // Farmer Maggot (as-48) may have abandoned the previous company's
      // automatic-attack sequence — each company starts its slot facing its
      // site's attacks normally.
      autoAttacksSkipped: undefined,
      // A prior company's burglary attempt (Burglary, td-103) never carries
      // over — each company starts its slot facing its site's attacks normally.
      soloAutoAttackCharacterId: undefined,
      burglaryItemUnlock: undefined,
      tappedSiteItemUnlock: undefined,
      declaredAgentAttack: null,
      awaitingOnGuardReveal: false,
      pendingResourceAction: null,
      // Every `site-entry-roll-attack` gate (Doubled Vigilance dm-51) fires
      // once per *company* site phase, so the newly selected company starts
      // with a clean slate.
      siteEntryReturnStep: undefined,
      siteEntryGatesFaced: undefined,
    },
  };

  // site-phase-ring-auto-test: enqueue gold-ring-test resolutions for every
  // borne gold-ring item in the company, before the enter-or-skip decision.
  nextState = enqueueSitePhaseRingAutoTests(nextState, state.activePlayer!, company);

  // site-phase-company-begins: scan all players' cardsInPlay for global
  // permanent events that declare this trigger and enqueue tap-one-character
  // resolutions when conditions match (e.g. Stench of Mordor).
  nextState = fireSitePhaseCompanyBeginsEvents(nextState, state.activePlayer!, company);

  // Siege (tw-87): a besieging card bound to the company's current site makes
  // it face an attack "at the beginning of its site phase" — before the
  // enter-or-skip decision, so doing nothing at the site does not avoid it.
  // The first attack is initiated here; the rest are sequenced by
  // handleSiteSiegeAttacks. Any pending resolutions enqueued just above
  // (gold-ring tests, Stench of Mordor taps) still resolve first — the legal
  // action dispatcher gives queued resolutions priority over combat.
  return { state: maybeInitiateSiegeAttacks(nextState, company) ?? nextState };
}

/**
 * Siege (tw-87): if any card besieging `company`'s current site carries a
 * `site-phase-start-attack` effect, enter the `siege-attacks` sub-step and
 * initiate the first of those attacks. Returns null when no siege binds the
 * site (the caller keeps its own `enter-or-skip` transition).
 */
function maybeInitiateSiegeAttacks(state: GameState, company: Company): GameState | null {
  const sieges = siteStartOfPhaseAttacks(state, company.currentSite?.definitionId);
  if (sieges.length === 0) return null;
  const siteState = requirePhaseState(state, Phase.Site);
  logDetail(`Siege: company ${company.id as string} must face ${sieges.length} siege attack(s) before deciding whether to enter ${cardName(state, company.currentSite!.definitionId, '?')}`);
  return {
    ...state,
    combat: buildSiegeAttackCombat(state, company, sieges[0].cardInstanceId, sieges[0].effect),
    phaseState: {
      ...siteState,
      step: 'siege-attacks' as const,
      siegeAttacks: { sourceInstanceIds: sieges.map(s => s.cardInstanceId), resolved: 1 },
    },
  };
}

/**
 * Build the combat state for one siege attack (Siege tw-87). Unlike a site
 * automatic-attack this is a plain creature-race attack contributed by a card
 * in play: it carries a `siege-attack` attack source, is never detainment (the
 * card prints no detainment clause and the attack is not keyed to the site
 * type), and no auto-attack modifier or duplicate constraint applies to it.
 * Global attack modifiers keyed on the creature's race (e.g. environments that
 * boost Orc attacks) still resolve through `resolveAttack*`.
 */
function buildSiegeAttackCombat(
  state: GameState,
  company: Company,
  cardInstanceId: CardInstanceId,
  effect: import('../types/effects.js').SitePhaseStartAttackEffect,
): CombatState {
  const inPlayNames = buildInPlayNames(state);
  const creatureRace = normalizeCreatureRace(effect.attack.creatureType);
  const boostCtx = { companyId: company.id };
  const prowess = resolveAttackProwess(state, effect.attack.prowess, inPlayNames, creatureRace, true, undefined, boostCtx);
  const strikes = resolveAttackStrikes(state, effect.attack.strikes, inPlayNames, creatureRace, true, boostCtx);
  const body = resolveAttackBody(state, effect.attack.body ?? null, inPlayNames, creatureRace, boostCtx);
  logDetail(`Siege: initiating ${effect.attack.creatureType} attack (${strikes} strikes, ${prowess} prowess) from "${cardName(state, resolveInstanceId(state, cardInstanceId) as import('../index.js').CardDefinitionId, '?')}" against company ${company.id as string}`);
  return makeCombatState(state, {
    attackSource: { type: 'siege-attack', cardInstanceId, siteInstanceId: company.currentSite!.instanceId },
    companyId: company.id,
    defendingPlayerId: state.activePlayer!,
    attackingPlayerId: hazardPlayer(state).id,
    strikesTotal: strikes,
    strikeProwess: prowess,
    creatureBody: body,
    creatureRace,
    assignmentPhase: 'defender',
    detainment: false,
  });
}

/**
 * Handle the 'siege-attacks' step (Siege tw-87): sequence the attacks every
 * card besieging the company's site contributes. Each `pass` initiates the next
 * siege attack; once all are faced the company proceeds to its normal
 * 'enter-or-skip' decision (it may still do nothing at the site — but it has
 * already faced the siege).
 */
function handleSiteSiegeAttacks(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  if (action.type !== 'pass') {
    return { state, error: `Expected 'pass' during siege-attacks step` };
  }
  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activePlayerIndex].companies[siteState.activeCompanyIndex];

  // The company may have been wiped out by an earlier siege attack.
  if (!company) {
    logDetail('Siege: active company dissolved — finishing its site-phase slot');
    return finishDissolvedCompanySlot(state, siteState);
  }

  const siege = siteState.siegeAttacks;
  const sieges = siteStartOfPhaseAttacks(state, company.currentSite?.definitionId);
  const remaining = siege
    ? sieges.filter(s => siege.sourceInstanceIds.includes(s.cardInstanceId)).slice(siege.resolved)
    : [];

  if (remaining.length === 0) {
    logDetail(`Siege: all siege attacks faced by company ${company.id as string} → enter-or-skip`);
    return {
      state: {
        ...state,
        phaseState: { ...siteState, step: 'enter-or-skip' as const, siegeAttacks: undefined },
      },
    };
  }

  const next = remaining[0];
  return {
    state: {
      ...state,
      combat: buildSiegeAttackCombat(state, company, next.cardInstanceId, next.effect),
      phaseState: { ...siteState, siegeAttacks: { ...siege!, resolved: siege!.resolved + 1 } },
    },
  };
}

/**
 * Handle the 'enter-or-skip' step: resource player decides whether to
 * enter the site or do nothing.
 *
 * - `enter-site`: advances to reveal-on-guard-attacks (if auto-attacks
 *   exist) or directly to play-resources.
 * - `pass`: the company does nothing; its site phase ends immediately
 *   and we advance to the next company (CoE lines 341–343).
 */
function handleSiteEnterOrSkip(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  // Rule 2.1.1: resource short-events remain playable at the enter-or-skip
  // decision window (`siteActions` offers them here too). Accept them so the
  // engine never rejects an action it advertised as legal; the event resolves
  // without changing the step, leaving the enter-or-skip choice pending.
  if (action.type === 'play-short-event') {
    return handlePlayResourceShortEvent(state, action);
  }

  // Rule 2.1.1: resource permanent-events without declared site-phase timing
  // (e.g. Return of the King tw-316, playable once a company is already at
  // the matching site) remain playable at the enter-or-skip decision window
  // too (`siteActions` offers them here) — accept them for the same reason
  // as the short-event case above: the engine must never reject an action
  // it advertised as legal.
  if (action.type === 'play-permanent-event') {
    return handlePlayPermanentEvent(state, action);
  }

  // The selected company may have dissolved before the enter-or-skip choice
  // (e.g. its last character died to an on-guard corruption check) — pass
  // finishes its slot.
  {
    const activeOwner = playerById(state, state.activePlayer)!;
    if (!activeOwner.companies[siteState.activeCompanyIndex] && action.type === 'pass') {
      logDetail('Site enter-or-skip: active company dissolved — finishing its site-phase slot');
      return finishDissolvedCompanySlot(state, siteState);
    }
  }

  if (action.type !== 'enter-site' && action.type !== 'pass') {
    return { state, error: `Expected 'enter-site' or 'pass' during enter-or-skip step, got '${action.type}'` };
  }

  const player = playerById(state, state.activePlayer)!;
  const company = player.companies[siteState.activeCompanyIndex];

  // Pass = do nothing, company's site phase ends immediately — unless Near to
  // Hear a Whisper (as-31) is in play, or the company holds a matching
  // on-guard card, in which case the hazard player still gets a window before
  // the company's slot closes (CoE default has no such window on a skip).
  if (action.type === 'pass') {
    const skipEligible = agentAttackAllowedOnSkip(state)
      || companySkipsSiteOnGuardCards(state, company).length > 0;
    if (skipEligible) {
      logDetail(`Site: company ${company.id} does nothing, but an agent-attack-on-skip rule applies → offering reveal/agent-attack window`);
      return {
        state: {
          ...state,
          phaseState: { ...siteState, step: 'skip-site-reveal-on-guard' as const, skippedSiteEntry: true },
        },
      };
    }
    logDetail(`Site: company ${company.id} does nothing → advancing to next company`);
    return advanceSiteToNextCompany(state, siteState, company.id);
  }

  // Enter site — check whether the site has automatic-attacks. Attacks that
  // do not apply to this company's covert/overt status (e.g. Minas Tirith's
  // "against overt company only" Dúnedain attack vs a covert company) are not
  // counted, so a company facing none of them skips straight past the
  // auto-attack steps.
  const siteInPlay = company.currentSite;
  const siteDef = siteInPlay ? defById(state, siteInPlay.definitionId) : undefined;
  const enterCovert = isCovertCompany(company, player, state);
  const autoAttackCount = siteDef && isSiteCard(siteDef)
    ? getActiveAutoAttacks(state, siteDef, siteInPlay?.instanceId).filter(aa => autoAttackAppliesToCompany(aa, enterCovert)).length
    : 0;

  const skipAutoAttacks = hasSiteFlag(
    state.activeConstraints, 'skip-automatic-attacks', siteInPlay?.definitionId,
  );
  if (skipAutoAttacks) {
    logDetail(`Site: automatic-attacks skipped by skip-automatic-attacks constraint`);
  }

  const hasDynamicAutoAttack = !skipAutoAttacks && siteDef && isSiteCard(siteDef)
    && (siteDef.effects?.some(e => e.type === 'site-rule' && e.rule === 'dynamic-auto-attack') ?? false);

  // Entry gates (`site-entry-roll-attack`, Doubled Vigilance dm-51) fire the
  // moment the company commits to entering, before anything else at the site.
  let entryStep: SitePhaseState['step'];
  if (autoAttackCount > 0 && !skipAutoAttacks) {
    logDetail(`Site: company ${company.id} enters site with ${autoAttackCount} automatic-attack(s) → advancing to reveal-on-guard-attacks`);
    entryStep = 'reveal-on-guard-attacks';
  } else if (hasDynamicAutoAttack) {
    logDetail(`Site: company ${company.id} enters site with dynamic auto-attack effect → advancing to play-site-auto-attack`);
    entryStep = 'play-site-auto-attack';
  } else {
    // No automatic-attacks — skip straight to declare-agent-attack
    logDetail(`Site: company ${company.id} enters site with no automatic-attacks → advancing to declare-agent-attack`);
    entryStep = 'declare-agent-attack';
  }
  return advanceThroughSiteEntryGates(state, siteState, entryStep);
}

/**
 * Handle the `skip-site-reveal-on-guard` step (Near to Hear a Whisper as-31):
 * entered instead of an immediate advance-to-next-company when a company
 * chooses not to enter its site while the card's rule applies. The hazard
 * player may reveal any eligible `company-skips-site` on-guard card (which
 * enters play exactly like a normal on-guard reveal of a permanent/long
 * event — CoE rule 2.V.6), or pass. Passing moves on to `declare-agent-attack`
 * if `agent-attack-on-skip` is now active (the just-revealed card counts, since
 * revealing it added it to `cardsInPlay`), or returns straight to the next
 * company otherwise.
 */
function handleSkipSiteRevealOnGuard(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {
  const activeIndex = getPlayerIndex(state, state.activePlayer!);
  const resourcePlayer = state.players[activeIndex];
  const company = resourcePlayer.companies[siteState.activeCompanyIndex];
  if (!company) {
    logDetail('Site skip-site-reveal-on-guard: active company dissolved — finishing its site-phase slot');
    return finishDissolvedCompanySlot(state, siteState);
  }

  if (action.type === 'reveal-on-guard') {
    const ogIdx = company.onGuardCards.findIndex(c => c.instanceId === action.cardInstanceId);
    if (ogIdx === -1) return { state, error: 'On-guard card not found' };
    const revealedCard = company.onGuardCards[ogIdx];
    const def = defById(state, revealedCard.definitionId);
    logDetail(`Site: hazard player reveals on-guard "${def?.name ?? revealedCard.definitionId}" (company chose not to enter the site)`);

    const newOnGuardCards = [...company.onGuardCards];
    newOnGuardCards.splice(ogIdx, 1);
    const newCompanies = [...resourcePlayer.companies];
    newCompanies[siteState.activeCompanyIndex] = { ...company, onGuardCards: newOnGuardCards };

    const hazardIndex = getPlayerIndex(state, action.player);
    const newPlayers = clonePlayers(state);
    newPlayers[activeIndex] = { ...resourcePlayer, companies: newCompanies };
    newPlayers[hazardIndex] = {
      ...newPlayers[hazardIndex],
      cardsInPlay: [...newPlayers[hazardIndex].cardsInPlay, {
        instanceId: revealedCard.instanceId,
        definitionId: revealedCard.definitionId,
        status: CardStatus.Untapped,
      }],
    };

    return { state: { ...state, players: newPlayers } };
  }

  if (action.type === 'pass') {
    if (agentAttackAllowedOnSkip(state)) {
      logDetail('Site: skip-site reveal window closed, agent-attack-on-skip active → declare-agent-attack');
      return {
        state: {
          ...state,
          phaseState: { ...siteState, step: 'declare-agent-attack' as const },
        },
      };
    }
    logDetail('Site: skip-site reveal window closed, no agent-attack-on-skip rule active → advancing to next company');
    return advanceSiteToNextCompany(state, siteState, company.id);
  }

  return { state, error: `Expected 'reveal-on-guard' or 'pass' during skip-site-reveal-on-guard step, got '${action.type}'` };
}

/**
 * Locate the first `site-entry-roll-attack` host (Doubled Vigilance dm-51)
 * bound to the active company's current site whose entry roll this company has
 * not yet made this site phase. Either player's `cardsInPlay` is scanned — the
 * card text gates "the company", not "your opponent's company" — and hosts are
 * consumed in `cardsInPlay` order so multiple copies each fire exactly once.
 */
function findUnfiredSiteEntryGate(
  state: GameState,
  siteState: SitePhaseState,
): { readonly instanceId: CardInstanceId; readonly name: string; readonly effect: SiteEntryRollAttackEffect } | null {
  const player = playerById(state, state.activePlayer);
  const company = player?.companies[siteState.activeCompanyIndex];
  if (!company?.currentSite) return null;
  const siteDefId = company.currentSite.definitionId;
  const faced = new Set((siteState.siteEntryGatesFaced ?? []).map(id => id as string));
  for (const p of state.players) {
    for (const card of p.cardsInPlay) {
      if (card.attachedToSite !== siteDefId) continue;
      if (faced.has(card.instanceId as string)) continue;
      const effect = findCardEffect(defById(state, card.definitionId), 'site-entry-roll-attack');
      if (effect) return { instanceId: card.instanceId, name: cardName(state, card.definitionId), effect };
    }
  }
  return null;
}

/**
 * Advance the active company to `nextStep`, first running any pending
 * `site-entry-roll-attack` gate bound to its site (Doubled Vigilance dm-51).
 *
 * When a gate is found, the company's controller is handed a `dice-check`
 * pending resolution — 2d6 minus the company's effective size (CoE 3.24)
 * against the effect's threshold — and the site step parks at
 * `site-entry-attack` with `nextStep` recorded as the return step. A failed
 * roll's `onFail` verb initiates the effect's attack there, so it resolves
 * before any automatic-attack. With no gate left, the company simply advances.
 *
 * Called both when the company commits to entering (`enter-or-skip`) and after
 * the on-guard reveal window, so a copy revealed on-guard still fires ahead of
 * the automatic-attacks (CRF: "Can be revealed on-guard").
 */
function advanceThroughSiteEntryGates(
  state: GameState,
  siteState: SitePhaseState,
  nextStep: SitePhaseState['step'],
): ReducerResult {
  const gate = findUnfiredSiteEntryGate(state, siteState);
  if (!gate) {
    return {
      state: {
        ...state,
        phaseState: {
          ...siteState,
          step: nextStep,
          siteEntryReturnStep: undefined,
          ...(nextStep === 'declare-agent-attack' ? { siteEntered: true } : {}),
        },
      },
    };
  }

  const player = playerById(state, state.activePlayer)!;
  const company = player.companies[siteState.activeCompanyIndex];
  const hostName = gate.name;
  const size = gate.effect.subtractCompanySize ? companyEffectiveSize(state, company) : 0;
  const comparison = gate.effect.comparison ?? 'gt';
  const label = `${hostName}: entry roll${size ? ` − company size ${size}` : ''} ${comparison === 'gt' ? '>' : '≥'} ${gate.effect.threshold}`;
  logDetail(`Site entry gate "${hostName}": company ${company.id} must roll ${label}`);

  const withRoll = enqueueResolution(state, {
    source: gate.instanceId,
    actor: player.id,
    scope: { kind: 'company-site-subphase', companyId: company.id },
    kind: {
      type: 'dice-check',
      label,
      roller: player.id,
      modifiers: size ? [{ kind: 'constant', value: -size }] : [],
      threshold: gate.effect.threshold,
      comparison,
      onFail: { type: 'site-entry-attack', attack: gate.effect.attack },
      continuation: { kind: 'dequeue-only' },
    },
  });

  return {
    state: {
      ...withRoll,
      phaseState: {
        ...siteState,
        step: 'site-entry-attack' as const,
        siteEntryReturnStep: nextStep,
        siteEntryGatesFaced: [...(siteState.siteEntryGatesFaced ?? []), gate.instanceId],
      },
    },
  };
}

/**
 * Build the combat for a failed `site-entry-roll-attack` entry roll (Doubled
 * Vigilance dm-51). The attack belongs to the hazard event, not to the site:
 * it carries no keying, so the §3.II site-type detainment branch cannot fire
 * for it and automatic-attack modifiers are not applied. Detainment is still
 * derived from the attacking race, the defender's alignment/covert status and
 * the site's own `combat-detainment` rules.
 *
 * Returns `null` when the company has dissolved (nothing left to attack).
 */
export function buildSiteEntryAttackCombat(
  state: GameState,
  defenderIndex: number,
  siteState: SitePhaseState,
  attack: SiteEntryAttackSpec,
  eventInstanceId: CardInstanceId,
): CombatState | null {
  const defender = state.players[defenderIndex];
  const company = defender?.companies[siteState.activeCompanyIndex];
  if (!company || company.characters.length === 0) return null;
  const siteEffects = companySiteDef(state, company)?.effects;
  const creatureRace = normalizeCreatureRace(attack.creatureType);
  const detainment = isDetainmentAttack({
    attackRace: creatureRace as Race | null,
    defendingAlignment: defender.alignment,
    defendingCovert: isCovertCompany(company, defender, state),
    defendingSiteEffects: siteEffects,
    isAutomaticAttack: false,
    ...normalAttackOverride(state, defender),
  });
  logDetail(`Site entry attack: ${attack.creatureType} — ${attack.strikes} strike(s) at ${attack.prowess} prowess against company ${company.id}${detainment ? ' (detainment)' : ''}`);
  return makeCombatState(state, {
    attackSource: { type: 'site-entry-attack', eventInstanceId },
    companyId: company.id,
    defendingPlayerId: defender.id,
    attackingPlayerId: hazardPlayer(state, defender.id).id,
    strikesTotal: attack.strikes,
    strikeProwess: attack.prowess,
    creatureBody: attack.body ?? null,
    creatureRace,
    assignmentPhase: 'defender',
    detainment,
  });
}

/**
 * Handle the `site-entry-attack` step: the window in which a
 * `site-entry-roll-attack` gate's roll (and, when it fails, its attack) is
 * resolved. The entry roll itself arrives as a `dice-check` pending
 * resolution, which the unified dispatcher handles before this step is
 * reached; likewise the attack runs through the combat sub-state. Once neither
 * is outstanding, the active player passes: any further unfired gate at the
 * site opens next, otherwise the company continues to the step it was heading
 * for when the gate intervened.
 */
function handleSiteEntryAttack(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  if (action.type !== 'pass') {
    return { state, error: `Expected 'pass' during site-entry-attack step, got '${action.type}'` };
  }
  const player = playerById(state, state.activePlayer)!;
  if (!player.companies[siteState.activeCompanyIndex]) {
    logDetail('Site entry attack: active company dissolved — finishing its site-phase slot');
    return finishDissolvedCompanySlot(state, siteState);
  }
  const returnStep = siteState.siteEntryReturnStep ?? 'declare-agent-attack';
  logDetail(`Site entry attack resolved → continuing to ${returnStep}`);
  return advanceThroughSiteEntryGates(state, siteState, returnStep);
}

/**
 * Handle the 'reveal-on-guard-attacks' step (CoE Step 1, line 345).
 *
 * The hazard player (non-active) may reveal on-guard creatures keyed to
 * the site, marking them as revealed in the company's onGuardCards.
 * Passing advances to the 'automatic-attacks' step.
 */
function handleRevealOnGuardAttacks(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  // Pass: advance to forewarned-select-attack (if Forewarned Is Forearmed is
  // in play and the site has >1 printed attacks), automatic-attacks (if the
  // site has any printed attacks), or play-site-auto-attack (if dynamic).
  // Printed automatic-attacks are always faced first, in the order listed on
  // the card (e.g. The Under-leas dm-40: "(1st) Orcs — 5 strikes with 7
  // prowess (2nd) Opponent may play … from his hand") — the dynamic
  // (hand-played) attack is offered only after every printed attack has been
  // faced (see the 'automatic-attacks' step's `dynamicAutoAttackDone` routing).
  if (action.type === 'pass') {
    const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
    const company = state.players[activePlayerIndex].companies[siteState.activeCompanyIndex];
    const siteDef = company?.currentSite
      ? defById(state, company.currentSite.definitionId)
      : undefined;
    const hasDynamicAutoAttack = siteDef && isSiteCard(siteDef)
      && (siteDef.effects?.some(e => e.type === 'site-rule' && e.rule === 'dynamic-auto-attack') ?? false);
    const printedAutoAttackCount = siteDef && isSiteCard(siteDef)
      ? getActiveAutoAttacks(state, siteDef, company.currentSite?.instanceId).filter(aa =>
        autoAttackAppliesToCompany(aa, isCovertCompany(company, state.players[activePlayerIndex], state)),
      ).length
      : 0;
    let nextStep: SitePhaseState['step'];
    if (printedAutoAttackCount === 0 && hasDynamicAutoAttack) {
      nextStep = 'play-site-auto-attack';
    } else if (
      siteDef && isSiteCard(siteDef)
      && !(siteDef as { lairOf?: unknown }).lairOf
      && isReduceAttacksToOneInPlay(state, { def: siteDef, defendingPlayerIndex: activePlayerIndex })
      && printedAutoAttackCount > 1
    ) {
      nextStep = 'forewarned-select-attack';
    } else {
      nextStep = 'automatic-attacks';
    }
    logDetail(`Site: reveal-on-guard-attacks → advancing to ${nextStep}`);
    // A `site-entry-roll-attack` host revealed from an on-guard slot during
    // this very step has not made its entry roll yet; run it (and any attack
    // it causes) before the automatic-attacks the reveal window precedes.
    return advanceThroughSiteEntryGates(state, siteState, nextStep);
  }

  // Reveal on-guard card (creature or event affecting automatic-attacks)
  if (action.type === 'reveal-on-guard') {
    const activeIndex = getPlayerIndex(state, state.activePlayer!);
    const resourcePlayer = state.players[activeIndex];
    const company = resourcePlayer.companies[siteState.activeCompanyIndex];
    const ogIdx = company.onGuardCards.findIndex(c => c.instanceId === action.cardInstanceId);
    if (ogIdx === -1) return { state, error: 'On-guard card not found' };
    const revealedCard = company.onGuardCards[ogIdx];
    const def = defById(state, revealedCard.definitionId);
    logDetail(`Site: hazard player reveals on-guard "${def?.name ?? revealedCard.definitionId}"`);

    const isEvent = def && def.cardType === 'hazard-event';
    const isLongOrPermanent = isEvent && 'eventType' in def &&
      (def.eventType === 'long' || def.eventType === 'permanent');

    if (isLongOrPermanent) {
      // Long/permanent events: remove from on-guard, add to hazard player's cardsInPlay
      logDetail(`${def.name} is a ${(def as { eventType: string }).eventType} event → cardsInPlay`);
      const newOnGuardCards = [...company.onGuardCards];
      newOnGuardCards.splice(ogIdx, 1);

      const newCompanies = [...resourcePlayer.companies];
      newCompanies[siteState.activeCompanyIndex] = { ...company, onGuardCards: newOnGuardCards };

      // A permanent event whose `play-target` is a site is "played on" the
      // site the company is standing at, exactly as if it had been played from
      // hand during the M/H phase — record the binding so its site-scoped
      // effects fire and the generic orphan sweep discards it when the site
      // leaves play.
      const siteBinding = getCardEffects(def).some(e => e.type === 'play-target' && e.target === 'site')
        ? company.currentSite?.definitionId
        : undefined;
      if (siteBinding) {
        logDetail(`"${def.name}" revealed on-guard → attached to site ${siteBinding as string}`);
      }

      const hazardIndex = getPlayerIndex(state, action.player);
      const newPlayers = clonePlayers(state);
      newPlayers[activeIndex] = { ...resourcePlayer, companies: newCompanies };
      newPlayers[hazardIndex] = {
        ...newPlayers[hazardIndex],
        cardsInPlay: [...newPlayers[hazardIndex].cardsInPlay, {
          instanceId: revealedCard.instanceId,
          definitionId: revealedCard.definitionId,
          status: CardStatus.Untapped,
          ...(siteBinding ? { attachedToSite: siteBinding } : {}),
        }],
      };

      return { state: { ...state, players: newPlayers } };
    }

    // Short hazard-events that affect automatic-attacks (rule 2.V.i, e.g.
    // Choking Shadows tw-21): the company is already at this site, so the
    // matching `on-event: company-arrives-at-site` mode applies immediately —
    // a short event never remains on-guard or moves to cardsInPlay, it
    // resolves straight to the hazard player's discard pile. The "treat as"
    // type-override modes are left out: they do not affect the automatic-attacks
    // the reveal is for, and would otherwise win over the prowess mode here.
    if (isEvent) {
      const siteDef = company.currentSite ? defById(state, company.currentSite.definitionId) : undefined;
      const onEvents = getOnEventEffects(def, 'company-arrives-at-site')
        .filter(e => e.apply.type === 'add-constraint'
          && e.apply.constraint !== 'site-type-override'
          && e.apply.constraint !== 'region-type-override');
      if (siteDef && onEvents.length > 0) {
        const ctx: Record<string, unknown> = {
          company: { destinationSiteType: isSiteCard(siteDef) ? siteDef.siteType : undefined },
          inPlay: buildInPlayNames(state),
        };
        for (const onEvent of onEvents) {
          if (onEvent.when && !matchesCondition(onEvent.when, ctx)) continue;
          if (onEvent.apply.type !== 'add-constraint') continue;
          const constraintKind = onEvent.apply.constraint;
          const scopeName = onEvent.apply.scope;
          if (!constraintKind || !scopeName) continue;
          const scope = parseConstraintScope(scopeName, company.id);
          const kind = buildConstraintKind(state, onEvent, constraintKind);
          if (!scope || !kind) continue;

          logDetail(`"${def.name}" revealed on-guard → applying ${constraintKind} to company ${company.id as string}`);
          const newOnGuardCards = [...company.onGuardCards];
          newOnGuardCards.splice(ogIdx, 1);
          const newCompanies = [...resourcePlayer.companies];
          newCompanies[siteState.activeCompanyIndex] = { ...company, onGuardCards: newOnGuardCards };

          const stateWithConstraint = addConstraint(state, {
            source: revealedCard.instanceId,
            sourceDefinitionId: revealedCard.definitionId,
            scope,
            target: { kind: 'company', companyId: company.id },
            kind,
          });

          const hazardIndex = getPlayerIndex(stateWithConstraint, action.player);
          const newPlayers = clonePlayers(stateWithConstraint);
          newPlayers[activeIndex] = { ...newPlayers[activeIndex], companies: newCompanies };
          newPlayers[hazardIndex] = {
            ...newPlayers[hazardIndex],
            discardPile: [...newPlayers[hazardIndex].discardPile, toCardInstance(revealedCard)],
          };

          return { state: { ...stateWithConstraint, players: newPlayers } };
        }
      }

      // Short hazard-events with a raw `auto-attack-boost` effect (Arouse
      // Denizens tw-6, Arouse Minions tw-7, Arouse Defenders le-101): install
      // the same single-use `company-site-phase` constraint that playing the
      // card directly during the M/H phase installs (see chain-reducer.ts).
      // The boost is consumed by the first automatic-attack the company
      // faces at this site (reducer-site.ts's automatic-attacks step).
      const boostEffect = findCardEffect(def, 'auto-attack-boost');
      if (boostEffect && company.currentSite) {
        logDetail(`"${def.name}" revealed on-guard → auto-attack-boost (+${boostEffect.prowessBonus} prowess${boostEffect.uncancelable ? ', cannot be canceled' : ''}) applied to company ${company.id as string}`);
        const newOnGuardCards = [...company.onGuardCards];
        newOnGuardCards.splice(ogIdx, 1);
        const newCompanies = [...resourcePlayer.companies];
        newCompanies[siteState.activeCompanyIndex] = { ...company, onGuardCards: newOnGuardCards };

        const stateWithConstraint = addConstraint(state, {
          source: revealedCard.instanceId,
          sourceDefinitionId: revealedCard.definitionId,
          scope: { kind: 'company-site-phase', companyId: company.id },
          target: { kind: 'company', companyId: company.id },
          kind: {
            type: 'auto-attack-boost',
            prowessBonus: boostEffect.prowessBonus,
            uncancelable: boostEffect.uncancelable,
            siteDefinitionId: company.currentSite.definitionId,
          },
        });

        const hazardIndex = getPlayerIndex(stateWithConstraint, action.player);
        const newPlayers = clonePlayers(stateWithConstraint);
        newPlayers[activeIndex] = { ...newPlayers[activeIndex], companies: newCompanies };
        newPlayers[hazardIndex] = {
          ...newPlayers[hazardIndex],
          discardPile: [...newPlayers[hazardIndex].discardPile, toCardInstance(revealedCard)],
        };

        return { state: { ...stateWithConstraint, players: newPlayers } };
      }

      // Short hazard-events with a from-hand `modify-attack` playable on an
      // automatic-attack (Unabated in Malice ba-26): install the same
      // single-use `pending-attack-modifier` constraint that playing the card
      // openly in M/H installs (see chain-reducer.ts). It is consumed by the
      // first automatic-attack the company faces at this site, so the
      // strike/prowess/body deltas and the first-cancel protection are in
      // place before anyone can respond to the attack.
      const modifyAttackEffect = getCardEffects(def).find(
        (e): e is import('../index.js').ModifyAttackEffect => e.type === 'modify-attack' && !!e.fromHand,
      );
      if (modifyAttackEffect?.when && company.currentSite
        && matchesCondition(modifyAttackEffect.when, { attack: { automatic: true } })) {
        logDetail(`"${def.name}" revealed on-guard → will modify the first automatic-attack faced by company ${company.id as string} (+${modifyAttackEffect.strikesModifier ?? 0} strikes, +${modifyAttackEffect.prowessModifier ?? 0} prowess, ${modifyAttackEffect.bodyModifier ?? 0} body)`);
        const newOnGuardCards = [...company.onGuardCards];
        newOnGuardCards.splice(ogIdx, 1);
        const newCompanies = [...resourcePlayer.companies];
        newCompanies[siteState.activeCompanyIndex] = { ...company, onGuardCards: newOnGuardCards };

        const stateWithConstraint = installPendingAttackModifier(
          state,
          company.id,
          company.currentSite.definitionId,
          revealedCard.instanceId,
          revealedCard.definitionId,
          {
            strikesModifier: modifyAttackEffect.strikesModifier ?? 0,
            prowessModifier: modifyAttackEffect.prowessModifier ?? 0,
            bodyModifier: modifyAttackEffect.bodyModifier ?? 0,
            firstCancelRemovesEffect: !!modifyAttackEffect.firstCancelRemovesEffect,
          },
        );

        const hazardIndex = getPlayerIndex(stateWithConstraint, action.player);
        const newPlayers = clonePlayers(stateWithConstraint);
        newPlayers[activeIndex] = { ...newPlayers[activeIndex], companies: newCompanies };
        newPlayers[hazardIndex] = {
          ...newPlayers[hazardIndex],
          discardPile: [...newPlayers[hazardIndex].discardPile, toCardInstance(revealedCard)],
        };

        return { state: { ...stateWithConstraint, players: newPlayers } };
      }
    }

    // Creatures: mark as revealed (combat happens at Step 4)
    const newOnGuardCards = [...company.onGuardCards];
    newOnGuardCards[ogIdx] = { ...revealedCard, revealed: true };

    const newCompanies = [...resourcePlayer.companies];
    newCompanies[siteState.activeCompanyIndex] = { ...company, onGuardCards: newOnGuardCards };

    return { state: updatePlayer(state, activeIndex, p => ({ ...p, companies: newCompanies })) };
  }

  return { state, error: `Unexpected action '${action.type}' during reveal-on-guard-attacks step` };
}

/**
 * Handle the 'forewarned-select-attack' step: hazard player selects which
 * automatic attack to retain when *Forewarned Is Forearmed* is in play and
 * the site has more than one automatic attack.
 *
 * Only `select-forewarned-attack` from the hazard player is legal here.
 * After selection, `selectedAutoAttackIndex` is stored and the step advances
 * to `automatic-attacks`.
 */
function handleForewarnedSelectAttack(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  if (action.type !== 'select-forewarned-attack') {
    return { state, error: `Expected 'select-forewarned-attack' during forewarned-select-attack step, got '${action.type}'` };
  }
  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activePlayerIndex].companies[siteState.activeCompanyIndex];
  const siteDef = company?.currentSite
    ? defById(state, company.currentSite.definitionId)
    : undefined;
  const autoAttacks = siteDef && isSiteCard(siteDef)
    ? getActiveAutoAttacks(state, siteDef, company?.currentSite?.instanceId)
    : [];
  if (action.attackIndex < 0 || action.attackIndex >= autoAttacks.length) {
    return { state, error: `Invalid attackIndex ${action.attackIndex} for forewarned-select-attack` };
  }
  logDetail(`Forewarned Is Forearmed: hazard player selected attack ${action.attackIndex} (${autoAttacks[action.attackIndex].creatureType})`);
  return {
    state: {
      ...state,
      phaseState: {
        ...siteState,
        step: 'automatic-attacks' as const,
        selectedAutoAttackIndex: action.attackIndex,
      },
    },
  };
}

/**
 * Returns whether a site automatic-attack is faced by a company of the given
 * covert/overt status (MELE site guardians). An attack restricted to one
 * status via {@link AutomaticAttack.appliesTo} (e.g. Minas Tirith le-391's
 * Dúnedain attack, "against overt company only") is faced only by companies of
 * that status; an attack without `appliesTo` is faced by every company. A
 * "detainment against covert company" attack deliberately has *no* `appliesTo`
 * — overt companies still face it (as a regular, non-detainment attack), and
 * its detainment-vs-covert nature is expressed by a separate `combat-detainment`
 * site effect gated on `defender.covert`.
 */
function autoAttackAppliesToCompany(aa: AutomaticAttack, covert: boolean): boolean {
  if (aa.appliesTo === 'covert') return covert;
  if (aa.appliesTo === 'overt') return !covert;
  return true;
}

/**
 * Handle the 'automatic-attacks' step: initiate combat for each automatic
 * attack listed on the site card, one at a time.
 *
 * When entering this step, if no combat is active, the next unresolved
 * automatic attack initiates combat. The `automaticAttacksResolved` counter
 * tracks progress. Attacks that do not apply to the defending company's
 * covert/overt status are skipped without initiating combat. When all
 * applicable auto-attacks are resolved, advances to 'declare-agent-attack'.
 */
/**
 * Veils of Shadow (le-249): "The number of strikes of all automatic-attacks
 * at the site this turn are reduced to one." Caps `strikes` at the lowest
 * turn-scoped `auto-attack-strikes-set` constraint bound to `siteDefId`
 * (any company, any attack — printed or duplicated). Never increases.
 */
function capSiteAutoAttackStrikes(state: GameState, siteDefId: CardDefinitionId, strikes: number): number {
  let capped = strikes;
  for (const c of state.activeConstraints) {
    if (c.kind.type !== 'auto-attack-strikes-set' || c.kind.siteDefinitionId !== siteDefId) continue;
    if (c.kind.strikes < capped) {
      logDetail(`Site: "${cardName(state, c.sourceDefinitionId, '?')}" reduces this automatic-attack's strikes: ${capped} → ${c.kind.strikes}`);
      capped = c.kind.strikes;
    }
  }
  return capped;
}

function handleSiteAutomaticAttacks(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  // A chain response may arrive during the automatic-attacks step (e.g. a
  // hazard short event answering a declared effect while an auto-attack
  // chain is open). Dispatch it like the organization phase does: resource
  // events through the resource flow, everything else through the
  // chain/hazard short-event flow.
  if (action.type === 'play-short-event') {
    const player = playerById(state, action.player);
    const card = action.cardInstanceId ? player?.hand.find(c => c.instanceId === action.cardInstanceId) : undefined;
    const def = card ? defById(state, card.definitionId) : undefined;
    return isResourceEventCard(def)
      ? handlePlayResourceShortEvent(state, action)
      : handlePlayShortEvent(state, action);
  }

  if (action.type !== 'pass' && action.type !== 'cancel-auto-attack' && action.type !== 'declare-burglary') {
    return { state, error: `Expected 'pass' during automatic-attacks step` };
  }

  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activePlayerIndex].companies[siteState.activeCompanyIndex];

  // The company may have dissolved mid-sequence (e.g. every character died
  // to an earlier automatic attack). Remaining attacks are moot — finish
  // this company's site-phase slot and move on.
  if (!company) {
    logDetail('Site automatic-attacks: active company dissolved — finishing its site-phase slot');
    return finishDissolvedCompanySlot(state, siteState);
  }

  const siteDef = state.cardPool[company.currentSite!.definitionId] as import('../types/cards.js').SiteCard;

  const attackIndex = siteState.automaticAttacksResolved;
  const autoAttacks = getActiveAutoAttacks(state, siteDef, company.currentSite!.instanceId);

  // Covert/overt status of the defending company (MELE site guardians). It
  // selects which auto-attacks apply (see autoAttackAppliesToCompany) and is
  // threaded into detainment computation so a "detainment against covert
  // company" site effect fires only against a covert company.
  const defendingCovert = isCovertCompany(company, state.players[activePlayerIndex], state);

  // Effective site type and forced-detainment flag, honoring any
  // site-transforming constraint bound to this site's definition id (Hold
  // Rebuilt and Repaired, as-88: the Ruins & Lairs becomes a Shadow-hold and
  // all automatic-attacks become detainment). The effective type drives the
  // standard detainment keying (§3.II.2.R1/B1); the forced flag overrides
  // detainment unconditionally for every alignment.
  const siteDefIdForAttacks = company.currentSite!.definitionId;
  const effectiveSiteType = getEffectiveSiteType(state, siteDefIdForAttacks, siteDef.siteType, company.currentSite!.instanceId);
  const forcedDetainment = siteAutoAttacksForcedDetainment(state, siteDefIdForAttacks);
  // Alatar wh-1: above 7 stage points, all detainment attacks against this
  // player's companies become normal — overriding even site-forced detainment.
  // Awaken Defenders le-103: an in-play long-event makes every automatic-attack
  // at this site type (Free-hold / Border-hold) resolve as a normal attack.
  // No Strangers at this Time (as-51): a bound `site-lock` with
  // `convertDetainmentVsMinion` makes the site's detainment attacks resolve
  // normally against a minion (Ringwraith) company.
  // Any source forces the site's automatic-attacks to be non-detainment.
  const antiMinionLock = siteLockAntiMinion(state, siteDefIdForAttacks);
  const defenderIsMinion = state.players[activePlayerIndex].alignment === Alignment.Ringwraith;
  const forcesNormalAttacks = normalAttackOverride(state, state.players[activePlayerIndex], { autoAttackSiteType: effectiveSiteType }).defenderForcesNormalAttacks
    || (defenderIsMinion && antiMinionLock.convertDetainment);

  // Advance past attacks that do not apply to this company's covert/overt
  // status (e.g. Minas Tirith's Dúnedain attack, "against overt company
  // only"). Indices into `autoAttacks` are preserved so combat.attackSource
  // still references the printed attack list correctly.
  const forewarnedIdx = siteState.selectedAutoAttackIndex;
  let resolveIdx = attackIndex;
  if (forewarnedIdx === undefined) {
    while (resolveIdx < autoAttacks.length
      && !autoAttackAppliesToCompany(autoAttacks[resolveIdx], defendingCovert)) {
      logDetail(`Site: skipping automatic-attack ${resolveIdx + 1}/${autoAttacks.length} (${autoAttacks[resolveIdx].creatureType}, against ${autoAttacks[resolveIdx].appliesTo} company only) — company is ${defendingCovert ? 'covert' : 'overt'}`);
      resolveIdx++;
    }
  }

  // Burglary (td-103): tap a character and the site to attempt burglary "in
  // lieu of facing" the site's automatic-attacks. Only legal before any
  // attack this slot has been faced or forewarned-selected, and before any
  // earlier burglary attempt this slot has already succeeded or failed.
  if (action.type === 'declare-burglary') {
    if (forewarnedIdx !== undefined || attackIndex !== 0
      || siteState.autoAttacksSkipped === true || siteState.soloAutoAttackCharacterId) {
      return { state, error: `Burglary attempt not available` };
    }
    if (autoAttacks.length === 0) {
      return { state, error: `No automatic-attacks to attempt burglary against` };
    }
    const player = state.players[activePlayerIndex];
    const handCard = findById(player.hand, action.cardInstanceId);
    if (!handCard) return { state, error: 'Burglary card not found in hand' };
    const def = defById(state, handCard.definitionId);
    const burglaryEffect = findCardEffect(def, 'burglary-attempt');
    if (!burglaryEffect) return { state, error: `${def?.name ?? '?'} has no burglary-attempt effect` };
    const char = player.characters[action.characterInstanceId];
    const charDef = char ? defById(state, char.definitionId) : undefined;
    if (!char || !charDef || !isCharacterCard(charDef)) {
      return { state, error: `${action.characterInstanceId as string} is not a character` };
    }
    if (char.status !== CardStatus.Untapped) {
      return { state, error: `${charDef.name} must be untapped to attempt burglary` };
    }
    if (!company.characters.includes(action.characterInstanceId)) {
      return { state, error: `${charDef.name} is not in the active company` };
    }

    const neverTaps = siteNeverTaps(state, company.currentSite);
    logDetail(`Site: ${charDef.name} taps (and taps the site${neverTaps ? ' — never-taps, left untapped' : ''}) to attempt burglary at "${siteDef.name}" in lieu of facing ${autoAttacks.length} automatic-attack(s)`);

    const nextState: GameState = updatePlayer(state, activePlayerIndex, p => ({
      ...p,
      hand: removeById(p.hand, handCard.instanceId),
      discardPile: [...p.discardPile, handCard],
      characters: { ...p.characters, [action.characterInstanceId as string]: { ...char, status: CardStatus.Tapped } },
      companies: p.companies.map(c => (c.id === company.id && c.currentSite && !neverTaps
        ? { ...c, currentSite: { ...c.currentSite, status: CardStatus.Tapped } }
        : c)),
    }));

    return {
      state: enqueueResolution(nextState, {
        source: handCard.instanceId,
        actor: state.activePlayer!,
        scope: { kind: 'company-site-subphase', companyId: company.id },
        kind: {
          type: 'burglary-attempt',
          characterInstanceId: action.characterInstanceId,
          companyId: company.id,
          threshold: burglaryEffect.threshold,
          scoutBonus: burglaryEffect.scoutBonus,
          hobbitBonus: burglaryEffect.hobbitBonus,
        },
      }),
    };
  }

  // CRF Site Phase / Automatic-attacks: "Any character may tap to cancel one
  // automatic-attack at his home site" if the home site is named. The
  // canceled attack still counts as faced — advance past it exactly like a
  // resolved attack, without initiating combat. Not offered for Forewarned's
  // single fixed selection (see legal-actions/site.ts).
  if (action.type === 'cancel-auto-attack') {
    if (forewarnedIdx !== undefined || resolveIdx >= autoAttacks.length) {
      return { state, error: `No automatic-attack left to cancel` };
    }
    const char = state.players[activePlayerIndex].characters[action.characterId];
    const charDef = char ? defById(state, char.definitionId) : undefined;
    if (!char || !charDef || !isCharacterCard(charDef)) {
      return { state, error: `${action.characterId} is not a character` };
    }
    if (char.status !== CardStatus.Untapped) {
      return { state, error: `${charDef.name} must be untapped to cancel an automatic-attack` };
    }
    if (!company.characters.includes(action.characterId)) {
      return { state, error: `${charDef.name} is not in the active company` };
    }
    if (!parseHomesiteNames(charDef.homesite ?? '').includes(siteDef.name)) {
      return { state, error: `${charDef.name}'s home site does not include "${siteDef.name}"` };
    }
    logDetail(`Site: ${charDef.name} taps to cancel automatic-attack ${resolveIdx + 1}/${autoAttacks.length} (${autoAttacks[resolveIdx].creatureType}) at home site "${siteDef.name}"`);
    return {
      state: {
        ...updatePlayer(state, activePlayerIndex, p => ({
          ...p,
          characters: { ...p.characters, [action.characterId]: { ...char, status: CardStatus.Tapped } },
        })),
        phaseState: { ...siteState, automaticAttacksResolved: resolveIdx + 1 },
      },
    };
  }

  // When Forewarned Is Forearmed selected a single attack, only that attack
  // is resolved; consider done after 1 attack (not after all autoAttacks.length).
  // Farmer Maggot (as-48) swapped the site card out from under the company
  // mid-sequence: the company was placed at the replacement rather than
  // entering it, so no further automatic-attack is faced at all.
  // The automatic-attack list is recomputed from in-play state on every
  // step, so the Forewarned-selected index can dangle if the list shrank
  // between selection and resolution (environment change, site transform,
  // a duplicating card leaving play). The selected attack no longer
  // exists, so the company faces nothing — indexing with the stale value
  // would read `undefined.creatureType` and crash.
  const forewarnedStale = forewarnedIdx !== undefined && forewarnedIdx >= autoAttacks.length;
  if (forewarnedStale) {
    logDetail(`Site: Forewarned-selected attack index ${forewarnedIdx} out of range — list shrank to ${autoAttacks.length} attack(s) since selection; company faces nothing`);
  }
  const allAttacksDone = siteState.autoAttacksSkipped === true
    ? true
    : forewarnedIdx !== undefined
      ? attackIndex >= 1 || forewarnedStale
      : resolveIdx >= autoAttacks.length;
  if (siteState.autoAttacksSkipped === true) {
    logDetail(`Site: automatic-attack sequence abandoned (site card replaced mid-attack) — no further attacks at ${siteDef.name}`);
  }

  // In the done-branch, treat skipped trailing attacks as resolved so the
  // duplicate-counting math (`effectiveResolved - autoAttacks.length`) holds.
  const effectiveResolved = forewarnedIdx !== undefined ? attackIndex : resolveIdx;

  if (allAttacksDone) {
    // Check for auto-attack-race-duplicate constraints (The Moon Is Dead).
    // Each matching auto-attack at the site must be faced a second time.
    // duplicatesRun = attackIndex - autoAttacks.length counts how many
    // race-based duplicates have already been initiated this site phase.
    const raceDupRaces = new Set<Race>();
    for (const c of state.activeConstraints) {
      if (c.kind.type === 'auto-attack-race-duplicate') {
        raceDupRaces.add(c.kind.race);
      }
    }
    // An abandoned sequence (Farmer Maggot as-48) faces nothing further at all —
    // not even a duplicated attack at the replacement site.
    if (raceDupRaces.size > 0 && siteState.autoAttacksSkipped !== true) {
      const duplicatableAttacks = autoAttacks.filter(aa => {
        const aaRace = normalizeCreatureRace(aa.creatureType);
        return aaRace !== undefined && raceDupRaces.has(aaRace);
      });
      const duplicatesRun = effectiveResolved - autoAttacks.length;
      // Lower bound matters as much as the upper one: while the site's base
      // attacks are still being worked through, `effectiveResolved` is below
      // `autoAttacks.length` and this count is negative. A negative array
      // index is not out of bounds in JS — it reads back `undefined` — so the
      // upper-bound check alone let it through and the next line crashed on
      // `undefined.creatureType`.
      if (duplicatesRun >= 0 && duplicatesRun < duplicatableAttacks.length) {
        const aa = duplicatableAttacks[duplicatesRun];
        const dupRace = normalizeCreatureRace(aa.creatureType);
        const inPlayNamesR = buildInPlayNames(state);
        const dupBoostCtxR = { companyId: company.id };
        const dupProwessR = resolveAttackProwess(state, aa.prowess, inPlayNamesR, dupRace, true, undefined, dupBoostCtxR, false, effectiveSiteType);
        const dupStrikesR = capSiteAutoAttackStrikes(state, company.currentSite!.definitionId, resolveAttackStrikes(state, aa.strikes, inPlayNamesR, dupRace, true, dupBoostCtxR, effectiveSiteType));
        const dupBodyR = resolveAttackBody(state, aa.body ?? null, inPlayNamesR, dupRace, dupBoostCtxR);
        logDetail(`Site: duplicating ${aa.creatureType} auto-attack (The Moon Is Dead): ${dupStrikesR} strikes, ${dupProwessR} prowess`);
        const dupDetainmentR = (!forcesNormalAttacks && (forcedDetainment || aa.forceDetainment === true || aa.detainmentAgainstPlayer === state.activePlayer || (aa.detainmentAgainstOvert === true && !defendingCovert))) || isDetainmentAttack({
          attackEffects: siteDef.effects,
          attackRace: dupRace ?? null,
          defendingAlignment: state.players[activePlayerIndex].alignment,
          defendingCovert,
          defendingSiteEffects: siteDef.effects,
          isAutomaticAttack: true,
          defenderForcesNormalAttacks: forcesNormalAttacks,
        });
        const dupAttackerChoosesR = resolveAttackerChoosesDefenders(
          state, aa.combatRules?.includes('attacker-chooses-defenders') ?? false, dupRace,
        );
        const dupCombatR: CombatState = makeCombatState(state, {
          attackSource: { type: 'automatic-attack', siteInstanceId: company.currentSite!.instanceId, attackIndex: effectiveResolved },
          companyId: company.id,
          defendingPlayerId: state.activePlayer!,
          attackingPlayerId: hazardPlayer(state).id,
          strikesTotal: dupStrikesR,
          strikeProwess: dupProwessR,
          creatureBody: dupBodyR,
          creatureRace: dupRace,
          assignmentPhase: dupAttackerChoosesR ? 'cancel-window' : 'defender',
          detainment: dupDetainmentR,
          ...(dupAttackerChoosesR ? { attackerChoosesDefenders: true } : {}),
          ...(siteState.soloAutoAttackCharacterId ? { soloDefenderInstanceId: siteState.soloAutoAttackCharacterId, excludeSoloDefenderAllies: true } : {}),
        });
        return {
          state: {
            ...state,
            combat: dupCombatR,
            phaseState: { ...siteState, automaticAttacksResolved: effectiveResolved + 1 },
          },
        };
      }
    }

    // Before advancing, check for auto-attack-duplicate constraints
    // (Incite Defenders). The duplicate re-uses the first auto-attack's
    // stats and combat rules — including `each-character`, which must
    // pre-assign one strike per company character (and facing allies)
    // rather than a single flat strike, exactly like the original attack —
    // and is faced as an additional combat.
    const dupConstraint = state.activeConstraints.find(c =>
      c.target.kind === 'company'
      && c.target.companyId === company.id
      && c.kind.type === 'auto-attack-duplicate',
    );
    if (dupConstraint && autoAttacks.length > 0) {
      const aa = autoAttacks[0];
      const inPlayNames2 = buildInPlayNames(state);
      const creatureRace2 = normalizeCreatureRace(aa.creatureType);
      const dupBoostCtx = { companyId: company.id };
      const dupProwess = resolveAttackProwess(state, aa.prowess, inPlayNames2, creatureRace2, true, undefined, dupBoostCtx, false, effectiveSiteType);
      const dupStrikes = capSiteAutoAttackStrikes(state, company.currentSite!.definitionId, resolveAttackStrikes(state, aa.strikes, inPlayNames2, creatureRace2, true, dupBoostCtx, effectiveSiteType));
      const dupBody = resolveAttackBody(state, aa.body ?? null, inPlayNames2, creatureRace2, dupBoostCtx);
      const dupIsEachCharacter = aa.combatRules?.includes('each-character') ?? false;
      const dupEachCharacterCompany = siteState.soloAutoAttackCharacterId
        ? { ...company, characters: company.characters.filter(id => id === siteState.soloAutoAttackCharacterId) }
        : company;
      // Burglary (td-103) failure: no combat support at all, not even an
      // ally hosted by the solo defender himself (CRF 22: "as though he
      // were a one-character company", mirroring the Hunt's Noble Hound
      // ruling) — skip the ally pre-assignment entirely.
      const dupFacingAllies = dupIsEachCharacter && !siteState.soloAutoAttackCharacterId
        ? facingAlliesFor(state, state.players[activePlayerIndex], dupEachCharacterCompany)
        : [];
      const dupPreAssignedStrikes: StrikeAssignment[] = dupIsEachCharacter
        ? [
            ...dupEachCharacterCompany.characters.map(charId => ({ characterId: charId, excessStrikes: 0, resolved: false })),
            ...dupFacingAllies.map(allyId => ({ characterId: allyId, excessStrikes: 0, resolved: false })),
          ]
        : [];
      const dupStrikesTotal = dupIsEachCharacter ? dupPreAssignedStrikes.length : dupStrikes;
      logDetail(`Site: initiating duplicate automatic attack (Incite Defenders): ${aa.creatureType} (${dupStrikesTotal} strikes, ${dupProwess} prowess${dupIsEachCharacter ? ', each-character mode' : ''})`);
      const dupState = removeConstraint(state, dupConstraint.id);
      const dupDetainment = (!forcesNormalAttacks && (forcedDetainment || aa.forceDetainment === true || aa.detainmentAgainstPlayer === state.activePlayer || (aa.detainmentAgainstOvert === true && !defendingCovert))) || isDetainmentAttack({
        attackEffects: siteDef.effects,
        attackRace: creatureRace2 ?? null,
        defendingAlignment: state.players[activePlayerIndex].alignment,
        defendingCovert,
        defendingSiteEffects: siteDef.effects,
        isAutomaticAttack: true,
        defenderForcesNormalAttacks: forcesNormalAttacks,
      });
      const dupAttackerChooses = resolveAttackerChoosesDefenders(
        state, aa.combatRules?.includes('attacker-chooses-defenders') ?? false, creatureRace2,
      );
      const dupBaseCombat: CombatState = {
        attackSource: { type: 'automatic-attack', siteInstanceId: company.currentSite!.instanceId, attackIndex: effectiveResolved },
        companyId: company.id,
        defendingPlayerId: state.activePlayer!,
        attackingPlayerId: hazardPlayer(state).id,
        strikesTotal: dupStrikesTotal,
        strikeProwess: dupProwess,
        creatureBody: dupBody,
        creatureRace: creatureRace2,
        strikeAssignments: dupPreAssignedStrikes,
        currentStrikeIndex: 0,
        phase: dupIsEachCharacter ? 'resolve-strike' : 'assign-strikes',
        assignmentPhase: dupIsEachCharacter ? 'done' : (dupAttackerChooses ? 'cancel-window' : 'defender'),
        bodyCheckTarget: null,
        detainment: dupDetainment,
        ...(dupAttackerChooses ? { attackerChoosesDefenders: true } : {}),
        ...(aa.combatRules?.includes('cannot-be-canceled') ? { uncancelable: true } : {}),
        ...(aa.combatRules?.includes('wound-eliminates') ? { woundEliminates: true } : {}),
        ...(aa.combatRules?.includes('weapons-ineffective') ? { weaponsIneffective: true } : {}),
        ...(dupIsEachCharacter ? { eachCharacterFacesOneStrike: true } : {}),
        ...(siteState.soloAutoAttackCharacterId ? { soloDefenderInstanceId: siteState.soloAutoAttackCharacterId, excludeSoloDefenderAllies: true } : {}),
      };
      const dupCombat: CombatState = dupIsEachCharacter && dupPreAssignedStrikes.length > 1
        ? { ...dupBaseCombat, phase: 'choose-strike-order', currentStrikeIndex: 0, bodyCheckTarget: null }
        : dupBaseCombat;
      return {
        state: {
          ...dupState,
          combat: dupCombat,
          phaseState: { ...siteState, automaticAttacksResolved: effectiveResolved + 1 },
        },
      };
    }

    // No Strangers at this Time (as-51): a bound `site-lock` with
    // `duplicateFirstAutoAttackVsMinion` gives every version of the site one
    // additional automatic-attack against a minion (Ringwraith) company — an
    // exact copy of the first automatic-attack listed on the site card. The
    // copy re-resolves through `resolveAttack*`, so its runtime modifications
    // ("including all modifications") are re-applied. Faced exactly once
    // (guarded by `siteLockMinionAttackDone`), after every printed attack and
    // any race/incite duplicates.
    if (!siteState.siteLockMinionAttackDone
      && defenderIsMinion
      && antiMinionLock.duplicateFirstAutoAttack
      && autoAttacks.length > 0) {
      const aa = autoAttacks[0];
      const inPlayNamesM = buildInPlayNames(state);
      const creatureRaceM = normalizeCreatureRace(aa.creatureType);
      const dupBoostCtxM = { companyId: company.id };
      const dupProwessM = resolveAttackProwess(state, aa.prowess, inPlayNamesM, creatureRaceM, true, undefined, dupBoostCtxM, false, effectiveSiteType);
      const dupStrikesM = capSiteAutoAttackStrikes(state, company.currentSite!.definitionId, resolveAttackStrikes(state, aa.strikes, inPlayNamesM, creatureRaceM, true, dupBoostCtxM, effectiveSiteType));
      const dupBodyM = resolveAttackBody(state, aa.body ?? null, inPlayNamesM, creatureRaceM, dupBoostCtxM);
      logDetail(`Site: initiating minion-only additional automatic-attack (No Strangers at this Time): ${aa.creatureType} (${dupStrikesM} strikes, ${dupProwessM} prowess)`);
      const dupDetainmentM = (!forcesNormalAttacks && (forcedDetainment || aa.forceDetainment === true || aa.detainmentAgainstPlayer === state.activePlayer || (aa.detainmentAgainstOvert === true && !defendingCovert))) || isDetainmentAttack({
        attackEffects: siteDef.effects,
        attackRace: creatureRaceM ?? null,
        defendingAlignment: state.players[activePlayerIndex].alignment,
        defendingCovert,
        defendingSiteEffects: siteDef.effects,
        isAutomaticAttack: true,
        defenderForcesNormalAttacks: forcesNormalAttacks,
      });
      const dupAttackerChoosesM = resolveAttackerChoosesDefenders(
        state, aa.combatRules?.includes('attacker-chooses-defenders') ?? false, creatureRaceM,
      );
      const dupCombatM: CombatState = makeCombatState(state, {
        attackSource: { type: 'automatic-attack', siteInstanceId: company.currentSite!.instanceId, attackIndex: effectiveResolved },
        companyId: company.id,
        defendingPlayerId: state.activePlayer!,
        attackingPlayerId: hazardPlayer(state).id,
        strikesTotal: dupStrikesM,
        strikeProwess: dupProwessM,
        creatureBody: dupBodyM,
        creatureRace: creatureRaceM,
        assignmentPhase: dupAttackerChoosesM ? 'cancel-window' : 'defender',
        detainment: dupDetainmentM,
        ...(dupAttackerChoosesM ? { attackerChoosesDefenders: true } : {}),
        ...(aa.combatRules?.includes('cannot-be-canceled') ? { uncancelable: true } : {}),
        ...(aa.combatRules?.includes('wound-eliminates') ? { woundEliminates: true } : {}),
        ...(aa.combatRules?.includes('weapons-ineffective') ? { weaponsIneffective: true } : {}),
        ...(siteState.soloAutoAttackCharacterId ? { soloDefenderInstanceId: siteState.soloAutoAttackCharacterId, excludeSoloDefenderAllies: true } : {}),
      });
      return {
        state: {
          ...state,
          combat: dupCombatM,
          phaseState: { ...siteState, automaticAttacksResolved: effectiveResolved + 1, siteLockMinionAttackDone: true },
        },
      };
    }

    // All printed automatic-attacks resolved. A site-rule `dynamic-auto-attack`
    // (e.g. The Under-leas dm-40: "(2nd) Opponent may play … from his hand")
    // is faced last, in card order — offer it now if it hasn't been faced yet.
    const hasDynamicAutoAttack = siteDef.effects?.some(e => e.type === 'site-rule' && e.rule === 'dynamic-auto-attack') ?? false;
    if (hasDynamicAutoAttack && !siteState.dynamicAutoAttackDone) {
      logDetail('Site: all printed automatic-attacks resolved → advancing to play-site-auto-attack (dynamic)');
      return {
        state: {
          ...state,
          phaseState: { ...siteState, step: 'play-site-auto-attack' as const },
        },
      };
    }

    // All automatic attacks resolved — advance to declare-agent-attack
    logDetail('Site: all automatic attacks resolved → declare-agent-attack');
    return {
      state: {
        ...state,
        phaseState: { ...siteState, step: 'declare-agent-attack' as const, siteEntered: true },
      },
    };
  }

  // Initiate combat for the next applicable automatic attack (or the
  // Forewarned-selected one). `resolveIdx` has already advanced past any
  // attacks that do not apply to this company's covert/overt status.
  const resolvedAttackIndex = forewarnedIdx !== undefined ? forewarnedIdx : resolveIdx;
  const aa = autoAttacks[resolvedAttackIndex];
  const hazardPlayerId = hazardPlayer(state).id;

  const inPlayNames = buildInPlayNames(state);
  const creatureRace = normalizeCreatureRace(aa.creatureType);
  const aaBoostCtx = { companyId: company.id };
  const baseEffective = resolveAttackProwess(state, aa.prowess, inPlayNames, creatureRace, true, undefined, aaBoostCtx, false, effectiveSiteType);
  const effectiveStrikes = resolveAttackStrikes(state, aa.strikes, inPlayNames, creatureRace, true, aaBoostCtx, effectiveSiteType);
  const effectiveBody = resolveAttackBody(state, aa.body ?? null, inPlayNames, creatureRace, aaBoostCtx);

  // One-shot prowess boost from short-event environments like Choking
  // Shadows. Stored as an `attribute-modifier` constraint targeting
  // this company and gated by `site.type`. Consume the first matching
  // entry (single-use semantics).
  let boostedState: GameState = state;
  const boost = resolveEffective(
    state,
    { kind: 'company', companyId: company.id },
    'auto-attack.prowess',
    baseEffective,
    { site: { type: siteDef.siteType } },
  );
  let effectiveProwess = boost.value;
  if (boost.consumedIds.length > 0) {
    for (const id of boost.consumedIds) {
      const src = state.activeConstraints.find(c => c.id === id);
      if (src) logDetail(`Site: consuming attribute-modifier (auto-attack.prowess +${boost.value - baseEffective}) from "${cardName(state, src.sourceDefinitionId, '?')}"`);
      boostedState = removeConstraint(boostedState, id);
    }
  }

  // Arouse Defenders (le-101): a single-use `auto-attack-boost` constraint on
  // this company boosts the prowess of one automatic-attack (the first faced)
  // and can make it uncancelable. Consume the first matching constraint.
  let arouseUncancelable = false;
  const arouseBoost = boostedState.activeConstraints.find(
    c => c.target.kind === 'company'
      && c.target.companyId === company.id
      && c.kind.type === 'auto-attack-boost',
  );
  if (arouseBoost && arouseBoost.kind.type === 'auto-attack-boost') {
    effectiveProwess += arouseBoost.kind.prowessBonus;
    arouseUncancelable = arouseBoost.kind.uncancelable;
    logDetail(`Site: consuming auto-attack-boost (+${arouseBoost.kind.prowessBonus} prowess${arouseBoost.kind.uncancelable ? ', cannot be canceled' : ''}) from "${cardName(state, arouseBoost.sourceDefinitionId, '?')}"`);
    boostedState = removeConstraint(boostedState, arouseBoost.id);
  }

  // Liquid Fire (wh-52): a single-use `defeat-attack-strikes` constraint on
  // this company causes all of this attack's strikes to be automatically
  // defeated (as if parried), regardless of the roll — unless the creature's
  // race is excluded (Dragon, Ringwraith/Nazgûl, Balrog), in which case the
  // constraint is left in place for a later qualifying attack this visit.
  let forcedStrikeDefeat = false;
  let forcedDefeatBodyCheckModifier = 0;
  const defeatStrikesConstraint = boostedState.activeConstraints.find(
    c => c.target.kind === 'company'
      && c.target.companyId === company.id
      && c.kind.type === 'defeat-attack-strikes',
  );
  if (defeatStrikesConstraint && defeatStrikesConstraint.kind.type === 'defeat-attack-strikes') {
    if (creatureRace && defeatStrikesConstraint.kind.excludeRaces.includes(creatureRace)) {
      logDetail(`Site: defeat-attack-strikes constraint present but "${creatureRace}" is excluded — ${aa.creatureType} attacks normally`);
    } else {
      forcedStrikeDefeat = true;
      forcedDefeatBodyCheckModifier = defeatStrikesConstraint.kind.bodyCheckModifier;
      logDetail(`Site: consuming defeat-attack-strikes constraint from "${cardName(state, defeatStrikesConstraint.sourceDefinitionId, '?')}" — all strikes of this ${aa.creatureType} attack automatically fail (creature body checks modified by ${forcedDefeatBodyCheckModifier})`);
      boostedState = removeConstraint(boostedState, defeatStrikesConstraint.id);
    }
  }

  // Unabated in Malice (ba-26): consume any pending modify-attack constraint
  // installed when the card was played openly in M/H directly onto this
  // not-yet-initiated automatic-attack (rule 9.3.2.3) — see
  // `consumePendingAttackModifier` and the M/H gating in
  // `movement-hazard.ts`. Applies the same strike/prowess/body deltas, and
  // arms cancel protection, that the live combat modify-attack action would.
  const pendingModifier = consumePendingAttackModifier(boostedState, company.id, siteDef.id, {
    strikesTotal: effectiveStrikes,
    strikeProwess: effectiveProwess,
    creatureBody: effectiveBody,
  });
  boostedState = pendingModifier.state;
  effectiveProwess = pendingModifier.strikeProwess;
  let finalStrikes = pendingModifier.strikesTotal;

  // Quiet Lands (tw-309): "the number of strikes for one automatic-attack at a
  // Shadow-hold or a Ruins & Lairs is reduced by half (rounded up)" — a
  // turn-scoped constraint bound to this company, site and attack index.
  const halvedBy = boostedState.activeConstraints.find(
    c => c.target.kind === 'company'
      && c.target.companyId === company.id
      && c.kind.type === 'auto-attack-strikes-halved'
      && c.kind.siteDefinitionId === company.currentSite!.definitionId
      && c.kind.attackIndex === resolvedAttackIndex,
  );
  if (halvedBy) {
    const halved = Math.ceil(finalStrikes / 2);
    logDetail(`Site: "${cardName(state, halvedBy.sourceDefinitionId, '?')}" halves the strikes of this automatic-attack: ${finalStrikes} → ${halved}`);
    finalStrikes = halved;
  }
  finalStrikes = capSiteAutoAttackStrikes(boostedState, company.currentSite!.definitionId, finalStrikes);
  const finalBody = pendingModifier.creatureBody;

  const isEachCharacter = aa.combatRules?.includes('each-character') ?? false;
  // Burglary (td-103) failure: the tapped character faces the site's
  // automatic-attacks alone — restrict the "each character faces one strike"
  // pre-assignment to just that character, exactly like the legal-action
  // defender/attacker strike-assignment restriction below.
  const eachCharacterCompany = siteState.soloAutoAttackCharacterId
    ? { ...company, characters: company.characters.filter(id => id === siteState.soloAutoAttackCharacterId) }
    : company;
  // "each character faces 1 strike": total = company size, strikes pre-assigned one per
  // character. Per CoE 2.V.2.2, allies are treated as characters for facing strikes, so
  // they are pre-assigned a strike too (unless a play-flag makes them immune to attacks).
  // Burglary failure is the exception: the solo defender receives no combat
  // support at all, not even an ally he himself hosts (CRF 22: "as though he
  // were a one-character company", mirroring the Hunt's Noble Hound ruling).
  const facingAllies = isEachCharacter && !siteState.soloAutoAttackCharacterId
    ? facingAlliesFor(state, state.players[activePlayerIndex], eachCharacterCompany)
    : [];
  const preAssignedStrikes: StrikeAssignment[] = isEachCharacter
    ? [
        ...eachCharacterCompany.characters.map(charId => ({ characterId: charId, excessStrikes: 0, resolved: false })),
        ...facingAllies.map(allyId => ({ characterId: allyId, excessStrikes: 0, resolved: false })),
      ]
    : [];
  const strikesTotalValue = isEachCharacter ? preAssignedStrikes.length : finalStrikes;

  logDetail(`Site: initiating automatic attack ${resolvedAttackIndex + 1}/${autoAttacks.length}: ${aa.creatureType} (${aa.strikes} strikes${finalStrikes !== aa.strikes ? ` → ${finalStrikes}` : ''}, ${aa.prowess} prowess${effectiveProwess !== aa.prowess ? ` → ${effectiveProwess}` : ''}${finalStrikes !== aa.strikes || effectiveProwess !== aa.prowess ? ' after global effects' : ''}${isEachCharacter ? `, each-character mode → ${strikesTotalValue} total pre-assigned` : ''})`);

  const aaAttackerChooses = resolveAttackerChoosesDefenders(
    state, aa.combatRules?.includes('attacker-chooses-defenders') ?? false, creatureRace,
  );

  // Build a temporary combat state to compute the initial phase via nextStrikePhase.
  const baseCombat: CombatState = {
    attackSource: { type: 'automatic-attack', siteInstanceId: company.currentSite!.instanceId, attackIndex: resolvedAttackIndex },
    companyId: company.id,
    defendingPlayerId: state.activePlayer!,
    attackingPlayerId: hazardPlayerId,
    strikesTotal: strikesTotalValue,
    strikeProwess: effectiveProwess,
    creatureBody: finalBody,
    creatureRace,
    strikeAssignments: preAssignedStrikes,
    currentStrikeIndex: 0,
    phase: isEachCharacter ? 'resolve-strike' : 'assign-strikes',
    assignmentPhase: isEachCharacter ? 'done' : (aaAttackerChooses ? 'cancel-window' : 'defender'),
    bodyCheckTarget: null,
    // `aa.forceDetainment` is set on runtime-injected attacks with no race/keying
    // (FEAR! FIRE! FOES! as-29 Mode A), for which the §3.II derivation cannot
    // apply — still overridden to normal when the defender forces normal attacks.
    // Per the CoE glossary, "only attacks from hazard creature cards are
    // considered keyed (unless a card's effect states otherwise)" — a site's
    // own automatic-attack is not a hazard creature card, so it is never
    // implicitly "keyed to" the site's type for §3.II.2.R1/B1 purposes.
    // Detainment for an automatic-attack must come from an explicit source:
    // `aa.forceDetainment` / `aa.detainmentAgainstPlayer` /
    // `aa.detainmentAgainstOvert` above, or a `combat-detainment` /
    // `attacks-are-detainment` site effect consulted inside isDetainmentAttack.
    detainment: (!forcesNormalAttacks && (forcedDetainment || aa.forceDetainment === true || aa.detainmentAgainstPlayer === state.activePlayer || (aa.detainmentAgainstOvert === true && !defendingCovert))) || isDetainmentAttack({
      attackEffects: siteDef.effects,
      attackRace: creatureRace ?? null,
      defendingAlignment: state.players[activePlayerIndex].alignment,
      defendingCovert,
      defendingSiteEffects: siteDef.effects,
      isAutomaticAttack: true,
      defenderForcesNormalAttacks: forcesNormalAttacks,
    }),
    ...(forewarnedIdx !== undefined ? { isolated: true, uncancelable: true } : {}),
    // "cannot be canceled" (Vile Fumes' Gas wh-54, Shelob's Lair le-402)
    // suppresses cancel-attack actions; "wound-eliminates" upgrades any wound
    // dealt by this attack into immediate elimination. Arouse Defenders
    // (le-101) makes its boosted attack uncancelable via `arouseUncancelable`.
    ...((aa.combatRules?.includes('cannot-be-canceled') || arouseUncancelable) ? { uncancelable: true } : {}),
    ...(aa.combatRules?.includes('wound-eliminates') ? { woundEliminates: true } : {}),
    ...(aa.combatRules?.includes('weapons-ineffective') ? { weaponsIneffective: true } : {}),
    ...(aaAttackerChooses ? { attackerChoosesDefenders: true } : {}),
    ...(isEachCharacter ? { eachCharacterFacesOneStrike: true } : {}),
    ...(forcedStrikeDefeat ? { forcedStrikeDefeat: true, forcedDefeatBodyCheckModifier } : {}),
    ...(siteState.soloAutoAttackCharacterId ? { soloDefenderInstanceId: siteState.soloAutoAttackCharacterId, excludeSoloDefenderAllies: true } : {}),
    ...(pendingModifier.cancelProtection ? { cancelProtection: pendingModifier.cancelProtection } : {}),
  };

  // For each-character attacks with multiple characters, start at choose-strike-order.
  let combat: CombatState = baseCombat;
  if (isEachCharacter && preAssignedStrikes.length > 1) {
    combat = { ...baseCombat, phase: 'choose-strike-order', currentStrikeIndex: 0, bodyCheckTarget: null };
  } else if (isEachCharacter && preAssignedStrikes.length === 1) {
    combat = { ...baseCombat, phase: 'resolve-strike', currentStrikeIndex: 0, attackerStep1Done: false, bodyCheckTarget: null };
  }

  return {
    state: {
      ...boostedState,
      combat,
      phaseState: { ...siteState, automaticAttacksResolved: effectiveResolved + 1 },
    },
  };
}

/**
 * The in-play `site-item-trap` host (either player's) trapping the site
 * `siteDef`, if any:
 * - Troll-purse (dm-95) / Known to an Ounce (td-39) played on a site — bound
 *   via `attachedToSite` to that site definition;
 * - Known to an Ounce played on a Dragon at-home manifestation — bound via
 *   `attachedTo` to the at-home card, trapping that Dragon's lair (the site
 *   whose `lairOf` matches the at-home card's `manifestId`).
 */
function findSiteItemTrap(
  state: GameState,
  siteDef: import('../types/cards.js').SiteCard,
): { hostInstanceId: CardInstanceId; effect: import('../types/effects.js').SiteItemTrapEffect } | null {
  const lairOf = (siteDef as { lairOf?: string }).lairOf;
  for (const p of state.players) {
    for (const card of p.cardsInPlay) {
      const effect = findCardEffect(defById(state, card.definitionId), 'site-item-trap');
      if (!effect) continue;
      if (card.attachedToSite === siteDef.id) return { hostInstanceId: card.instanceId, effect };
      if (card.attachedTo !== undefined && lairOf !== undefined) {
        const target = state.players.flatMap(q => q.cardsInPlay).find(c => c.instanceId === card.attachedTo);
        const targetDef = target ? defById(state, target.definitionId) : undefined;
        if (targetDef && (targetDef as { manifestId?: string }).manifestId === lairOf
          && getCardEffects(targetDef).some(e => e.type === 'dragon-at-home')) {
          return { hostInstanceId: card.instanceId, effect };
        }
      }
    }
  }
  return null;
}

/**
 * Troll-purse (dm-95) / Known to an Ounce (td-39): when any item is played at
 * a trapped site, the company must face all the site's automatic-attacks
 * again. If such a trap exists at the active company's site, initiate the
 * first re-faced attack and enter the `troll-purse-attacks` site sub-step; the
 * rest are sequenced by {@link handleSiteTrollPurseAttacks}. Returns null if
 * no trap applies to the company's current site.
 */
function maybeTriggerSiteItemTrap(
  state: GameState,
  playerIndex: number,
  companyIndex: number,
): GameState | null {
  const player = state.players[playerIndex];
  const company = player.companies[companyIndex];
  if (!company?.currentSite) return null;
  const siteDef = defById(state, company.currentSite.definitionId);
  if (!siteDef || !isSiteCard(siteDef)) return null;
  const autoAttacks = getActiveAutoAttacks(state, siteDef, company.currentSite.instanceId);
  if (autoAttacks.length === 0) return null;

  const trap = findSiteItemTrap(state, siteDef);
  if (!trap) return null;
  const hostInstanceId = trap.hostInstanceId;
  const prowessBonus = trap.effect.prowessBonus ?? 0;
  const hostName = resolveDef(state, hostInstanceId)?.name ?? 'site-item-trap';

  logDetail(`${hostName}: item played at ${siteDef.name} — company re-faces ${autoAttacks.length} automatic-attack(s) at +${prowessBonus} prowess${trap.effect.takesPrisoner ? ' (prisoner on success)' : ''}`);
  const combat = buildSiteRepeatedAttackCombat(state, company, siteDef, autoAttacks[0], 0, {
    prowessBonus,
    ...(trap.effect.takesPrisoner
      ? { trollPursePrisoner: { hostInstanceId, siteInstanceId: company.currentSite.instanceId } }
      : {}),
  });
  const siteState = requirePhaseState(state, Phase.Site);
  return {
    ...state,
    combat,
    phaseState: {
      ...siteState,
      step: 'troll-purse-attacks' as const,
      trollPurseReface: { hostInstanceId, prowessBonus, resolved: 1 },
    },
  };
}

/**
 * Handle the 'troll-purse-attacks' step: sequence the remaining re-faced
 * automatic-attacks (Troll-purse dm-95). Each `pass` initiates the next
 * re-faced attack; once all of the site's automatic-attacks have been
 * re-faced, control returns to the 'play-resources' step so the resource
 * player may continue playing resources.
 */
function handleSiteTrollPurseAttacks(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  if (action.type !== 'pass') {
    return { state, error: `Expected 'pass' during troll-purse-attacks step` };
  }
  const reface = siteState.trollPurseReface;
  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activePlayerIndex].companies[siteState.activeCompanyIndex];
  const siteDef = companySiteDef(state, company);
  const autoAttacks = siteDef ? getActiveAutoAttacks(state, siteDef, company.currentSite?.instanceId) : [];

  if (!reface || reface.resolved >= autoAttacks.length) {
    logDetail('Troll-purse: all re-faced automatic-attacks resolved → play-resources');
    return {
      state: {
        ...state,
        phaseState: { ...siteState, step: 'play-resources' as const, trollPurseReface: undefined },
      },
    };
  }

  const aa = autoAttacks[reface.resolved];
  logDetail(`Troll-purse: re-facing automatic-attack ${reface.resolved + 1}/${autoAttacks.length} (+${reface.prowessBonus} prowess)`);
  const takesPrisoner = findCardEffect(resolveDef(state, reface.hostInstanceId), 'site-item-trap')?.takesPrisoner === true;
  const combat = buildSiteRepeatedAttackCombat(state, company, siteDef as import('../types/cards.js').SiteCard, aa, reface.resolved, {
    prowessBonus: reface.prowessBonus,
    ...(takesPrisoner
      ? { trollPursePrisoner: { hostInstanceId: reface.hostInstanceId, siteInstanceId: company.currentSite!.instanceId } }
      : {}),
  });
  return {
    state: {
      ...state,
      combat,
      phaseState: { ...siteState, trollPurseReface: { ...reface, resolved: reface.resolved + 1 } },
    },
  };
}

/**
 * Handle the 'bells-ringing-attacks' step: sequence the automatic-attacks
 * re-faced by All the Bells Ringing (as-44). Each `pass` initiates the next
 * re-faced attack (forced normal, not detainment); once all of the site's
 * automatic-attacks have been re-faced, control returns to
 * 'declare-company-attack' with `opponentInteractionThisTurn` reset to
 * `null`, so the minion company may declare the CvCC attack again.
 */
function handleSiteBellsRingingAttacks(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  if (action.type !== 'pass') {
    return { state, error: `Expected 'pass' during bells-ringing-attacks step` };
  }
  const reface = siteState.bellsRingingReface;
  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activePlayerIndex].companies[siteState.activeCompanyIndex];
  const siteDef = companySiteDef(state, company);
  const autoAttacks = siteDef ? getActiveAutoAttacks(state, siteDef, company.currentSite?.instanceId) : [];

  if (!reface || reface.resolved >= autoAttacks.length) {
    logDetail('All the Bells Ringing: all re-faced automatic-attacks resolved → declare-company-attack (interaction cleared)');
    return {
      state: {
        ...state,
        phaseState: {
          ...siteState,
          step: 'declare-company-attack' as const,
          bellsRingingReface: undefined,
          opponentInteractionThisTurn: null,
        },
      },
    };
  }

  const aa = autoAttacks[reface.resolved];
  logDetail(`All the Bells Ringing: re-facing automatic-attack ${reface.resolved + 1}/${autoAttacks.length} (forced normal, not detainment)`);
  const combat = buildSiteRepeatedAttackCombat(state, company, siteDef as import('../types/cards.js').SiteCard, aa, reface.resolved, {
    prowessBonus: 0,
    forceNormalOverride: true,
  });
  return {
    state: {
      ...state,
      combat,
      phaseState: { ...siteState, bellsRingingReface: { resolved: reface.resolved + 1 } },
    },
  };
}

/**
 * The rescue-attack a company must face to rescue prisoners held by `host`
 * (CoE rule 8.36), expressed as a list of automatic-attack shapes:
 * - a host whose record carries capture-time `rescueAttacks` (To Get You Away
 *   dm-92: an agent-race attack) faces those;
 * - a `take-prisoner` host (e.g. Flies and Spiders dm-58) faces the effect's
 *   fixed `rescueAttacks` (race / strikes / prowess), at the rescue site drawn
 *   from the hazard player's location deck;
 * - a `site-item-trap` host (Troll-purse dm-95) faces the bound site's current
 *   automatic-attacks ("at the time of rescue"), i.e. the company's current
 *   site (which equals the host's rescue site).
 */
function rescueAttacksForHost(
  state: GameState,
  host: GameState['hazardHosts'][number],
  currentSiteDef: import('../types/cards.js').SiteCard | undefined,
): readonly AutomaticAttack[] {
  // A rescue-attack fixed at capture time (To Get You Away dm-92: "Same race
  // as agent") takes precedence over the host definition.
  if (host.rescueAttacks) {
    return host.rescueAttacks.map(ra => ({ creatureType: ra.race, strikes: ra.strikes, prowess: ra.prowess }));
  }
  const hostDef = defById(state, host.hostCard.definitionId);
  for (const eff of getCardEffects(hostDef)) {
    if (eff.type === 'take-prisoner') {
      return eff.rescueAttacks.map(ra => ({ creatureType: ra.race, strikes: ra.strikes, prowess: ra.prowess }));
    }
  }
  return currentSiteDef && isSiteCard(currentSiteDef) ? getActiveAutoAttacks(state, currentSiteDef) : [];
}

/**
 * Free all prisoners held by `hostInstanceId`: remove their
 * `character-is-prisoner` constraints and drop them from the host's prisoner
 * list (removing the host record if it becomes empty), and add them to the
 * rescuing company (they were held off to the side in no company). Used when a
 * rescue-attack has been faced (CoE rule 8.36). If the host card lives only in the host record
 * (i.e. it is not a permanent in `cardsInPlay`, e.g. Flies and Spiders dm-58),
 * it is discarded to its owner's pile when the record is dropped, so no instance
 * is lost. A site-bound trap (Troll-purse) stays in `cardsInPlay`.
 */
function freePrisonersOfHost(state: GameState, hostInstanceId: CardInstanceId, rescuingCompanyId: CompanyId): GameState {
  const host = state.hazardHosts.find(h => h.hostCard.instanceId === hostInstanceId);
  if (!host || host.prisoners.length === 0) return state;
  const freed = new Set(host.prisoners.map(p => p as string));
  logDetail(`Rescue: freeing ${host.prisoners.length} prisoner(s) held by ${hostInstanceId as string}`);
  const activeConstraints = state.activeConstraints.filter(c =>
    !(c.kind.type === 'character-is-prisoner'
      && c.kind.hostInstanceId === hostInstanceId
      && c.target.kind === 'character'
      && freed.has(c.target.characterId as string)),
  );
  // Drop the host record (no remaining prisoners).
  const hazardHosts = state.hazardHosts.filter(h => h.hostCard.instanceId !== hostInstanceId);
  let newState: GameState = { ...state, activeConstraints, hazardHosts };
  // "…which immediately join the company under general influence": a prisoner
  // costs its owner nothing while held (recompute-derived exempts it), so the
  // rescue hands the mind back to the general influence pool rather than to
  // whichever character was paying direct influence before the capture.
  newState = {
    ...newState,
    players: newState.players.map(p => {
      const rescued = (Object.keys(p.characters) as CardInstanceId[]).filter(id => freed.has(id as string));
      if (rescued.length === 0) return p;
      const characters = { ...p.characters };
      for (const id of rescued) {
        characters[id] = { ...characters[id], controlledBy: 'general' };
      }
      // Prisoners are held off to the side in no company; the rescued ones
      // join the rescuing company.
      const joining = rescued.filter(id => !p.companies.some(c => c.characters.includes(id)));
      if (joining.length > 0) logDetail(`Rescue: ${joining.length} freed prisoner(s) join company ${rescuingCompanyId as string}`);
      const companies = joining.length === 0 ? p.companies : p.companies.map(c => (c.id === rescuingCompanyId
        ? { ...c, characters: [...c.characters, ...joining] }
        : c));
      return { ...p, characters, companies };
    }) as unknown as GameState['players'],
  };
  // If the host card lives only in the record (not a `cardsInPlay` permanent),
  // discard it to its owner so the instance is preserved.
  const hostInPlay = state.players.some(p => p.cardsInPlay.some(c => c.instanceId === hostInstanceId));
  if (!hostInPlay) {
    const ownerIdx = getPlayerIndex(state, host.ownedBy);
    logDetail(`Rescue: host ${hostInstanceId as string} discarded to ${state.players[ownerIdx].name}'s pile`);
    newState = updatePlayer(newState, ownerIdx, p => ({ ...p, discardPile: [...p.discardPile, host.hostCard] }));
  }
  return newState;
}

/**
 * Handle the 'rescue-attacks' step: sequence the rescue-attack (the site's
 * automatic-attacks, CoE rule 8.36). Each `pass` initiates the next
 * automatic-attack as a normal (wounding) attack with the held prisoners
 * protected from strike assignment; once all are faced the prisoners are freed
 * and control returns to 'play-resources'.
 */
function handleSiteRescueAttacks(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  if (action.type !== 'pass') {
    return { state, error: `Expected 'pass' during rescue-attacks step` };
  }
  const rescue = siteState.rescueInProgress;
  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activePlayerIndex].companies[siteState.activeCompanyIndex];
  const siteCardDef = companySiteDef(state, company);
  const host = rescue ? state.hazardHosts.find(h => h.hostCard.instanceId === rescue.hostInstanceId) : undefined;
  const rescueAttacks = host ? rescueAttacksForHost(state, host, siteCardDef) : [];

  if (!rescue) {
    logDetail('Rescue: no rescue in progress → play-resources');
    return { state: { ...state, phaseState: { ...siteState, step: 'play-resources' as const } } };
  }
  if (rescue.resolved >= rescueAttacks.length) {
    // Every rescue-attack has been faced. The prisoners are not free yet:
    // rule 8.36 still asks for a character in the company to be tapped, and
    // whoever survived the attacks untapped is who can pay.
    logDetail('Rescue: all rescue-attack(s) faced → rescue-tap (a character must tap to free the prisoners)');
    return {
      state: { ...state, phaseState: { ...siteState, step: 'rescue-tap' as const } },
    };
  }

  const protectedIds = host ? host.prisoners : [];
  const aa = rescueAttacks[rescue.resolved];
  logDetail(`Rescue: facing rescue-attack ${rescue.resolved + 1}/${rescueAttacks.length}`);
  const combat = buildSiteRepeatedAttackCombat(state, company, siteCardDef as import('../types/cards.js').SiteCard, aa, rescue.resolved, {
    prowessBonus: 0,
    protectedFromStrikeAssignment: protectedIds,
  });
  return {
    state: {
      ...state,
      combat,
      phaseState: { ...siteState, rescueInProgress: { ...rescue, resolved: rescue.resolved + 1 } },
    },
  };
}

/**
 * Handle the 'declare-agent-attack' step (CoE Step 3, line 358).
 *
 * The hazard player either declares that an agent at the company's site will
 * attack, or passes to skip. On declaration:
 *  - If the agent is face-down, it is revealed in-place (rule 2.V.iii).
 *  - Prowess/body modifiers (rule 3.iv.6.1) are computed from the agent's
 *    state BEFORE any reveal, so face-down modifiers are applied correctly.
 *  - CombatState is built directly and set; the step advances to
 *    `resolve-attacks` where the resource player passes to initiate it.
 */
function handleDeclareAgentAttack(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  if (action.type === 'pass') {
    logDetail(`Site: declare-agent-attack → no agent attack declared (pass)`);
    // Near to Hear a Whisper (as-31): a company going through the
    // skip-site sequence never actually entered the site, even when it
    // faces this agent attack — `siteEntered` stays false so the
    // resolve-attacks step returns to the next company instead of
    // opening play-resources.
    const resolveState: SitePhaseState = { ...siteState, step: 'resolve-attacks' as const, siteEntered: !siteState.skippedSiteEntry };
    // Step 4 (2.V.iv) only has work to do "if the hazard player previously
    // declared any on-guard creature or agent hazard attacks". With none
    // pending, resolve the empty step immediately so the resource player
    // lands straight in play-resources instead of an extra pass-only window.
    const activeCompany = state.players[getPlayerIndex(state, state.activePlayer!)].companies[siteState.activeCompanyIndex];
    const hasDeclaredOnGuardAttack = activeCompany?.onGuardCards.some(og =>
      og.revealed && defById(state, og.definitionId)?.cardType === 'hazard-creature',
    ) ?? false;
    if (!hasDeclaredOnGuardAttack) {
      return handleSiteResolveAttacks(state, action, resolveState);
    }
    return { state: { ...state, phaseState: resolveState } };
  }

  if (action.type !== 'declare-agent-attack') {
    return { state, error: `Expected 'declare-agent-attack' or 'pass' during declare-agent-attack step, got '${action.type}'` };
  }

  // Find the agent
  let hazardPlayerIndex = -1;
  for (let i = 0; i < state.players.length; i++) {
    if (state.players[i].agents.some(a => a.character.instanceId === action.agentInstanceId)) {
      hazardPlayerIndex = i;
      break;
    }
  }
  if (hazardPlayerIndex === -1) {
    return { state, error: `Agent ${action.agentInstanceId} not found` };
  }

  const hazardPlayer = state.players[hazardPlayerIndex];
  const agent = hazardPlayer.agents.find(a => a.character.instanceId === action.agentInstanceId)!;
  const agentDef = defById(state, agent.character.definitionId);
  if (!agentDef || !isCharacterCard(agentDef)) {
    return { state, error: `Agent character definition not found for ${action.agentInstanceId}` };
  }

  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activePlayerIndex].companies[siteState.activeCompanyIndex];

  // --- Compute prowess/body modifiers NOW (before any reveal) ---
  // Rule 3.iv.6.1: face-down/face-up × at-home/not-at-home × wounded
  let prowess = agentDef.prowess;
  let body = agentDef.body;

  const isFaceDown = !agent.revealed;
  const isWounded = agent.character.status === CardStatus.Inverted;

  // Determine current site name for home-site check
  let currentSiteName: string | undefined;
  if (agent.siteStack.length > 0) {
    const topSite = agent.siteStack[agent.siteStack.length - 1];
    const topSiteDef = defById(state, topSite.definitionId);
    if (topSiteDef && isSiteCard(topSiteDef)) currentSiteName = topSiteDef.name;
  } else if (company?.currentSite) {
    // Empty siteStack: agent is at company's current site (which is one of its home sites)
    const companySiteDef = defById(state, company.currentSite.definitionId);
    if (companySiteDef && isSiteCard(companySiteDef)) currentSiteName = companySiteDef.name;
  }
  const homesiteNames = parseHomesiteNames(agentDef.homesite ?? '');
  const isAtHome = currentSiteName !== undefined && homesiteNames.includes(currentSiteName);

  if (isWounded) prowess -= 2;
  if (isFaceDown && !isAtHome) prowess += 2;
  if (isFaceDown && isAtHome) { prowess += 5; body += 1; }
  if (!isFaceDown && isAtHome) { prowess += 2; body += 1; }

  // Rule 3.ii.4: face-down at home → attacker assigns strikes. An
  // `agent-attack-modifier` effect on the agent's card (Taladhan dm-25:
  // "chooses defending characters") grants attacker assignment regardless
  // of the agent's face-down/at-home state, and may substitute the strike
  // result (a successful strike forces an item discard instead of a wound).
  const attackModifier = findCardEffect(agentDef, 'agent-attack-modifier');
  if (attackModifier) {
    logDetail(`Site: declare-agent-attack — "${agentDef.name}" has agent-attack-modifier (attackerAssigns: ${String(attackModifier.attackerAssigns ?? false)}, strikeEffect: ${attackModifier.strikeEffect ?? 'none'})`);
  }
  // Sudden Fury (dm-91): a turn-scoped `agent-attack-boost` bound to this
  // site adds strikes and makes the attacker choose the defending characters.
  const siteBoost = agentAttackSiteBoost(state, agentDef, company?.currentSite?.definitionId);
  const attackerAssigns = (isFaceDown && isAtHome) || attackModifier?.attackerAssigns === true
    || siteBoost.attackerChoosesDefenders;

  // "Agent only: may tap for an extra strike" (Elerína dm-7): the declare
  // action may carry tapForExtraStrike — the agent taps as part of the
  // declaration and the attack has 2 strikes instead of 1.
  const tapForExtraStrike = action.tapForExtraStrike === true;
  if (tapForExtraStrike) {
    if (attackModifier?.tapForExtraStrike !== true) {
      return { state, error: `Agent "${agentDef.name}" has no tap-for-extra-strike ability` };
    }
    if (agent.character.status !== CardStatus.Untapped) {
      return { state, error: `Agent "${agentDef.name}" must be untapped to tap for an extra strike` };
    }
  }
  // --- Global "all <race> attacks" modifiers (rule 2.V.iii attacks included) ---
  // An agent hazard attack is an attack made by a character of the agent's own
  // race, so game-wide race-keyed attack modifiers reach it just as they reach
  // hazard creatures and site automatic-attacks (Chill Them with Fear le-106:
  // "All Elf, Dwarf, Dúnadan, and Hobbit attacks receive +2 prowess and +2
  // strikes"). Cards that mean only creature attacks say so and gate on
  // `attack.isAgentAttack` (Rank upon Rank dm-80, Sun tw-335). The company
  // context is passed so company-bound modifiers ("Any attack against this
  // company" — Swarm of Bats le-237) apply to the company actually attacked.
  const agentInPlayNames = buildInPlayNames(state);
  const agentBoostCtx = company
    ? { companyId: company.id, creatureInstanceId: action.agentInstanceId }
    : undefined;
  const modifiedProwess = resolveAttackProwess(
    state, prowess, agentInPlayNames, agentDef.race, false, undefined, agentBoostCtx, true,
  );
  const modifiedBody = resolveAttackBody(
    state, body, agentInPlayNames, agentDef.race, agentBoostCtx, true,
  );
  const baseStrikes = (tapForExtraStrike ? 2 : 1) + siteBoost.strikesBonus;
  const strikesTotal = resolveAttackStrikes(
    state, baseStrikes, agentInPlayNames, agentDef.race, false, agentBoostCtx, undefined, true,
  );
  if (modifiedProwess !== prowess || strikesTotal !== baseStrikes || modifiedBody !== body) {
    logDetail(`Site: declare-agent-attack — "${agentDef.name}" (${agentDef.race}) modified by attacks-in-play: prowess ${prowess} → ${modifiedProwess}, strikes ${baseStrikes} → ${strikesTotal}, body ${body} → ${String(modifiedBody)}`);
  }
  prowess = modifiedProwess;
  body = modifiedBody ?? body;

  // Rule 3.II.2.R3/B3: Ringwraith/Balrog players → detainment
  const defendingAlignment = state.players[activePlayerIndex].alignment;
  const detainment = defendingAlignment === Alignment.Ringwraith || defendingAlignment === Alignment.Balrog;

  logDetail(`Site: declare-agent-attack — "${agentDef.name}" prowess ${prowess}, body ${body}, faceDown: ${isFaceDown}, atHome: ${isAtHome}, detainment: ${detainment}`);

  // --- Reveal face-down agent in-place ---
  // The agent stays at its current site (top of siteStack or company's site).
  // Older siteStack entries are returned to deck. Home site card placed if provided.
  let stateAfterReveal: GameState;
  if (isFaceDown) {
    const currentSiteEntry = agent.siteStack.length > 0
      ? agent.siteStack[agent.siteStack.length - 1]
      : company?.currentSite ?? null;

    if (!currentSiteEntry) {
      return { state, error: `Cannot determine current site for face-down agent ${action.agentInstanceId}` };
    }

    // Sites to return to deck: everything in siteStack except the current (top) position,
    // plus any home site card that was declared (it stays with the agent in its stack)
    const priorStackSites = agent.siteStack.slice(0, -1); // all but top
    const emptyStack = agent.siteStack.length === 0;

    if (!emptyStack) {
      // Traveled agent: its current site card already sits on top of its own
      // stack — no deck card is needed, and the rule 4.2.2 / 9.04 reveal
      // penalty ("discard at end of turn if revealed without a site") is
      // scoped to reveals AT A HOME SITE, so it never applies here. Earlier
      // code conflated the cases: with a homeSiteInstanceId it deleted the
      // home-site deck card into nothing; without one it wrongly doomed the
      // agent to end-of-turn discard.
      const newSiteStack = [{ instanceId: currentSiteEntry.instanceId, definitionId: currentSiteEntry.definitionId, status: CardStatus.Untapped as const }];
      stateAfterReveal = updatePlayer(state, hazardPlayerIndex, p => ({
        ...p,
        agents: p.agents.map(a =>
          a.character.instanceId === action.agentInstanceId
            ? { ...a, revealed: true, siteStack: newSiteStack, attackedThisSitePhase: true }
            : a,
        ),
        siteDeck: [...p.siteDeck, ...priorStackSites],
      }));
    } else if (action.homeSiteInstanceId) {
      const homeSiteCard = findById(hazardPlayer.siteDeck, action.homeSiteInstanceId);
      if (!homeSiteCard) {
        return { state, error: `Home site ${action.homeSiteInstanceId} not in hazard player's site deck` };
      }
      // For empty siteStack (at home): siteStack = [homeSiteCard], stays at home
      // For non-empty: siteStack = [currentSite] (prior entries returned to deck, home site removed from deck)
      const newSiteStack = emptyStack
        ? [{ instanceId: homeSiteCard.instanceId, definitionId: homeSiteCard.definitionId, status: CardStatus.Untapped as const }]
        : [{ instanceId: currentSiteEntry.instanceId, definitionId: currentSiteEntry.definitionId, status: CardStatus.Untapped as const }];

      const returnedSites = emptyStack ? [] : priorStackSites;
      stateAfterReveal = updatePlayer(state, hazardPlayerIndex, p => ({
        ...p,
        agents: p.agents.map(a =>
          a.character.instanceId === action.agentInstanceId
            ? { ...a, revealed: true, siteStack: newSiteStack, attackedThisSitePhase: true }
            : a,
        ),
        siteDeck: [...removeById(p.siteDeck, homeSiteCard.instanceId), ...returnedSites],
      }));
    } else {
      // No home site — reveal without site, discard at EOT
      const newSiteStack = emptyStack
        ? []
        : [{ instanceId: currentSiteEntry.instanceId, definitionId: currentSiteEntry.definitionId, status: CardStatus.Untapped as const }];
      const returnedSites = emptyStack ? [] : priorStackSites;
      stateAfterReveal = updatePlayer(state, hazardPlayerIndex, p => ({
        ...p,
        agents: p.agents.map(a =>
          a.character.instanceId === action.agentInstanceId
            ? { ...a, revealed: true, siteStack: newSiteStack, attackedThisSitePhase: true, discardAtEndOfTurn: true }
            : a,
        ),
        siteDeck: [...p.siteDeck, ...returnedSites],
      }));
    }
  } else {
    // Already revealed — just mark as acted
    stateAfterReveal = updatePlayer(state, hazardPlayerIndex, p => ({
      ...p,
      agents: p.agents.map(a =>
        a.character.instanceId === action.agentInstanceId
          ? { ...a, attackedThisSitePhase: true }
          : a,
      ),
    }));
  }

  // Tap the agent when the extra strike was bought (tapForExtraStrike).
  if (tapForExtraStrike) {
    logDetail(`Site: declare-agent-attack — "${agentDef.name}" taps for an extra strike (2 strikes)`);
    stateAfterReveal = updatePlayer(stateAfterReveal, hazardPlayerIndex, p => ({
      ...p,
      agents: p.agents.map(a =>
        a.character.instanceId === action.agentInstanceId
          ? { ...a, character: { ...a.character, status: CardStatus.Tapped } }
          : a,
      ),
    }));
  }

  // Build CombatState with pre-computed modifiers. forceSingleTarget only
  // applies to the normal 1-strike agent attack — a 2-strike attack follows
  // the standard assignment rules (each strike to a different character
  // where possible), even when the attacker assigns.
  const combat: CombatState = makeCombatState(stateAfterReveal, {
    attackSource: { type: 'agent', instanceId: action.agentInstanceId },
    companyId: company.id,
    defendingPlayerId: state.activePlayer!,
    attackingPlayerId: hazardPlayer.id,
    strikesTotal,
    strikeProwess: prowess,
    creatureBody: body,
    assignmentPhase: attackerAssigns ? 'attacker' : 'defender',
    detainment,
    ...(attackerAssigns && strikesTotal === 1 ? { forceSingleTarget: true } : {}),
    ...(attackModifier?.strikeEffect ? { strikeEffect: attackModifier.strikeEffect } : {}),
  });

  return {
    state: {
      ...stateAfterReveal,
      combat,
      // See the `pass` branch above: as-31's skip-site sequence never
      // counts as having entered the site.
      phaseState: { ...siteState, step: 'resolve-attacks' as const, siteEntered: !siteState.skippedSiteEntry },
    },
  };
}

/**
 * Handle the `play-site-auto-attack` step: hazard player may play one
 * creature from hand as the site's automatic-attack (Framsburg td-175 and
 * any future site with a `site-rule: dynamic-auto-attack` effect). On a
 * play, the creature initiates combat using its own stats; on pass, the
 * window closes without combat. Either way, the step advances to
 * `automatic-attacks` (which passes through for sites without static
 * auto-attacks).
 */
function handleSitePlaySiteAutoAttack(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activePlayerIndex].companies[siteState.activeCompanyIndex];
  const siteDef = company?.currentSite
    ? defById(state, company.currentSite.definitionId)
    : undefined;

  if (action.type === 'pass') {
    logDetail(`Site: play-site-auto-attack → advancing to automatic-attacks (pass)`);
    return {
      state: {
        ...state,
        phaseState: { ...siteState, step: 'automatic-attacks' as const, dynamicAutoAttackDone: true },
      },
    };
  }

  if (action.type !== 'play-site-auto-attack') {
    return { state, error: `Expected 'play-site-auto-attack' or 'pass' during play-site-auto-attack step, got '${action.type}'` };
  }

  const hazardPlayerId = action.player;
  const hazardIndex = getPlayerIndex(state, hazardPlayerId);
  const hazardPlayer = state.players[hazardIndex];
  const creatureCard = findById(hazardPlayer.hand, action.cardInstanceId);
  if (!creatureCard) {
    return { state, error: `Card ${action.cardInstanceId} not in hazard player's hand` };
  }
  const creatureDef = defById(state, creatureCard.definitionId);
  if (!creatureDef || creatureDef.cardType !== 'hazard-creature') {
    return { state, error: `Card ${action.cardInstanceId} is not a hazard creature` };
  }

  // Remove creature from hand, move to hazard player's cardsInPlay for
  // the duration of combat (finalizeCombat routes it to discard).
  const newHand = removeById(hazardPlayer.hand, creatureCard.instanceId);
  const stateAfterMove = updatePlayer(state, hazardIndex, p => ({
    ...p,
    hand: newHand,
    cardsInPlay: [...p.cardsInPlay, {
      instanceId: creatureCard.instanceId,
      definitionId: creatureCard.definitionId,
      status: CardStatus.Untapped,
    }],
  }));

  const inPlayNames = buildInPlayNames(state);
  const creatureRace = creatureDef.race;
  const sitePlayedBoostCtx = { companyId: company.id, creatureInstanceId: creatureCard.instanceId };
  const effectiveProwess = resolveAttackProwess(state, creatureDef.prowess, inPlayNames, creatureRace, false, undefined, sitePlayedBoostCtx);
  const effectiveStrikes = resolveAttackStrikes(state, creatureDef.strikes, inPlayNames, creatureRace, false, sitePlayedBoostCtx);
  const effectiveSiteDynBody = resolveAttackBody(state, creatureDef.body, inPlayNames, creatureRace, sitePlayedBoostCtx);

  logDetail(`Site: hazard plays "${creatureDef.name}" as dynamic auto-attack (${effectiveStrikes} strikes, ${effectiveProwess} prowess) vs company ${company.id as string}`);

  // A permanent-event may grant attacker-chooses-defenders to a whole race of
  // attacks (Alatar the Hunter as-7 — "all Maia attacks"); this path has no
  // printed rule of its own to combine with.
  const dynAttackerChoosesRaw = resolveAttackerChoosesDefenders(state, false, creatureRace);
  // Cloudless Day (td-104): a `free-strike-assignment` environment overrides
  // attacker-chooses-defenders for this hazard-creature-sourced attack (a
  // creature card played into the auto-attack slot).
  const dynFreeStrikeAssignment = resolveDefenderFreeStrikeAssignment(state, 'played-auto-attack', creatureRace);
  const dynAttackerChooses = dynAttackerChoosesRaw && !dynFreeStrikeAssignment;

  const combat: CombatState = makeCombatState(stateAfterMove, {
    attackSource: {
      type: 'played-auto-attack',
      instanceId: creatureCard.instanceId,
      siteInstanceId: company.currentSite!.instanceId,
    },
    companyId: company.id,
    defendingPlayerId: state.activePlayer!,
    attackingPlayerId: hazardPlayerId,
    strikesTotal: effectiveStrikes,
    strikeProwess: effectiveProwess,
    creatureBody: effectiveSiteDynBody,
    creatureRace,
    assignmentPhase: dynAttackerChooses ? 'cancel-window' : 'defender',
    ...(dynAttackerChooses ? { attackerChoosesDefenders: true } : {}),
    ...(dynFreeStrikeAssignment ? { defenderFreeStrikeAssignment: true } : {}),
    detainment: (() => {
      const dynSiteType = company.currentSite && siteDef && isSiteCard(siteDef)
        ? getEffectiveSiteType(state, company.currentSite.definitionId, siteDef.siteType, company.currentSite.instanceId)
        : undefined;
      const dynOverride = normalAttackOverride(state, state.players[activePlayerIndex], { companyId: company.id, autoAttackSiteType: dynSiteType });
      // The played creature is keyed per the site rule's own keying (e.g. The
      // Under-vaults as-168: "play one hazard creature keyed to Shadow-holds
      // as an automatic-attack"), so that keying — not the union of everything
      // the creature could key to — is what a defender-side
      // keyed-attacks-normal override (World Gnawed by the Nameless as-110)
      // is matched against.
      const dynRule = siteDef && isSiteCard(siteDef)
        ? siteDef.effects?.find(e => e.type === 'site-rule' && e.rule === 'dynamic-auto-attack')
        : undefined;
      const dynDeclaredSiteTypes = dynRule && dynRule.type === 'site-rule' && dynRule.rule === 'dynamic-auto-attack'
        ? dynRule.keying?.siteTypes
        : undefined;
      return (!dynOverride.defenderForcesNormalAttacks && (company.currentSite ? siteAutoAttacksForcedDetainment(state, company.currentSite.definitionId) : false)) || isDetainmentAttack({
        attackEffects: creatureDef.effects,
        attackRace: creatureRace ?? null,
        attackKeyedTo: creatureDef.keyedTo,
        inPlayNames,
        defendingAlignment: state.players[activePlayerIndex].alignment,
        defendingSiteEffects: siteDef && isSiteCard(siteDef) ? siteDef.effects : undefined,
        isAutomaticAttack: true,
        attackDeclaredSiteTypes: dynDeclaredSiteTypes,
        ...dynOverride,
      });
    })(),
  });

  return {
    state: {
      ...stateAfterMove,
      combat,
      phaseState: { ...siteState, step: 'automatic-attacks' as const, dynamicAutoAttackDone: true },
    },
  };
}

/**
 * Handle the 'resolve-attacks' step (CoE Step 4, 2.V.iv).
 *
 * Declared on-guard creature attacks are initiated one at a time via the
 * chain of effects. Each creature enters the chain (allowing responses),
 * then combat starts when the chain resolves. When all declared attacks
 * are resolved, advances to 'play-resources'.
 */
function handleSiteResolveAttacks(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  if (action.type !== 'pass') {
    return { state, error: `Expected 'pass' during resolve-attacks step` };
  }

  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);

  // If revealed on-guard creature attacks remain, initiate the next one via chain
  const company = state.players[activePlayerIndex].companies[siteState.activeCompanyIndex];

  // Hidden Haven (wh-75): "all attacks against it are canceled." If the company
  // occupies a site under a `cancel-attacks-at-site` constraint, every revealed
  // on-guard creature attack is canceled — the creature is discarded without
  // combat — and the step advances straight to play-resources.
  const cancelSiteDefId = company?.currentSite?.definitionId;
  if (company && cancelSiteDefId && siteAttacksCanceled(state, cancelSiteDefId)) {
    const canceled = company.onGuardCards.filter(og => {
      if (!og.revealed) return false;
      const def = defById(state, og.definitionId);
      return def?.cardType === 'hazard-creature';
    });
    if (canceled.length > 0) {
      logDetail(`Site: ${canceled.length} on-guard creature attack(s) canceled by Hidden Haven`);
      const remainingOnGuard = company.onGuardCards.filter(og => !canceled.includes(og));
      const newCompanies = [...state.players[activePlayerIndex].companies];
      newCompanies[siteState.activeCompanyIndex] = { ...company, onGuardCards: remainingOnGuard };
      let newState: GameState = updatePlayer(state, activePlayerIndex, p => ({ ...p, companies: newCompanies }));
      // A canceled attack creature is discarded to its owner (the hazard player).
      const hazardPlayerIndex = getPlayerIndex(newState, hazardPlayer(newState).id);
      newState = updatePlayer(newState, hazardPlayerIndex, p => ({
        ...p,
        discardPile: [...p.discardPile, ...canceled.map(c => toCardInstance(c))],
      }));
      if (siteState.skippedSiteEntry) {
        logDetail('Site: as-31 skip-site sequence — advancing to next company instead of play-resources');
        return advanceSiteToNextCompany(newState, siteState, company.id);
      }
      return {
        state: { ...newState, phaseState: { ...siteState, step: 'play-resources' as const } },
      };
    }
  }

  if (company) {
    const revealedIdx = company.onGuardCards.findIndex(og => {
      if (!og.revealed) return false;
      const def = defById(state, og.definitionId);
      return def?.cardType === 'hazard-creature';
    });
    if (revealedIdx !== -1) {
      const attackCard = company.onGuardCards[revealedIdx];
      const def = defById(state, attackCard.definitionId);
      logDetail(`Site: initiating on-guard creature attack "${def?.name ?? attackCard.definitionId}" via chain`);

      // Remove from onGuardCards
      const newOnGuardCards = [...company.onGuardCards];
      newOnGuardCards.splice(revealedIdx, 1);

      // Update company, players
      const newCompanies = [...state.players[activePlayerIndex].companies];
      newCompanies[siteState.activeCompanyIndex] = { ...company, onGuardCards: newOnGuardCards };

      // Initiate chain with CardInstance
      const hazardPlayerId = hazardPlayer(state).id;
      const cardInstance: CardInstance = toCardInstance(attackCard);
      let newState: GameState = updatePlayer(state, activePlayerIndex, p => ({ ...p, companies: newCompanies }));
      newState = initiateChain(newState, hazardPlayerId, cardInstance, { type: 'creature' });
      return { state: newState };
    }
  }

  // All attacks resolved. Near to Hear a Whisper (as-31): a company that
  // never entered the site has no resources to play — return to the next
  // company instead of opening play-resources.
  if (siteState.skippedSiteEntry) {
    logDetail('Site: as-31 skip-site sequence — all attacks resolved, advancing to next company');
    return advanceSiteToNextCompany(state, siteState, company.id);
  }
  logDetail('Site: all attacks resolved → play-resources');
  return {
    state: {
      ...state,
      phaseState: { ...siteState, step: 'play-resources' as const },
    },
  };
}

/**
 * Apply a hazard player's `reveal-on-guard` action during the on-guard
 * window: remove the revealed card from the active company's on-guard
 * pile and initiate a nested chain for it. Exported so the unified
 * pending-resolution dispatcher in `pending-reducers.ts` can drive
 * this from a queued `on-guard-window` resolution.
 *
 * Rule 2.V.6.1.
 */
export function applyOnGuardRevealAtResource(
  state: GameState,
  action: GameAction,
): ReducerResult {
  if (action.type !== 'reveal-on-guard') {
    return { state, error: `Expected reveal-on-guard action, got '${action.type}'` };
  }

  const siteState = requirePhaseState(state, Phase.Site);
  const activeIndex = getPlayerIndex(state, state.activePlayer!);
  const resourcePlayer = state.players[activeIndex];
  const company = resourcePlayer.companies[siteState.activeCompanyIndex];
  const ogIdx = company.onGuardCards.findIndex(c => c.instanceId === action.cardInstanceId);
  if (ogIdx === -1) return { state, error: 'On-guard card not found' };
  const revealedCard = company.onGuardCards[ogIdx];
  const def = defById(state, revealedCard.definitionId);
  logDetail(`Site: hazard player reveals on-guard event "${def?.name ?? revealedCard.definitionId}" in response to resource play`);

  // Remove from on-guard
  const newOnGuardCards = [...company.onGuardCards];
  newOnGuardCards.splice(ogIdx, 1);

  const newCompanies = [...resourcePlayer.companies];
  newCompanies[siteState.activeCompanyIndex] = { ...company, onGuardCards: newOnGuardCards };

  let newState: GameState = updatePlayer(state, activeIndex, p => ({ ...p, companies: newCompanies }));

  // Initiate a nested chain for the on-guard event (rule 2.V.6.1).
  // `fromOnGuard` marks the reveal origin so cancels that "cannot be used
  // against an on-guard card" (The Great Eye as-85) exclude this entry.
  const isPermanent = def && 'eventType' in def && def.eventType === 'permanent';
  const payload = isPermanent
    ? { type: 'permanent-event' as const, targetCharacterId: action.targetCharacterId, fromOnGuard: true }
    : { type: 'short-event' as const, fromOnGuard: true };
  const cardInstance: CardInstance = toCardInstance(revealedCard);

  // Revealed short events mirror hand-played ones: the card moves to its
  // owner's discard pile at reveal time and resolves off the chain (a
  // permanent event instead lands in play at resolution). Without this the
  // instance would vanish from state once the chain completes.
  if (!isPermanent) {
    const hazardIndex = getPlayerIndex(newState, action.player);
    newState = updatePlayer(newState, hazardIndex, p => ({
      ...p,
      discardPile: [...p.discardPile, cardInstance],
    }));
  }
  newState = initiateChain(newState, action.player, cardInstance, payload);

  return { state: newState };
}

/**
 * Execute a deferred site action (the pending action from an on-guard
 * window). Currently used only for `play-hero-resource`. Exported so
 * the unified pending-resolution dispatcher can run the deferred action
 * after the on-guard window closes.
 */
export function executeDeferredSiteAction(
  state: GameState,
  deferredAction: GameAction,
): ReducerResult {
  if (deferredAction.type === 'play-short-event') {
    return handlePlayResourceShortEvent(state, deferredAction);
  }
  if (deferredAction.type !== 'play-hero-resource') {
    return { state, error: `Unsupported deferred site action: ${deferredAction.type}` };
  }
  return handleSitePlayHeroResource(state, deferredAction, requirePhaseState(state, Phase.Site));
}

/**
 * Handle the Hermit's Hill special site grant-actions: the company discards
 * two minor items they bear to unlock item playability at the current
 * untapped site for the rest of this company's site phase. The hero version
 * (dm-32, `discard-minors-for-major`) unlocks major/hoard items via a
 * `major-item-unlocked` constraint; the minion version (le-382,
 * `discard-minors-for-gold-ring`, covert companies only) unlocks one gold
 * ring regardless of its text restrictions via `gold-ring-item-unlocked`.
 *
 * Locates both items by instance ID (`targetCardId` and `secondTargetCardId`),
 * detaches them from their bearers, moves them to the discard pile, then adds
 * the unlock constraint scoped to the company's site phase.
 */
function handleDiscardMinorsForUnlock(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {
  if (action.type !== 'activate-granted-action') return { state, error: 'Expected activate-granted-action' };
  if (!action.targetCardId || !action.secondTargetCardId) {
    return { state, error: `${action.actionId}: missing targetCardId or secondTargetCardId` };
  }

  const playerIndex = getPlayerIndex(state, action.player);
  const player = state.players[playerIndex];
  const company = player.companies[siteState.activeCompanyIndex];

  const discardItemIds = [action.targetCardId, action.secondTargetCardId];
  let workingState = state;

  for (const itemId of discardItemIds) {
    const currentPlayer = workingState.players[playerIndex];
    const removed = removeAttachment(currentPlayer, 'items', itemId);
    if (!removed) {
      return { state, error: `${action.actionId}: item ${itemId as string} not found on any character` };
    }

    workingState = updatePlayer(workingState, playerIndex, () => ({
      ...removed.player,
      discardPile: [...removed.player.discardPile, toCardInstance(removed.attachment)],
    }));
    logDetail(`Site: ${action.actionId} discarded item ${itemId as string} from ${removed.charId as string}`);
  }

  // Add the unlock constraint scoped to this company's site phase
  const unlockKind = action.actionId === 'discard-minors-for-gold-ring'
    ? { type: 'gold-ring-item-unlocked' as const }
    : { type: 'major-item-unlocked' as const };
  const newState = addConstraint(workingState, {
    source: action.sourceCardId,
    sourceDefinitionId: action.sourceCardDefinitionId,
    scope: { kind: 'company-site-phase', companyId: company.id },
    target: { kind: 'company', companyId: company.id },
    kind: unlockKind,
  });

  logDetail(`Site: ${action.actionId} activated for company ${company.id as string} — ${unlockKind.type === 'gold-ring-item-unlocked' ? 'one gold ring now playable regardless of text restrictions' : 'major items now playable'}`);
  return { state: newState };
}

/**
 * Handle the 'play-resources' step: resource player plays items or
 * permanent events, or passes to end the company's site phase.
 *
 * - `play-hero-resource`: play an item at the site. Taps the carrying
 *   character. The item is attached to the character.
 * - `play-permanent-event`: delegated to the existing org-phase handler.
 * - `pass`: ends this company's site phase, advances to next company.
 */
function handleSitePlayResources(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {
  const player = playerById(state, action.player)!;
  const company = player.companies[siteState.activeCompanyIndex];

  // The active company may have dissolved mid-site-phase (e.g. every
  // character died to an automatic-attack after entering) — mirror of the
  // enter-or-skip guard: pass finishes the dissolved company's slot.
  if (!company && action.type === 'pass') {
    logDetail('Site play-resources: active company dissolved — finishing its site-phase slot');
    return finishDissolvedCompanySlot(state, siteState);
  }

  // Manifestation swap (Strider ba-1 → Aragorn II): a resource-style play,
  // available whenever a normal resource could be played (CRF 22).
  if (action.type === 'manifestation-swap') {
    return handleManifestationSwap(state, action);
  }

  // Discard-to-recruit (Folco Boffin dm-180): a resource-style replacement
  // play, available whenever a normal resource could be played (CRF 22).
  if (action.type === 'discard-to-recruit') {
    return handleDiscardToRecruit(state, action);
  }

  // Messenger of Mordor (le-204): "Any items and resource events with his
  // company that can be stored at a Darkhaven may now be so stored." Storing
  // is otherwise an organization-phase action; the site phase admits it only
  // for the active company while it carries a `storage-as-darkhaven`
  // constraint at its current site.
  if (action.type === 'store-item') {
    if (!company || !companyStoresAsDarkhaven(state, company)) {
      return { state, error: 'store-item: storing is not allowed during the site phase here' };
    }
    return handleStoreItem(state, action);
  }

  // Pass — check whether CvCC attack is possible before advancing
  if (action.type === 'pass') {
    // If the company has entered the site and no opponent interaction has
    // occurred, transition to declare-company-attack so the player gets
    // the option to initiate CvCC.
    if (siteState.siteEntered && siteState.opponentInteractionThisTurn === null) {
      const hasCvCCTargets = hasCvCCAttackTargets(state, siteState, player, company.id);
      if (hasCvCCTargets) {
        logDetail(`Site: company ${company.id} done with resources — entering declare-company-attack step`);
        return {
          state: {
            ...state,
            phaseState: { ...siteState, step: 'declare-company-attack' as const },
          },
        };
      }
    }
    logDetail(`Site: company ${company.id} done playing resources → advancing to next company`);
    return advanceSiteToNextCompany(state, siteState, company.id);
  }

  // Permanent events — reuse the existing handler (phase-independent)
  if (action.type === 'play-permanent-event') {
    return handlePlayPermanentEvent(state, action);
  }

  // Eddy in Fate's Tide (ba-57): tap one character toward the two-character tax
  // that gates ally/item play at any version of the bound site this site phase.
  if (action.type === 'pay-site-tax') {
    const char = player.characters[action.characterId];
    if (!char || char.status === CardStatus.Tapped) {
      return { state, error: 'pay-site-tax: character is not an untapped member' };
    }
    if (!company.characters.includes(action.characterId)) {
      return { state, error: 'pay-site-tax: character is not in the active company' };
    }
    const tappedSoFar = (siteState.eddyTaxTapped ?? 0) + 1;
    const charName = defById(state, char.definitionId)?.name ?? action.characterId;
    logDetail(`Site: paying Eddy in Fate's Tide tax — tapping ${charName} (${tappedSoFar} tapped this site phase)`);
    const taxPlayerIndex = getPlayerIndex(state, action.player);
    const afterTap = updatePlayer(state, taxPlayerIndex, p => ({
      ...p,
      characters: { ...p.characters, [action.characterId]: { ...char, status: CardStatus.Tapped } },
    }));
    return {
      state: {
        ...afterTap,
        phaseState: { ...siteState, eddyTaxTapped: tappedSoFar },
      },
    };
  }

  // Resource short-events (e.g. Marvels Told) — per CoE 2.1.1 they are
  // playable during any phase of the active player's turn. Delegate to
  // the shared resource short-event handler.
  //
  // On-guard intercept: when a scout-skill resource short (i.e. the card
  // has a `requiredSkill` tag on any effect) is about to be played and
  // on-guard cards exist on the company's site, pause for the hazard
  // player to reveal. Mirrors the play-hero-resource intercept below.
  // Used by Searching Eye (reveals from on-guard to cancel a scout-skill
  // card during the opponent's site phase).
  // `company` may be undefined here: a chain-response short event from the
  // hazard player reaches this handler too, and their companies array does
  // not correspond to the active company index.
  if (action.type === 'play-short-event' && (company?.onGuardCards.length ?? 0) > 0) {
    const handCard = findById(player.hand, action.cardInstanceId);
    const shortDef = handCard ? defById(state, handCard.definitionId) : undefined;
    const shortEffects = shortDef && 'effects' in shortDef
      ? getCardEffects(shortDef)
      : [];
    const hasRequiredSkill = shortEffects.some(
      e => typeof (e as { requiredSkill?: string }).requiredSkill === 'string',
    );
    if (hasRequiredSkill) {
      logDetail(`Site: short-event "${shortDef?.name ?? handCard?.definitionId}" intercepted — enqueuing on-guard-window resolution`);
      return {
        state: enqueueResolution(state, {
          source: action.cardInstanceId,
          actor: hazardPlayer(state).id,
          scope: { kind: 'phase-step', phase: Phase.Site, step: 'play-resources' },
          kind: {
            type: 'on-guard-window',
            stage: 'reveal-window',
            deferredAction: action,
          },
        }),
      };
    }
  }
  if (action.type === 'play-short-event') {
    // Hazard short events (chain responses played during the opponent's
    // site phase) must go through the hazard flow, not the resource flow.
    const shortHandCard = action.cardInstanceId ? player.hand.find(c => c.instanceId === action.cardInstanceId) : undefined;
    const shortEventDef = shortHandCard ? defById(state, shortHandCard.definitionId) : undefined;
    return isResourceEventCard(shortEventDef)
      ? handlePlayResourceShortEvent(state, action)
      : handlePlayShortEvent(state, action);
  }

  // On-guard intercept: when a site-tapping resource is about to be played
  // and on-guard cards exist, pause for the hazard player to reveal.
  // (Influence attempts use the chain of effects instead.)
  if (action.type === 'play-hero-resource'
    && company.onGuardCards.length > 0
    && company.currentSite?.status !== CardStatus.Tapped) {
    logDetail(`Site: resource play intercepted — enqueuing on-guard-window resolution for hazard player`);
    return {
      state: enqueueResolution(state, {
        source: action.cardInstanceId,
        actor: hazardPlayer(state).id,
        scope: { kind: 'phase-step', phase: Phase.Site, step: 'play-resources' },
        kind: {
          type: 'on-guard-window',
          stage: 'reveal-window',
          deferredAction: action,
        },
      }),
    };
  }

  // Rescue prisoners held at this site (CoE rule 8.36): face the host's
  // rescue-attack (the site's automatic-attacks) — held prisoners are freed
  // once it is faced. Initiate the first rescue-attack now.
  if (action.type === 'rescue-prisoner') {
    const playerIndex = getPlayerIndex(state, action.player);
    const rescuable = rescuablePrisonersAtSite(state, playerIndex, siteState.activeCompanyIndex);
    if (!rescuable || rescuable.hostInstanceId !== action.hostInstanceId) {
      return { state, error: 'No rescuable prisoners at this site for that host' };
    }
    const siteCardDef = companySiteDef(state, company);
    const host = state.hazardHosts.find(h => h.hostCard.instanceId === action.hostInstanceId);
    const rescueAttacks = host ? rescueAttacksForHost(state, host, siteCardDef) : [];
    if (rescueAttacks.length === 0) {
      // No rescue-attack to face — straight to the tap that frees them.
      logDetail(`Rescue: company ${company.id} attempts to rescue prisoners of ${action.hostInstanceId as string} — no rescue-attack to face → rescue-tap`);
      return {
        state: {
          ...state,
          phaseState: { ...siteState, step: 'rescue-tap' as const, rescueInProgress: { hostInstanceId: action.hostInstanceId, resolved: 0 } },
        },
      };
    }
    const protectedIds = host ? host.prisoners : [];
    logDetail(`Rescue: company ${company.id} attempts to rescue prisoners of ${action.hostInstanceId as string} — facing ${rescueAttacks.length} rescue-attack(s)`);
    const combat = buildSiteRepeatedAttackCombat(state, company, siteCardDef as import('../types/cards.js').SiteCard, rescueAttacks[0], 0, {
      prowessBonus: 0,
      protectedFromStrikeAssignment: protectedIds,
    });
    return {
      state: {
        ...state,
        combat,
        phaseState: { ...siteState, step: 'rescue-attacks' as const, rescueInProgress: { hostInstanceId: action.hostInstanceId, resolved: 1 } },
      },
    };
  }

  // Play hero resource (items, allies)
  if (action.type === 'play-hero-resource') {
    return handleSitePlayHeroResource(state, action, siteState);
  }

  // Influence a faction — initiates chain of effects so the opponent can
  // reveal on-guard cards in response before the roll resolves.
  if (action.type === 'influence-attempt') {
    return handleInfluenceAttemptDeclare(state, action, siteState);
  }

  // Opponent influence attempt
  if (action.type === 'opponent-influence-attempt') {
    return handleOpponentInfluenceAttempt(state, action, siteState);
  }

  return { state, error: `Unexpected action '${action.type}' in play-resources step` };
}

/**
 * Handle the 'rescue-tap' step — the second half of CoE rule 8.36, once the
 * host's rescue-attacks have been faced.
 *
 * "A character in the company may then be tapped to rescue all of the hazard
 * host's prisoners, which immediately join the company under general
 * influence. When a character is successfully rescued, the rescue site taps if
 * it was untapped and one minor item … may be played as the resource player's
 * next declared action."
 *
 * So the rescue costs a tap and pays three things: the prisoners are freed,
 * the site taps (unless it never taps), and the additional-minor-item window
 * opens — the same `minorItemAvailable` flag a site-tapping resource play
 * sets, since it is the same rule 2.V.5 window.
 *
 * `pass` leaves the prisoners held. The attacks were faced for nothing, but
 * that is the position a company with nobody left untapped is actually in.
 */
function handleSiteRescueTap(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {
  if (action.type === 'pass') {
    logDetail('Rescue: no character tapped — prisoners stay held → play-resources');
    return {
      state: { ...state, phaseState: { ...siteState, step: 'play-resources' as const, rescueInProgress: undefined } },
    };
  }
  if (action.type !== 'rescue-prisoner') {
    return { state, error: `Expected 'rescue-prisoner' or 'pass' during rescue-tap step` };
  }

  const rescue = siteState.rescueInProgress;
  if (!rescue || rescue.hostInstanceId !== action.hostInstanceId) {
    return { state, error: 'No rescue in progress for that host' };
  }
  const playerIndex = getPlayerIndex(state, action.player);
  const player = state.players[playerIndex];
  const company = player.companies[siteState.activeCompanyIndex];
  const host = state.hazardHosts.find(h => h.hostCard.instanceId === action.hostInstanceId);
  if (!host) return { state, error: 'Hazard host not found' };

  const characterId = action.characterInstanceId;
  if (!characterId) return { state, error: 'A character must be named to complete the rescue' };
  const rescuer = player.characters[characterId];
  const rescuerDef = rescuer ? defById(state, rescuer.definitionId) : undefined;
  if (!rescuer || !rescuerDef) return { state, error: `${characterId as string} is not a character` };
  if (!company.characters.includes(characterId)) {
    return { state, error: `${rescuerDef.name} is not in the rescuing company` };
  }
  if (rescuer.status !== CardStatus.Untapped) {
    return { state, error: `${rescuerDef.name} must be untapped to free the prisoners` };
  }
  if (host.prisoners.includes(characterId)) {
    return { state, error: `${rescuerDef.name} is a prisoner and cannot free themselves` };
  }

  const neverTaps = siteNeverTaps(state, company.currentSite);
  const siteWasUntapped = company.currentSite?.status === CardStatus.Untapped;
  const tapsSite = siteWasUntapped && !neverTaps;
  logDetail(`Rescue: ${rescuerDef.name} taps to free ${host.prisoners.length} prisoner(s)${tapsSite ? ' — the rescue site taps' : neverTaps ? ' — never-taps site left untapped' : ' — site already tapped'}`);

  const tapped = updatePlayer(state, playerIndex, p => ({
    ...p,
    characters: { ...p.characters, [characterId as string]: { ...p.characters[characterId], status: CardStatus.Tapped } },
    companies: p.companies.map(c => (c.id === company.id && c.currentSite && tapsSite
      ? { ...c, currentSite: { ...c.currentSite, status: CardStatus.Tapped } }
      : c)),
  }));

  const freed = freePrisonersOfHost(tapped, action.hostInstanceId, company.id);
  // Record the successful rescue for this company's site phase (read by
  // Pass the Doors of Dol Guldur dm-154's `when`, which adds the site check).
  const marked = markPrisonersRescued(freed, company);
  const markedSiteState = marked.phaseState as SitePhaseState;
  return {
    state: {
      ...marked,
      phaseState: {
        ...markedSiteState,
        step: 'play-resources' as const,
        rescueInProgress: undefined,
        // Rule 8.36's minor item is rule 2.V.5's window, reached by tapping the
        // site through a rescue rather than through a resource play.
        minorItemAvailable: tapsSite ? true : markedSiteState.minorItemAvailable,
      },
    },
  };
}

/**
 * Returns `true` when the given site definition carries the `never-taps`
 * site-rule. Used to skip the otherwise-automatic site tap on resource
 * play and influence-attempt resolution (e.g. The Worthy Hills / le-415).
 */
function siteNeverTaps(
  state: GameState,
  site: { readonly definitionId: import('../index.js').CardDefinitionId } | null | undefined,
): boolean {
  if (!site) return false;
  const def = defById(state, site.definitionId);
  if (!def || !isSiteCard(def)) return false;
  return (def.effects ?? []).some(
    e => e.type === 'site-rule' && e.rule === 'never-taps',
  );
}

/**
 * Returns `true` when the given site definition carries the
 * `first-minor-item-no-tap` site-rule (Framsburg, as-146). Used to seed the
 * per-site-phase free-minor-item allowance when a company selects its site.
 */
function siteFirstMinorItemNoTap(
  state: GameState,
  site: { readonly definitionId: import('../index.js').CardDefinitionId } | null | undefined,
): boolean {
  if (!site) return false;
  const def = defById(state, site.definitionId);
  if (!def || !isSiteCard(def)) return false;
  return (def.effects ?? []).some(
    e => e.type === 'site-rule' && e.rule === 'first-minor-item-no-tap',
  );
}

/**
 * Handle playing a hero resource (item) at a site.
 *
 * Validates the card is in hand, is an item playable at this site type,
 * the target character is untapped and in the company, then attaches the
 * item and taps the character.
 *
 * Exported so the unified pending-resolution dispatcher in
 * `pending-reducers.ts` can drive this from a queued
 * `play-or-discard-fetched-item` resolution (Dwarven Ring of Bávor's Tribe
 * tw-214) — the "play" branch is the ordinary item-play flow, just reached
 * while that resolution blocks every other action.
 */
export function handleSitePlayHeroResource(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {
  if (action.type !== 'play-hero-resource') return wrongActionType(state, action, 'play-hero-resource');

  const playerIndex = getPlayerIndex(state, action.player);
  const player = state.players[playerIndex];
  const company = player.companies[siteState.activeCompanyIndex];

  // Glove of Radagast (wh-111): a granted ally may be sourced from the discard
  // pile instead of the hand (`fromDiscard`). Great Secrets Buried There
  // (dm-63): an item set aside under a host permanent-event may be sourced
  // from there instead (`fromSetAside`) — its host may belong to either
  // player, so it is found by searching both players' `cardsInPlay` rather
  // than this player's hand/discard pile. War-forges (wh-83): a bonus item
  // unlocked by a `war-forges-item-unlocked` constraint may be sourced from
  // the sideboard (`fromSideboard`). Otherwise the card is in hand.
  const fromDiscard = action.fromDiscard === true;
  const fromSetAside = action.fromSetAside === true;
  const fromSideboard = action.fromSideboard === true;
  const setAsideEntry = fromSetAside
    ? state.players.flatMap(p => p.cardsInPlay).find(c => c.instanceId === action.cardInstanceId)
    : undefined;
  const handCard = fromSetAside
    ? (setAsideEntry ? { instanceId: setAsideEntry.instanceId, definitionId: setAsideEntry.definitionId } : undefined)
    : fromSideboard
      ? findById(player.sideboard, action.cardInstanceId)
      : fromDiscard
        ? findById(player.discardPile, action.cardInstanceId)
        : findById(player.hand, action.cardInstanceId);
  if (!handCard) {
    return {
      state,
      error: fromSetAside
        ? 'Card not found in set-aside slot'
        : fromSideboard
          ? 'Card not found in sideboard'
          : fromDiscard ? 'Card not found in discard pile' : 'Card not found in hand',
    };
  }
  const def = defById(state, handCard.definitionId)!;
  const isItem = isItemCard(def);
  const isAlly = !isItem && isAllyCard(def);

  const siteInPlay = company.currentSite!;

  const targetCharId = action.attachToCharacterId!;
  const charInPlay = player.characters[targetCharId];
  const charDef = defById(state, charInPlay.definitionId);
  const charName = charDef?.name ?? targetCharId;

  // no-tap-on-play (Radagast's Black Bird wh-114): playing this ally taps
  // neither the controlling character nor the site ("need not tap himself or
  // the site to do so"). The controller keeps its current status.
  const noTapOnPlay = isAlly && hasPlayFlag(def, 'no-tap-on-play');
  logDetail(`Site: playing ${def.name} on ${charName}${fromDiscard ? ' (from discard pile)' : ''}${fromSetAside ? ' (from set-aside, as though in hand)' : ''}${fromSideboard ? ' (from sideboard)' : ''}${noTapOnPlay ? ' — no-tap-on-play (leaving character and site untapped)' : ' — tapping character and site'}`);

  // Remove card from its source zone (hand, or the discard pile for a granted
  // discard-sourced ally, the sideboard for a War-forges bonus item, or the
  // set-aside slot — left in place here and pulled out via
  // `removeItemFromSetAside` just before the final return, since the host may
  // live in the *other* player's `cardsInPlay`).
  const newHand = (fromDiscard || fromSetAside || fromSideboard) ? player.hand : removeById(player.hand, handCard.instanceId);
  const newDiscardPile = fromDiscard
    ? removeById(player.discardPile, handCard.instanceId)
    : player.discardPile;
  const newSideboard = fromSideboard
    ? removeById(player.sideboard, handCard.instanceId)
    : player.sideboard;

  // Ireful Flames (td-182): "For any item to be played at [these] sites, its
  // player must remove an item in his hand from play that would itself be
  // playable at the site." Validate and pay the cost before attaching — CoE
  // "remove from play" for an item goes to the out-of-play pile, flagged
  // `removedFromGame`, never to a discard pile (mirrors the Phial of
  // Galadriel replace-item-on-play handling further below).
  const siteDefForCost = defById(state, siteInPlay.definitionId);
  const itemRemovalCostEffect = isItem && siteDefForCost ? state.players
    .flatMap(p => p.cardsInPlay)
    .map(cip => defById(state, cip.definitionId))
    .filter((cipDef): cipDef is CardDefinition => cipDef !== undefined)
    .flatMap(cipDef => getCardEffects(cipDef))
    .find((e): e is import('../index.js').SiteItemRemovalCostEffect =>
      e.type === 'site-item-removal-cost' && e.siteNames.includes(siteDefForCost.name)) : undefined;
  let costRemoveCard: CardInstance | undefined;
  let newHandAfterCost = newHand;
  if (itemRemovalCostEffect) {
    const chosen = action.costRemoveInstanceId ? findById(player.hand, action.costRemoveInstanceId) : undefined;
    const chosenDef = chosen ? defById(state, chosen.definitionId) : undefined;
    const costPlayableTypes = isSiteCard(siteDefForCost) ? new Set(siteDefForCost.playableResources) : new Set<string>();
    const validCost = chosen !== undefined
      && chosen.instanceId !== action.cardInstanceId
      && chosenDef !== undefined
      && isItemCard(chosenDef)
      && costPlayableTypes.has(chosenDef.subtype);
    if (!validCost) {
      return { state, error: `${def.name}: must remove another eligible item from your hand from play to play an item at ${siteDefForCost!.name} (Ireful Flames)` };
    }
    costRemoveCard = chosen;
    newHandAfterCost = removeById(newHand, chosen.instanceId);
    logDetail(`Ireful Flames: removing ${chosenDef.name} from play (out-of-play pile) to pay the item-play cost at ${siteDefForCost!.name}`);
  }

  // Tap the character and attach the item or ally (unless no-tap-on-play)
  const updatedChar: CharacterInPlay = {
    ...charInPlay,
    status: noTapOnPlay ? charInPlay.status : CardStatus.Tapped,
    items: isItem
      ? [...charInPlay.items, { instanceId: action.cardInstanceId, definitionId: handCard.definitionId, status: CardStatus.Untapped }]
      : charInPlay.items,
    allies: isAlly
      ? [...charInPlay.allies, { instanceId: action.cardInstanceId, definitionId: handCard.definitionId, status: CardStatus.Untapped }]
      : charInPlay.allies,
  };

  const newCharacters = { ...player.characters, [targetCharId as string]: updatedChar };

  // Tap the site by updating company's currentSite status, unless the
  // site carries the `never-taps` site-rule (e.g. The Worthy Hills) or
  // Thorough Search is active (see below).
  const neverTaps = siteNeverTaps(state, siteInPlay);
  if (neverTaps) {
    logDetail(`Site: ${def.name}'s site has never-taps — leaving site untapped`);
  }

  // item-play-site doesNotTapSite: the played item explicitly leaves the
  // site untapped (e.g. Helm of Fear as-126 — "does not tap the site").
  const itemDoesNotTapSite = isItem && (def.effects ?? []).some(
    e => e.type === 'item-play-site' && e.doesNotTapSite === true,
  );
  // play-flag does-not-tap-site: the same for an ally, whose controller still
  // taps (Black Horse as-72 — "Playable on a Ringwraith at a Darkhaven (does
  // not tap the site)").
  const allyDoesNotTapSite = isAlly && hasPlayFlag(def, 'does-not-tap-site');
  if (itemDoesNotTapSite || allyDoesNotTapSite) {
    logDetail(`Site: ${def.name} does not tap the site (special play rule) — leaving site untapped`);
  }

  // Saruman's Machinery (wh-120): a Technology-keyword item played at a site
  // bearing this player's `technology-item-unlocked` constraint is the one
  // allowed Technology item "whether the site is tapped or untapped". It is a
  // bonus allowance that neither taps the site nor counts as the company's
  // tapping resource; mark it consumed so no further Technology item is offered.
  const isTechnologyItem = isItem
    && ((def as { keywords?: readonly string[] }).keywords ?? []).includes('technology');
  const usingTechnologyBonus = isTechnologyItem
    && siteState.technologyItemPlayed !== true
    && siteHasTechnologyItemUnlock(state, siteInPlay.definitionId, player.id);
  if (usingTechnologyBonus) {
    logDetail(`Site: ${def.name} played via Saruman's Machinery (Technology unlock) — site not tapped, allowance consumed`);
  }

  // War-forges (wh-83): a non-hoard, non-unique minor item played at a site
  // bearing this player's `war-forges-item-unlocked` constraint is the one
  // allowed bonus item "whether the site is tapped or untapped". It is a
  // bonus allowance that neither taps the site nor counts as the company's
  // tapping resource; mark it consumed so no further bonus item is offered.
  const isWarForgesEligibleItem = isItem
    && (def as { subtype?: string }).subtype === 'minor'
    && (def as { unique?: boolean }).unique !== true
    && ((def as { keywords?: readonly string[] }).keywords ?? []).includes('hoard') !== true;
  const usingWarForgesBonus = isWarForgesEligibleItem
    && siteState.warForgesItemPlayed !== true
    && siteHasWarForgesItemUnlock(state, siteInPlay.definitionId, player.id);
  if (usingWarForgesBonus) {
    logDetail(`Site: ${def.name} played via War-forges (bonus item unlock) — site not tapped, allowance consumed`);
  }

  // Thing Stolen (le-243): a non-hoard, non-unique minor or major item played
  // after `stolenItemUnlocked` is set is the one allowed bonus item "even if
  // the item is not normally playable there" — bypasses both the
  // `playableResources` tier gate and the tapped-site gate (the qualifying
  // faction play already tapped the site). Mirrors War-forges but widened to
  // include major items and gated by the short event instead of a tap cost.
  const isStolenEligibleItem = isItem
    && ((def as { subtype?: string }).subtype === 'minor' || (def as { subtype?: string }).subtype === 'major')
    && (def as { unique?: boolean }).unique !== true
    && ((def as { keywords?: readonly string[] }).keywords ?? []).includes('hoard') !== true;
  const usingStolenBonus = isStolenEligibleItem
    && siteState.stolenItemPlayed !== true
    && siteState.stolenItemUnlocked === true;
  if (usingStolenBonus) {
    logDetail(`Site: ${def.name} played via Thing Stolen (bonus item unlock) — site restriction and tap state bypassed`);
  }

  // Rule 2.V.5: when a resource that taps the site is successfully played,
  // the resource player may attempt one additional minor item as the next
  // action. A `never-taps` site never triggers the bonus. The bonus is
  // consumed when the subsequent minor-item play arrives.
  const consumingBonus = siteState.resourcePlayed && siteState.minorItemAvailable;

  // Bounty of the Hoard: if played, one minor or major item may be played at
  // a tapped hoard site. Consume the flag when such an item is played.
  const siteWasTapped = siteInPlay.status === CardStatus.Tapped;
  const siteDef = defById(state, siteInPlay.definitionId);
  const siteIsHoard = siteDef && 'keywords' in siteDef
    ? ((siteDef as { keywords?: readonly string[] }).keywords ?? []).includes('hoard')
    : false;
  const itemSubtypeForBounty = isItem && 'subtype' in def
    ? (def as { subtype?: string }).subtype
    : undefined;
  const usingHoardBounty = siteWasTapped && siteState.hoardBountyAvailable && siteIsHoard
    && (itemSubtypeForBounty === 'minor' || itemSubtypeForBounty === 'major');
  const nextHoardBountyAvailable = usingHoardBounty ? false : siteState.hoardBountyAvailable;

  // Thorough Search: if played, one minor, major, or gold ring item may be played without
  // tapping the site. Consume the flag when such an item is played.
  const usingThoroughSearch = siteState.thoroughSearchAvailable
    && (itemSubtypeForBounty === 'minor' || itemSubtypeForBounty === 'major' || itemSubtypeForBounty === 'gold-ring');
  const nextThoroughSearchAvailable = usingThoroughSearch ? false : siteState.thoroughSearchAvailable;

  // Come By Night Upon Them (le-176): if played, the first item played at the
  // site (any subtype) does not tap the site. Consume the flag when any item
  // is played.
  const usingFirstItemNoTap = isItem && siteState.firstItemNoTapAvailable === true;
  const nextFirstItemNoTapAvailable = usingFirstItemNoTap ? false : siteState.firstItemNoTapAvailable;
  if (usingFirstItemNoTap) {
    logDetail(`Site: ${def.name} is the first item played at the site (Come By Night Upon Them) — leaving site untapped`);
  }

  // Framsburg (as-146): the first minor item played at the site each turn does
  // not tap the site. Passive, per-site counterpart to firstItemNoTapAvailable,
  // restricted to minor-subtype items. Consume the allowance once used.
  const usingFirstMinorItemNoTap = isItem
    && itemSubtypeForBounty === 'minor'
    && siteState.firstMinorItemNoTapAvailable === true;
  const nextFirstMinorItemNoTapAvailable = usingFirstMinorItemNoTap ? false : siteState.firstMinorItemNoTapAvailable;
  if (usingFirstMinorItemNoTap) {
    logDetail(`Site: ${def.name} is the first minor item played at the site (Framsburg) — leaving site untapped`);
  }

  // Legendary Hoard (td-127): "If the site receiving the Dragon's
  // automatic-attack is untapped, a number of items played there do not tap
  // the site" — consulted only when nothing else already keeps the site
  // untapped, so the hoard's per-turn allowance is not spent needlessly.
  const otherItemNoTap = neverTaps || usingThoroughSearch || itemDoesNotTapSite || usingTechnologyBonus || usingWarForgesBonus || usingStolenBonus || noTapOnPlay || usingFirstItemNoTap || usingFirstMinorItemNoTap;
  const hoardFreeItemId = isItem && !otherItemNoTap
    ? hoardFreeItemAtSite(state, siteInPlay.definitionId, !siteWasTapped)
    : undefined;
  const usingHoardFreeItem = hoardFreeItemId !== undefined;

  // Thorough Search (and the Saruman's Machinery Technology bonus, and a
  // no-tap-on-play ally) prevent site tap and do not count as the "first
  // resource played" (so the opening minor-item bonus does not fire for them).
  const openingBonusActual = !siteState.resourcePlayed && !neverTaps && !usingThoroughSearch && !itemDoesNotTapSite && !allyDoesNotTapSite && !usingTechnologyBonus && !usingWarForgesBonus && !usingStolenBonus && !noTapOnPlay && !usingFirstItemNoTap && !usingFirstMinorItemNoTap && !usingHoardFreeItem;
  const nextMinorItemAvailableActual = openingBonusActual
    ? true
    : consumingBonus
      ? false
      : siteState.minorItemAvailable;

  // Burglary (td-103): a successful attempt unlocked one item play with this
  // (already-tapped) character. Consume the one-shot allowance once used —
  // the site is already tapped from the burglary attempt itself.
  const usingBurglaryUnlock = isItem && siteState.burglaryItemUnlock === targetCharId;
  if (usingBurglaryUnlock) {
    logDetail(`Site: ${def.name} played with ${charName} via a successful burglary attempt — allowance consumed`);
  }

  // Dragon-lore (td-108): the item just fetched via the card's search ability
  // may be played despite the site already being tapped. Consume the
  // one-shot allowance once this specific item is played.
  const usingTappedSiteFetchUnlock = isItem && siteState.tappedSiteItemUnlock === action.cardInstanceId;
  if (usingTappedSiteFetchUnlock) {
    logDetail(`Site: ${def.name} played via Dragon-lore's tapped-site allowance — allowance consumed`);
  }

  const leavesSiteUntapped = neverTaps || usingThoroughSearch || itemDoesNotTapSite || allyDoesNotTapSite || usingTechnologyBonus || usingWarForgesBonus || usingStolenBonus || noTapOnPlay || usingFirstItemNoTap || usingFirstMinorItemNoTap || usingHoardFreeItem;
  const newCompaniesActual = [...player.companies];
  newCompaniesActual[siteState.activeCompanyIndex] = {
    ...company,
    currentSite: leavesSiteUntapped ? siteInPlay : { ...siteInPlay, status: CardStatus.Tapped },
  };

  let afterAttach: GameState = {
    ...updatePlayer(state, playerIndex, p => ({
      ...p,
      hand: newHandAfterCost,
      discardPile: newDiscardPile,
      sideboard: newSideboard,
      characters: newCharacters,
      companies: newCompaniesActual,
      outOfPlayPile: costRemoveCard ? [...p.outOfPlayPile, { ...toCardInstance(costRemoveCard), removedFromGame: true as const }] : p.outOfPlayPile,
    })),
    phaseState: {
      ...siteState,
      resourcePlayed: (usingThoroughSearch || usingTechnologyBonus || usingWarForgesBonus || usingStolenBonus || noTapOnPlay || allyDoesNotTapSite || usingFirstItemNoTap || usingFirstMinorItemNoTap || usingHoardFreeItem) ? siteState.resourcePlayed : true,
      minorItemAvailable: nextMinorItemAvailableActual,
      hoardBountyAvailable: nextHoardBountyAvailable,
      thoroughSearchAvailable: nextThoroughSearchAvailable,
      firstItemNoTapAvailable: nextFirstItemNoTapAvailable,
      firstMinorItemNoTapAvailable: nextFirstMinorItemNoTapAvailable,
      ...(usingTechnologyBonus ? { technologyItemPlayed: true } : {}),
      ...(usingWarForgesBonus ? { warForgesItemPlayed: true } : {}),
      ...(usingStolenBonus ? { stolenItemPlayed: true } : {}),
      ...(usingBurglaryUnlock ? { burglaryItemUnlock: undefined } : {}),
      ...(usingTappedSiteFetchUnlock ? { tappedSiteItemUnlock: undefined } : {}),
      // Ent-draughts (tw-227): "in addition to an ally or faction that has
      // been successfully played at Wellinghall this turn" — record that an
      // ally was played at the current site this site phase.
      ...(isAlly ? { allyOrFactionPlayedAtSite: true } : {}),
    },
  };

  // Await the Advent of Allies (dm-117): if this resource play tapped the
  // company's site, discard any attached event on a company character that
  // self-discards "when you play a resource that taps or requires the site".
  afterAttach = fireResourceTapsSiteDiscards(afterAttach, playerIndex, siteState.activeCompanyIndex, !leavesSiteUntapped);

  // Legendary Hoard (td-127): count a free item against the hoard's
  // allowance, or — when an item tapped the lair — discard the hoard
  // ("Discard this card when any item is played at target Dragon's lair that
  // taps the site").
  if (isItem) {
    afterAttach = applyHoardItemPlay(afterAttach, siteInPlay.definitionId, hoardFreeItemId, !siteWasTapped && !leavesSiteUntapped);
  }

  // Apply ward-bearer effects declared by the incoming card: any hazard
  // on the bearer that matches the ward filter is immediately discarded
  // (e.g. Adamant Helmet cancelling dark enchantments on its wearer).
  if (isItem) {
    // `play-flag: bearer-cannot-untap-until-stored` on an item (Mithril
    // dm-173: "Sage or Dwarf may not untap until Mithril is stored at a
    // Haven"). The store-item handler clears the constraint on storage.
    if (hasPlayFlag(def, 'bearer-cannot-untap-until-stored')) {
      afterAttach = addConstraint(afterAttach, {
        source: action.cardInstanceId,
        sourceDefinitionId: def.id,
        scope: { kind: 'until-cleared' },
        target: { kind: 'character', characterId: targetCharId },
        kind: { type: 'bearer-cannot-untap', cardInstanceId: action.cardInstanceId },
      });
      logDetail(`Site: ${def.name} placed bearer-cannot-untap constraint on ${charName}`);
    }
    afterAttach = applyWardToBearer(afterAttach, playerIndex, targetCharId, def, action.cardInstanceId);
    afterAttach = fireCharacterGainsItemChecks(afterAttach, playerIndex, siteState.activeCompanyIndex);
    // Into the Smoking Cone (dm-146): "Tap this card if the company plays a
    // ring special item".
    afterAttach = tapCompanyCardsOnItemPlay(afterAttach, playerIndex, targetCharId, def);
    // Greed (le-113 / tw-42): if a turn-scoped item-play-corruption-check
    // constraint is bound to this site, every non-exempt character at the
    // site (other than the item-player) makes a corruption check modified by
    // subtracting the item's corruption points.
    afterAttach = fireItemPlayCorruptionChecks(afterAttach, playerIndex, siteState.activeCompanyIndex, targetCharId, def);
    // Wizard's Ring (tw-363): "Bearer makes a corruption check when this
    // item is played" — a self-enters-play force-check declared on the
    // item itself, distinct from fireItemPlayCorruptionChecks above (which
    // fires other characters' checks off a site-bound constraint like Greed).
    afterAttach = fireItemSelfPlayCorruptionCheck(afterAttach, playerIndex, targetCharId, action.cardInstanceId, def);
    // Rumor of Wealth (td-58): a major/greater item successfully played at a
    // site bound by a dragon-ambush-window constraint offers the hazard
    // player a chance to ambush with a Dragon hazard creature.
    afterAttach = fireDragonAmbushWindow(afterAttach, playerIndex, siteState.activeCompanyIndex, def);
  }

  // auto-test-gold-ring site-rule (Rule 9.21): playing a gold-ring item at a
  // site that declares this rule immediately enqueues a gold-ring-test resolution.
  // The ring stays on the character until the test fires (unlike the org-phase
  // store-item path which moves it to killPile first).
  if (isItem) {
    const itemSubtype = 'subtype' in def ? (def as { subtype?: string }).subtype : undefined;
    const afterAttachPlayer = afterAttach.players[playerIndex];
    const autoTestMod = goldRingAutoTestModifier(
      afterAttach,
      afterAttachPlayer.companies,
      targetCharId,
      itemSubtype,
    );
    if (autoTestMod !== null) {
      const siteName = goldRingAutoTestSiteName(afterAttach, afterAttachPlayer.companies, targetCharId) ?? '?';
      logDetail(`Auto-test gold ring ${def.name} at ${siteName} (modifier ${formatSignedNumber(autoTestMod)})`);
      return {
        state: enqueueResolution(afterAttach, {
          source: action.cardInstanceId,
          actor: action.player,
          scope: { kind: 'phase', phase: Phase.Site },
          kind: {
            type: 'gold-ring-test',
            goldRingInstanceId: action.cardInstanceId,
            rollModifier: autoTestMod,
            characterInstanceId: targetCharId,
          },
        }),
      };
    }
  }

  // When an ally joins, company membership changes — sweep any Fellowship-like events
  if (isAlly) {
    afterAttach = sweepCompanyMembershipChangedEvents(afterAttach, [company.id]);
  }

  // An Untimely Brood (wh-62): an ally played through the player's Wizardhaven
  // `grant-ally-play` permission consumes its once-per-site-phase allowance —
  // record a turn-scoped lock keyed by the granting permanent-event so the
  // legal-action scanner suppresses a second grant-enabled play this phase.
  if (isAlly && action.viaWizardhavenAllyGrant) {
    const grantId = action.viaWizardhavenAllyGrant;
    const grantCard = afterAttach.players[playerIndex].cardsInPlay.find(c => c.instanceId === grantId);
    afterAttach = addConstraint(afterAttach, {
      source: grantId,
      sourceDefinitionId: grantCard?.definitionId ?? handCard.definitionId,
      scope: { kind: 'turn' },
      target: { kind: 'player', playerId: action.player },
      kind: { type: 'granted-action-used', sourceInstanceId: grantId, actionId: 'grant-ally-play' },
    });
    logDetail(`An Untimely Brood: recorded once-per-site-phase Wizardhaven ally lock on ${grantId as string}`);
  }

  // Inner Rot (wh-23): a stage item (Keys of Orthanc wh-88, Keys to the White
  // Towers wh-89) or the stage ally (Radagast's Black Bird wh-114) entering
  // play is "playing a stage card" just as much as a stage permanent-event is.
  afterAttach = fireStageCardPlayedTriggers(afterAttach, playerIndex, def);

  // Troll-purse (dm-95) / Known to an Ounce (td-39): playing an item at a
  // trapped site forces the company to re-face all the site's automatic-attacks
  // (+3 prowess, prisoner-on-success). If triggered, the first re-faced attack
  // is initiated now and the site enters the 'troll-purse-attacks' sub-step.
  if (isItem) {
    const trapped = maybeTriggerSiteItemTrap(afterAttach, playerIndex, siteState.activeCompanyIndex);
    if (trapped) return { state: trapped };
  }

  // Great Secrets Buried There (dm-63): pull the played item out of its
  // set-aside slot now that it has been attached — its host may live in
  // either player's `cardsInPlay`, so this is a global lookup rather than a
  // per-player removal like `newHand`/`newDiscardPile` above.
  if (fromSetAside) {
    afterAttach = removeItemFromSetAside(afterAttach, action.cardInstanceId);
  }

  // Item-upgrade play (Phial of Galadriel dm-176): tap the named companion
  // (legal-action time already verified it is untapped and in the same
  // company — resolved into `action.companionCharacterId`) and remove the
  // replaced item from the bearer entirely — CoE "remove from play" for an
  // item goes to the out-of-play pile flagged `removedFromGame`, never to a
  // discard pile, per CoE 3.IV.4/the card's own French/Spanish text ("retire
  // ... du jeu"/"elimina del juego").
  if (isItem) {
    const replaceItemEffect = findCardEffect(def, 'replace-item-on-play');
    if (replaceItemEffect && action.companionCharacterId !== undefined) {
      const companionId = action.companionCharacterId;
      const bearer = afterAttach.players[playerIndex].characters[targetCharId];
      const replacedIndex = bearer.items.findIndex(
        it => defById(afterAttach, it.definitionId)?.name === replaceItemEffect.itemName,
      );
      if (replacedIndex >= 0) {
        const replacedItem = bearer.items[replacedIndex];
        const companionName = cardName(afterAttach, afterAttach.players[playerIndex].characters[companionId].definitionId);
        logDetail(`${def.name}: taps companion ${companionName}, removes ${replaceItemEffect.itemName} from the game`);
        afterAttach = updatePlayer(afterAttach, playerIndex, p => ({
          ...p,
          characters: {
            ...p.characters,
            [targetCharId as string]: { ...p.characters[targetCharId], items: p.characters[targetCharId].items.filter((_, i) => i !== replacedIndex) },
            [companionId as string]: { ...p.characters[companionId], status: CardStatus.Tapped },
          },
          outOfPlayPile: [...p.outOfPlayPile, { ...toCardInstance(replacedItem), removedFromGame: true as const }],
        }));
      }
    }
  }

  return { state: afterAttach };
}

/**
 * Fire an item's own `on-event: self-enters-play` → `enqueue-corruption-check`
 * effect on its newly attached bearer (e.g. Wizard's Ring tw-363: "Bearer
 * makes a corruption check when this item is played"). Unlike
 * `fireItemPlayCorruptionChecks` (Greed's site-bound constraint firing checks
 * for *other* characters at the site), this reads the effect straight off
 * the played item's own definition and checks only its bearer — mirroring
 * the short-event/permanent-event `self-enters-play` → `enqueue-corruption-check`
 * handling in `reducer-events.ts` / `chain-reducer.ts`, extended to items.
 */
function fireItemSelfPlayCorruptionCheck(
  state: GameState,
  playerIndex: number,
  targetCharId: CardInstanceId,
  itemInstanceId: CardInstanceId,
  itemDef: ReturnType<typeof defById>,
): GameState {
  const effects = getOnEventEffects(itemDef, 'self-enters-play')
    .filter(e => e.apply.type === 'enqueue-corruption-check');
  if (effects.length === 0) return state;

  const player = state.players[playerIndex];
  const char = player.characters[targetCharId];
  if (!char) return state;
  const charDef = defById(state, char.definitionId);
  const itemName = itemDef?.name ?? 'item';

  let newState = state;
  for (const effect of effects) {
    const apply = effect.apply as { readonly modifier?: number; readonly onSuccess?: import('../types/effects.js').TriggeredAction };
    logDetail(`${itemName}: self-enters-play triggers a corruption check for bearer ${charDef?.name ?? (targetCharId as string)}`);
    newState = enqueueCorruptionCheck(newState, {
      source: itemInstanceId,
      actor: player.id,
      scope: { kind: 'phase', phase: Phase.Site },
      characterId: targetCharId,
      modifier: apply.modifier ?? 0,
      reason: itemName,
      onSuccess: apply.onSuccess,
      // CoE 7.1.1: any corruption check declared but not yet resolved may
      // be supported by tapping untapped company mates for +1 each.
      allowSupport: true,
    });
  }
  return newState;
}

/**
 * Fire `on-event: character-gains-item` corruption checks for all characters
 * in the active company that bear a hazard declaring this event. Called after
 * an item is successfully attached to any company member during site phase.
 * The check is enqueued for the hazard bearer, not the character who gained
 * the item — matching the card text "makes a corruption check each time a
 * character in his company gains an item."
 */
function fireCharacterGainsItemChecks(
  state: GameState,
  playerIndex: number,
  companyIndex: number,
): GameState {
  const player = state.players[playerIndex];
  const company = player.companies[companyIndex];
  let newState = state;

  for (const charId of company.characters) {
    const char = player.characters[charId];
    if (!char) continue;
    for (const hazard of char.hazards) {
      const hDef = defById(newState, hazard.definitionId);
      for (const effect of getOnEventEffects(hDef, 'character-gains-item')) {
        if (effect.apply.type !== 'force-check' || effect.apply.check !== 'corruption') continue;

        logDetail(`character-gains-item: "${hDef?.name}" triggers corruption check for character ${charId as string}`);
        const possessions = characterPossessions(char);
        newState = enqueueCorruptionCheck(newState, {
          source: hazard.instanceId,
          actor: player.id,
          scope: { kind: 'phase', phase: Phase.Site },
          characterId: charId,
          reason: `${hDef?.name} (item gained)`,
          possessions,
          // CoE 7.1.1: any corruption check declared but not yet resolved may
          // be supported by tapping untapped company mates for +1 each.
          allowSupport: true,
        });
      }
    }
  }
  return newState;
}

/**
 * Rumor of Wealth (td-58): "Any one Dragon hazard creature (except
 * Eärcaraxë) may be played (and does not count against the hazard limit) at
 * the site during the site phase this turn after the successful play of a
 * major or greater item." Checked immediately after any item successfully
 * attaches during the site phase (both the direct play-resources path and the
 * on-guard-window's deferred play resume through the same call site). If the
 * item's subtype is major/greater and the active company carries a
 * `dragon-ambush-window` constraint, enqueue a `dragon-ambush-offer`
 * resolution for the hazard player. Declining leaves the constraint armed for
 * a later qualifying item play this same site phase — only an actual play
 * (`applyDragonAmbushOfferResolution`) consumes it.
 */
function fireDragonAmbushWindow(
  state: GameState,
  resourcePlayerIndex: number,
  companyIndex: number,
  itemDef: CardDefinition,
): GameState {
  const subtype = 'subtype' in itemDef ? (itemDef as { subtype?: string }).subtype : undefined;
  if (subtype !== 'major' && subtype !== 'greater') return state;

  const company = state.players[resourcePlayerIndex].companies[companyIndex];
  if (!company) return state;

  const constraint = state.activeConstraints.find(
    c => c.kind.type === 'dragon-ambush-window'
      && c.target.kind === 'company' && c.target.companyId === company.id,
  );
  if (!constraint || constraint.kind.type !== 'dragon-ambush-window') return state;

  const hazardPlayerId = hazardPlayer(state).id;
  logDetail(`Dragon-ambush window: "${itemDef.name}" successfully played at company ${company.id as string}'s site — offering ${hazardPlayerId as string} a Dragon hazard creature ambush`);
  return enqueueResolution(state, {
    source: constraint.source,
    actor: hazardPlayerId,
    scope: { kind: 'phase-step', phase: Phase.Site, step: 'play-resources' },
    kind: {
      type: 'dragon-ambush-offer',
      constraintId: constraint.id,
      companyId: company.id,
      ...(constraint.kind.creatureFilter ? { creatureFilter: constraint.kind.creatureFilter } : {}),
    },
  });
}

/**
 * Await the Advent of Allies (dm-117): "Discard this card … when you play a
 * resource that taps or requires the site (as an active condition of playing
 * the resource itself)." When a resource play in `companyIndex` taps the
 * company's current site (`siteTapped` — false for never-taps sites, Thorough
 * Search, a leader taking a faction under control, etc.), scan every character
 * in that company for an attached permanent-event carrying
 * `on-event: resource-taps-or-requires-site` with a self-discard `move` apply,
 * and move each such card to its owner's (the active player's) discard pile.
 *
 * Discarding the card removes its `general-influence-exempt`, `own-mp-not-counted`,
 * and `bearer-cannot-move` markers from the host character, so the character
 * becomes an ordinary company member again the instant the awaited resource
 * lands. Detected by effect — not card id — so any future card that self-discards
 * on a site-tapping play works unchanged.
 */
function fireResourceTapsSiteDiscards(
  state: GameState,
  playerIndex: number,
  companyIndex: number,
  siteTapped: boolean,
): GameState {
  if (!siteTapped) return state;
  const player = state.players[playerIndex];
  const company = player.companies[companyIndex];
  if (!company) return state;

  let newCharacters = player.characters;
  const discarded: CardInstance[] = [];
  for (const charId of company.characters) {
    const char = newCharacters[charId];
    if (!char) continue;
    const toDiscard = char.items.filter(item => {
      const def = defById(state, item.definitionId);
      return getOnEventEffects(def, 'resource-taps-or-requires-site').some(e => isSelfDiscardMove(e.apply));
    });
    if (toDiscard.length === 0) continue;
    for (const item of toDiscard) {
      const def = defById(state, item.definitionId);
      logDetail(`resource-taps-or-requires-site: discarding "${def?.name ?? (item.definitionId as string)}" from ${charId as string} (site tapped by resource play)`);
      discarded.push(toCardInstance(item));
    }
    const remaining = char.items.filter(i => !toDiscard.some(d => d.instanceId === i.instanceId));
    newCharacters = { ...newCharacters, [charId as string]: { ...char, items: remaining } };
  }
  if (discarded.length === 0) return state;
  return updatePlayer(state, playerIndex, p => ({
    ...p,
    characters: newCharacters,
    discardPile: [...p.discardPile, ...discarded],
  }));
}

/**
 * Greed (le-113 / tw-42): fire the item-play corruption checks. When an item
 * is played at a site carrying a turn-scoped `item-play-corruption-check`
 * constraint, every character at the site — except the character who played
 * the item and any character matching the constraint's `exemptFilter`
 * (Hobbits, Wizards, Ringwraiths for Greed) — makes a corruption check. Each
 * check is modified by subtracting the item's printed corruption points.
 *
 * Multiple Greed constraints at the same site each fire their own check per
 * eligible character (the card is `duplication-limit` scope `site` max 1, so
 * in practice only one is ever bound to a given site — but the loop is written
 * generally).
 */
function fireItemPlayCorruptionChecks(
  state: GameState,
  playerIndex: number,
  companyIndex: number,
  itemPlayerCharId: CardInstanceId,
  itemDef: ReturnType<typeof defById>,
): GameState {
  const player = state.players[playerIndex];
  const company = player.companies[companyIndex];
  const siteDefId = company.currentSite ? resolveInstanceId(state, company.currentSite.instanceId) : undefined;
  if (!siteDefId) return state;

  const constraints = state.activeConstraints.filter(
    c => c.kind.type === 'item-play-corruption-check' && c.kind.siteDefinitionId === siteDefId,
  );
  if (constraints.length === 0) return state;

  const cp = isItemCard(itemDef) ? itemDef.corruptionPoints : 0;
  const modifier = cp > 0 ? -cp : 0;
  const itemName = itemDef?.name ?? 'item';

  let newState = state;
  for (const constraint of constraints) {
    if (constraint.kind.type !== 'item-play-corruption-check') continue;
    const exemptFilter = constraint.kind.exemptFilter;
    for (const charId of company.characters) {
      // The character playing the item need not make a corruption check.
      if (charId === itemPlayerCharId) continue;
      const char = player.characters[charId];
      if (!char) continue;
      const charDef = defById(newState, char.definitionId);
      if (!charDef || !isCharacterCard(charDef)) continue;
      // Exempt characters (Hobbits, Wizards, Ringwraiths) make no check.
      if (exemptFilter) {
        const ctx = { target: { race: charDef.race, skills: charDef.skills, name: charDef.name } };
        if (matchesCondition(exemptFilter, ctx)) {
          logDetail(`Greed: ${charDef.name} is exempt (matches exempt filter) — no corruption check`);
          continue;
        }
      }
      logDetail(`Greed: item "${itemName}" (cp ${cp}) played at site — ${charDef.name} makes a corruption check (modifier ${formatSignedNumber(modifier)})`);
      const possessions = characterPossessions(char);
      newState = enqueueCorruptionCheck(newState, {
        source: constraint.source,
        actor: player.id,
        scope: { kind: 'phase', phase: Phase.Site },
        characterId: charId,
        modifier,
        reason: `Greed (${itemName})`,
        possessions,
      });
    }
  }
  return newState;
}

/**
 * Handle the declaration of a faction influence attempt.
 *
 * Validates the action, removes the faction card from hand, taps the
 * influencing character, and initiates a chain of effects so the opponent
 * can reveal on-guard cards or respond before the roll resolves.
 */
function handleInfluenceAttemptDeclare(
  state: GameState,
  action: GameAction,
  _siteState: SitePhaseState,
): ReducerResult {
  if (action.type !== 'influence-attempt') return wrongActionType(state, action, 'influence-attempt');

  const playerIndex = getPlayerIndex(state, action.player);
  const player = state.players[playerIndex];

  const cardIdx = player.hand.findIndex(c => c.instanceId === action.factionInstanceId);
  if (cardIdx === -1) return { state, error: 'Faction card not found in hand' };
  const handCard = player.hand[cardIdx];
  const def = defById(state, handCard.definitionId)!;

  const charId = action.influencingCharacterId;
  const charInPlay = player.characters[charId];
  // The influencer may be a character or an ally that "influences factions as
  // if a character" (Radagast's Black Bird wh-114); the latter lives in some
  // character's `allies` list rather than in `player.characters`.
  const influencerAlly = charInPlay ? null : findAttachment(player, 'allies', charId);
  if (!charInPlay && !influencerAlly) return { state, error: 'Influencing character not found' };

  logDetail(`Site: ${def.name} influence attempt declared by ${player.name} — initiating chain`);

  // Remove faction from hand (it goes onto the chain)
  const newHand = [...player.hand];
  newHand.splice(cardIdx, 1);

  // Tap the influencer (character or influencing ally)
  let newState: GameState = updatePlayer(state, playerIndex, p => {
    const withHand = { ...p, hand: newHand };
    if (charInPlay) {
      return { ...withHand, characters: { ...withHand.characters, [charId as string]: { ...withHand.characters[charId], status: CardStatus.Tapped } } };
    }
    const tapped = updateAttachment(withHand, 'allies', charId, a => ({ ...a, status: CardStatus.Tapped }));
    return tapped ? tapped.player : withHand;
  });

  // Paid `influence-modification` (Dragons "Roused" factions, e.g. Smaug Roused
  // le-285): the influencer discards the chosen carried item now, as the cost.
  // The gained modifier is threaded onto the chain payload → faction-influence
  // roll (applied whether or not the check then succeeds).
  let bonusModifier: number | undefined;

  // Palm to Palm (dm-153) `grant-attempt-support`: an untapped company-mate
  // tapped in support of this influence attempt. Validated defensively even
  // though the legal-action emitter only offers eligible candidates.
  if (action.supportCharacterId) {
    if (!charInPlay) return { state, error: 'Support tap requires a real character influencer' };
    const influencerCompany = findCharacterCompany(player.companies, charId);
    const supporter = influencerCompany?.characters.includes(action.supportCharacterId)
      ? player.characters[action.supportCharacterId]
      : undefined;
    if (!influencerCompany || !supporter || supporter.status !== CardStatus.Untapped || action.supportCharacterId === charId) {
      return { state, error: `Invalid support character ${action.supportCharacterId as string}` };
    }
    const bonus = companyAttemptSupportBonus(state, influencerCompany.id, 'influence');
    if (bonus === undefined) {
      return { state, error: `No grant-attempt-support effect in play for company ${influencerCompany.id as string}` };
    }
    const supportCharId = action.supportCharacterId;
    logDetail(`Site: ${def.name} — ${cardName(state, supporter.definitionId, '?')} taps in support (${formatSignedNumber(bonus)})`);
    newState = updatePlayer(newState, playerIndex, p => ({
      ...p,
      characters: { ...p.characters, [supportCharId as string]: { ...p.characters[supportCharId], status: CardStatus.Tapped } },
    }));
    bonusModifier = (bonusModifier ?? 0) + bonus;
  }

  if (action.discardForBonus) {
    const discardForBonus = action.discardForBonus;
    const removed = removeAttachment(newState.players[playerIndex], 'items', discardForBonus.itemInstanceId);
    if (!removed) return { state, error: 'Item to discard for influence bonus not found' };
    const discardedItem = toCardInstance(removed.attachment);
    newState = updatePlayer(newState, playerIndex, () => ({
      ...removed.player,
      discardPile: [...removed.player.discardPile, discardedItem],
    }));
    bonusModifier = discardForBonus.value;
    logDetail(`Site: ${def.name} paid influence modification — discarding ${cardName(state, removed.attachment.definitionId, '?')} for ${formatSignedNumber(bonusModifier)}`);
  }

  // Initiate chain — faction card is held by the chain entry, opponent gets priority
  const cardInstance: CardInstance = toCardInstance(handCard);
  const chainState = initiateChain(newState, action.player, cardInstance, {
    type: 'influence-attempt',
    influencingCharacterId: charId,
    placeUnderLeaderControl: action.placeUnderLeaderControl,
    bonusModifier,
  });

  return { state: chainState };
}

/**
 * Resolve a faction influence attempt from the chain of effects.
 *
 * Called by the chain resolver when an `influence-attempt` entry resolves.
 * Calculates modifiers using the current game state (which includes any
 * effects from on-guard cards revealed during the chain), rolls 2d6,
 * and places the faction in cardsInPlay (success) or discard (failure).
 */
/**
 * Fire `successful-influence-attempt` on-event triggers carried by bare
 * in-play events (either player's `cardsInPlay`) after an influence attempt
 * succeeds — a faction influence attempt ({@link resolveInfluenceAttemptRoll})
 * or an opponent-influence attempt ({@link resolveOpponentInfluenceDefend}).
 *
 * Lure of Power (tw-59): "The next non-Hobbit character to make a successful
 * influence attempt (e.g., against a faction, an opponent's character, etc.)
 * must immediately make a corruption check modified by -4. Discard this card
 * after this corruption check." The effect's `when` is matched against
 * `{ target: { race, name } }` built from the influencing character; an ally
 * influencing factions "as if he were a character" (Radagast's Black Bird
 * wh-114) never triggers — the printed text says "character". The apply is a
 * `sequence` of `enqueue-corruption-check` (a Site-phase pending check on the
 * influencer, so it resolves immediately before any further site action) and
 * a self-discard `move`. Duplicate copies of the same definition fire only
 * ONE corruption check but are ALL discarded, per the card's official
 * clarification ("If 2 Lure of Power are in play, only one corruption check
 * is made and all Lure of Power are discarded").
 */
export function fireSuccessfulInfluenceTriggers(
  state: GameState,
  influencerCharId: CardInstanceId,
  controllerId: PlayerId,
): GameState {
  const controllerIndex = getPlayerIndex(state, controllerId);
  const controller = state.players[controllerIndex];
  const char = controller.characters[influencerCharId];
  if (!char) return state;
  const charDef = defById(state, char.definitionId);
  if (!charDef || !isCharacterCard(charDef)) return state;

  const ctx = { target: { race: charDef.race, name: charDef.name } };
  // Definitions that already produced a corruption check this firing: extra
  // copies of the same card cause no additional check (but still discard).
  const firedDefIds = new Set<string>();
  let next = state;

  for (let pi = 0; pi < state.players.length; pi++) {
    const owner = next.players[pi];
    const discardIds = new Set<string>();
    for (const card of owner.cardsInPlay) {
      const def = defById(next, card.definitionId);
      for (const effect of getOnEventEffects(def, 'successful-influence-attempt')) {
        if (effect.when && !matchesContext(effect.when, ctx)) {
          logDetail(`"${def?.name}" successful-influence-attempt: when condition not met for ${charDef.name} — not triggered`);
          continue;
        }
        const steps = effect.apply.type === 'sequence' ? (effect.apply.apps ?? []) : [effect.apply];
        for (const step of steps) {
          if (step.type === 'enqueue-corruption-check') {
            if (firedDefIds.has(card.definitionId as string)) {
              logDetail(`"${def?.name}": duplicate copy in play — only one corruption check is made (all copies are discarded)`);
              continue;
            }
            firedDefIds.add(card.definitionId as string);
            const possessions = characterPossessions(char);
            logDetail(`"${def?.name}": ${charDef.name} made a successful influence attempt — corruption check (modifier ${formatSignedNumber(step.modifier ?? 0)})`);
            next = enqueueCorruptionCheck(next, {
              source: card.instanceId,
              actor: controllerId,
              scope: { kind: 'phase', phase: Phase.Site },
              characterId: influencerCharId,
              modifier: step.modifier ?? 0,
              reason: `${def?.name ?? 'Influence trigger'} (successful influence attempt)`,
              possessions,
            });
          } else if (isSelfDiscardMove(step)) {
            discardIds.add(card.instanceId as string);
          }
        }
      }
    }
    if (discardIds.size > 0) {
      const newPlayers = clonePlayers(next);
      const ownerNow = newPlayers[pi];
      const discarded = ownerNow.cardsInPlay.filter(c => discardIds.has(c.instanceId as string));
      for (const c of discarded) {
        logDetail(`Successful-influence-attempt: discarding "${cardName(next, c.definitionId, '?')}" from cardsInPlay`);
      }
      newPlayers[pi] = {
        ...ownerNow,
        cardsInPlay: ownerNow.cardsInPlay.filter(c => !discardIds.has(c.instanceId as string)),
        discardPile: [...ownerNow.discardPile, ...discarded.map(toCardInstance)],
      };
      next = {
        ...next,
        players: newPlayers,
        activeConstraints: next.activeConstraints.filter(c => !discardIds.has(c.source as string)),
      };
    }
  }
  return next;
}

/**
 * Fire `bearer-makes-influence-check` on-event triggers carried by items the
 * influencing character bears, after that character makes an influence check
 * — successful or not. Fired from both influence seams: the faction influence
 * roll ({@link resolveInfluenceAttemptRoll}) and the opponent-influence
 * resolution ({@link resolveOpponentInfluenceDefend}). An attempt that
 * succeeds automatically with no roll (Red Arrow tw-312) is no check and does
 * not fire.
 *
 * The Iron Crown (tw-496): "Whenever bearer makes an influence check, he must
 * also make a corruption check." The apply is `enqueue-corruption-check`; the
 * check is a Site-phase pending resolution on the bearer, so it resolves
 * before any further site action.
 */
export function fireBearerInfluenceCheckTriggers(
  state: GameState,
  influencerCharId: CardInstanceId,
  controllerId: PlayerId,
): GameState {
  const controller = state.players[getPlayerIndex(state, controllerId)];
  const char = controller.characters[influencerCharId];
  if (!char) return state;
  const charDef = defById(state, char.definitionId);
  if (!charDef || !isCharacterCard(charDef)) return state;

  let next = state;
  for (const item of char.items) {
    const def = defById(state, item.definitionId);
    for (const effect of getOnEventEffects(def, 'bearer-makes-influence-check')) {
      if (effect.when && !matchesContext(effect.when, { bearer: { race: charDef.race, name: charDef.name } })) {
        logDetail(`"${def?.name}" bearer-makes-influence-check: when condition not met for ${charDef.name} — not triggered`);
        continue;
      }
      if (effect.apply.type !== 'enqueue-corruption-check') continue;
      logDetail(`"${def?.name}": ${charDef.name} made an influence check — corruption check (modifier ${formatSignedNumber(effect.apply.modifier ?? 0)})`);
      next = enqueueCorruptionCheck(next, {
        source: item.instanceId,
        actor: controllerId,
        scope: { kind: 'phase', phase: Phase.Site },
        characterId: influencerCharId,
        modifier: effect.apply.modifier ?? 0,
        reason: `${def?.name ?? 'Item'} (bearer made an influence check)`,
        possessions: characterPossessions(char),
      });
    }
  }
  return next;
}

export function resolveInfluenceAttemptRoll(
  state: GameState,
  entry: { readonly card: CardInstance | null; readonly declaredBy: import('../index.js').PlayerId; readonly payload: { readonly type: 'influence-attempt'; readonly influencingCharacterId: CardInstanceId; readonly placeUnderLeaderControl?: boolean; readonly bonusModifier?: number } },
): { state: GameState; effects: GameEffect[] } {
  const siteState = requirePhaseState(state, Phase.Site);
  const playerIndex = getPlayerIndex(state, entry.declaredBy);
  const player = state.players[playerIndex];

  if (!entry.card) return { state, effects: [] };

  const def = defById(state, entry.card.definitionId);
  if (!def || !isFactionCard(def)) return { state, effects: [] };

  const charId = entry.payload.influencingCharacterId;
  const charInPlay = player.characters[charId];
  // The influencer may be a character or an ally that "influences factions as
  // if a character" (Radagast's Black Bird wh-114).
  const influencerAlly = charInPlay ? null : findAttachment(player, 'allies', charId);
  if (!charInPlay && !influencerAlly) {
    // The influencer left play between declaring the attempt and the roll
    // (eliminated by an attack, discarded, returned to hand). Nobody is left
    // to make the check, so the attempt simply fails and the faction is
    // discarded. Returning the state untouched instead would strand the
    // chain: the entry stays unresolved, the chain stays in `resolving` mode
    // where no actions are offered, and the game deadlocks with neither
    // player able to act (seed 90260).
    logDetail(`Influence attempt fails: influencer ${charId as string} is no longer in play — discarding ${def.name}`);
    const failedState = updatePlayer(state, playerIndex, p => ({
      ...p,
      discardPile: [...p.discardPile, entry.card!],
    }));
    return {
      state: { ...failedState, phaseState: { ...siteState, resourcePlayed: true } },
      effects: [],
    };
  }

  const charDef = defById(state, (charInPlay ?? influencerAlly!.attachment).definitionId);
  const charName = charDef?.name ?? charId;

  // Calculate influence modifier using current state (post-on-guard effects)
  let modifier = 0;
  // The Dark Power (as-79): a consumed one-shot boost may flag that a failed
  // check shuffles the faction into the play deck instead of discarding it.
  let shuffleFactionOnFailure = false;
  // Lordly Presence (tw-267): a consumed one-shot boost may flag that a
  // successful check draws a card for the influencer's controller.
  let drawCardOnSuccess = false;
  // Red Arrow (tw-312): an `auto-influence-faction` grant on the influencer (or
  // an item they bear) lets this faction be influenced with no 2d6 check.
  let autoInfluence = false;
  // Webs of Fear & Treachery (le-150): every card-sourced modification to this
  // attempt is reduced to zero — only unused general influence and unused
  // *normal* direct influence survive (see `influenceModificationsNullified`).
  const nullifyMods = influenceModificationsNullified(state);
  if (charInPlay && charDef && isCharacterCard(charDef)) {
    const resolverCtx: ResolverContext = {
      ...buildFactionCheckContext(state, def),
      bearer: {
        ...buildBearerContext(charDef),
        stagePoints: player.stagePoints,
        homesiteRegions: characterHomeSiteRegions(state, charDef),
        // Names of items borne by the influencer — including character-
        // attached permanent events (there is no separate attached-event
        // zone; see `keyword-replaced.ts`). Lets a faction's printed
        // modification target a named card holder, e.g. Returned Exiles
        // (td-146): "King under the Mountain Dwarf (+5)" via
        // `bearer.itemNames`. Must mirror the legal-actions preview in
        // `legal-actions/site.ts` so the roll matches the declared "need".
        itemNames: defNamesOf(state, charInPlay.items),
      },
      controller: buildFactionControllerContext(state, entry.declaredBy),
    };

    const ownEffects = collectCharacterEffects(state, charInPlay, resolverCtx);
    const charEffects = [...ownEffects];
    charEffects.push(...collectCompanyAllyEffects(state, charInPlay, resolverCtx));
    // Player-scoped ongoing influence bonuses from bare in-play permanent-events
    // (Great Army of the North ba-38: +1 vs Orc/Troll factions while in play).
    charEffects.push(...collectPlayerInPlayInfluenceEffects(state, entry.declaredBy, resolverCtx));

    charEffects.push(...collectFactionCardEffects(state, def, resolverCtx, entry.card.instanceId));

    // Under nullification only the influencer's OWN card text contributes.
    const ownCardEffects = charEffects.filter(e => e.sourceInstance === charId);

    // Use free DI (total DI minus mind cost of followers), not the raw card
    // stat — or, under nullification, his *normal* unused DI (printed value
    // plus his own card-text modifications, without rings and other grants).
    const freeDI = nullifyMods
      ? normalUnusedDI(state, charId, player, ownCardEffects, resolverCtx)
      : availableDI(state, charId, player);
    modifier += freeDI;

    const dslModifier = resolveCheckModifier(nullifyMods ? ownCardEffects : charEffects, 'influence');
    if (dslModifier !== 0) {
      logDetail(`DSL influence check-modifiers: ${formatSignedNumber(dslModifier)}`);
    }
    modifier += dslModifier;

    // `freeDI` already carries every DI modifier baked into the influencer's
    // effective stats, so only the faction-conditional ones borne by the
    // character are folded in here (see `checkConditionalEffects`). Under a
    // le-150 nullification all card-sourced modifications are stripped.
    const diEffects = [
      ...checkConditionalEffects(ownEffects),
      ...charEffects.slice(ownEffects.length),
    ];
    const dslDI = nullifyMods
      ? 0
      : resolveStatModifiers(diEffects, 'direct-influence', 0, resolverCtx)
        - conditionalDISpentOnFollowers(state, charId, player, diEffects, resolverCtx);
    if (dslDI !== 0) {
      logDetail(`DSL direct-influence modifiers: ${formatSignedNumber(dslDI)}`);
    }
    modifier += dslDI;

    autoInfluence = resolveAutoInfluenceFaction(charEffects, def.name);
    if (autoInfluence) {
      logDetail(`Auto-influence grant applies to ${def.name} — attempt succeeds with no check`);
    }

    // Faction-influence-restriction environment (e.g. Mordor in Arms dm-72):
    // a hazard permanent-event in play penalises faction influence at sites in
    // named regions and may suppress specific card boosts ("cannot be done with
    // Muster"). Has no effect on a minion (Ringwraith) influencer when so flagged.
    const influencingCompanyForRegion = player.companies[siteState.activeCompanyIndex];
    const currentSiteDef = influencingCompanyForRegion?.currentSite
      ? defById(state, influencingCompanyForRegion.currentSite.definitionId)
      : undefined;
    const siteRegionName = (currentSiteDef as { region?: string } | undefined)?.region;
    const influencerIsMinion = player.alignment === Alignment.Ringwraith;
    const { modifier: restrictionModifier, blockedCardNames: blockedBoostCardNames } =
      collectFactionInfluenceRestriction(state, siteRegionName, influencerIsMinion, def);
    if (restrictionModifier !== 0) {
      logDetail(`Faction-influence-restriction at ${siteRegionName}: ${formatSignedNumber(restrictionModifier)}${blockedBoostCardNames.size > 0 ? `, blocks [${[...blockedBoostCardNames].join(', ')}]` : ''}${nullifyMods ? ' — nullified' : ''}`);
      if (!nullifyMods) modifier += restrictionModifier;
    }
    // Self-restriction printed on the faction card itself (e.g. Angmarim
    // as-58, Nûrniags as-64): "Muster has no effect on this attempt".
    for (const effect of def.effects ?? []) {
      if (effect.type !== 'block-influence-boost') continue;
      for (const name of effect.blockCards) blockedBoostCardNames.add(name);
      logDetail(`${def.name} suppresses influence boosts from [${effect.blockCards.join(', ')}] for this attempt`);
    }

    // One-shot check-modifier constraints for influence (e.g. Muster): consume after use
    const consumedConstraintIds: string[] = [];
    for (const constraint of state.activeConstraints) {
      if (constraint.kind.type !== 'check-modifier') continue;
      if (constraint.kind.check !== 'influence') continue;
      if (constraint.target.kind !== 'character') continue;
      if (constraint.target.characterId !== charId) continue;
      // A constraint that opted into a specific influence flavour via `when`
      // (e.g. Mine or No One's ba-68 → opponent-influence only) is left for that
      // path; only consume it here if its condition matches this faction check.
      if (constraint.kind.when && !matchesContext(constraint.kind.when, resolverCtx)) continue;
      const boostSourceName = defById(state, constraint.sourceDefinitionId)?.name;
      if (boostSourceName && blockedBoostCardNames.has(boostSourceName)) {
        // "cannot be done with <named card>": the boost is suppressed (still consumed).
        consumedConstraintIds.push(constraint.id as string);
        logDetail(`Influence boost from "${boostSourceName}" suppressed by faction-influence-restriction (consumed, no effect)`);
        continue;
      }
      if (nullifyMods) {
        // Webs of Fear & Treachery (le-150): the boost is a modification to the
        // attempt, so it is worth zero — but the card was still played on this
        // attempt, so the constraint is consumed all the same.
        consumedConstraintIds.push(constraint.id as string);
        logDetail(`Influence boost from ${constraint.sourceDefinitionId as string} reduced to zero (consumed)`);
        continue;
      }
      if (constraint.kind.prowessSubstitution) {
        // Threats (le-244): the warrior does not use his unused direct
        // influence — back out the whole DI contribution (free DI plus
        // conditional DI bonuses) and add min(effective prowess, max)
        // instead. Prowess is read here, at resolution (CRF 22).
        const effectiveProwess = charInPlay.effectiveStats.prowess;
        const substituted = Math.min(constraint.kind.prowessSubstitution.max, effectiveProwess);
        modifier += substituted - freeDI - dslDI;
        consumedConstraintIds.push(constraint.id as string);
        logDetail(`Prowess substitution from ${constraint.sourceDefinitionId as string}: unused DI ${formatSignedNumber(freeDI + dslDI)} replaced by min(prowess ${effectiveProwess}, ${constraint.kind.prowessSubstitution.max}) = ${formatSignedNumber(substituted)} (consumed)`);
        continue;
      }
      modifier += constraint.kind.value;
      consumedConstraintIds.push(constraint.id as string);
      if (constraint.kind.onFailure === 'shuffle-faction-into-deck') {
        shuffleFactionOnFailure = true;
      }
      if (constraint.kind.onSuccess === 'draw-card') {
        drawCardOnSuccess = true;
      }
      logDetail(`Influence one-shot constraint ${formatSignedNumber(constraint.kind.value)} from ${constraint.sourceDefinitionId as string} (consumed)`);
    }
    if (consumedConstraintIds.length > 0) {
      state = { ...state, activeConstraints: state.activeConstraints.filter(c => !consumedConstraintIds.includes(c.id as string)) };
    }

    // Player-scoped influence check-modifier constraints (Terror Heralds Doom
    // ba-78: "+2 to all influence attempts this turn by any of your
    // characters"): applied to every influence check by any character of the
    // targeted player, and NOT consumed (persist for the constraint's scope).
    for (const constraint of nullifyMods ? [] : state.activeConstraints) {
      if (constraint.kind.type !== 'check-modifier') continue;
      if (constraint.kind.check !== 'influence') continue;
      if (constraint.target.kind !== 'player') continue;
      if (constraint.target.playerId !== player.id) continue;
      modifier += constraint.kind.value;
      logDetail(`Influence player-wide constraint ${formatSignedNumber(constraint.kind.value)} from ${constraint.sourceDefinitionId as string}`);
    }
  } else if (influencerAlly && charDef && isAllyCard(charDef)) {
    // Ally influencing "as if a character" (Radagast's Black Bird wh-114): its
    // printed direct influence plus the player-scoped/region influence
    // modifiers that apply to any influencer.
    const allyDI = charDef.directInfluence ?? 0;
    modifier += allyDI;
    logDetail(`Influence attempt by ally ${charName}: DI ${allyDI}`);

    const influencingCompanyForRegion = player.companies[siteState.activeCompanyIndex];
    const currentSiteDef = influencingCompanyForRegion?.currentSite
      ? defById(state, influencingCompanyForRegion.currentSite.definitionId)
      : undefined;
    const siteRegionName = (currentSiteDef as { region?: string } | undefined)?.region;
    const influencerIsMinion = player.alignment === Alignment.Ringwraith;
    const { modifier: restrictionModifier } = collectFactionInfluenceRestriction(state, siteRegionName, influencerIsMinion, def);
    if (restrictionModifier !== 0 && !nullifyMods) {
      modifier += restrictionModifier;
      logDetail(`Faction-influence-restriction at ${siteRegionName}: ${formatSignedNumber(restrictionModifier)}`);
    }

    for (const constraint of nullifyMods ? [] : state.activeConstraints) {
      if (constraint.kind.type !== 'check-modifier') continue;
      if (constraint.kind.check !== 'influence') continue;
      if (constraint.target.kind !== 'player') continue;
      if (constraint.target.playerId !== player.id) continue;
      modifier += constraint.kind.value;
      logDetail(`Influence player-wide constraint ${formatSignedNumber(constraint.kind.value)} from ${constraint.sourceDefinitionId as string}`);
    }
  }

  // Game-wide ongoing influence modifier from a bare in-play event owned by
  // either player (Times Are Evil td-76: "All … influence attempts are modified
  // by -3"). Applies to every influence attempt regardless of the influencer.
  // The context carries the faction being influenced so a game-wide modifier
  // can be race-gated (Lord of the Carrock as-14: "all influence attempts
  // against Man factions are modified by -2"). Webs of Fear & Treachery
  // (le-150) nullifies every card-sourced modification, so the gate wins.
  const globalInfluenceMod = nullifyMods
    ? 0
    : collectGlobalCheckModifier(state, 'influence', buildFactionCheckContext(state, def));
  if (globalInfluenceMod !== 0) {
    modifier += globalInfluenceMod;
    logDetail(`Game-wide influence check-modifier: ${formatSignedNumber(globalInfluenceMod)}`);
  }

  // People Diminished (ba-72) / Long Grievous Siege (ba-40): a bound
  // `site-lock` / `faction-siege` card modifies every faction-play influence
  // attempt at any version of the company's current site, for either player —
  // mirroring the legal-action `need` computation.
  const influenceSiteDefId = player.companies[siteState.activeCompanyIndex]?.currentSite?.definitionId;
  const siteBoundInfluenceMod = nullifyMods ? 0 : siteFactionInfluenceModifier(state, influenceSiteDefId);
  if (siteBoundInfluenceMod !== 0) {
    modifier += siteBoundInfluenceMod;
    logDetail(`Site-bound faction-influence modifier at ${influenceSiteDefId as string}: ${formatSignedNumber(siteBoundInfluenceMod)}`);
  }

  // Paid `influence-modification` bonus (Dragons "Roused" factions, e.g. Smaug
  // Roused le-285): the influencer discarded an item on declare to gain this
  // modifier. The item is already in the discard pile; the modifier applies
  // whether or not the check now succeeds.
  // A nullifying event (le-150) reduces it to zero like every other
  // modification; the discarded item is not returned.
  const paidBonus = nullifyMods ? 0 : (entry.payload.bonusModifier ?? 0);
  if (paidBonus !== 0) {
    modifier += paidBonus;
    logDetail(`Influence paid-modification bonus ${formatSignedNumber(paidBonus)} (item discarded on declare)`);
  }

  const influenceNumber = def.influenceNumber;

  // Auto-influence (Red Arrow tw-312) skips the 2d6 check entirely: the attempt
  // succeeds guaranteed and consumes no dice. Otherwise roll 2d6 + modifier.
  let roll: TwoDiceSix | undefined;
  let rng = state.rng;
  let cheatRollTotal: number | null = null;
  let total: number;
  let rollEffect: GameEffect | undefined;
  if (autoInfluence) {
    total = influenceNumber; // guaranteed success (total >= influence #)
    logDetail(`Influence attempt: ${charName} automatically influences ${def.name} (no check)`);
  } else {
    // Tidings of Death (le-245): a game-wide `check-extra-roll` makes an
    // additional roll; the better total is kept (a higher influence total is
    // never a worse outcome).
    const extraRollSource = globalCheckExtraRollSource(state, 'influence', buildFactionCheckContext(state, def));
    let alternateRoll: TwoDiceSix | undefined;
    if (extraRollSource) {
      const rolled = roll2d6KeepBetter(state);
      roll = rolled.roll;
      alternateRoll = rolled.alternateRoll;
      rng = rolled.rng;
      cheatRollTotal = rolled.cheatRollTotal;
      logDetail(`Influence attempt: ${extraRollSource} — additional roll ${alternateRoll.die1} + ${alternateRoll.die2} discarded, keeping ${roll.die1} + ${roll.die2}`);
    } else {
      const rolled = roll2d6(state);
      roll = rolled.roll;
      rng = rolled.rng;
      cheatRollTotal = rolled.cheatRollTotal;
    }
    const d1 = roll.die1;
    const d2 = roll.die2;
    total = d1 + d2 + modifier;
    const modStr = modifier !== 0 ? ` + ${modifier}` : '';
    logDetail(`Influence attempt: ${charName} rolls ${d1} + ${d2}${modStr} = ${total} vs influence # ${influenceNumber}`);
    rollEffect = diceRollEffect(player.name, roll, `Influence: ${def.name}`, undefined, undefined, alternateRoll);
  }

  const company = player.companies[siteState.activeCompanyIndex];
  const siteInPlay = company.currentSite;

  const newPlayers = clonePlayers(state);

  // LE "Orcs of Udûn"-style control: an eligible Orc/Troll leader may take a
  // `leader-control` faction under its control on success, leaving the site
  // untapped. The option is only honoured when the attempt succeeds and the
  // influencing character still matches the effect's race + keyword gate.
  const willPlaceUnderControl = total >= influenceNumber
    && !!entry.payload.placeUnderLeaderControl
    && charDef !== undefined && isCharacterCard(charDef)
    && leaderControlEligibility(def, charDef);
  if (willPlaceUnderControl) {
    logDetail(`Site: ${charName} takes ${def.name} under leader control — site left untapped`);
  }

  // Tap the site, unless it carries the `never-taps` site-rule
  // (e.g. The Worthy Hills — influence attempts there do not tap the site),
  // the leader is taking the faction under control (untapped per text), or
  // the attempt failed. CoE 2.V.1.1 / 2.V.3: the site "is tapped upon
  // successful resolution of the resource" — a failed influence check never
  // taps the site, it only discards the faction.
  const neverTaps = siteNeverTaps(state, siteInPlay);
  if (neverTaps) {
    logDetail(`Site: influence at ${def.name} — site has never-taps, leaving site untapped`);
  }
  const succeeded = total >= influenceNumber;
  const skipSiteTap = neverTaps || willPlaceUnderControl || !succeeded;
  const newCompanies = [...player.companies];
  newCompanies[siteState.activeCompanyIndex] = {
    ...company,
    currentSite: siteInPlay && !skipSiteTap ? { ...siteInPlay, status: CardStatus.Tapped } : siteInPlay,
  };

  newPlayers[playerIndex] = { ...player, ...newPlayers[playerIndex], companies: newCompanies, ...(roll ? { lastDiceRoll: roll } : {}) };

  if (total >= influenceNumber) {
    logDetail(`Influence attempt succeeded (${total} >= ${influenceNumber})`);
    // Await the Onset (wh-96): a faction influenced into play while it is in play
    // is "placed under Await the Onset" — pinned to 1 MP regardless of other
    // cards. The pin is stamped on the instance so it persists per faction.
    const mpPin = playedAfterFactionMpPin(state, player);
    if (mpPin !== undefined) {
      logDetail(`Site: ${def.name} placed under Await the Onset — pinned to ${mpPin} marshalling point(s)`);
    }
    // Sentinels of Númenor (dm-158): a qualifying faction influenced while the
    // carrier is in play is placed under it (+1 MP, discard link).
    const containerHost = factionContainerHost(state, player, def);
    if (containerHost !== undefined) {
      logDetail(`Site: ${def.name} placed under carrier ${containerHost as string} (contain-influenced-factions)`);
    }
    const containedStamp = containerHost !== undefined ? { containedBy: containerHost } : {};
    const factionEntry = willPlaceUnderControl
      ? { instanceId: entry.card.instanceId, definitionId: entry.card.definitionId, status: CardStatus.Untapped, controlledBy: charId, ...(mpPin !== undefined ? { mpPinned: mpPin } : {}), ...containedStamp }
      : { instanceId: entry.card.instanceId, definitionId: entry.card.definitionId, status: CardStatus.Untapped, ...(mpPin !== undefined ? { mpPinned: mpPin } : {}), ...containedStamp };
    const newCardsInPlay = [...player.cardsInPlay, factionEntry];
    // No Strangers at this Time (as-51): "if you have played a faction there"
    // is a persistent fact about the site, so record it by definitionId
    // (any version of this site) and never clear it — see
    // PlayerState.factionsPlayedAtSites.
    const siteDefIdForHistory = siteInPlay?.definitionId;
    const newFactionsPlayedAtSites = siteDefIdForHistory
      ? { ...player.factionsPlayedAtSites, [siteDefIdForHistory]: true as const }
      : player.factionsPlayedAtSites;
    newPlayers[playerIndex] = {
      ...newPlayers[playerIndex],
      cardsInPlay: newCardsInPlay,
      ...(newFactionsPlayedAtSites ? { factionsPlayedAtSites: newFactionsPlayedAtSites } : {}),
    };

    // Rule 2.V.5: a successful resource that taps the site opens the
    // additional-minor-item window. Taking the faction under control leaves
    // the site untapped, so it does not open that window.
    const openMinorItemBonus = !siteState.resourcePlayed && !skipSiteTap;

    // To Fealty Sworn (ba-33): record when the active company successfully plays
    // a unique hero faction at a Free-hold that is not Bag End, so the
    // `company-context` play-condition can open the window to attach it to a
    // Hobbit in the company during this same site phase.
    const siteDefForFaction = siteInPlay ? defById(state, siteInPlay.definitionId) : undefined;
    const factionAtFreeHold = def.unique
      && def.cardType === 'hero-resource-faction'
      && !!siteDefForFaction && isSiteCard(siteDefForFaction)
      && siteDefForFaction.siteType === 'free-hold'
      && siteDefForFaction.name !== 'Bag End';
    if (factionAtFreeHold) {
      logDetail(`Site: ${def.name} is a unique hero faction played at Free-hold ${siteDefForFaction.name} — opening To Fealty Sworn window`);
    }

    // Await the Advent of Allies (dm-117): a faction played (influenced) at the
    // company's site taps and requires that site — discard any attached event
    // that self-discards on such a play.
    const successState = fireResourceTapsSiteDiscards({
      ...state,
      players: newPlayers,
      rng, cheatRollTotal,
      phaseState: {
        ...siteState,
        resourcePlayed: true,
        minorItemAvailable: openMinorItemBonus ? true : siteState.minorItemAvailable,
        ...(factionAtFreeHold ? { uniqueHeroFactionPlayedAtFreeHold: true } : {}),
        // Ent-draughts (tw-227): record that a faction was successfully
        // played at the current site this site phase.
        allyOrFactionPlayedAtSite: true,
        // Thing Stolen (le-243): record that specifically a *faction* (not an
        // ally) was successfully played at the current site this site phase.
        factionPlayedAtSite: true,
      },
    }, playerIndex, siteState.activeCompanyIndex, !skipSiteTap);
    // Lordly Presence (tw-267): the consumed boost draws a card for the
    // influencer's controller when the boosted check succeeds.
    let drawnState = successState;
    if (drawCardOnSuccess) {
      const { state: afterDraw, drawnCards } = drawCardsExhausting(successState, playerIndex, 1);
      logDetail(`Influence: boosted check succeeded — drawing 1 card for ${player.name} (drew ${drawnCards.length})`);
      drawnState = updatePlayer(afterDraw, playerIndex, p => ({ ...p, hand: [...p.hand, ...drawnCards] }));
    }

    // Lure of Power (tw-59): a successful influence attempt by a matching
    // character fires `successful-influence-attempt` triggers on bare in-play
    // events (corruption check on the influencer, then self-discard). Only a
    // character influencer qualifies — an ally (wh-114) is not a "character".
    const triggeredState = charInPlay
      ? fireSuccessfulInfluenceTriggers(drawnState, charId, entry.declaredBy)
      : drawnState;
    // Inner Rot (wh-23): a stage faction (Half-orcs wh-87, Greater Half-orcs
    // wh-86) influenced into play counts as "playing a stage card". A failed
    // influence attempt never puts the faction in play, so it does not trigger.
    const stageTriggered = fireStageCardPlayedTriggers(triggeredState, playerIndex, def);
    // The Iron Crown (tw-496): an influence check by the bearer also forces a
    // corruption check. Auto-influence (no roll) is no check.
    const crownTriggered = charInPlay && roll
      ? fireBearerInfluenceCheckTriggers(stageTriggered, charId, entry.declaredBy)
      : stageTriggered;
    return { state: crownTriggered, effects: rollEffect ? [rollEffect] : [] };
  }

  logDetail(`Influence attempt failed (${total} < ${influenceNumber})`);
  let failRng = rng;
  if (shuffleFactionOnFailure) {
    // The Dark Power (as-79): the consumed boost sends the failed faction back
    // into its player's play deck (reshuffled) instead of the discard pile.
    const [shuffledDeck, nextRng] = shuffle([...newPlayers[playerIndex].playDeck, entry.card], failRng);
    failRng = nextRng;
    newPlayers[playerIndex] = { ...newPlayers[playerIndex], playDeck: shuffledDeck };
    logDetail(`Influence: ${def.name} shuffled into ${player.name}'s play deck (failed check under shuffle-on-failure boost)`);
  } else {
    newPlayers[playerIndex] = { ...newPlayers[playerIndex], discardPile: [...player.discardPile, entry.card] };
  }

  const failureState = fireResourceTapsSiteDiscards({
    ...state,
    players: newPlayers,
    rng: failRng, cheatRollTotal,
    phaseState: { ...siteState, resourcePlayed: true },
  }, playerIndex, siteState.activeCompanyIndex, !skipSiteTap);
  const crownTriggered = charInPlay
    ? fireBearerInfluenceCheckTriggers(failureState, charId, entry.declaredBy)
    : failureState;
  return { state: crownTriggered, effects: rollEffect ? [rollEffect] : [] };
}

/**
 * Handle an opponent influence attempt (resource player declares + rolls).
 *
 * Validates the influencing character is untapped and in the active company,
 * the target exists at the same site and is not avatar-controlled, then
 * taps the influencer, rolls 2d6, and transitions to awaiting the
 * hazard player's defensive roll.
 *
 * CoE rules 10.10–10.12 step 1.
 */
function handleOpponentInfluenceAttempt(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {
  if (action.type !== 'opponent-influence-attempt') return wrongActionType(state, action, 'opponent-influence-attempt');

  const playerIndex = getPlayerIndex(state, action.player);
  const player = state.players[playerIndex];

  const charId = action.influencingCharacterId;
  const charInPlay = player.characters[charId];

  const opponentIndex = 1 - playerIndex;
  const opponent = state.players[opponentIndex];

  // Webs of Fear & Treachery (le-150): every card-sourced modification to this
  // attempt is reduced to zero. What survives is the attacker's and defender's
  // 2d6 rolls, the target's mind, the defender's unused general influence, the
  // *normal* unused direct influence on both sides, and the rules-level
  // cross-alignment penalty.
  const nullifyMods = influenceModificationsNullified(state);
  /** Unused DI of an opponent's controlling character, honouring le-150. */
  const controllerUnusedDI = (id: CardInstanceId): number => nullifyMods
    ? normalUnusedDI(state, id, opponent, [], { reason: 'influence-check' })
    : availableDI(state, id, opponent);

  let targetMind = 0;
  let controllerDI = 0;
  // Target identity for the opponent-influence resolver context (booster gating).
  let targetRace: Race | undefined;
  let targetName = '';
  // The target's card definition, for the `influenceTarget` context (its
  // alignment tells "hero resources" apart from minion ones — Fool's Bane wh-19).
  let targetDefForCtx: CardDefinition | undefined;
  // Character-target stats for the resolver context — effective mind/prowess,
  // set only for a character target so stat-gated DI bonuses (Whip le-348:
  // "against one character with a mind and prowess less than the bearer's")
  // can compare them; they stay undefined for ally/faction/item targets.
  let targetCtxMind: number | undefined;
  let targetCtxProwess: number | undefined;

  if (action.targetKind === 'character') {
    const targetChar = opponent.characters[action.targetInstanceId];
    if (!targetChar) return { state, error: 'Target character not found' };
    const targetDef = defById(state, targetChar.definitionId);
    if (!targetDef || !isCharacterCard(targetDef)) return { state, error: 'Target is not a character' };
    if (targetDef.mind === null) return { state, error: 'Cannot influence an avatar' };
    // A `control-restriction` (e.g. Wizard's Myrmidon) overrides the
    // influence-to-control threshold the opponent must beat.
    targetMind = controlCostOf(state, targetChar, targetDef.mind) ?? targetDef.mind;
    targetRace = targetDef.race;
    targetName = targetDef.name;
    targetDefForCtx = targetDef;
    targetCtxMind = targetChar.effectiveStats.mind ?? targetDef.mind;
    targetCtxProwess = targetChar.effectiveStats.prowess;

    // Controller DI (rule 10.12 step 5) — only if under DI, not GI
    if (targetChar.controlledBy !== 'general') {
      controllerDI = controllerUnusedDI(targetChar.controlledBy);
    }
  } else if (action.targetKind === 'ally') {
    // Find the ally on an opponent character
    let allyFound = false;
    for (const [oppCharId, oppChar] of characterEntries(opponent)) {
      const allyInst = oppChar.allies.find(a => a.instanceId === action.targetInstanceId);
      if (allyInst) {
        const allyDef = defById(state, allyInst.definitionId);
        // A converted-creature ally (Ready to His Will) carries its mind on the
        // instance override; otherwise the target must be a real ally card.
        if (!allyInst.statOverride && (!allyDef || !isAllyCard(allyDef))) return { state, error: 'Target is not an ally' };
        targetMind = allyEffectiveMind(state, allyInst, findCharacterCompany(opponent.companies, oppCharId));
        controllerDI = controllerUnusedDI(oppCharId);
        // Allies carry no race field; only kind matters for booster gating.
        targetName = allyDef?.name ?? '';
        targetDefForCtx = allyDef;
        allyFound = true;
        break;
      }
    }
    if (!allyFound) return { state, error: 'Target ally not found' };
  } else if (action.targetKind === 'faction') {
    const targetFaction = findById(opponent.cardsInPlay, action.targetInstanceId);
    if (!targetFaction) return { state, error: 'Target faction not found' };
    const factionDef = defById(state, targetFaction.definitionId);
    if (!factionDef || !isFactionCard(factionDef)) return { state, error: 'Target is not a faction' };
    // CoE rule 8.3: the comparison value is the in-play influence number.
    // No controller DI for factions (factions are controlled by the player,
    // not a character).
    targetMind = factionDef.inPlayInfluenceNumber ?? factionDef.influenceNumber;
    controllerDI = 0;
    targetRace = factionDef.race;
    targetName = factionDef.name;
    targetDefForCtx = factionDef;
  } else if (action.targetKind === 'item') {
    // CoE rule 8.3: influencing an item — the comparison value is the mind of
    // the character controlling the item, and its controller's unused DI is
    // subtracted (rule 10.12 step 5 / 8.3 step 5). The identical-item reveal is
    // enforced at legal-action time and required to declare the attempt.
    let itemFound = false;
    for (const [oppCharId, oppChar] of characterEntries(opponent)) {
      const itemInst = oppChar.items.find(i => i.instanceId === action.targetInstanceId);
      if (itemInst) {
        const itemDef = defById(state, itemInst.definitionId);
        const ctrlDef = defById(state, oppChar.definitionId);
        targetMind = ctrlDef && isCharacterCard(ctrlDef) && ctrlDef.mind !== null ? ctrlDef.mind : 0;
        controllerDI = controllerUnusedDI(oppCharId);
        // Items carry no race field; only kind matters for booster gating.
        targetName = itemDef?.name ?? '';
        targetDefForCtx = itemDef;
        itemFound = true;
        break;
      }
    }
    if (!itemFound) return { state, error: 'Target item not found' };
  }

  const charDef = defById(state, charInPlay.definitionId);
  const charName = charDef?.name ?? charId;

  // Handle identical card reveal (rule 10.11)
  let revealedCard: { instanceId: CardInstanceId; definitionId: import('../index.js').CardDefinitionId } | null = null;
  let effectiveTargetMind = targetMind;
  const newHand = [...player.hand];

  if (action.revealedCardInstanceId) {
    const revealIdx = newHand.findIndex(c => c.instanceId === action.revealedCardInstanceId);
    if (revealIdx === -1) return { state, error: 'Revealed card not in hand' };
    const revealedHandCard = newHand[revealIdx];
    const revealedDef = defById(state, revealedHandCard.definitionId);

    // Validate: must be same name as the target (computed above for every kind).
    if (!revealedDef || revealedDef.name !== targetName) {
      return { state, error: 'Revealed card does not match target name' };
    }

    revealedCard = toCardInstance(revealedHandCard);
    newHand.splice(revealIdx, 1);
    // CoE rule 8.3: the comparison value is treated as zero only when an
    // identical *non-item* card was revealed. Influencing an item requires
    // revealing an identical item (rule 8.1) but the value — the controlling
    // character's mind — is NOT zeroed.
    if (action.targetKind !== 'item') {
      effectiveTargetMind = 0;
      logDetail(`Opponent influence: revealing identical ${revealedDef.name} from hand — target mind treated as 0`);
    } else {
      logDetail(`Opponent influence: revealing identical item ${revealedDef.name} from hand (required; mind not zeroed)`);
    }
  }

  // Tap the influencing character
  const updatedChar: CharacterInPlay = { ...charInPlay, status: CardStatus.Tapped };
  const stateAfterTap = updatePlayer(state, playerIndex, p => ({
    ...p,
    hand: newHand,
    characters: { ...p.characters, [charId as string]: updatedChar },
  }));

  // The resolver context for this attempt: the target's kind/identity gates
  // both the influencer's ongoing modifiers and any one-shot booster.
  const oppInfluenceCtx: ResolverContext = {
    reason: 'opponent-influence-check',
    // Effective influencer prowess and character-target stats let conditions
    // compare live values (Whip le-348: target has a mind and lower prowess).
    ...(charDef && isCharacterCard(charDef)
      ? { bearer: { ...buildBearerContext(charDef), prowess: charInPlay.effectiveStats.prowess, stagePoints: player.stagePoints } }
      : {}),
    target: {
      kind: action.targetKind, race: targetRace, name: targetName,
      ...(targetCtxMind !== undefined ? { mind: targetCtxMind } : {}),
      ...(targetCtxProwess !== undefined ? { prowess: targetCtxProwess } : {}),
    },
    influenceTarget: buildInfluenceTargetContext(targetDefForCtx, action.targetKind),
  };

  // Roll attacker 2d6. A game-wide `check-extra-roll` whose `when` matches this
  // attempt (Tidings of Death le-245: influence checks against a faction) makes
  // an additional roll; the better total is kept.
  const extraRollSource = globalCheckExtraRollSource(state, 'influence', oppInfluenceCtx);
  const { roll, rng, cheatRollTotal, alternateRoll } = extraRollSource
    ? roll2d6KeepBetter(state)
    : { ...roll2d6(state), alternateRoll: undefined };
  const attackerRoll = roll.die1 + roll.die2;
  if (extraRollSource && alternateRoll) {
    logDetail(`Opponent influence: ${extraRollSource} — additional roll ${alternateRoll.die1} + ${alternateRoll.die2} discarded, keeping ${roll.die1} + ${roll.die2}`);
  }

  const rollEffect = diceRollEffect(player.name, roll, `Opponent influence: ${charName} attacks${revealedCard ? ' (identical revealed)' : ''}`, undefined, undefined, alternateRoll);

  // Every effect the influencer brings to this attempt, and the slice of them
  // printed on his own card — the only slice a le-150 nullification spares.
  const influencerEffects = collectCharacterEffects(state, charInPlay, oppInfluenceCtx);
  const ownInfluencerEffects = influencerEffects.filter(e => e.sourceInstance === charId);

  // Calculate modifiers
  const influencerDI = nullifyMods
    ? normalUnusedDI(state, charId, player, ownInfluencerEffects, oppInfluenceCtx)
    : availableDI(state, charId, player);
  const opponentGI = effectiveGeneralInfluence(state, opponent.id) - opponent.generalInfluenceUsed;
  // CoE rules 8.W1, 8.R1, 8.F1, 8.B1: cross-alignment influence penalty.
  const crossAlignmentPenalty = crossAlignmentInfluencePenalty(player.alignment, opponent.alignment);

  // Prophet of Doom (wh-106): when the named influencer (Pallando) makes this
  // attempt while the override is in play, substitute half (rounded up) of the
  // player's unused general influence — capped — for the influencer's unused
  // direct influence, and subtract the inclusive region distance to the target.
  const override = getOpponentInfluenceOverride(state, player);
  const overrideActive = override !== undefined && override.influencer === charName;
  let influencerContribution = influencerDI;
  let regionPenalty = 0;
  if (overrideActive && override) {
    if (override.generalInfluenceSubstitution) {
      const unusedGI = effectiveGeneralInfluence(state, player.id) - player.generalInfluenceUsed;
      influencerContribution = generalInfluenceSubstitutionValue(unusedGI, override.generalInfluenceSubstitution);
      logDetail(`Prophet of Doom: substituting general influence — unused GI ${unusedGI} → contribution ${influencerContribution} (was DI ${influencerDI})`);
    }
    // The region-distance penalty is a card-sourced modification, so a le-150
    // nullification zeroes it; the general-influence substitution survives —
    // what it contributes IS unused general influence.
    if (override.regionDistancePenalty && !nullifyMods) {
      const influencerRegion = companySiteRegion(state, findCharacterCompany(player.companies, charId));
      let targetRegions: readonly string[];
      if (action.targetKind === 'faction') {
        const tf = findById(opponent.cardsInPlay, action.targetInstanceId);
        const fdef = tf ? defById(state, tf.definitionId) : undefined;
        targetRegions = fdef ? factionPlayableSiteRegions(state, fdef) : [];
      } else {
        let holderId = action.targetInstanceId;
        if (action.targetKind === 'ally') {
          for (const [cid, ch] of characterEntries(opponent)) {
            if (ch.allies.some(a => a.instanceId === action.targetInstanceId)) { holderId = cid; break; }
          }
        }
        const r = companySiteRegion(state, findCharacterCompany(opponent.companies, holderId));
        targetRegions = r ? [r] : [];
      }
      regionPenalty = influenceRegionPenalty(state, influencerRegion, targetRegions);
      logDetail(`Prophet of Doom: region penalty ${regionPenalty} (from ${influencerRegion ?? '?'} to [${targetRegions.join(', ')}])`);
    }
  }

  // Fold in (and consume) one-shot influence `check-modifier` constraints that
  // target the influencer and opt into this opponent-influence attempt via
  // their `when` (e.g. Mine or No One's ba-68: +10 against an item/ally/Orc or
  // Troll faction). Constraints with no `when` belong to the faction-influence
  // roll and are left untouched here. The context exposes the target's kind and
  // race so the booster can gate on the printed target list.
  let boostModifier = 0;
  const consumedBoostIds: string[] = [];
  for (const constraint of state.activeConstraints) {
    if (constraint.kind.type !== 'check-modifier') continue;
    if (constraint.kind.check !== 'influence') continue;
    if (constraint.target.kind !== 'character' || constraint.target.characterId !== charId) continue;
    if (!constraint.kind.when) continue; // no `when` → faction-influence booster, not for this path
    if (!matchesContext(constraint.kind.when, oppInfluenceCtx)) continue;
    // Under a le-150 nullification the boost is still spent on this attempt,
    // but contributes nothing.
    if (!nullifyMods) boostModifier += constraint.kind.value;
    consumedBoostIds.push(constraint.id as string);
    logDetail(`Opponent influence boost ${formatSignedNumber(nullifyMods ? 0 : constraint.kind.value)} from ${constraint.sourceDefinitionId as string} (consumed)`);
  }

  // Fold in the influencer's **ongoing** influence `check-modifier` effects —
  // his own printed ones and those on the items / hazards he carries. An
  // influence attempt against an opponent's card is an influence check like any
  // other, so a card that modifies "any influence attempt by this character"
  // (Foolish Words td-25) or "influence checks he makes against hero resources"
  // (Fool's Bane wh-19) applies here as well as to a faction attempt; the
  // `when` gate on each effect (evaluated against `oppInfluenceCtx`) is what
  // keeps faction-only modifiers out.
  const ongoingCheckModifier = resolveCheckModifier(
    nullifyMods ? ownInfluencerEffects : influencerEffects, 'influence',
  );
  if (ongoingCheckModifier !== 0) {
    boostModifier += ongoingCheckModifier;
    logDetail(`Opponent influence: ongoing influence check-modifiers ${formatSignedNumber(ongoingCheckModifier)}`);
  }

  // Game-wide ongoing influence modifier from a bare in-play event owned by
  // either player (`check-modifier` `target: "all-in-play"`). The glossary
  // defines an influence attempt as "trying to influence a faction **or** an
  // opponent's card", so a card whose text modifies "all influence attempts"
  // reaches this path too — Lord of the Carrock (as-14): "all influence
  // attempts against Man factions are modified by -2" applies both to playing
  // a Man faction and to influencing an opponent's Man faction away. The
  // effect's `when` (evaluated against `oppInfluenceCtx`, which exposes
  // `target.kind` / `target.race`) is what keeps faction-play-only modifiers out.
  // A game-wide modifier is a card-sourced modification, so a le-150
  // nullification zeroes it here exactly as the faction-influence path does.
  const globalOppInfluenceMod = nullifyMods
    ? 0
    : collectGlobalCheckModifier(state, 'influence', oppInfluenceCtx);
  if (globalOppInfluenceMod !== 0) {
    boostModifier += globalOppInfluenceMod;
    logDetail(`Opponent influence: game-wide influence check-modifier ${formatSignedNumber(globalOppInfluenceMod)}`);
  }

  // Fold in conditional direct-influence stat-modifiers borne by the influencer
  // that gate on the opponent-influence target context — e.g. Trifling Ring
  // (le-346): "+3 to direct influence against characters" applies only when the
  // target is a character, not a faction/ally/item. Only target-conditional
  // modifiers are considered here: DI that is unconditional, or gated on the
  // bearer alone (Power Relinquished to Artifice wh-28), is already baked into
  // effective stats and folded into `influencerContribution` via availableDI
  // above, so including it again would double-count. See
  // `checkConditionalEffects`, which supersedes the older `when !== undefined`
  // heuristic. Under a le-150 nullification the influencer's own conditional DI
  // is already inside `influencerDI` (normal unused DI) and no other card's
  // counts.
  const conditionalInfluencerEffects = nullifyMods
    ? []
    : checkConditionalEffects(collectCharacterEffects(state, charInPlay, oppInfluenceCtx));
  const conditionalInfluencerDI = resolveStatModifiers(conditionalInfluencerEffects, 'direct-influence', 0, oppInfluenceCtx)
    - conditionalDISpentOnFollowers(state, charId, player, conditionalInfluencerEffects, oppInfluenceCtx);
  if (conditionalInfluencerDI !== 0) {
    influencerContribution += conditionalInfluencerDI;
    logDetail(`Opponent influence: conditional influencer DI ${formatSignedNumber(conditionalInfluencerDI)} (target ${action.targetKind}) → contribution ${influencerContribution}`);
  }

  logDetail(`Opponent influence attempt: ${charName} rolls ${roll.die1} + ${roll.die2} = ${attackerRoll} (contribution: ${influencerContribution}, opponent GI: ${opponentGI}, target mind: ${effectiveTargetMind}${revealedCard ? ' [revealed]' : ''}, controller DI: ${controllerDI}, cross-alignment penalty: ${crossAlignmentPenalty}, region penalty: ${regionPenalty}, boost: ${formatSignedNumber(boostModifier)})`);

  // Enqueue a pending opponent-influence-defend resolution for the
  // hazard player. The unified pending system replaces the old
  // `pendingOpponentInfluence` field.
  const stateAfterAttempt: GameState = {
    ...stateAfterTap,
    rng, cheatRollTotal,
    activeConstraints: stateAfterTap.activeConstraints.filter(c => !consumedBoostIds.includes(c.id as string)),
    phaseState: {
      ...siteState,
      opponentInteractionThisTurn: 'influence',
    },
  };

  return {
    state: enqueueResolution(stateAfterAttempt, {
      source: charId,
      actor: opponent.id,
      scope: { kind: 'phase-step', phase: Phase.Site, step: 'play-resources' },
      kind: {
        type: 'opponent-influence-defend',
        attempt: {
          influencerId: charId,
          targetInstanceId: action.targetInstanceId,
          targetKind: action.targetKind,
          targetPlayer: action.targetPlayer,
          attackerRoll,
          influencerDI: influencerContribution,
          opponentGI,
          targetMind: effectiveTargetMind,
          controllerDI,
          crossAlignmentPenalty,
          regionPenalty,
          boostModifier,
          revealedCard,
        },
      },
    }),
    effects: [rollEffect],
  };
}

/**
 * Resolve an opponent influence attempt: roll the defender's 2d6, compute
 * the final result, and apply the consequences (discard the target on
 * success, discard the revealed card on failure).
 *
 * Exported so the unified pending-resolution dispatcher in
 * `pending-reducers.ts` can drive this from a queued
 * `opponent-influence-defend` resolution. The legacy
 * `handleOpponentInfluenceDefend` wrapper is gone — `applyResolution`
 * now reads the attempt from the `PendingResolution` payload and calls
 * this function directly.
 *
 * CoE rules 10.12 steps 2–6.
 *
 * The defending side is read from `attempt.targetPlayer`, not from
 * `state.activePlayer`: an agent's rule-10.14 influence attempt (Twisted Tales
 * dm-96, `mh-agents.ts`) is declared by the *hazard* player during the resource
 * player's movement/hazard phase, so the attacker is the non-active player
 * there. For a site-phase attempt the two derivations coincide.
 *
 * An attempt flagged `autoSuccess` skips the defence roll entirely and resolves
 * as a success (dm-96's "automatically successful" clause).
 */
export function resolveOpponentInfluenceDefend(
  state: GameState,
  attempt: import('../types/pending.js').OpponentInfluenceAttempt,
): ReducerResult {
  // The target's owner defends; the other player is the influencer's side.
  const opponentIndex = getPlayerIndex(state, attempt.targetPlayer);
  const playerIndex = 1 - opponentIndex;
  const opponent = state.players[opponentIndex];

  // Roll defender 2d6 — skipped for an automatically successful attempt.
  const rolled = attempt.autoSuccess ? null : roll2d6(state);
  const defenderRoll = rolled ? rolled.roll.die1 + rolled.roll.die2 : 0;
  const rng = rolled ? rolled.rng : state.rng;
  const cheatRollTotal = rolled ? rolled.cheatRollTotal : state.cheatRollTotal;

  // Calculate final result:
  // attacker roll + influencer DI - opponent GI - defender roll
  //   - controller DI + cross-alignment penalty (non-positive; 0 or -5)
  //   - region penalty (Prophet of Doom wh-106; 0 for normal same-site attempts)
  const regionPenalty = attempt.regionPenalty ?? 0;
  const boostModifier = attempt.boostModifier ?? 0;
  const finalResult = attempt.attackerRoll + attempt.influencerDI - attempt.opponentGI - defenderRoll - attempt.controllerDI + attempt.crossAlignmentPenalty - regionPenalty + boostModifier;
  const succeeded = attempt.autoSuccess || finalResult > attempt.targetMind;

  if (attempt.autoSuccess) {
    logDetail(`Opponent influence resolution: automatically successful (no defence roll)`);
  } else {
    logDetail(`Opponent influence resolution: ${attempt.attackerRoll} + ${attempt.influencerDI} - ${attempt.opponentGI} - ${defenderRoll} - ${attempt.controllerDI} + ${attempt.crossAlignmentPenalty} (cross-alignment) - ${regionPenalty} (region) + ${boostModifier} (boost) = ${finalResult} vs mind ${attempt.targetMind}`);
  }

  // Carry the full formula and verdict to the client so a player can verify
  // the math instead of inferring success/failure from the resulting state
  // diff. Every non-zero modifier is listed so the terms add up to the total.
  // The message panel clips dice-roll labels to a short width, so the outcome
  // is also sent as an unclipped text notification.
  const targetDef = resolveDef(state, attempt.targetInstanceId);
  const targetName = targetDef && (isCharacterCard(targetDef) || isAllyCard(targetDef) || isFactionCard(targetDef) || isItemCard(targetDef))
    ? targetDef.name : '?';
  const influencerDef = resolveDef(state, attempt.influencerId);
  const influencerName = influencerDef && isCharacterCard(influencerDef) ? influencerDef.name : '?';
  const verdict = succeeded
    ? `succeeded (${attempt.autoSuccess ? 'automatic' : `${finalResult} > ${attempt.targetMind}`})`
    : `failed (${finalResult} <= ${attempt.targetMind})`;
  const formulaTerms = [
    `${attempt.attackerRoll} (attack)`,
    `+ ${attempt.influencerDI} (DI)`,
    `- ${attempt.opponentGI} (GI)`,
    `- ${defenderRoll} (defense)`,
    `- ${attempt.controllerDI} (controller DI)`,
    ...(attempt.crossAlignmentPenalty !== 0 ? [`- ${-attempt.crossAlignmentPenalty} (cross-alignment)`] : []),
    ...(regionPenalty !== 0 ? [`- ${regionPenalty} (region)`] : []),
    ...(boostModifier !== 0 ? [`${boostModifier > 0 ? '+' : '-'} ${Math.abs(boostModifier)} (bonus)`] : []),
  ];
  const outcomeMessage = attempt.autoSuccess
    ? `Opponent influence: ${influencerName} vs ${targetName} → ${verdict}`
    : `Opponent influence: ${influencerName} vs ${targetName} — ${formulaTerms.join(' ')} = ${finalResult} vs mind ${attempt.targetMind} → ${verdict}`;
  const rollEffects: GameEffect[] = [
    ...(rolled ? [diceRollEffect(opponent.name, rolled.roll, outcomeMessage)] : []),
    { effect: 'text-notification', message: outcomeMessage },
  ];

  const newPlayers = clonePlayers(state);

  if (succeeded) {
    // Success — discard target and controlled non-follower cards
    logDetail(attempt.autoSuccess
      ? `Opponent influence succeeded (automatic)`
      : `Opponent influence succeeded (${finalResult} > ${attempt.targetMind})`);
    // Find the company of the influenced target (for membership-change sweep)
    const opponent2 = state.players[opponentIndex];
    let influencedCompanyId: import('../index.js').CompanyId | undefined;
    if (attempt.targetKind === 'ally' || attempt.targetKind === 'item') {
      // Allies and items sit on a controlling character — locate that character's company.
      for (const [charId, ch] of characterEntries(opponent2)) {
        const holds = attempt.targetKind === 'ally'
          ? ch.allies.some(a => a.instanceId === attempt.targetInstanceId)
          : ch.items.some(i => i.instanceId === attempt.targetInstanceId);
        if (holds) {
          influencedCompanyId = findCharacterCompany(opponent2.companies, charId)?.id;
          break;
        }
      }
    } else {
      influencedCompanyId = findCharacterCompany(opponent2.companies, attempt.targetInstanceId)?.id;
    }

    // Check if the influenced target is a leader (for leader-leaves-company sweep)
    let influencedIsLeader = false;
    if (attempt.targetKind === 'character') {
      const targetChar = opponent2.characters[attempt.targetInstanceId];
      if (targetChar) {
        const targetDef = defById(state, targetChar.definitionId);
        influencedIsLeader = !!(targetDef && isCharacterCard(targetDef) && (targetDef.keywords ?? []).includes('leader'));
      }
    }

    discardInfluencedCard(newPlayers, opponentIndex, attempt, state);

    // The revealed identical card was removed from the attacker's hand when the
    // attempt was declared. On success it goes back to hand and the attacker is
    // offered the immediate play of CoE rule 10.13 (see the resolution enqueued
    // below). Returning it first means declining the offer needs no special
    // case, and the card is never in limbo (no-card-disappears invariant). For
    // an item attempt the reveal is mandatory, so this always runs when
    // influencing an item.
    if (attempt.revealedCard) {
      const attackerIndex = playerIndex;
      const attacker = newPlayers[attackerIndex];
      newPlayers[attackerIndex] = {
        ...attacker,
        hand: [...attacker.hand, { instanceId: attempt.revealedCard.instanceId, definitionId: attempt.revealedCard.definitionId }],
      };
      logDetail(`Revealed card ${attempt.revealedCard.instanceId as string} returns to hand after successful influence`);
    }

    const afterInfluence = cleanupEmptyCompanies({ ...state, players: newPlayers, rng, cheatRollTotal });
    let afterSweep = influencedCompanyId
      ? sweepCompanyMembershipChangedEvents(afterInfluence, [influencedCompanyId])
      : afterInfluence;
    if (attempt.targetKind === 'character' && influencedCompanyId) {
      afterSweep = sweepCharacterLeavesCompanyEvents(afterSweep, [influencedCompanyId]);
    }
    if (influencedIsLeader && influencedCompanyId) {
      logDetail(`Opponent influence: influenced character is a Leader — sweeping leader-leaves-company events on ${influencedCompanyId as string}`);
      afterSweep = sweepLeaderLeavesCompanyEvents(afterSweep, [influencedCompanyId]);
    }
    // Lure of Power (tw-59): a successful opponent-influence attempt is a
    // "successful influence attempt" — fire the in-play triggers on the
    // influencing character (corruption check, then self-discard).
    afterSweep = fireSuccessfulInfluenceTriggers(afterSweep, attempt.influencerId, state.players[playerIndex].id);
    // The Iron Crown (tw-496): the influencer's check also forces a corruption
    // check on the bearer. An automatically successful attempt is no check.
    if (!attempt.autoSuccess) {
      afterSweep = fireBearerInfluenceCheckTriggers(afterSweep, attempt.influencerId, state.players[playerIndex].id);
    }

    // CoE 10.13: with an identical card revealed, the attacker may now play it
    // with the influencing character — no site tap, no second influence check.
    // Enqueued after the triggers above so a corruption check from Lure of
    // Power resolves first; the offer is optional and `pass` declines it.
    if (attempt.revealedCard) {
      afterSweep = enqueueInfluenceRevealPlayOffer(
        afterSweep,
        state.players[playerIndex].id,
        attempt.revealedCard.instanceId,
        attempt.influencerId,
      );
    }
    return {
      state: afterSweep,
      effects: rollEffects,
    };
  }

  // Failure — influencer was already tapped; revealed card goes to discard
  logDetail(`Opponent influence failed (${finalResult} <= ${attempt.targetMind})`);

  // If an identical card was revealed, discard it
  if (attempt.revealedCard) {
    const attacker = newPlayers[playerIndex];
    newPlayers[playerIndex] = {
      ...attacker,
      discardPile: [...attacker.discardPile, toCardInstance(attempt.revealedCard)],
    };
    logDetail(`Revealed card ${attempt.revealedCard.instanceId as string} discarded after failed influence`);
  }

  return {
    state: fireBearerInfluenceCheckTriggers({
      ...state,
      players: newPlayers,
      rng, cheatRollTotal,
    }, attempt.influencerId, state.players[playerIndex].id),
    effects: rollEffects,
  };
}

/**
 * Discard a card that was successfully influenced away from the opponent.
 *
 * For characters: moves the character, their items, allies to the discard pile.
 * Followers of the discarded character fall to GI if room, otherwise are discarded.
 * For allies: just moves the ally to the discard pile.
 */
/**
 * CoE 10.13: after a successful influence attempt declared with an identical
 * card revealed from hand, offer the attacker the immediate play of that card
 * with the influencing character.
 *
 * Nothing is enqueued when the influencer is no longer in play — the rule plays
 * the card *with* that character, so without them there is no play to offer and
 * the revealed card simply stays in hand. (Lure of Power tw-59 can discard the
 * influencer as part of the very same success, which is why this is checked
 * rather than assumed.)
 */
function enqueueInfluenceRevealPlayOffer(
  state: GameState,
  attackerId: PlayerId,
  revealedInstanceId: CardInstanceId,
  influencerId: CardInstanceId,
): GameState {
  const attacker = playerById(state, attackerId);
  if (!attacker?.characters[influencerId]) {
    logDetail(`Influence reveal play (rule 10.13): influencer ${influencerId as string} is no longer in play — no offer, revealed card stays in hand`);
    return state;
  }
  logDetail(`Influence reveal play (rule 10.13): offering ${attacker.name} the immediate play of the revealed card with ${cardName(state, attacker.characters[influencerId].definitionId)}`);
  return enqueueResolution(state, {
    source: revealedInstanceId,
    actor: attackerId,
    scope: { kind: 'phase', phase: Phase.Site },
    kind: { type: 'influence-reveal-play-offer', revealedInstanceId, influencerId },
  });
}

function discardInfluencedCard(
  players: [PlayerState, PlayerState],
  opponentIndex: number,
  pending: import('../types/pending.js').OpponentInfluenceAttempt,
  state: GameState,
): void {
  const opponent = players[opponentIndex];

  if (pending.targetKind === 'ally') {
    // Find and remove the ally from its controlling character
    for (const [charId, charInPlay] of characterEntries(opponent)) {
      const allyIdx = charInPlay.allies.findIndex(a => a.instanceId === pending.targetInstanceId);
      if (allyIdx !== -1) {
        const ally = charInPlay.allies[allyIdx];
        const newAllies = [...charInPlay.allies];
        newAllies.splice(allyIdx, 1);
        const updatedChar = { ...charInPlay, allies: newAllies };
        const newChars = { ...opponent.characters, [charId]: updatedChar };
        // Will not Come Down (dm-101): the target returns to its owner's
        // hand instead of the discard pile.
        if (pending.returnToHandInsteadOfDiscard) {
          players[opponentIndex] = { ...opponent, characters: newChars, hand: [...opponent.hand, toCardInstance(ally)] };
          logDetail(`Ally ${ally.instanceId} returned to owner's hand (Will not Come Down)`);
          return;
        }
        const newDiscard = [...opponent.discardPile, toCardInstance(ally)];
        players[opponentIndex] = { ...opponent, characters: newChars, discardPile: newDiscard };
        logDetail(`Discarded ally ${ally.instanceId}`);
        return;
      }
    }
    return;
  }

  if (pending.targetKind === 'item') {
    // Find and remove the item from its bearing character, discarding it to the
    // opponent's discard pile (CoE 8.3: the influenced card is discarded).
    for (const [charId, charInPlay] of characterEntries(opponent)) {
      const itemIdx = charInPlay.items.findIndex(i => i.instanceId === pending.targetInstanceId);
      if (itemIdx !== -1) {
        const item = charInPlay.items[itemIdx];
        const newItems = [...charInPlay.items];
        newItems.splice(itemIdx, 1);
        const updatedChar = { ...charInPlay, items: newItems };
        const newChars = { ...opponent.characters, [charId]: updatedChar };
        const newDiscard = [...opponent.discardPile, toCardInstance(item)];
        players[opponentIndex] = { ...opponent, characters: newChars, discardPile: newDiscard };
        logDetail(`Discarded item ${item.instanceId as string}`);
        return;
      }
    }
    return;
  }

  if (pending.targetKind === 'faction') {
    // Remove the faction from cardsInPlay and move it to the discard pile.
    // CoE rule 8.3 last paragraph: on a successful influence check, "the
    // card being influenced is immediately discarded along with any
    // non-follower cards that it controlled". Factions do not control
    // other cards so only the faction itself is discarded.
    const factionIdx = opponent.cardsInPlay.findIndex(c => c.instanceId === pending.targetInstanceId);
    if (factionIdx === -1) return;
    const faction = opponent.cardsInPlay[factionIdx];
    const newCardsInPlay = [...opponent.cardsInPlay];
    newCardsInPlay.splice(factionIdx, 1);
    // Will not Come Down (dm-101): the target returns to its owner's hand
    // instead of the discard pile.
    if (pending.returnToHandInsteadOfDiscard) {
      players[opponentIndex] = { ...opponent, cardsInPlay: newCardsInPlay, hand: [...opponent.hand, toCardInstance(faction)] };
      logDetail(`Faction ${faction.instanceId as string} returned to owner's hand (Will not Come Down)`);
      return;
    }
    const newDiscard = [...opponent.discardPile, toCardInstance(faction)];
    players[opponentIndex] = { ...opponent, cardsInPlay: newCardsInPlay, discardPile: newDiscard };
    logDetail(`Discarded faction ${faction.instanceId as string}`);
    return;
  }

  // Character target — discard character + items + allies + hazards, handle followers
  const targetChar = opponent.characters[pending.targetInstanceId];
  if (!targetChar) return;

  const newDiscard = [...opponent.discardPile];
  // Hazards belong to the opposing (hazard) player — route to their discard
  const hazardPlayerIndex = 1 - opponentIndex;
  const newHazardDiscard = [...players[hazardPlayerIndex].discardPile];

  // Discard items
  for (const item of targetChar.items) {
    newDiscard.push(toCardInstance(item));
    logDetail(`Discarded item ${item.instanceId} from influenced character`);
  }

  // Discard allies
  for (const ally of targetChar.allies) {
    newDiscard.push(toCardInstance(ally));
    logDetail(`Discarded ally ${ally.instanceId} from influenced character`);
  }

  // Discard the character itself — unless Will not Come Down (dm-101)
  // redirects just this target to its owner's hand instead.
  const newHand = pending.returnToHandInsteadOfDiscard
    ? [...opponent.hand, toCardInstance(targetChar)]
    : opponent.hand;
  if (pending.returnToHandInsteadOfDiscard) {
    logDetail(`Influenced character ${targetChar.instanceId} returned to owner's hand (Will not Come Down)`);
  } else {
    newDiscard.push(toCardInstance(targetChar));
    logDetail(`Discarded influenced character ${targetChar.instanceId}`);
  }

  // Discard hazards to their owner's discard pile
  for (const hazard of targetChar.hazards) {
    logDetail(`Discarding hazard ${hazard.instanceId as string} from influenced character`);
    const hazOwner = ownerOf(hazard.instanceId);
    let hazOwnerIdx = players.findIndex(p => p.id === hazOwner);
    if (hazOwnerIdx === -1) hazOwnerIdx = opponentIndex === 0 ? 1 : 0;
    if (hazOwnerIdx === opponentIndex) {
      newDiscard.push(toCardInstance(hazard));
    } else {
      newHazardDiscard.push(toCardInstance(hazard));
    }
  }

  // Handle followers — revert to general influence, deferred (CoE 2.II.2.2.3)
  const newCharacters = { ...opponent.characters };
  freeOrDiscardFollowers(state, newCharacters, targetChar, 'discardInfluencedCard');

  // Relocate trophies per CoE 3.IV.4 — worth MP → the holder's marshalling-
  // point pile, otherwise removed from play — or the creature CardInstance
  // would vanish with the deleted character.
  const { toKillPile, toOutOfPlay } = partitionLeavingTrophies(state, targetChar, 'influenced character');

  // Remove the target character
  delete newCharacters[pending.targetInstanceId];

  // Remove from companies
  const newCompanies = opponent.companies.map(company => {
    if (!company.characters.includes(pending.targetInstanceId)) return company;
    const newChars = company.characters.filter(id => id !== pending.targetInstanceId);
    return { ...company, characters: newChars };
  });

  players[opponentIndex] = {
    ...opponent,
    characters: newCharacters,
    companies: newCompanies,
    hand: newHand,
    discardPile: newDiscard,
    killPile: [...opponent.killPile, ...toKillPile],
    outOfPlayPile: [...opponent.outOfPlayPile, ...toOutOfPlay],
  };
  players[hazardPlayerIndex] = { ...players[hazardPlayerIndex], discardPile: newHazardDiscard };
}


/**
 * Advance the site phase to the next company or to End-of-Turn if all
 * companies have been handled.
 */
/**
 * Return all remaining on-guard cards from the resource player's companies
 * back to the hazard player's hand. Called at the end of all site phases.
 */


/**
 * Return all remaining on-guard cards from the resource player's companies
 * back to the hazard player's hand — or, while Ordered to Kill (dm-152) is in
 * play, discard them instead (`unrevealedOnGuardDiscarded`). Called at the
 * end of all site phases.
 */
function returnOnGuardCardsToHand(state: GameState): GameState {
  const activeIndex = getPlayerIndex(state, state.activePlayer!);
  const hazardIndex = 1 - activeIndex;

  const resourcePlayer = state.players[activeIndex];
  const hazardPlayer = state.players[hazardIndex];
  const discardInstead = unrevealedOnGuardDiscarded(state);

  const returnedCards: CardInstance[] = [];
  const newCompanies = resourcePlayer.companies.map(company => {
    if (company.onGuardCards.length > 0) {
      logDetail(`Cleanup: ${discardInstead ? 'discarding' : 'returning'} ${company.onGuardCards.length} on-guard card(s) from company ${company.id} to hazard player's ${discardInstead ? 'discard pile' : 'hand'}`);
      returnedCards.push(...company.onGuardCards.map(og => (toCardInstance(og))));
      return { ...company, onGuardCards: [] as readonly OnGuardCard[] };
    }
    return company;
  });

  if (returnedCards.length === 0) return state;

  const newPlayers = clonePlayers(state);
  newPlayers[activeIndex] = { ...resourcePlayer, companies: newCompanies };
  newPlayers[hazardIndex] = discardInstead
    ? { ...hazardPlayer, discardPile: [...hazardPlayer.discardPile, ...returnedCards] }
    : { ...hazardPlayer, hand: [...hazardPlayer.hand, ...returnedCards] };

  return { ...state, players: newPlayers };
}



// handleWoundCorruptionCheck removed: wound corruption checks are
// now handled by `applyCorruptionCheckResolution` in
// `engine/pending-reducers.ts`.

/**
 * Scans the active player's characters for attached hazards with
 * `on-event: end-of-turn` + `apply.type: force-check, perOthersItem: true`.
 * For each match, enqueues one corruption-check pending resolution per
 * item in the bearer's company that the bearer does NOT bear. The modifier
 * for each check is the negative corruption-point value of that item.
 * Used by *Covetous Thoughts* (le-107).
 */

/**
 * Scan all cardsInPlay for permanent hazard events with an
 * `on-event: end-of-turn, actor: "both"` + move-to-deck apply shape.
 * For each found effect, enqueue one fetch-to-deck pending effect per player
 * (both players can optionally fetch from their own discard pile).
 *
 * Used by *Thrice Outnumbered* (le-142): "Each player may take one Man
 * hazard creature from his discard pile and shuffle it into his play deck
 * at the end of each turn."
 */
function fireEndOfTurnFetchEffects(state: GameState): GameState {
  let newState = state;
  const inPlayNames = buildInPlayNames(state);

  // Scan both players' cardsInPlay for matching permanent events.
  for (const player of newState.players) {
    for (const card of player.cardsInPlay) {
      const def = defById(newState, card.definitionId);
      for (const effect of getOnEventEffects(def, 'end-of-turn')) {
        if (effect.actor !== 'both') continue;
        if (effect.apply.type !== 'move') continue;

        // Evaluate the optional `when` condition (e.g. "if Doors of Night is in play")
        if (effect.when && !matchesContext(effect.when, { inPlay: inPlayNames })) {
          logDetail(`end-of-turn: "${def?.name}" — when condition not met, skipping`);
          continue;
        }

        const payload = moveToFetchToDeckPayload(effect.apply as unknown as MoveEffect);
        if (!payload) continue;

        const dest = payload.to === 'hand' ? 'hand' : 'deck';
        logDetail(`end-of-turn: "${def?.name}" — firing fetch-to-${dest} for both players`);

        // Enqueue one pending fetch effect per player (resource player first)
        for (const targetPlayer of newState.players) {
          // cancel-deck-search (as-13): a minion player's own discard-pile
          // retrieval is automatically canceled — skip that player's fetch.
          const gatedPayload = gateDeckSearchFetch(newState, targetPlayer.id, payload);
          if (!gatedPayload) continue;
          const pendingEffect: PendingEffect = {
            type: 'card-effect',
            cardInstanceId: card.instanceId,
            effect: gatedPayload,
            actor: targetPlayer.id,
            skipDiscard: true,
          };
          newState = {
            ...newState,
            pendingEffects: [...newState.pendingEffects, pendingEffect],
          };
          logDetail(`end-of-turn: queued fetch-to-${dest} for player ${targetPlayer.id as string} from "${def?.name}"`);
        }
      }
    }
  }

  return newState;
}

function fireEndOfTurnCorruptionChecks(state: GameState): GameState {
  const resourcePlayer = playerById(state, state.activePlayer)!;

  let newState = state;
  for (const company of resourcePlayer.companies) {
    for (const charId of company.characters) {
      const bearer = resourcePlayer.characters[charId];
      if (!bearer) continue;
      for (const hazard of bearer.hazards) {
        const hDef = defById(newState, hazard.definitionId);
        for (const effect of getOnEventEffects(hDef, 'end-of-turn')) {
          if (effect.apply.type !== 'force-check' || !effect.apply.perOthersItem) continue;
          if (effect.apply.check !== 'corruption') continue;

          const otherItems = company.characters
            .filter(oid => oid !== charId)
            .flatMap(oid => resourcePlayer.characters[oid]?.items ?? [])
            .filter(item => isItemCard(defById(newState, item.definitionId)));

          if (otherItems.length === 0) {
            logDetail(`end-of-turn: "${hDef?.name}" on ${charId as string} — no other-company items, skipping`);
            continue;
          }

          logDetail(`end-of-turn: "${hDef?.name}" on ${charId as string} — ${otherItems.length} other-company item(s)`);
          const possessions = characterPossessions(bearer);
          for (const item of otherItems) {
            const itemDef = defById(newState, item.definitionId);
            const cp = isItemCard(itemDef) ? itemDef.corruptionPoints : 0;
            const modifier = cp > 0 ? -cp : 0;
            logDetail(`end-of-turn: enqueuing check for ${charId as string} — item "${itemDef?.name ?? item.definitionId as string}" cp=${cp} → modifier ${modifier}`);
            newState = enqueueCorruptionCheck(newState, {
              source: hazard.instanceId,
              actor: state.activePlayer!,
              scope: { kind: 'phase', phase: Phase.EndOfTurn },
              characterId: charId,
              modifier,
              reason: `${hDef?.name} (${itemDef?.name ?? item.definitionId as string})`,
              possessions,
              allowSupport: true,
            });
          }
        }
      }
    }
  }
  return newState;
}

/**
 * Scan the active (resource) player's characters for attached hazards with an
 * `on-event: end-of-turn` + `enqueue-site-wound-rolls` apply, and enqueue one
 * wound-or-eliminate roll per character standing at the bearer's site.
 *
 * The scan deliberately walks the *active* player's characters only: the card
 * is attached to an opponent's character, so "the end of your opponent's turn"
 * is exactly the end of the turn in which the bearer's controller is active.
 *
 * "At the same site" is matched by site *name*, so the hero and minion versions
 * of a location count as one place (the `hasCvCCAttackTargets` convention), and
 * both players' companies are scanned — a company of the hazard player's own
 * standing at the site catches the plague too. The bearer himself is included:
 * he is at the same site as himself.
 *
 * Each roll is a generic `dice-check` rolled by the afflicted character's own
 * controller: 2d6 + `modifier` strictly greater than his effective body fires
 * the `wound-or-eliminate` verb (wound, or eliminate if already wounded).
 *
 * Used by *Plague* (le-129).
 */
function fireEndOfTurnSiteWoundRolls(state: GameState): GameState {
  const resourcePlayer = playerById(state, state.activePlayer)!;
  const owners = state.players;

  let newState = state;
  for (const company of resourcePlayer.companies) {
    const siteName = companySiteName(newState, company);
    if (!siteName) continue;
    for (const charId of company.characters) {
      const bearer = resourcePlayer.characters[charId];
      if (!bearer) continue;
      for (const hazard of bearer.hazards) {
        const hDef = defById(newState, hazard.definitionId);
        for (const effect of getOnEventEffects(hDef, 'end-of-turn')) {
          if (effect.apply.type !== 'enqueue-site-wound-rolls') continue;
          const apply = effect.apply;
          const sourceName = hDef?.name ?? (hazard.definitionId as string);
          logDetail(`end-of-turn: "${sourceName}" on ${charId as string} — afflicting every matching character at ${siteName} (roll ${formatSignedNumber(apply.modifier)} vs body)`);

          for (const owner of owners) {
            for (const co of owner.companies) {
              if (companySiteName(newState, co) !== siteName) continue;
              for (const victimId of co.characters) {
                const victim = owner.characters[victimId];
                if (!victim) continue;
                const vDef = defById(newState, victim.definitionId);
                if (!vDef || !isCharacterCard(vDef)) continue;
                if (apply.filter && !matchesDefinition(vDef, apply.filter)) {
                  logDetail(`end-of-turn: "${sourceName}" — ${vDef.name} does not match the affliction filter, skipping`);
                  continue;
                }
                const body = victim.effectiveStats?.body ?? vDef.body ?? 0;
                logDetail(`end-of-turn: "${sourceName}" — enqueuing roll for ${vDef.name} (body ${body}, rolled by ${owner.id as string})`);
                newState = enqueueResolution(newState, {
                  source: hazard.instanceId,
                  actor: owner.id,
                  scope: { kind: 'phase', phase: Phase.EndOfTurn },
                  kind: {
                    type: 'dice-check',
                    label: `${sourceName}: ${vDef.name} (roll ${formatSignedNumber(apply.modifier)} > body ${body} → wound/eliminate)`,
                    roller: owner.id,
                    modifiers: [{ kind: 'constant', value: apply.modifier }],
                    threshold: body,
                    comparison: 'gt',
                    onPass: { type: 'wound-or-eliminate' },
                    continuation: { kind: 'dequeue-only' },
                    requireTargetPresent: true,
                    targetCharacterId: victimId,
                  },
                });
              }
            }
          }
        }
      }
    }
  }
  return newState;
}

/**
 * Fire automatic gold-ring tests at the beginning of the end-of-turn phase
 * for Ringwraith and Balrog players (CoE rule 9.23).
 *
 * Any gold ring borne by a character in a Ringwraith's or Balrog's company —
 * i.e. a company that actually contains the Ringwraith/Balrog avatar, not
 * just any company belonging to a Ringwraith/Balrog-aligned player (rule
 * 6.2.R1/B1) — is automatically tested with a -2 roll modifier. A site may
 * instead declare a location-based override (e.g. Barad-Dûr's -3, rule
 * 6.2.R2) via `site-phase-ring-auto-test`, which applies to any company at
 * that site regardless of whether it contains the avatar.
 */
function fireEndOfTurnGoldRingTests(state: GameState): GameState {
  const resourcePlayer = playerById(state, state.activePlayer)!;
  if (resourcePlayer.alignment !== Alignment.Ringwraith && resourcePlayer.alignment !== Alignment.Balrog) {
    return state;
  }

  let newState = state;
  for (const company of resourcePlayer.companies) {
    // Determine the base modifier for this company. The default is -2; a
    // site may override it by declaring a `site-phase-ring-auto-test`
    // site-rule with a `rollModifier` (e.g. Barad-Dûr at -3). Reading the
    // value from card data keeps the site-specific number out of the engine.
    let baseModifier = -2;
    let siteOverridesCompanyScope = false;
    if (company.currentSite) {
      const siteDefId = resolveInstanceId(newState, company.currentSite.instanceId);
      const siteDef = siteDefId ? defById(newState, siteDefId) : undefined;
      const rule = siteDef && isSiteCard(siteDef)
        ? siteDef.effects?.find(
            (e): e is SitePhaseRingAutoTestSiteRule =>
              e.type === 'site-rule' && e.rule === 'site-phase-ring-auto-test',
          )
        : undefined;
      // A site may exempt whole alignments from its auto-test — MEBA: "Rings
      // are not automatically tested for a Balrog player at Barad-dûr"
      // (`skipForAlignments: ["balrog"]` on le-352). Skip the whole company's
      // auto-test there; the -2 company modifier from rule 9.23 still applies
      // to ring tests triggered by other means.
      if (rule?.skipForAlignments?.includes(resourcePlayer.alignment)) {
        logDetail(`end-of-turn: skipping gold-ring auto-test for ${resourcePlayer.alignment} company at ${siteDef && isSiteCard(siteDef) ? siteDef.name : siteDefId as string} (site-rule skipForAlignments)`);
        continue;
      }
      if (rule) {
        baseModifier = rule.rollModifier;
        // Rule 6.2.R2: "A Ringwraith player's gold ring items at Barad-Dûr"
        // is a location-based test — it applies to any company at the site,
        // unlike the default rule 6.2.R1 which is scoped to "a Ringwraith's
        // company" (a company containing the avatar).
        siteOverridesCompanyScope = true;
      }
    }

    if (!siteOverridesCompanyScope) {
      // Rule 9.23 scopes the default auto-test to "a Ringwraith's company" /
      // "a Balrog's company" — the specific company containing that avatar
      // character, not every company the Ringwraith/Balrog-aligned player
      // controls.
      const hasRequiredAvatar = resourcePlayer.alignment === Alignment.Ringwraith
        ? companyHasRingwraith(newState, resourcePlayer, company)
        : companyHasBalrog(newState, resourcePlayer, company);
      if (!hasRequiredAvatar) continue;
    }

    for (const charId of company.characters) {
      const bearer = resourcePlayer.characters[charId];
      if (!bearer) continue;
      for (const item of bearer.items) {
        const itemDef = defById(newState, item.definitionId) as { subtype?: string; name?: string } | undefined;
        if (!itemDef || itemDef.subtype !== 'gold-ring') continue;

        logDetail(`end-of-turn: auto-testing gold ring "${itemDef.name ?? item.definitionId as string}" on ${charId as string} (${resourcePlayer.alignment} player, modifier ${baseModifier})`);
        newState = enqueueResolution(newState, {
          source: item.instanceId,
          actor: state.activePlayer!,
          scope: { kind: 'phase', phase: Phase.EndOfTurn },
          kind: {
            type: 'gold-ring-test',
            goldRingInstanceId: item.instanceId,
            characterInstanceId: charId,
            rollModifier: baseModifier,
          },
        });
      }
    }
  }

  return newState;
}


/**
 * Returns true if the given company could initiate a CvCC attack this turn.
 * Checks that the opponent has at least one company at the same site, and
 * that the alignment restrictions are satisfied.
 */
function hasCvCCAttackTargets(
  state: GameState,
  siteState: SitePhaseState,
  attackingPlayer: PlayerState,
  _attackingCompanyId: CompanyId,
): boolean {
  const attackingCompany = attackingPlayer.companies[siteState.activeCompanyIndex];
  if (!attackingCompany?.currentSite) return false;

  const atkSiteDef = defById(state, attackingCompany.currentSite.definitionId);
  const atkSiteName = atkSiteDef && isSiteCard(atkSiteDef) ? atkSiteDef.name : null;

  const hazardIdx = state.players.findIndex(p => p.id !== attackingPlayer.id);
  if (hazardIdx < 0) return false;
  const opponent = state.players[hazardIdx];

  for (const opponentCompany of opponent.companies) {
    if (!opponentCompany.currentSite) continue;
    const oppSiteDef = defById(state, opponentCompany.currentSite.definitionId);
    const oppSiteName = oppSiteDef && isSiteCard(oppSiteDef) ? oppSiteDef.name : null;
    // Same site: match by name when both resolve (handles hero/minion versions of the same
    // location), fall back to definitionId equality when site definitions are unavailable.
    const sameSite = atkSiteName && oppSiteName
      ? atkSiteName === oppSiteName
      : attackingCompany.currentSite.definitionId === opponentCompany.currentSite.definitionId;
    if (!sameSite) continue;
    const attackerCovert = isCovertCompany(attackingCompany, attackingPlayer, state);
    const defenderCovert = isCovertCompany(opponentCompany, opponent, state);
    if (!canAttackAlignment(attackingPlayer.alignment, opponent.alignment, attackerCovert, defenderCovert)
      && !cvccAttackPermitted(state, attackingPlayer, attackingCompany, opponent, opponentCompany)) continue;
    // A deny-company-attack site-rule (Rivendell as-160) bars attacks here.
    if (siteDeniesCompanyAttack(state, attackingPlayer, attackingCompany, opponent, opponentCompany)) continue;
    return true;
  }
  return false;
}

/**
 * Handle the 'declare-company-attack' step (CoE rules 8.38–8.41).
 *
 * The resource player either declares a CvCC attack against an opponent's
 * company at the same site, or passes to end the current company's site phase.
 *
 * On declaration:
 * - Validates eligibility (entered site, no prior interaction, alignment).
 * - Creates CombatState with isCvCC: true.
 * - Sets opponentInteractionThisTurn = 'attack'.
 */
function handleDeclareCompanyAttack(
  state: GameState,
  action: GameAction,
  siteState: SitePhaseState,
): ReducerResult {

  const player = playerById(state, action.player)!;
  const company = player.companies[siteState.activeCompanyIndex];

  // The company may have dissolved on its way to this step (every character
  // died to one of the site's automatic attacks). Its CvCC declaration is
  // moot — finish its site-phase slot and move on, the same way every other
  // per-company site step handles a dangling active-company index.
  if (!company) {
    logDetail('Site declare-company-attack: active company dissolved — finishing its site-phase slot');
    return finishDissolvedCompanySlot(state, siteState);
  }

  // Pass — end this company's site phase
  if (action.type === 'pass') {
    logDetail(`Site: company ${company.id} passed CvCC declaration → advancing to next company`);
    return advanceSiteToNextCompany(state, siteState, company.id);
  }

  if (action.type !== 'declare-company-attack') {
    return { state, error: `Unexpected action '${action.type}' in declare-company-attack step` };
  }

  // Validate
  if (!siteState.siteEntered) {
    return { state, error: 'Company has not entered the site — cannot declare CvCC attack' };
  }
  if (siteState.opponentInteractionThisTurn !== null) {
    return { state, error: 'A company interaction has already occurred this turn — cannot declare CvCC attack' };
  }

  const hazardPlayerState = state.players.find(p => p.id !== player.id);
  if (!hazardPlayerState) return { state, error: 'No opponent found' };

  const targetCompany = hazardPlayerState.companies.find(c => c.id === action.targetCompanyId);
  if (!targetCompany) return { state, error: 'Target company not found' };

  if (!company.currentSite || !targetCompany.currentSite) {
    return { state, error: 'Target company is not at the same site' };
  }
  // Same site: match by name to handle hero/minion versions of the same location
  // (e.g. tw-391 and as-144 are both "Eagles' Eyrie"), fall back to definitionId equality.
  const atkSiteDef = defById(state, company.currentSite.definitionId);
  const atkSiteName = atkSiteDef && isSiteCard(atkSiteDef) ? atkSiteDef.name : null;
  const tgtSiteDef = defById(state, targetCompany.currentSite.definitionId);
  const tgtSiteName = tgtSiteDef && isSiteCard(tgtSiteDef) ? tgtSiteDef.name : null;
  const sameSite = atkSiteName && tgtSiteName
    ? atkSiteName === tgtSiteName
    : company.currentSite.definitionId === targetCompany.currentSite.definitionId;
  if (!sameSite) {
    return { state, error: 'Target company is not at the same site' };
  }

  const attackerCovert = isCovertCompany(company, player, state);
  const defenderCovert = isCovertCompany(targetCompany, hazardPlayerState, state);
  if (!canAttackAlignment(player.alignment, hazardPlayerState.alignment, attackerCovert, defenderCovert)
    && !cvccAttackPermitted(state, player, company, hazardPlayerState, targetCompany)) {
    return { state, error: 'Alignment restrictions prevent this CvCC attack' };
  }

  // A deny-company-attack site-rule (Rivendell as-160) bars attacks here.
  if (siteDeniesCompanyAttack(state, player, company, hazardPlayerState, targetCompany)) {
    return { state, error: 'A site rule forbids company-vs-company attacks at this site' };
  }

  // Count attackers: characters in attacking company
  const attackerCount = company.characters.length;
  if (attackerCount === 0) {
    return { state, error: 'Attacking company has no characters' };
  }

  logDetail(`Site: CvCC attack declared — ${company.id} (${player.alignment}) attacks ${targetCompany.id} (${hazardPlayerState.alignment}), ${attackerCount} strike(s)`);

  const combat: CombatState = makeCombatState(state, {
    isCvCC: true,
    attackSource: { type: 'company-attack', attackingCompanyId: action.attackingCompanyId },
    companyId: action.targetCompanyId,
    defendingPlayerId: hazardPlayerState.id,
    attackingPlayerId: player.id,
    strikesTotal: attackerCount,
    strikeProwess: 0,
    creatureBody: null,
    assignmentPhase: 'defender',
    detainment: false,
  });

  const updatedSiteState: SitePhaseState = {
    ...siteState,
    opponentInteractionThisTurn: 'attack',
  };

  let newState: GameState = { ...state, combat, phaseState: updatedSiteState };

  // Fire cvc-combat-pre-strike on-event effects from items on attacking characters.
  // The Bow of the Galadhrim (as-68) uses this to roll for each non-unique minion
  // ally in the defending company before strikes are assigned.
  newState = fireCvccPreStrikeEffects(newState, player, company, hazardPlayerState, targetCompany);

  return { state: newState };
}

/**
 * Scan attacking company characters' items for `on-event: cvc-combat-pre-strike`
 * effects. For each qualifying item (condition met), collect non-unique minion
 * allies from the defending company and enqueue one `dice-check` (cvcc ally-discard)
 * pending resolution per ally per qualifying item.
 */
function fireCvccPreStrikeEffects(
  state: GameState,
  attackingPlayer: PlayerState,
  attackingCompany: { characters: readonly CardInstanceId[] },
  defendingPlayer: PlayerState,
  defendingCompany: { characters: readonly CardInstanceId[] },
): GameState {
  const defPlayerIndex = state.players.findIndex(p => p.id === defendingPlayer.id);

  // Collect non-unique minion allies in the defending company
  const defMinionAllies: Array<{ allyInstanceId: CardInstanceId; allyMind: number }> = [];
  for (const charInstId of defendingCompany.characters) {
    const char = defendingPlayer.characters[charInstId];
    if (!char) continue;
    for (const ally of char.allies) {
      const allyDef = defById(state, ally.definitionId);
      if (!allyDef) continue;
      const isMinion = (allyDef as { cardType?: string }).cardType === 'minion-resource-ally';
      const isUnique = (allyDef as { unique?: boolean }).unique === true;
      if (isMinion && !isUnique) {
        const mind = (allyDef as { mind?: number }).mind ?? 0;
        defMinionAllies.push({ allyInstanceId: ally.instanceId, allyMind: mind });
      }
    }
  }

  if (defMinionAllies.length === 0) return state;

  let newState = state;

  // Scan attacking characters' items for cvc-combat-pre-strike on-event effects
  for (const charInstId of attackingCompany.characters) {
    const char = attackingPlayer.characters[charInstId];
    if (!char) continue;
    const charDef = defById(newState, char.definitionId);

    // Build a bearer context for condition evaluation
    const bearerRace = charDef && isCharacterCard(charDef) ? charDef.race : '';
    const bearerSkills = charDef && isCharacterCard(charDef) ? (charDef.skills ?? []) : [];
    const bearerCtx = { bearer: { race: bearerRace, skills: bearerSkills } };

    for (const item of char.items) {
      const itemDef = defById(newState, item.definitionId);
      if (!itemDef) continue;

      for (const effect of getCardEffects(itemDef)) {
        if (effect.type !== 'on-event') continue;
        if (effect.event !== 'cvc-combat-pre-strike') continue;
        if (effect.apply.type !== 'roll-discard-opponent-non-unique-ally') continue;

        // Check condition
        if (effect.when && !matchesCondition(effect.when, bearerCtx)) {
          logDetail(`CvCC pre-strike: ${itemDef.name} condition not met for bearer — skipping`);
          continue;
        }

        const threshold = effect.apply.threshold ?? 5;
        const itemName = itemDef.name ?? (item.definitionId as string);
        logDetail(`CvCC pre-strike: ${itemName} fires — enqueuing ${defMinionAllies.length} ally-discard roll(s)`);

        for (const { allyInstanceId, allyMind } of defMinionAllies) {
          newState = enqueueResolution(newState, {
            source: item.instanceId,
            actor: attackingPlayer.id,
            scope: { kind: 'phase', phase: Phase.Site },
            kind: {
              type: 'dice-check',
              label: `${itemName}: discard ally (roll > mind ${allyMind} + ${threshold})`,
              // The ally's owner (defending player) rolls, though the attacker
              // is the resolution actor.
              roller: newState.players[defPlayerIndex].id,
              modifiers: [],
              threshold: allyMind + threshold,
              comparison: 'gt',
              // Skip the roll (and chain) if the ally is already gone.
              requireTargetPresent: true,
              // total > mind+threshold → ally discarded to its owner's discard.
              onPass: { type: 'move', select: 'target', from: 'attached-to-character', to: 'discard', toOwner: 'source-owner' },
              continuation: { kind: 'dequeue-only' },
              targetInstanceId: allyInstanceId,
            },
          });
        }
      }
    }
  }

  return newState;
}

/**
 * Finish the site-phase slot of a company that dissolved mid-phase (all
 * of its characters left play, so the company no longer exists at
 * `activeCompanyIndex`): return to select-company for any remaining
 * unhandled companies, or end the site phase when none remain. Shared by
 * every per-company site step that can encounter a dangling index.
 */
function finishDissolvedCompanySlot(state: GameState, siteState: SitePhaseState): ReducerResult {
  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const handledSet = new Set(siteState.handledCompanyIds);
  const unhandled = state.players[activePlayerIndex].companies.filter(c => !handledSet.has(c.id));
  if (unhandled.length === 0) {
    return endSitePhase(state);
  }
  return {
    state: {
      ...state,
      phaseState: {
        ...siteState,
        ...COMPANY_SCOPED_SITE_FLAGS_RESET,
        step: 'select-company' as const,
        automaticAttacksResolved: 0,
        autoAttacksSkipped: undefined,
        soloAutoAttackCharacterId: undefined,
        burglaryItemUnlock: undefined,
        tappedSiteItemUnlock: undefined,
        skippedSiteEntry: undefined,
        siteEntered: false,
        resourcePlayed: false,
        minorItemAvailable: false,
        hoardBountyAvailable: false,
        thoroughSearchAvailable: false,
        declaredAgentAttack: null,
        awaitingOnGuardReveal: false,
        pendingResourceAction: null,
        opponentInteractionThisTurn: null,
        pendingOpponentInfluence: null,
      },
    },
  };
}

/**
 * Close the site phase: return unused on-guard cards, fire end-of-turn
 * fetch/corruption/ring-test effects, clean up empty companies, and advance
 * to the End-of-Turn discard step. Shared by the normal all-companies-handled
 * path and the pass fallback for when every company dissolved mid-phase.
 */
function endSitePhase(state: GameState): ReducerResult {
  // Return remaining on-guard cards to hazard player's hand
  const cleanedState = returnOnGuardCardsToHand(state);
  const withFetch = fireEndOfTurnFetchEffects(cleanedState);
  const withChecks = fireEndOfTurnCorruptionChecks(withFetch);
  const withPlague = fireEndOfTurnSiteWoundRolls(withChecks);
  const withRingTests = fireEndOfTurnCharacterReturns(fireEndOfTurnGoldRingTests(withPlague));
  // `specialMovement` (Gwaihir/Paths of the Dead) is granted in the
  // organization phase and must stay set through the whole Site phase — Army
  // of the Dead (tw-193) checks it there. Clear it now, at the true end of
  // the turn's special-movement window, rather than at M/H→Site.
  const activeIndex = getPlayerIndex(withRingTests, withRingTests.activePlayer!);
  const withSpecialMovementCleared = updatePlayer(withRingTests, activeIndex, p => ({
    ...p,
    companies: p.companies.map(c => ({
      ...c,
      specialMovement: undefined,
      crossingRegions: undefined,
      crossingSitePath: undefined,
      crossingHazardLimitDelta: undefined,
      crossingHazardLimitFloor: undefined,
    })),
  }));
  return {
    state: cleanupEmptyCompanies({
      ...withSpecialMovementCleared,
      phaseState: { phase: Phase.EndOfTurn, step: 'discard' as const, discardDone: [false, false] as const, resetHandDone: [false, false] as const },
    }),
  };
}

function advanceSiteToNextCompany(
  state: GameState,
  siteState: SitePhaseState,
  handledCompanyId: CompanyId,
): ReducerResult {
  const updatedHandled = [...siteState.handledCompanyIds, handledCompanyId];

  // Sweep any active constraints / pending resolutions scoped to the
  // company that just finished its site sub-phase.
  const sweptState = sweepExpired(state, { kind: 'company-site-end', companyId: handledCompanyId });

  const playerIndex = getPlayerIndex(sweptState, sweptState.activePlayer!);
  // Count by membership: a handled company that later dissolved leaves a
  // stale id in the handled list (see finalizeCompanyMH).
  const handledSet = new Set(updatedHandled);
  const remainingCount = sweptState.players[playerIndex].companies.filter(c => !handledSet.has(c.id)).length;

  if (remainingCount <= 0) {
    logDetail(`Site: all companies handled → advancing to End-of-Turn phase`);
    return endSitePhase(sweptState);
  }

  logDetail(`Site: company ${handledCompanyId} done → returning to select-company (${remainingCount} remaining)`);
  return {
    state: {
      ...sweptState,
      phaseState: {
        ...siteState,
        ...COMPANY_SCOPED_SITE_FLAGS_RESET,
        step: 'select-company' as const,
        handledCompanyIds: updatedHandled,
        automaticAttacksResolved: 0,
        autoAttacksSkipped: undefined,
        soloAutoAttackCharacterId: undefined,
        burglaryItemUnlock: undefined,
        tappedSiteItemUnlock: undefined,
        skippedSiteEntry: undefined,
        siteEntered: false,
        resourcePlayed: false,
        minorItemAvailable: false,
        hoardBountyAvailable: false,
        thoroughSearchAvailable: false,
        declaredAgentAttack: null,
        awaitingOnGuardReveal: false,
        pendingResourceAction: null,
        opponentInteractionThisTurn: null,
        pendingOpponentInfluence: null,
        siteEntryReturnStep: undefined,
        siteEntryGatesFaced: undefined,
      },
    },
  };
}

/**
 * End-of-turn phase handler (CoE 2.VI).
 *
 * Dispatches to sub-step handlers:
 * 1. discard — voluntary discard by either player
 * 2. reset-hand — draw/discard to base hand size
 * 3. signal-end — resource player ends the turn
 */

