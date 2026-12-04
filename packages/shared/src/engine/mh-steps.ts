/**
 * @module mh-steps
 *
 * The per-company step sequence of the movement/hazard phase: company selection
 * (handleSelectCompany), site reveal (handleRevealNewSite), Under-deeps roll
 * (handleUnderDeepsRoll, getUnderDeepsRequiredRoll), hazard-limit setup
 * (enterSetHazardLimitAndAutoAdvance, buildCompanyHazardContext,
 * snapshotHazardLimit, collectMatchingAhuntAttacks), order-effects
 * (handleOrderEffects), and the hazard draw step (transitionToDrawCards,
 * handleDrawCards, advanceDrawCards). Extracted from reducer-movement-hazard.ts
 * as the provably-closed transitive closure of these step handlers (call-graph
 * fixpoint) — it calls no other reducer-movement-hazard function.
 * reducer-movement-hazard imports the step handlers its dispatcher references
 * one-way from here; this module imports only shared leaves, so no cycle
 * forms.
 */

import type { GameState, MovementHazardPhaseState, Company, GameAction, CombatState, PlayerState } from '../index.js';
import type { AhuntAttackEffect, UnderDeepsRollModifierEffect } from '../types/effects.js';
import type { CardInstanceId } from '../types/common.js';
import type { ActiveConstraint } from '../types/pending.js';
import { BASE_MAX_REGION_DISTANCE } from '../rules/definitions/movement.js';
import { getPlayerIndex, companyContainsBalrogAvatar, isMinionOrBalrog } from '../state-utils.js';
import { isCharacterCard, isSiteCard, isFactionCard } from '../types/cards.js';
import { RegionType, Race, Skill, Alignment, MovementType, CardStatus } from '../types/common.js';
import { Phase } from '../types/state-phases.js';
import { collectCharacterEffects, collectPlayerInPlayEffects, resolveDrawModifier } from './effects/index.js';
import { resolveAttackProwess, resolveAttackStrikes, companyAtOrMovingToUnderDeeps } from './effects/resolver.js';
import type { ResolverContext, CollectedEffect } from './effects/index.js';
import { matchesCondition, matchesContext } from '../effects/condition-matcher.js';
import { logDetail } from './legal-actions/log.js';
import { resolveInstanceId } from '../types/state.js';
import type { ReducerResult } from './reducer-utils.js';
import { makeCombatState, resolveAttackerChoosesDefenders, cardName, companyEffectiveSize, companyMovesUnderDeeps, clonePlayers, completeDeckExhaust, defById, getCardEffects, handleExchangeSideboard, hazardPlayer, isCardNameEffectCanceled, isCovertCompany, playerById, regionTypeCounts, startDeckExhaust, toCardInstance, updateCharacter, updatePlayer, roll2d6, diceRollEffect, attachedFactionDef, factionPlayableRegionsAndAdjacent, findCardEffect } from './reducer-utils.js';
import { normalAttackOverride } from './normal-attack-override.js';
import { enqueueResolution, removeConstraint } from './pending.js';
import { resolveAdjacency, cavernsUnchokedAdjacencyRoll, breachTheHoldSurfaceRoll, balrogOutHeSprangRegionAllowance, dynamicUnderDeepsAdjacencyRoll, collectPassiveMovementBonus } from './legal-actions/organization-companies.js';
import { buildInPlayNames, applyRegionMovementReduction } from './recompute-derived.js';
import { companyMovementRestrictions } from './effects/company-restrictions.js';
import { isDetainmentAttack } from './detainment.js';
import { manifestIdOf } from './manifestations.js';
import { handleGrantActionApply } from './grant-action-apply.js';
import { handlePlayPermanentEvent } from './reducer-events.js';
import { initiateHeldCreatureCombat } from './chain-reducer.js';
import { nextHeldCreatureAttack, liftHeldCreature, restoreHeldCreature } from './held-creature.js';
import { findCreatureKeyingMatches } from './legal-actions/movement-hazard.js';

/**
 * Snapshot the hazard limit and immediately process order-effects,
 * bypassing both the set-hazard-limit and order-effects interactive steps.
 *
 * Called from every transition point that previously set step: 'set-hazard-limit'.
 * The supplied `mhState` must already have all path/site fields populated
 * (destinationSiteType, destinationSiteName, movementType, resolvedSitePath, etc.);
 * this function computes hazardLimitAtReveal, sets step to 'order-effects',
 * and delegates to handleOrderEffects which either initiates ahunt combat or
 * advances straight to draw-cards.
 */
export function enterSetHazardLimitAndAutoAdvance(
  state: GameState,
  mhState: MovementHazardPhaseState,
): ReducerResult {
  const activeIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activeIndex].companies[mhState.activeCompanyIndex];
  // Capture the region path actually traveled before the hazard-keying
  // override below (if any) replaces `resolvedSitePath` with a virtual path.
  // This is the single funnel every company passes through exactly once en
  // route to order-effects, so this is the only place this needs capturing.
  const traveledSitePath = mhState.resolvedSitePath;
  // `hazard-site-type-override` site-rule (Geann a-Lisch le-374): a Haven that
  // "counts as a Ruins & Lairs for the purposes of playing and interpreting
  // hazards". Reinterpret the effective site's type (and, if declared, its site
  // path) for the keying pass only, before the snapshot/order-effects funnel.
  mhState = applyHazardSiteTypeOverride(state, company, mhState);
  const snapshot = snapshotHazardLimit(state, company, mhState.resolvedSitePathNames, mhState.resolvedSitePath, mhState.movementType);
  // Left Behind (td-41): a company created (or flagged) by Left Behind faces its
  // separate movement/hazard phase with a hazard limit of exactly one.
  const forcedLeftBehind = company.leftBehind === true;
  // Turning Hope to Despair (as-41): same one-time hazard-limit-1 forcing,
  // but the flag is consumed (cleared) here since — unlike leftBehind — this
  // company has no explicit "may rejoin" step to clear it later.
  const forcedSolo = company.forcedSoloHazardLimit === true;
  const limit = forcedLeftBehind || forcedSolo ? 1 : snapshot.limit;
  const preRevealConstraintIds = forcedLeftBehind || forcedSolo ? [] : snapshot.preRevealConstraintIds;
  if (forcedLeftBehind) {
    logDetail(`Movement/Hazard: Left Behind company ${company.id as string} — hazard limit forced to 1`);
  }
  let stateForOrderEffects = state;
  if (forcedSolo) {
    logDetail(`Movement/Hazard: Turning Hope to Despair company ${company.id as string} — hazard limit forced to 1 (one-time)`);
    stateForOrderEffects = updatePlayer(state, activeIndex, p => ({
      ...p,
      companies: p.companies.map((c, idx) => (idx === mhState.activeCompanyIndex ? { ...c, forcedSoloHazardLimit: false } : c)),
    }));
  }
  logDetail(`Movement/Hazard: hazard limit snapshot ${limit} → auto-advancing through set-hazard-limit and order-effects`);
  const orderEffectsMhState: MovementHazardPhaseState = {
    ...mhState,
    step: 'order-effects' as const,
    hazardLimitAtReveal: limit,
    preRevealHazardLimitConstraintIds: preRevealConstraintIds,
    traveledSitePath,
  };
  return handleOrderEffects(stateForOrderEffects, orderEffectsMhState);
}

/**
 * Apply a `hazard-site-type-override` site-rule carried by a company's effective
 * site (destination if moving, else current) to the movement/hazard state used
 * for the creature-keying pass. The rule reinterprets the site's type — and, if
 * it declares one, its site path — purely for "playing and interpreting
 * hazards" (Geann a-Lisch le-374: "counts as a Ruins & Lairs … its site path
 * for this purpose … is the one from Carn Dûm").
 *
 * A Haven normally blocks hazards emergently (its `haven` type and empty site
 * path match no creature keying); overriding `destinationSiteType` and
 * `resolvedSitePath` re-exposes a company here to hazards keyed to that type /
 * path. No other purpose (movement, draws, healing, storage) sees the override.
 * Returns `mhState` unchanged when no such rule applies.
 */
function applyHazardSiteTypeOverride(
  state: GameState,
  company: Company,
  mhState: MovementHazardPhaseState,
): MovementHazardPhaseState {
  const effectiveSite = company.destinationSite ?? company.currentSite;
  if (!effectiveSite) return mhState;
  const siteDef = defById(state, effectiveSite.definitionId);
  if (!siteDef || !isSiteCard(siteDef) || !siteDef.effects) return mhState;
  const rule = siteDef.effects.find(
    e => e.type === 'site-rule' && e.rule === 'hazard-site-type-override',
  );
  if (!rule || rule.type !== 'site-rule' || rule.rule !== 'hazard-site-type-override') {
    return mhState;
  }
  const overriddenPath = rule.sitePath ? [...rule.sitePath] : mhState.resolvedSitePath;
  logDetail(
    `Hazard-site-type-override: ${siteDef.name} counts as ${rule.siteType} for hazard keying`
    + (rule.sitePath ? ` (site path ${overriddenPath.join(', ')})` : ''),
  );
  return {
    ...mhState,
    destinationSiteType: rule.siteType,
    resolvedSitePath: overriddenPath,
  };
}

/**
 * Handle the 'select-company' action: resource player picks which company
 * resolves its M/H sub-phase next.
 */
export function handleSelectCompany(
  state: GameState,
  action: GameAction,
  mhState: MovementHazardPhaseState,
): ReducerResult {
  // Granted-action activation (e.g. River: ranger taps to cancel the
  // constraint on an arriving company). The constraint pass-through offers
  // these in every step, so every step handler must route them (engine gap
  // class: an offered action must never be rejected by the reducer).
  if (action.type === 'activate-granted-action') {
    return handleGrantActionApply(state, action);
  }

  // Rule 2.1.1: resource permanent-events without declared timing (e.g.
  // Bade to Rule's untargeted mode, le-167) are offered at this step
  // (movement-hazard.ts's select-company handler pushes
  // playPermanentEventActions here too) — the reducer must accept them for
  // the same reason as the site phase's equivalent select-company step
  // (reducer-site.ts's handleSiteSelectCompany), otherwise the engine
  // rejects an action it advertised as legal.
  if (action.type === 'play-permanent-event') {
    return handlePlayPermanentEvent(state, action);
  }

  if (action.type !== 'select-company') {
    return { state, error: `Expected 'select-company' action during select-company step, got '${action.type}'` };
  }

  const player = playerById(state, state.activePlayer)!;
  const companyIndex = player.companies.findIndex(c => c.id === action.companyId);
  if (companyIndex === -1) return { state, error: 'Company not found' };
  const company = player.companies[companyIndex];
  const isMoving = company.destinationSite !== null;

  // Compute effective max region distance from base + card effects (e.g. Cram's extra-region-movement)
  // and passive-movement-bonus allies (e.g. Noble Steed wh-33), hard-capped at base+2 per CoE 3.44 /
  // MEAS §3, then apply any game-wide environment reduction (e.g. No Way Forward, dm-75). This mirrors
  // the destination-offering calculation in organization-companies.ts's collectPassiveMovementBonus —
  // without it, a company offered a bonus-reachable destination during organization would find "no
  // legal path" here and have its movement negated by rule 5.04, silently reverting it to its origin.
  const requestedMaxRegionDistance = BASE_MAX_REGION_DISTANCE + (company.extraRegionDistance ?? 0)
    + collectPassiveMovementBonus(state, company.characters, player);
  const baseMaxRegionDistance = Math.min(requestedMaxRegionDistance, BASE_MAX_REGION_DISTANCE + 2);
  let maxRegionDistance = applyRegionMovementReduction(state, baseMaxRegionDistance);
  // Company-bound movement restriction (Going Ever Under Dark ba-37): hard cap
  // on region distance ("limited in all cases to N regions maximum").
  const selectRestriction = companyMovementRestrictions(player, company, state);
  if (selectRestriction?.regionMovementMax != null && selectRestriction.regionMovementMax < maxRegionDistance) {
    logDetail(`Movement/Hazard: company ${action.companyId} region distance capped at ${selectRestriction.regionMovementMax} by a movement-restriction card (was ${maxRegionDistance})`);
    maxRegionDistance = selectRestriction.regionMovementMax;
  }
  // Out He Sprang (ba-71): when this card grants The Balrog's company region
  // movement to/from an Under-deeps surface site, the region allowance is a
  // fixed MP-derived value that overrides every other region-distance effect
  // ("may not be modified by any other effects except A More Evil Hour").
  if (isMoving) {
    const outHeSprangAllowance = balrogOutHeSprangRegionAllowance(state, player, company);
    if (outHeSprangAllowance !== null) {
      logDetail(`Movement/Hazard: company ${action.companyId} region distance fixed at ${outHeSprangAllowance} by Out He Sprang (was ${maxRegionDistance})`);
      maxRegionDistance = outHeSprangAllowance;
    }
  }
  logDetail(`Movement/Hazard: selected company ${action.companyId} (index ${companyIndex}), moving=${isMoving}, maxRegions=${maxRegionDistance} (base ${BASE_MAX_REGION_DISTANCE} + extra ${company.extraRegionDistance ?? 0}${maxRegionDistance < baseMaxRegionDistance ? `, reduced from ${baseMaxRegionDistance} by environment` : ''}) → advancing to reveal-new-site`);
  return {
    state: {
      ...state,
      phaseState: {
        ...mhState,
        step: 'reveal-new-site' as const,
        activeCompanyIndex: companyIndex,
        siteRevealed: isMoving,
        maxRegionDistance,
      },
    },
  };
}

/**
 * Fire `site-revealed-as-new-site` on-event effects printed on a company's
 * destination site, at the moment the site is revealed and the movement path
 * declared (CoE step 1).
 *
 * Used by the Himring (as-150) family of minion sites: "An overt company must
 * tap an untapped character (if available) if this site is revealed as its
 * new site." The effect's `when` condition is evaluated against a context
 * exposing `company.covert` ({@link isCovertCompany}) — the overt gate is
 * `{ "company.covert": false }`, the covert-company variant (Isles of the
 * Dead That Live as-154) uses `true`. A matching `tap-one-character` apply
 * enqueues the existing tap-one-character pending resolution (Stench of
 * Mordor le-141) scoped to the company's movement/hazard subphase, so the
 * resource player must choose the character to tap before hazards are drawn.
 */
function fireSiteRevealedAsNewSite(
  state: GameState,
  actor: import('../types/common.js').PlayerId,
  company: Company,
  destDef: import('../index.js').SiteCard,
): GameState {
  const player = playerById(state, actor);
  if (!player) return state;
  let result = state;
  for (const e of getCardEffects(destDef)) {
    if (e.type !== 'on-event' || e.event !== 'site-revealed-as-new-site') continue;
    if (e.when) {
      const covert = isCovertCompany(company, player, state);
      if (!matchesContext(e.when, { company: { covert } })) {
        logDetail(`site-revealed-as-new-site: skipping "${destDef.name}" — condition not met (covert=${covert})`);
        continue;
      }
    }
    if (e.apply?.type !== 'tap-one-character') continue;
    logDetail(`site-revealed-as-new-site: "${destDef.name}" — company ${company.id as string} must tap one untapped character`);
    result = enqueueResolution(result, {
      source: company.destinationSite ? company.destinationSite.instanceId : null,
      actor,
      scope: { kind: 'company-mh-subphase', companyId: company.id },
      kind: {
        type: 'tap-one-character',
        companyId: company.id,
        sourceDefinitionId: destDef.id,
      },
    });
  }
  return result;
}

/**
 * Apply `untap-on-site-reveal` constraints bound to a moving company the
 * moment its new site is revealed and its site path declared (Washed and
 * Refreshed td-164: "the company may untap a number of characters equal to
 * the number of regions less than four in its site path").
 *
 * Each matching constraint is consumed. The untap allowance is
 * `regionThreshold - pathRegionCount` (never negative); when positive and the
 * company has at least one tapped character, an `untap-company-characters`
 * pending resolution is enqueued (scoped to the company's M/H subphase) so
 * the player picks which characters to untap before hazards are played.
 * Several copies on the same company each grant their own allowance.
 */
function fireUntapOnSiteReveal(
  state: GameState,
  actor: import('../types/common.js').PlayerId,
  company: Company,
  pathRegionCount: number,
): GameState {
  const constraints = state.activeConstraints.filter(c =>
    c.kind.type === 'untap-on-site-reveal'
    && c.target.kind === 'company' && c.target.companyId === company.id);
  if (constraints.length === 0) return state;
  const player = playerById(state, actor);
  let result = state;
  for (const c of constraints) {
    if (c.kind.type !== 'untap-on-site-reveal') continue;
    result = removeConstraint(result, c.id);
    const allowance = Math.max(0, c.kind.regionThreshold - pathRegionCount);
    const tapped = company.characters.filter(id => player?.characters[id]?.status === CardStatus.Tapped).length;
    logDetail(`untap-on-site-reveal: company ${company.id as string} site path has ${pathRegionCount} region(s), threshold ${c.kind.regionThreshold} → may untap ${allowance} character(s) (${tapped} tapped)`);
    if (allowance === 0 || tapped === 0) continue;
    result = enqueueResolution(result, {
      source: c.source,
      actor,
      scope: { kind: 'company-mh-subphase', companyId: company.id },
      kind: {
        type: 'untap-company-characters',
        companyId: company.id,
        remaining: allowance,
        sourceDefinitionId: c.sourceDefinitionId,
      },
    });
  }
  return result;
}

/**
 * Handle the 'reveal-new-site' step (CoE step 1): the new site card is
 * revealed and the resource player declares their movement path.
 *
 * For non-moving companies, accepts a 'pass' action to advance.
 * For moving companies, accepts a 'declare-path' action that sets the
 * movement type and (for region movement) the region path.
 * For Under-deeps movement, transitions to `under-deeps-roll` when a roll
 * is required, or directly to `set-hazard-limit` when the roll is 0.
 *
 * TODO: triggering events on site reveal
 */
export function handleRevealNewSite(
  state: GameState,
  action: GameAction,
  mhState: MovementHazardPhaseState,
): ReducerResult {
  // Non-moving company: pass to advance (skip declare-path, go to set-hazard-limit)
  // Set destinationSiteType/Name to current site so creatures can be keyed to it
  if (action.type === 'pass') {
    const playerIdx = getPlayerIndex(state, action.player);
    let stateForAdvance = state;
    let nonMovingCompany = state.players[playerIdx].companies[mhState.activeCompanyIndex];

    // Rule 5.04: a company that WAS moving reaches this 'pass' branch only
    // when `revealNewSiteActions` found no legal path to its declared
    // destination — the movement is illegal and negated. Return the
    // destination site to the location deck and clear it; the company
    // still conducts a full movement/hazard phase at its current site.
    if (nonMovingCompany.destinationSite) {
      const destInst = nonMovingCompany.destinationSite;
      const destName = cardName(state, destInst.definitionId, '?');
      // The destination may be a SIBLING company's in-play site instance
      // (rules 3.37/3.39 — the card instance is shared). Mirror
      // clearPlannedMovement: return it to the deck only when no surviving
      // company still holds the same instance, or the one card instance
      // would exist both in play and in the location deck.
      const siblingStillHasIt = state.players[playerIdx].companies.some((c, idx) =>
        idx !== mhState.activeCompanyIndex
        && (c.currentSite?.instanceId === destInst.instanceId
          || c.destinationSite?.instanceId === destInst.instanceId));
      logDetail(`Movement/Hazard: rule 5.04 — movement to ${destName} is illegal (no legal path remains), negating it${siblingStillHasIt ? ' (site instance stays with its sibling company)' : ' and returning the site to the location deck'}`);
      stateForAdvance = updatePlayer(state, playerIdx, p => ({
        ...p,
        companies: p.companies.map((c, idx) => idx !== mhState.activeCompanyIndex ? c : { ...c, destinationSite: null }),
        siteDeck: siblingStillHasIt ? p.siteDeck : [...p.siteDeck, toCardInstance(destInst)],
      }));
      nonMovingCompany = stateForAdvance.players[playerIdx].companies[mhState.activeCompanyIndex];
    }

    const currentSiteDef = nonMovingCompany.currentSite ? defById(stateForAdvance, nonMovingCompany.currentSite.definitionId) : undefined;
    const currentSite = currentSiteDef && isSiteCard(currentSiteDef) ? currentSiteDef : undefined;
    logDetail(`Movement/Hazard: non-moving company → auto-advancing through set-hazard-limit`);
    return enterSetHazardLimitAndAutoAdvance(stateForAdvance, {
      ...mhState,
      destinationSiteType: currentSite?.siteType ?? null,
      destinationSiteName: currentSite?.name ?? null,
    });
  }

  if (action.type !== 'declare-path') {
    return { state, error: `Expected 'pass' or 'declare-path' during reveal-new-site step, got '${action.type}'` };
  }

  // Resolve origin and destination sites
  const player = playerById(state, action.player)!;
  const company = player.companies[mhState.activeCompanyIndex];
  if (!company?.destinationSite) {
    return { state, error: `Active company has no destination site` };
  }

  const originDef = company.currentSite ? defById(state, company.currentSite.definitionId) : undefined;
  const destDefId = company.destinationSite.definitionId;
  const destDef = destDefId ? defById(state, destDefId) : undefined;

  if (!originDef || !isSiteCard(originDef) || !destDef || !isSiteCard(destDef)) {
    return { state, error: `Could not resolve origin or destination site definitions` };
  }

  // The destination site is now revealed as the company's new site — fire any
  // `site-revealed-as-new-site` on-event effects printed on it (Himring
  // as-150 family). Only appends pending resolutions, so the company/player
  // references resolved above remain valid.
  state = fireSiteRevealedAsNewSite(state, action.player, company, destDef);

  // Compute resolved site path (region types) and region names
  let resolvedSitePath: RegionType[] = [];
  const resolvedSitePathNames: string[] = [];

  if (action.movementType === 'starter') {
    // Starter: use the site card's sitePath for region types
    const originIsHaven = originDef.siteType === 'haven';
    const destIsHaven = destDef.siteType === 'haven';
    if (originIsHaven && destIsHaven && originDef.havenPaths) {
      resolvedSitePath = [...(originDef.havenPaths[destDef.name] ?? [])];
    } else if (originIsHaven && !destIsHaven) {
      resolvedSitePath = [...destDef.sitePath];
    } else if (!originIsHaven && destIsHaven) {
      resolvedSitePath = [...originDef.sitePath];
    }
    // Names: origin and destination regions
    if (originDef.region) resolvedSitePathNames.push(originDef.region);
    if (destDef.region && destDef.region !== originDef.region) resolvedSitePathNames.push(destDef.region);
  } else if (action.movementType === 'region' && action.regionPath) {
    // Region: look up each region's regionType and name
    for (const regionDefId of action.regionPath) {
      const regionDef = defById(state, regionDefId);
      if (regionDef && regionDef.cardType === 'region') {
        resolvedSitePath.push(regionDef.regionType);
        resolvedSitePathNames.push(regionDef.name);
      }
    }
  } else if (action.movementType === 'special') {
    if (company.specialMovement === 'belegaer') {
      // Belegaer (td-100): "The site path is [{c} {c} {c}]" — the sea
      // crossing is treated as three coastal-sea regions for hazard keying
      // and region-type-counting effects, even though no named region is
      // actually traversed.
      resolvedSitePath = [RegionType.Coastal, RegionType.Coastal, RegionType.Coastal];
      logDetail(`Special movement (Belegaer): site path treated as [{c} {c} {c}] (3x coastal-sea)`);
    } else if (company.specialMovement === 'named-region-crossing' && company.crossingSitePath) {
      // Forod (td-117) and siblings: "The site path is [{w} {w} {w}]" — the
      // crossing's region-type path is data on the granting card, generalizing
      // Belegaer's hardcoded three-coastal-sea path above.
      resolvedSitePath = [...company.crossingSitePath];
      logDetail(`Special movement (named-region-crossing): site path treated as [${resolvedSitePath.join(' ')}]`);
    } else {
      // Special movement (e.g. Gwaihir): no region path traversed.
      // Only site-type keyed creatures can be played against this company.
      logDetail(`Special movement: no region path — only site-keyed hazards apply`);
    }
  } else if (action.movementType === 'under-deeps') {
    // Under-deeps: no region path — only site-type keyed hazards apply.
    // Determine required roll and either advance directly or enter the roll step.
    logDetail(`Under-deeps movement: no region path — only site-keyed hazards apply`);
    // Record the attempted destination for this company (World Gnawed by the
    // Nameless as-110: its extra move may only target an Under-deeps site the
    // company "has not attempted to move to yet this turn"). Recorded at
    // declare-path so a subsequently failed movement roll still counts as an
    // attempt.
    const cidStr = company.id as string;
    const prevAttempts = mhState.underDeepsAttempts?.[cidStr] ?? [];
    mhState = {
      ...mhState,
      underDeepsAttempts: {
        ...(mhState.underDeepsAttempts ?? {}),
        [cidStr]: prevAttempts.includes(destDefId) ? prevAttempts : [...prevAttempts, destDefId],
      },
    };
    const required = computeUnderDeepsMovementRoll(state, player, company, originDef, destDef, mhState);
    // Washed and Refreshed (td-164): an Under-deeps move has no region path
    // (zero regions in its site path).
    state = fireUntapOnSiteReveal(state, action.player, company, 0);
    logDetail(`Under-deeps roll required: ${required}`);
    if (required === 0) {
      logDetail(`Under-deeps: roll not required (0) — auto-advancing through set-hazard-limit`);
      return enterSetHazardLimitAndAutoAdvance(state, {
        ...mhState,
        movementType: action.movementType,
        declaredRegionPath: [],
        resolvedSitePath: [],
        resolvedSitePathNames: [],
        destinationSiteType: destDef.siteType,
        destinationSiteName: destDef.name,
      });
    }
    logDetail(`Under-deeps: roll required (>= ${required}) — entering under-deeps-roll step`);
    return {
      state: {
        ...state,
        phaseState: {
          ...mhState,
          step: 'under-deeps-roll' as const,
          movementType: action.movementType,
          declaredRegionPath: [],
          resolvedSitePath: [],
          resolvedSitePathNames: [],
          destinationSiteType: destDef.siteType,
          destinationSiteName: destDef.name,
          underDeepsRollRequired: required,
          // Opens the hazard player's pre-roll window (The Reach of Ulmo dm-82).
          underDeepsPreRollWindowClosed: undefined,
        },
      },
    };
  }

  // Roam the Waste (ba-73): a turn-scoped, player-targeted site-path-reduction
  // constraint makes each of the player's companies "considered to have one
  // fewer Wilderness / Shadow-land in its site path". Applied here, after the
  // path is resolved, so the reduced path flows to every downstream consumer
  // (creature keying, ahunt matching, force-return-to-origin, corruption counts).
  const reduced = applySitePathReduction(state, player.id, resolvedSitePath, resolvedSitePathNames, company.id);

  // Washed and Refreshed (td-164): the site is now revealed and its path
  // known — grant the "untap one character per region less than four"
  // allowance against the (possibly reduced) site path.
  state = fireUntapOnSiteReveal(state, action.player, company, reduced.path.length);

  const nextMhState: MovementHazardPhaseState = {
    ...mhState,
    movementType: action.movementType,
    declaredRegionPath: action.regionPath ?? [],
    resolvedSitePath: reduced.path,
    resolvedSitePathNames: reduced.names,
    destinationSiteType: destDef.siteType,
    destinationSiteName: destDef.name,
  };

  // Wondrous Maps (td-171) / Refuge (td-145): arriving at an `acts-as-site`
  // virtual site requires Region Movement with the declared path's last
  // (site-adjacent) region matching `requiredLastRegionType` — e.g. a
  // Shadow-land for Wondrous Maps. Per CoE 2.IV.i.2, a movement that turns
  // out illegal when the new site is revealed is simply rejected here so the
  // player must declare a different, legal path (or, if none exists, the
  // `pass` branch above negates the movement and returns this card to hand).
  const destActsAsSite = findCardEffect(destDef, 'acts-as-site');
  if (destActsAsSite) {
    if (action.movementType !== destActsAsSite.requiredMovementType) {
      return { state, error: `${destDef.name} may only be reached via ${destActsAsSite.requiredMovementType} movement` };
    }
    const lastRegionType = reduced.path[reduced.path.length - 1];
    if (lastRegionType !== destActsAsSite.requiredLastRegionType) {
      return { state, error: `${destDef.name} requires the path's last region to be ${destActsAsSite.requiredLastRegionType} (was ${lastRegionType ?? 'none'})` };
    }
  }
  // "The company may only leave the site using region movement" — the
  // symmetric check on the *origin* side when departing an `acts-as-site`
  // virtual site.
  const originActsAsSite = findCardEffect(originDef, 'acts-as-site');
  if (originActsAsSite?.leaveRequiresRegionMovement && action.movementType !== 'region') {
    return { state, error: `${originDef.name} may only be left via region movement` };
  }

  // Ash Mountains (tw-194) and its "movement enhancer" family: if this
  // company's declared region path actually crosses one of a bound
  // `region-shortcut` constraint's virtual adjacency pairs, tap the ranger
  // that paid for it, consume the constraint, and face the printed forced
  // attack before the hazard limit is set. `checkRegionShortcutUsage` returns
  // null when the company holds no such constraint, the path is starter/
  // under-deeps/special, or no matching pair was actually traversed.
  if (action.movementType === 'region') {
    const shortcut = checkRegionShortcutUsage(state, player, company, reduced.names);
    if (shortcut) {
      const rangerChar = playerById(state, player.id)!.characters[shortcut.rangerInstanceId];
      logDetail(`Region shortcut (${shortcut.constraint.sourceDefinitionId as string}): path uses virtual adjacency ${shortcut.pair[0]} ↔ ${shortcut.pair[1]} — tapping ${rangerChar ? cardName(state, rangerChar.definitionId, 'ranger') : 'ranger'} and facing the forced attack`);
      let nextState = updatePlayer(state, getPlayerIndex(state, player.id), p =>
        updateCharacter(p, shortcut.rangerInstanceId, c => ({ ...c, status: CardStatus.Tapped })));
      nextState = { ...nextState, activeConstraints: nextState.activeConstraints.filter(c => c.id !== shortcut.constraint.id) };
      const attack = shortcut.constraint.kind.attack;
      if (attack) {
        const combat = makeCombatState(nextState, {
          attackSource: { type: 'region-shortcut-attack', eventInstanceId: shortcut.constraint.source, companyId: company.id },
          companyId: company.id,
          defendingPlayerId: player.id,
          attackingPlayerId: hazardPlayer(nextState, player.id).id,
          strikesTotal: attack.strikes,
          strikeProwess: attack.prowess,
          creatureBody: null,
          creatureRace: attack.race,
          assignmentPhase: 'defender',
          detainment: false,
        });
        return {
          state: {
            ...nextState,
            combat,
            phaseState: { ...nextMhState, step: 'region-shortcut-attack' },
          },
        };
      }
      return enterSetHazardLimitAndAutoAdvance(nextState, nextMhState);
    }
  }

  logDetail(`Movement/Hazard: path declared (${action.movementType}, ${reduced.path.length} region types: ${reduced.path.join(', ')}) → auto-advancing through set-hazard-limit`);
  return enterSetHazardLimitAndAutoAdvance(state, nextMhState);
}

/**
 * Find an untapped company member carrying `skill`, or null.
 */
function findUntappedCharacterWithSkill(
  state: GameState,
  player: PlayerState,
  company: Company,
  skill: Skill,
): CardInstanceId | null {
  for (const charId of company.characters) {
    const char = player.characters[charId];
    if (!char || char.status !== CardStatus.Untapped) continue;
    const def = defById(state, char.definitionId);
    if (!def || !isCharacterCard(def)) continue;
    if (def.skills?.includes(skill)) return charId;
  }
  return null;
}

/**
 * Check whether `company`'s just-resolved region-movement path (`pathNames`)
 * actually crosses one of the region pairs granted by an active
 * `region-shortcut` constraint bound to it, and whether the company still has
 * an untapped character able to pay the tap cost. Returns the matching
 * constraint, the pair it matched, and the character to tap — or null when
 * no bound constraint exists, no pair is crossed, or no eligible character
 * remains untapped (the shortcut then simply goes unused this move).
 */
type RegionShortcutConstraint = ActiveConstraint & { readonly kind: Extract<ActiveConstraint['kind'], { readonly type: 'region-shortcut' }> };

function checkRegionShortcutUsage(
  state: GameState,
  player: PlayerState,
  company: Company,
  pathNames: readonly string[],
): { readonly constraint: RegionShortcutConstraint; readonly pair: readonly [string, string]; readonly rangerInstanceId: CardInstanceId } | null {
  for (const constraint of state.activeConstraints) {
    if (constraint.kind.type !== 'region-shortcut') continue;
    if (constraint.target.kind !== 'company' || constraint.target.companyId !== company.id) continue;
    const kind = constraint.kind;
    for (let i = 0; i < pathNames.length - 1; i++) {
      const a = pathNames[i];
      const b = pathNames[i + 1];
      const pair = kind.pairs.find(p => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a));
      if (!pair) continue;
      const rangerInstanceId = findUntappedCharacterWithSkill(state, player, company, kind.requiredSkill);
      if (!rangerInstanceId) {
        logDetail(`Region shortcut: path crosses ${pair[0]} ↔ ${pair[1]} but no untapped ${kind.requiredSkill as string} remains in company ${company.id as string} — shortcut not used`);
        continue;
      }
      return { constraint: constraint as RegionShortcutConstraint, pair, rangerInstanceId };
    }
  }
  return null;
}

/**
 * Apply any active `site-path-reduction` constraints (Roam the Waste ba-73)
 * owned by `playerId` to a freshly-resolved site path, removing up to the
 * constrained number of region-type tokens.
 *
 * Reductions from multiple constraints (e.g. two copies played the same turn)
 * are summed per region type. Tokens are dropped from the end of the path. When
 * the type and name arrays are index-parallel (region movement, where each
 * declared region contributes one type + one name together), the matching name
 * entry is removed too so the arrays stay parallel; for starter movement (types
 * from the site's sitePath, names just origin/destination) only the type array
 * is reduced. A region type never drops below zero tokens.
 *
 * Company-targeted constraints (Hey! come merry dol! td-124) apply only to the
 * company `companyId`. Their `halve` region types are applied first: each token
 * counts as half, so a path with N such tokens keeps floor(N / 2) of them.
 * Halving is a property of the path, so several halving constraints do not
 * compound. Halving before the flat reductions keeps the "round down the final
 * result" semantics (floor(N/2 - r) === floor(N/2) - r for whole r).
 */
export function applySitePathReduction(
  state: GameState,
  playerId: import('../types/common.js').PlayerId,
  path: readonly RegionType[],
  names: readonly string[],
  companyId?: import('../types/common.js').CompanyId,
): { path: RegionType[]; names: string[] } {
  const merged = new Map<RegionType, number>();
  const halved = new Set<RegionType>();
  for (const constraint of state.activeConstraints) {
    if (constraint.kind.type !== 'site-path-reduction') continue;
    const applies = constraint.target.kind === 'player'
      ? constraint.target.playerId === playerId
      : constraint.target.kind === 'company' && companyId !== undefined && constraint.target.companyId === companyId;
    if (!applies) continue;
    for (const [rt, count] of Object.entries(constraint.kind.reductions)) {
      merged.set(rt as RegionType, (merged.get(rt as RegionType) ?? 0) + (count ?? 0));
    }
    for (const rt of constraint.kind.halve ?? []) halved.add(rt);
  }
  if (merged.size === 0 && halved.size === 0) return { path: [...path], names: [...names] };

  const parallel = path.length === names.length;
  const newPath = [...path];
  const newNames = [...names];
  for (const rt of halved) {
    const total = newPath.filter(t => t === rt).length;
    let toRemove = total - Math.floor(total / 2);
    for (let i = newPath.length - 1; i >= 0 && toRemove > 0; i--) {
      if (newPath[i] === rt) {
        newPath.splice(i, 1);
        if (parallel) newNames.splice(i, 1);
        toRemove--;
      }
    }
    logDetail(`site-path-reduction: "${rt}" tokens count as half — ${total} → ${Math.floor(total / 2)} in company ${(companyId ?? '?') as string}'s site path`);
  }
  for (const [rt, count] of merged) {
    let toRemove = count;
    for (let i = newPath.length - 1; i >= 0 && toRemove > 0; i--) {
      if (newPath[i] === rt) {
        newPath.splice(i, 1);
        if (parallel) newNames.splice(i, 1);
        toRemove--;
      }
    }
    if (count > 0) {
      logDetail(`site-path-reduction: removed up to ${count} "${rt}" token(s) from ${playerId as string}'s company site path`);
    }
  }
  return { path: newPath, names: newNames };
}

/**
 * Look up the required 2d6 roll for Under-deeps movement between two sites.
 *
 * Checks origin's `adjacentSites` for the destination, then (if not found)
 * checks the destination's `adjacentSites` for the origin. When the origin
 * is a surface site (not under-deeps), the roll is always 0. Caverns Unchoked
 * (ba-51) adjacency for `forPlayer` also resolves to a roll of 0.
 */
export function getUnderDeepsRequiredRoll(state: GameState, origin: import('../index.js').SiteCard, dest: import('../index.js').SiteCard, forPlayer?: import('../index.js').PlayerId): number {
  const originIsUD = origin.keywords?.includes('under-deeps') ?? false;
  if (!originIsUD) return 0;

  // Breach the Hold (ba-50): ascent from the bound Under-deeps site to its
  // surface site is reduced to 0 for the card owner. Checked before the printed
  // adjacency so it overrides the surface site's normal (high) roll.
  const breach = breachTheHoldSurfaceRoll(state, origin, dest, forPlayer);
  if (breach !== undefined) return breach;

  const fromOrigin = resolveAdjacency(state, origin, dest.name);
  if (fromOrigin !== undefined) return fromOrigin;

  const fromDest = resolveAdjacency(state, dest, origin.name);
  if (fromDest !== undefined) return fromDest;

  const caverns = cavernsUnchokedAdjacencyRoll(state, origin, dest, forPlayer);
  if (caverns !== undefined) return caverns;

  // Ancient Deep-hold (ba-83): "one Under-deeps Ruins & Lairs chosen when playing
  // this card (8)" — a dynamic adjacency to any Under-deeps site of the required
  // type. Applies whether ba-83 is the origin or the destination.
  const dynamic = dynamicUnderDeepsAdjacencyRoll(state, origin, dest);
  if (dynamic !== undefined) return dynamic;

  return 0;
}

/**
 * The 2d6 result a company needs to complete an Under-deeps move from
 * `originDef` to `destDef` (CoE 2.IV.i.1): the printed adjacency roll, then
 * every modifier in play — The Balrog's built-in +3, carried
 * `under-deeps-roll-modifier` items/allies, game-wide environment modifiers
 * (The Under-roads as-106, Secret Ways dm-157, The Reach of Ulmo dm-82) and
 * Gangways over the Fire's per-phase penalty. Bonuses are modeled as an equal
 * reduction of the required roll (floored at 0), penalties as an increase.
 *
 * Evaluated when the path is declared (to decide whether a roll is needed at
 * all) and again when the roll is actually made ({@link handleUnderDeepsRoll}),
 * because a hazard may be played in between — The Reach of Ulmo (dm-82) "may
 * be played when an Under-deeps site is revealed as a new site card (before
 * the roll is made)".
 */
export function computeUnderDeepsMovementRoll(
  state: GameState,
  player: PlayerState,
  company: Company,
  originDef: import('../index.js').SiteCard,
  destDef: import('../index.js').SiteCard,
  mhState: MovementHazardPhaseState,
): number {
  let required = getUnderDeepsRequiredRoll(state, originDef, destDef, player.id);
  // The Balrog (ba-3): "+3 to the roll for his company to move between
  // adjacent Under-deeps sites" — modeled as -3 to the required roll,
  // mathematically equivalent for a single 2d6 comparison.
  if (required > 0 && companyContainsBalrogAvatar(state, player, company)) {
    const boosted = Math.max(0, required - 3);
    logDetail(`The Balrog: +3 to Under-deeps movement roll — required ${required} → ${boosted}`);
    required = boosted;
  }
  // Items/allies/characters carrying `under-deeps-roll-modifier` (e.g. Iron
  // Shield of Old) add to the roll — modeled as a required-roll reduction,
  // the same equivalence used for the Balrog's built-in bonus above.
  if (required > 0) {
    const underDeepsModContext: ResolverContext = { reason: 'under-deeps-roll-modifier' };
    const underDeepsModValue = company.characters.reduce((sum, charInstId) => {
      const char = player.characters[charInstId];
      if (!char) return sum;
      const effects = collectCharacterEffects(state, char, underDeepsModContext);
      let bonus = effects
        .filter((r): r is CollectedEffect & { effect: UnderDeepsRollModifierEffect } => r.effect.type === 'under-deeps-roll-modifier')
        .reduce((s, r) => s + r.effect.value, 0);
      // Allies travelling with the character are not covered by
      // `collectCharacterEffects`; scan the ally card definitions directly so
      // an ally carrying the modifier (Cave Troll ba-35) contributes too.
      for (const ally of char.allies) {
        const allyDef = defById(state, ally.definitionId);
        if (!allyDef) continue;
        for (const eff of getCardEffects(allyDef)) {
          if (eff.type === 'under-deeps-roll-modifier') bonus += eff.value;
        }
      }
      return sum + bonus;
    }, 0);
    if (underDeepsModValue !== 0) {
      const boosted = Math.max(0, required - underDeepsModValue);
      logDetail(`under-deeps-roll-modifier: +${underDeepsModValue} to roll — required ${required} → ${boosted}`);
      required = boosted;
    }
  }
  // The Under-roads (as-106): a game-wide environment (in-play resource
  // long-event) decreasing the Under-deeps movement roll for every
  // Ringwraith-minion company. Collected from either player's `cardsInPlay`
  // (it is an environment) and applied only when the moving player is a
  // minion — same required-roll-reduction equivalence as above.
  // Secret Ways (dm-157) is the same environment shape but names no side
  // (`scope: 'all-companies'`), so it applies regardless of the moving
  // player's alignment.
  if (required > 0) {
    let allCompaniesBonus = 0;
    let minionCompaniesBonus = 0;
    for (const p of state.players) {
      for (const cardInPlay of p.cardsInPlay) {
        const cDef = defById(state, cardInPlay.definitionId);
        for (const eff of getCardEffects(cDef)) {
          if (eff.type !== 'under-deeps-roll-modifier') continue;
          if (eff.scope === 'all-companies') {
            allCompaniesBonus += eff.value;
          // "Minion" clauses cover the Balrog player too (the codebase's
          // canonical isMinionOrBalrog reading — same as this file's
          // draw-modifier context below): The Under-roads (as-106) lowers
          // the Under-deeps roll for the alignment that moves there most.
          } else if (eff.scope === 'minion-companies' && isMinionOrBalrog(player)) {
            minionCompaniesBonus += eff.value;
          }
        }
      }
    }
    const envBonus = allCompaniesBonus + minionCompaniesBonus;
    if (envBonus !== 0) {
      const boosted = Math.max(0, required - envBonus);
      const sources = [
        allCompaniesBonus !== 0 ? `all-companies ${signed(allCompaniesBonus)}` : null,
        minionCompaniesBonus !== 0 ? `minion-companies ${signed(minionCompaniesBonus)}` : null,
      ].filter(Boolean).join(', ');
      logDetail(`under-deeps-roll-modifier (environment: ${sources}): ${signed(envBonus)} to roll — required ${required} → ${boosted}`);
      required = boosted;
    }
  }
  // A negative environment value is a penalty — The Reach of Ulmo (dm-82):
  // "The roll required to move between adjacent Under-deeps sites is
  // increased by 2" is `value: -2`, raising the required roll above.
  // Gangways over the Fire (ba-60): "Subtract the number of complete
  // movement/hazard phases the company has taken so far this turn from its
  // Under-deeps movement rolls" — modeled as an equal increase of the
  // required roll. Zero for the company's first (normal) under-deeps move,
  // and only applied where an actual roll is required (required > 0).
  const gangwaysPenalty = mhState.gangwaysPhaseCounts?.[company.id as string] ?? 0;
  if (required > 0 && gangwaysPenalty > 0) {
    const penalised = required + gangwaysPenalty;
    logDetail(`Gangways over the Fire: -${gangwaysPenalty} to under-deeps roll (${gangwaysPenalty} complete M/H phase(s) this turn) — required ${required} → ${penalised}`);
    required = penalised;
  }
  return required;
}

/** Format a modifier with an explicit sign (`+2`, `-2`). */
function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

/**
 * Handle the `under-deeps-roll` step: the resource player rolls 2d6.
 *
 * - Roll >= required: company moves; advance to `set-hazard-limit`.
 * - Roll < required: company stays at its current site; destination returned
 *   to the location deck (does NOT count as "returned to origin"); the
 *   company still conducts its full movement/hazard phase (rule 2.IV) at its
 *   current site, so also advance to `set-hazard-limit` rather than skipping
 *   straight to the next company.
 */
export function handleUnderDeepsRoll(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'under-deeps-roll') {
    return { state, error: `Expected 'under-deeps-roll' during under-deeps-roll step, got '${action.type}'` };
  }

  const activeIndex = getPlayerIndex(state, action.player);
  const player = state.players[activeIndex];
  const company = player.companies[mhState.activeCompanyIndex];

  // Re-evaluate the required roll now, at the moment it is made: a hazard
  // played in the pre-roll window (The Reach of Ulmo dm-82, "before the roll
  // is made") may have changed it since the path was declared.
  let required = mhState.underDeepsRollRequired ?? 0;
  const originDef = company?.currentSite ? defById(state, company.currentSite.definitionId) : undefined;
  const destDef = company?.destinationSite ? defById(state, company.destinationSite.definitionId) : undefined;
  if (company && originDef && isSiteCard(originDef) && destDef && isSiteCard(destDef)) {
    const recomputed = computeUnderDeepsMovementRoll(state, player, company, originDef, destDef, mhState);
    if (recomputed !== required) {
      logDetail(`Under-deeps roll: required roll changed since the path was declared (${required} → ${recomputed})`);
      required = recomputed;
    }
  }
  const { roll, rng, cheatRollTotal } = roll2d6(state);
  const rollTotal = roll.die1 + roll.die2;
  logDetail(`Under-deeps roll: ${roll.die1}+${roll.die2}=${rollTotal} vs required ${required}`);
  const destName = company.destinationSite ? cardName(state, company.destinationSite.definitionId, '?') : '?';

  const outcome = rollTotal >= required ? 'travels' : 'stays';
  const rollEffect = diceRollEffect(
    player.name,
    roll,
    `Under-deeps movement to ${destName}: ${roll.die1}+${roll.die2}=${rollTotal} (need ${required}) — ${outcome}`,
  );

  if (rollTotal >= required) {
    logDetail(`Under-deeps roll SUCCESS — auto-advancing through set-hazard-limit`);
    const successPlayers = clonePlayers(state);
    successPlayers[activeIndex] = { ...successPlayers[activeIndex], lastDiceRoll: roll };
    const stateAfterRoll: GameState = { ...state, rng, cheatRollTotal, players: successPlayers };
    const advResult = enterSetHazardLimitAndAutoAdvance(stateAfterRoll, {
      ...mhState,
      underDeepsRollRequired: undefined,
      underDeepsPreRollWindowClosed: undefined,
    });
    return { ...advResult, effects: [rollEffect, ...(advResult.effects ?? [])] };
  }

  logDetail(`Under-deeps roll FAILURE — company stays at ${company.currentSite ? cardName(state, company.currentSite.definitionId, '?') : '?'}, returning destination to site deck`);

  // Return destination site to location deck (no "returned" trigger)
  const newPlayers = clonePlayers(state);
  const activePlayer = newPlayers[activeIndex];
  const updatedCompanies = [...activePlayer.companies];
  const destInst = company.destinationSite;

  updatedCompanies[mhState.activeCompanyIndex] = {
    ...company,
    destinationSite: null,
  };

  let newSiteDeck = activePlayer.siteDeck;
  if (destInst) {
    // The destination may be a SIBLING company's in-play site instance
    // (rules 3.37/3.39 — the card instance is shared). Mirror
    // clearPlannedMovement: only return it to the deck when no other company
    // still holds the same instance, or the one card instance would exist
    // both in play and in the location deck.
    const siblingStillHasIt = activePlayer.companies.some((c, idx) =>
      idx !== mhState.activeCompanyIndex
      && (c.currentSite?.instanceId === destInst.instanceId
        || c.destinationSite?.instanceId === destInst.instanceId));
    if (siblingStillHasIt) {
      logDetail(`Under-deeps roll failure: destination instance ${destInst.instanceId as string} still in play at a sibling company — not returning it to the site deck`);
    } else {
      newSiteDeck = [...activePlayer.siteDeck, toCardInstance(destInst)];
    }
  }

  newPlayers[activeIndex] = {
    ...activePlayer,
    companies: updatedCompanies,
    siteDeck: newSiteDeck,
    lastDiceRoll: roll,
  };

  const withRoll: GameState = { ...state, rng, cheatRollTotal, players: newPlayers };

  // Rule 2.IV: every company's movement/hazard phase proceeds through all
  // steps (1-8) regardless of whether the company moved. A failed under-deeps
  // roll (2.IV.i.1) means the company stays at its current site — the same
  // "conducts a full movement/hazard phase" treatment as illegal-movement
  // negation (rule 5.04, see the non-moving branch of handleRevealNewSite) —
  // so continue this company's phase (hazard limit, hazard play, etc.)
  // instead of skipping straight to the next company.
  const currentSiteDef = company.currentSite ? defById(withRoll, company.currentSite.definitionId) : undefined;
  const currentSite = currentSiteDef && isSiteCard(currentSiteDef) ? currentSiteDef : undefined;
  const result = enterSetHazardLimitAndAutoAdvance(withRoll, {
    ...mhState,
    underDeepsRollRequired: undefined,
    underDeepsPreRollWindowClosed: undefined,
    resolvedSitePath: [],
    resolvedSitePathNames: [],
    destinationSiteType: currentSite?.siteType ?? null,
    destinationSiteName: currentSite?.name ?? null,
  });
  return { ...result, effects: [rollEffect, ...(result.effects ?? [])] };
}

/**
 * Generate a unique company ID for a player by finding the highest existing
 * index among their companies and incrementing it. This avoids ID collisions
 * that can occur when companies are merged (removing lower-indexed IDs) and
 * then new companies are created.
 */



/**
 * Build the per-company context consumed by `hazard-limit-environment`
 * effects (Eyes of the Shadow dm-56). Exposes:
 * - `company.size` — effective size (CoE rule 3.24, Hobbits/Orc scouts ½).
 * - `company.hasWizard` — whether a Wizard avatar is in the company.
 * - `company.maxNonRangerMind` — the highest mind among the company's
 *   characters that are not rangers (0 if none).
 * - `company.alignment` — the owning player's {@link Alignment}, so an
 *   environment can single out one side's companies ("against all overt
 *   *minion* companies", Gandalf the White Rider as-11).
 * - `company.covert` — MELE covert/overt status ({@link isCovertCompany});
 *   an *overt* company is `false`.
 * - `company.regionNames` — the names of the regions the company is moving
 *   through this phase (the M/H phase's `resolvedSitePathNames`), so an
 *   environment can name the regions it covers ("all companies moving in
 *   Southern Mirkwood, Western Mirkwood, Woodland Realm, and/or Heart of
 *   Mirkwood", Radagast the Tamer as-18). Empty for a stationary company.
 * - `company.atOrMovingToUnderDeeps` — the company is at an Under-deeps site
 *   or moving to one ({@link companyAtOrMovingToUnderDeeps}; Drums dm-52).
 *
 * The company belongs to the active (moving) player, so its characters are
 * resolved from `state.players[activeIndex].characters`.
 *
 * `pathNames` must be supplied by the caller because the hazard-limit snapshot
 * runs *before* the freshly-resolved M/H state reaches `state.phaseState`.
 */
export function buildCompanyHazardContext(
  state: GameState,
  company: Company,
  activeIndex: number,
  pathNames: readonly string[] = [],
): {
    company: {
      size: number;
      hasWizard: boolean;
      maxNonRangerMind: number;
      alignment: Alignment;
      covert: boolean;
      regionNames: readonly string[];
      atOrMovingToUnderDeeps: boolean;
    };
  } {
  const player = state.players[activeIndex];
  const size = companyEffectiveSize(state, company);
  let hasWizard = false;
  let maxNonRangerMind = 0;
  for (const charId of company.characters) {
    const char = player.characters[charId];
    if (!char) continue;
    const def = defById(state, char.definitionId);
    if (!def || !isCharacterCard(def)) continue;
    if (def.race === Race.Wizard) hasWizard = true;
    const isRanger = def.skills?.includes(Skill.Ranger) ?? false;
    if (!isRanger && def.mind !== null && def.mind > maxNonRangerMind) {
      maxNonRangerMind = def.mind;
    }
  }
  return {
    company: {
      size,
      hasWizard,
      maxNonRangerMind,
      alignment: player.alignment,
      covert: isCovertCompany(company, player, state),
      regionNames: pathNames,
      atOrMovingToUnderDeeps: companyAtOrMovingToUnderDeeps(state, company),
    },
  };
}

/**
 * Compute the hazard limit locked in at site revelation for `company`.
 *
 * `pathNames` are the region names of the company's declared movement path.
 * `pathRegionTypes` are the region *types* of that same path (Fair Sailing
 * tw-232's `hazard-limit-region-count` constraint counts occurrences of a
 * given type). `declaredMovementType` is the movement type just declared
 * (the ba-37 movement-restriction reduction applies only to region movement).
 * All three are threaded in from the caller's `MovementHazardPhaseState`
 * (which is not yet in `state.phaseState` at snapshot time); when omitted, the
 * current M/H phase state's fields are used.
 */
export function snapshotHazardLimit(
  state: GameState,
  company: Company,
  pathNames?: readonly string[],
  pathRegionTypes?: readonly RegionType[],
  declaredMovementType?: MovementType | null,
): { limit: number; preRevealConstraintIds: readonly string[] } {
  const regionNames = pathNames
    ?? (state.phaseState.phase === Phase.MovementHazard ? state.phaseState.resolvedSitePathNames : []);
  const regionTypesForCount = pathRegionTypes
    ?? (state.phaseState.phase === Phase.MovementHazard ? state.phaseState.resolvedSitePath : []);
  const companySize = companyEffectiveSize(state, company);
  let limit = Math.max(companySize, 2);
  logDetail(`Hazard limit (step 3): company size ${companySize} → base limit ${limit}`);

  // Hazard player is the non-active player
  const activeIndex = getPlayerIndex(state, state.activePlayer!);
  const hazardIndex = 1 - activeIndex;
  const hazardPlayer = state.players[hazardIndex];

  if (hazardPlayer.sideboardAccessedDuringUntap) {
    const halved = Math.ceil(limit / 2);
    logDetail(`Hazard limit halved (hazard player accessed sideboard during untap): ${limit} → ${halved}`);
    limit = halved;
  }

  const preRevealConstraintIds: string[] = [];
  for (const constraint of state.activeConstraints) {
    if (constraint.kind.type === 'hazard-limit-modifier'
        && constraint.target.kind === 'company'
        && constraint.target.companyId === company.id) {
      const prev = limit;
      limit += constraint.kind.value;
      preRevealConstraintIds.push(constraint.id);
      logDetail(`Hazard limit modified by ${constraint.kind.value} (${constraint.sourceDefinitionId as string}): ${prev} → ${limit}`);
    }
  }

  // hazard-limit-region-count constraints (Fair Sailing tw-232 and the "Fair
  // Travels in X" family): the hazard limit decreases by `perCount` for every
  // region of `regionType` in the company's resolved site path, floored (a
  // limit already at or below the floor is left unchanged — the constraint
  // only ever decreases, never raises to the floor).
  for (const constraint of state.activeConstraints) {
    if (constraint.kind.type !== 'hazard-limit-region-count'
        || constraint.target.kind !== 'company'
        || constraint.target.companyId !== company.id) continue;
    const { regionType, perCount, floor } = constraint.kind;
    const count = regionTypesForCount.filter(rt => rt === regionType).length;
    if (count === 0) continue;
    const prev = limit;
    let next = limit + perCount * count;
    if (perCount < 0 && next < floor) {
      next = Math.min(prev, floor);
    }
    limit = next;
    preRevealConstraintIds.push(constraint.id);
    logDetail(`Hazard limit modified by ${perCount * count} (${count}x ${regionType}, ${constraint.sourceDefinitionId as string}, floor ${floor}): ${prev} → ${limit}`);
  }

  // hazard-limit-region-name-match constraints (Anduin River tw-191 and the
  // "mountain-crossing" family, the "alternatively" no-tap mode): a flat,
  // one-time reduction when the company's destination site's *named* region
  // (its static `region` field, so this reads correctly regardless of
  // starter/region/Under-deeps movement type) is one of the constraint's
  // listed regions ("if the site moved to is in one of the regions listed
  // above"), floored the same way as `hazard-limit-region-count`.
  if (company.destinationSite) {
    const destDefForRegionMatch = defById(state, company.destinationSite.definitionId);
    const destRegionName = destDefForRegionMatch && isSiteCard(destDefForRegionMatch)
      ? destDefForRegionMatch.region
      : undefined;
    if (destRegionName) {
      for (const constraint of state.activeConstraints) {
        if (constraint.kind.type !== 'hazard-limit-region-name-match'
            || constraint.target.kind !== 'company'
            || constraint.target.companyId !== company.id) continue;
        const { regionNames, value, floor } = constraint.kind;
        if (!regionNames.includes(destRegionName)) continue;
        const prev = limit;
        let next = limit + value;
        if (value < 0 && next < floor) {
          next = Math.min(prev, floor);
        }
        limit = next;
        preRevealConstraintIds.push(constraint.id);
        logDetail(`Hazard limit modified by ${value} (destination region ${destRegionName} matches ${constraint.sourceDefinitionId as string}, floor ${floor}): ${prev} → ${limit}`);
      }
    }
  }

  // region-shortcut constraints (Ash Mountains tw-194 and its "movement
  // enhancer" family) still bound to this company at hazard-limit time: the
  // shortcut was NOT used for this move (a used shortcut removes the
  // constraint and injects the printed attack instead — see
  // `checkRegionShortcutUsage` in `handleRevealNewSite`), so the printed
  // "alternatively" clause applies if the company's resolved destination
  // region (the last entry of its site path) is one of the constraint's
  // named regions.
  {
    const destinationRegion = regionNames[regionNames.length - 1];
    if (destinationRegion) {
      for (const constraint of state.activeConstraints) {
        if (constraint.kind.type !== 'region-shortcut'
            || constraint.target.kind !== 'company'
            || constraint.target.companyId !== company.id) continue;
        const { pairs, hazardLimitReduction } = constraint.kind;
        const namedRegions = new Set(pairs.flat());
        if (!namedRegions.has(destinationRegion)) continue;
        const prev = limit;
        let next = limit + hazardLimitReduction.value;
        if (hazardLimitReduction.value < 0 && next < hazardLimitReduction.floor) {
          next = Math.min(prev, hazardLimitReduction.floor);
        }
        limit = next;
        preRevealConstraintIds.push(constraint.id);
        logDetail(`Hazard limit modified by ${hazardLimitReduction.value} (region-shortcut destination ${destinationRegion}, ${constraint.sourceDefinitionId as string}, floor ${hazardLimitReduction.floor}): ${prev} → ${limit}`);
      }
    }
  }

  // Apply site-rule hazard-limit-modifier from the destination site's effects.
  // Only for moving companies ("moving to this site" — non-moving companies stay).
  if (company.destinationSite) {
    const destDef = defById(state, company.destinationSite.definitionId);
    if (destDef && isSiteCard(destDef)) {
      for (const eff of destDef.effects ?? []) {
        if (eff.type === 'site-rule' && eff.rule === 'hazard-limit-modifier') {
          const prev = limit;
          limit += eff.value;
          logDetail(`Hazard limit modified by ${eff.value} (site-rule on ${destDef.name}): ${prev} → ${limit}`);
        }
      }
    }
  }

  // hazard-limit-environment effects: each in-play card whose `when` matches
  // this company adds its value to the company's hazard limit. The condition
  // is evaluated against a per-company context (size, hasWizard,
  // maxNonRangerMind, alignment, covert, regionNames — the last one lets an
  // environment name the regions it covers, Radagast the Tamer as-18:
  // "all companies moving in Southern Mirkwood … have their hazard limit
  // increased by one"). By default only moving companies count (Eyes of the
  // Shadow dm-56: "for each moving company"); an effect with
  // `appliesTo: "all"` also reaches stationary companies (The Great Eye
  // as-85: "against all companies"). A negative value with a `floor` never
  // reduces the limit below the floor — and never raises a limit already at
  // or below it ("decreased by one (to a minimum of two)").
  {
    const envContext = buildCompanyHazardContext(state, company, activeIndex, regionNames);
    for (const player of state.players) {
      for (const card of player.cardsInPlay) {
        const def = defById(state, card.definitionId);
        if (!def) continue;
        for (const eff of getCardEffects(def)) {
          if (eff.type !== 'hazard-limit-environment') continue;
          if ((eff.appliesTo ?? 'moving') === 'moving' && !company.destinationSite) {
            logDetail(`Hazard limit: ${def.name} applies to moving companies only — company is stationary, skipping`);
            continue;
          }
          if (eff.when && !matchesContext(eff.when, envContext)) continue;
          const prev = limit;
          let next = limit + eff.value;
          if (eff.value < 0 && eff.floor !== undefined && next < eff.floor) {
            next = Math.min(prev, eff.floor);
          }
          limit = next;
          logDetail(`Hazard limit modified by ${eff.value} (${def.name}${eff.floor !== undefined ? `, floor ${eff.floor}` : ''}): ${prev} → ${limit}`);
        }
      }
    }
  }

  // Company-bound movement restriction (Going Ever Under Dark ba-37): "if they
  // move with region movement … their hazard limit is reduced by one (to a
  // minimum of two)". CRF 22: the reduction only applies to a region-moving
  // company. Applied last so its floor governs the final value. The declared
  // movement type must be threaded in by the caller: at snapshot time
  // `state.phaseState` still holds the pre-declaration M/H state, whose
  // `movementType` is null.
  const movementType = declaredMovementType
    ?? (state.phaseState.phase === Phase.MovementHazard ? state.phaseState.movementType : null);
  if (company.destinationSite && movementType === MovementType.Region) {
    const owner = state.players[activeIndex];
    const hazardRestriction = companyMovementRestrictions(owner, company, state);
    if (hazardRestriction && hazardRestriction.hazardLimitModifier !== 0) {
      const prev = limit;
      limit = Math.max(hazardRestriction.hazardLimitFloor, limit + hazardRestriction.hazardLimitModifier);
      logDetail(`Hazard limit modified by ${hazardRestriction.hazardLimitModifier} (movement-restriction, floor ${hazardRestriction.hazardLimitFloor}): ${prev} → ${limit}`);
    }
  }

  // Belegaer (td-100): "the hazard limit is decreased by two to a minimum of
  // two" for the company using its sea-crossing special movement.
  if (company.specialMovement === 'belegaer') {
    const prev = limit;
    limit = Math.max(2, limit - 2);
    logDetail(`Hazard limit modified by -2 (Belegaer sea-crossing, floor 2): ${prev} → ${limit}`);
  }

  // Named-region crossing (Forod td-117, Harad td-121, Rhûn td-147): "the
  // hazard limit is decreased by two to a minimum of two" — same shape as
  // Belegaer above but the delta/floor are data on the granting card.
  if (company.specialMovement === 'named-region-crossing' && company.crossingHazardLimitDelta !== undefined) {
    const prev = limit;
    const floor = company.crossingHazardLimitFloor ?? 0;
    limit = Math.max(floor, limit + company.crossingHazardLimitDelta);
    logDetail(`Hazard limit modified by ${company.crossingHazardLimitDelta} (named-region-crossing, floor ${floor}): ${prev} → ${limit}`);
  }

  limit = Math.max(limit, 0);

  logDetail(`Hazard limit at reveal: ${limit}`);
  return { limit, preRevealConstraintIds };
}

/**
 * The company's running hazard limit at any point during its M/H phase.
 *
 * Equals the at-reveal snapshot ({@link MovementHazardPhaseState.hazardLimitAtReveal})
 * plus any `hazard-limit-modifier` constraints introduced *after* the
 * snapshot. Pre-reveal constraints are skipped because their value is
 * already folded into the snapshot.
 *
 * Per METD §5, post-reveal modifiers take effect for future hazard plays
 * in resolution order; they do not retroactively cancel hazards already
 * announced.
 */

/**
 * True when `player` (the moving/defending player) controls an in-play card
 * whose `cancel-manifestation-attacks` effect names `manifestId`. Backs a
 * Dragons "Roused" faction's "All attacks by manifestations of <Dragon> against
 * any of your companies are canceled" (Smaug Roused le-285): the faction's own —
 * or an opponent's same-chain — Ahunt region attack is skipped for this player.
 */
function playerCancelsManifestationAttacks(
  state: GameState,
  player: PlayerState,
  manifestId: string,
): boolean {
  for (const card of player.cardsInPlay) {
    const def = defById(state, card.definitionId);
    for (const effect of getCardEffects(def)) {
      if (effect.type === 'cancel-manifestation-attacks' && effect.manifestId === manifestId) return true;
    }
  }
  return false;
}

/**
 * Collect all ahunt-attack effects from both players' cardsInPlay that
 * match the current company's movement path. Returns an array of
 * { instanceId, effect } pairs, one per matching long-event.
 */
export function collectMatchingAhuntAttacks(
  state: GameState,
  mhState: MovementHazardPhaseState,
): { instanceId: CardInstanceId; effect: AhuntAttackEffect }[] {
  const pathNames = mhState.resolvedSitePathNames;
  const pathTypes = mhState.resolvedSitePath as readonly string[];

  // The moving (defending) player. A card that "has no effect on a minion
  // player" (noEffectOnMinion, e.g. Mordor in Arms dm-72) is skipped when
  // this player is a Ringwraith OR the Balrog — the same isMinionOrBalrog
  // reading the card's own faction-influence clause already uses.
  const movingPlayer = state.players[getPlayerIndex(state, state.activePlayer!)];
  const movingPlayerIsMinion = isMinionOrBalrog(movingPlayer);

  // Earth-tremors (dm-53): "Any company moving to or from an Under-deeps
  // site faces an attack…" — Under-deeps movement has no region path
  // (`pathNames`/`pathTypes` are empty), so an `ahunt-attack` flagged
  // `underDeepsMove` is matched independently below, gated on the company
  // actually being underway (`destinationSite` set — mirrors the
  // `company.destinationSite && !mhState.returnedToOrigin` guard
  // `findForcingEnvironment`'s caller uses for the sibling "moving to or
  // from" clause on The Way is Shut, dm-98).
  const movingCompany = movingPlayer.companies[mhState.activeCompanyIndex];
  const isCompanyMoving = movingCompany?.destinationSite != null;
  const underDeepsMove = isCompanyMoving && companyMovesUnderDeeps(state, movingCompany);

  if (pathNames.length === 0 && !underDeepsMove) return [];

  const inPlayNames = buildInPlayNames(state);
  const results: { instanceId: CardInstanceId; effect: AhuntAttackEffect }[] = [];

  for (const player of state.players) {
    for (const card of player.cardsInPlay) {
      const def = defById(state, card.definitionId);
      for (const effect of getCardEffects(def)) {
        if (effect.type !== 'ahunt-attack') continue;
        // "All attacks by manifestations of <Dragon> against any of your
        // companies are canceled" (Smaug Roused le-285): skip this Ahunt when
        // its source card is a manifestation whose chain the moving player has
        // named in a `cancel-manifestation-attacks` effect they control.
        const srcManifest = manifestIdOf(def);
        if (srcManifest !== undefined && playerCancelsManifestationAttacks(state, movingPlayer, srcManifest)) {
          logDetail(`Ahunt "${def?.name ?? card.definitionId}" is a manifestation of ${srcManifest} — canceled against ${movingPlayer.name}'s companies`);
          continue;
        }
        if (effect.noEffectOnMinion && movingPlayerIsMinion) {
          logDetail(`Ahunt "${def?.name ?? card.definitionId}" has no effect on minion player — skipping`);
          continue;
        }

        const extendedApplies = effect.extended
          && matchesCondition(effect.extended.when, { inPlay: inPlayNames } as Record<string, unknown>);

        const regionNames = extendedApplies && effect.extended
          ? [...effect.regionNames, ...(effect.extended.regionNames ?? [])]
          : [...effect.regionNames];
        const regionTypes = extendedApplies && effect.extended
          ? [...(effect.regionTypes ?? []), ...(effect.extended.regionTypes ?? [])]
          : [...(effect.regionTypes ?? [])];

        const nameMatch = regionNames.some(rn => pathNames.includes(rn));
        const typeMatch = regionTypes.some(rt => pathTypes.includes(rt));
        const underDeepsMatch = effect.underDeepsMove === true && underDeepsMove;

        // Trouble on All Borders (as-40): the matched region set is not
        // printed on the card — it is derived from the attached faction
        // target's own playability, so it is recomputed per source card
        // instance rather than read from `effect.regionNames`.
        let attachedFactionMatch = false;
        if (effect.regionsFromAttachedFaction) {
          const factionDef = attachedFactionDef(state, card.instanceId);
          if (factionDef) {
            const regions = factionPlayableRegionsAndAdjacent(state, factionDef);
            attachedFactionMatch = pathNames.some(n => regions.has(n));
          }
        }

        if (nameMatch || typeMatch || underDeepsMatch || attachedFactionMatch) {
          results.push({ instanceId: card.instanceId, effect });
        }
      }
    }
  }

  return results;
}

/**
 * Evaluate ahunt group rewards after all of a company's ahunt attacks have
 * resolved. For each source card that declared a `groupReward`, if **every**
 * ahunt attack it contributed to this company's order-effects step was defeated
 * (recorded in `mhState.ahuntGroupOutcomes`), the card is moved from play into
 * the moving (defending) player's kill pile — where a companion `mp-in-pile`
 * effect scores the reward MPs.
 *
 * Used by Mordor in Arms (dm-72): "If all three attacks are defeated by your
 * opponent, he receives this card in his MP pile and 2 kill MPs."
 */
function applyAhuntGroupRewards(
  state: GameState,
  mhState: MovementHazardPhaseState,
  matchingAhunts: { instanceId: CardInstanceId; effect: AhuntAttackEffect }[],
): GameState {
  const outcomes = mhState.ahuntGroupOutcomes ?? [];
  if (outcomes.length === 0) return state;

  // Group source instances that declared a reward, with the count of attacks
  // each contributed to this company's order-effects step.
  const rewardInstances = new Map<string, number>();
  for (const { instanceId, effect } of matchingAhunts) {
    if (!effect.groupReward?.toDefenderKillPile) continue;
    rewardInstances.set(instanceId as string, (rewardInstances.get(instanceId as string) ?? 0) + 1);
  }
  if (rewardInstances.size === 0) return state;

  const movingPlayerIndex = getPlayerIndex(state, state.activePlayer!);
  let nextState = state;

  for (const [instanceId, attackCount] of rewardInstances) {
    const instanceOutcomes = outcomes.filter(o => (o.instanceId as string) === instanceId);
    // Reward only when every contributed attack was faced AND all were defeated.
    if (instanceOutcomes.length < attackCount) continue;
    if (!instanceOutcomes.every(o => o.defeated)) {
      logDetail(`Ahunt group reward: not all attacks from ${instanceId} defeated — no reward`);
      continue;
    }

    // Locate the card in whichever player holds it in play.
    const ownerIndex = nextState.players.findIndex(p => p.cardsInPlay.some(c => (c.instanceId as string) === instanceId));
    if (ownerIndex === -1) continue;
    const card = nextState.players[ownerIndex].cardsInPlay.find(c => (c.instanceId as string) === instanceId)!;
    const cardRef = toCardInstance(card);
    logDetail(`Ahunt group reward: all attacks from "${cardName(nextState, card.definitionId, '?')}" defeated — moving to defending player's kill pile`);

    const players = nextState.players.map((p, idx) => {
      let np = p;
      if (idx === ownerIndex) np = { ...np, cardsInPlay: np.cardsInPlay.filter(c => (c.instanceId as string) !== instanceId) };
      if (idx === movingPlayerIndex) np = { ...np, killPile: [...np.killPile, cardRef] };
      return np;
    }) as unknown as typeof nextState.players;

    nextState = {
      ...nextState,
      players,
      // Drop any active constraints sourced from the removed card.
      activeConstraints: nextState.activeConstraints.filter(c => (c.source as string) !== instanceId),
    };
  }

  return nextState;
}

/**
 * True when a faction's own {@link Alignment} sits on the "minion" side
 * (Ringwraith or Balrog) rather than the "hero" side (Wizard — hero factions
 * carry `alignment: "wizard"`, never `"fallen-wizard"`). The faction-side
 * counterpart of {@link isMinionOrBalrog}, which reads a *player's*
 * alignment; used to compare a company's side against its attached faction
 * target's side (Trouble on All Borders as-40: "detainment if the company
 * and faction are both minion or both hero").
 */
function isMinionFactionAlignment(alignment: Alignment): boolean {
  return alignment === Alignment.Ringwraith || alignment === Alignment.Balrog;
}

/**
 * Construct the {@link CombatState} for one resolved ahunt-attack effect
 * against the given moving company. Shared by {@link handleOrderEffects}
 * (CoE step 4, replaying ongoing effects already in play) and
 * {@link triggerAhuntOnLongEventPlay} (a hazard long-event whose
 * `ahunt-attack` effect matches the company's path the instant it enters
 * play).
 */
function buildAhuntCombat(
  state: GameState,
  company: Company,
  instanceId: CardInstanceId,
  effect: AhuntAttackEffect,
): CombatState {
  const defId = resolveInstanceId(state, instanceId);
  const defName = defId ? cardName(state, defId, 'unknown') : 'unknown';

  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const hazardPlayerId = hazardPlayer(state).id;

  // Trouble on All Borders (as-40): "the same type as the faction" / "if the
  // company and faction are both minion or both hero" both read off the
  // card's attached faction target rather than static effect fields.
  const attachedFaction = effect.raceFromAttachedFaction || effect.detainmentMatchesAttachedFactionAlignment
    ? attachedFactionDef(state, instanceId)
    : undefined;
  const effectiveRace = effect.raceFromAttachedFaction && attachedFaction && isFactionCard(attachedFaction)
    ? attachedFaction.race
    : effect.race;

  const inPlayNames = buildInPlayNames(state);
  const ahuntBoostCtx = { companyId: company.id };
  const effectiveProwess = resolveAttackProwess(state, effect.prowess, inPlayNames, effectiveRace, false, undefined, ahuntBoostCtx);
  const effectiveStrikes = resolveAttackStrikes(state, effect.strikes, inPlayNames, effectiveRace, false, ahuntBoostCtx);

  const attackerChooses = resolveAttackerChoosesDefenders(
    state, effect.combatRules?.includes('attacker-chooses-defenders') ?? false, effectiveRace,
  );
  if (attackerChooses) {
    logDetail(`Ahunt attack has attacker-chooses-defenders`);
  }

  logDetail(`Ahunt combat initiated: ${defName} (${effect.strikes} strikes${effectiveStrikes !== effect.strikes ? ` → ${effectiveStrikes}` : ''}, ${effect.prowess} prowess${effectiveProwess !== effect.prowess ? ` → ${effectiveProwess}` : ''}) vs company ${company.id as string}`);

  const normalOverride = normalAttackOverride(state, state.players[activePlayerIndex]);
  return makeCombatState(state, {
    attackSource: { type: 'ahunt', longEventInstanceId: instanceId },
    companyId: company.id,
    defendingPlayerId: state.activePlayer!,
    attackingPlayerId: hazardPlayerId,
    strikesTotal: effectiveStrikes,
    strikeProwess: effectiveProwess,
    creatureBody: effect.body ?? null,
    creatureRace: effectiveRace,
    assignmentPhase: attackerChooses ? 'cancel-window' : 'defender',
    ...(attackerChooses ? { attackerChoosesDefenders: true } : {}),
    // Earth-tremors (dm-53): "faces an attack (cannot be canceled) … (weapons
    // do not modify prowess against these strikes)" — the same two
    // combat-rule tokens site automatic-attacks already read off
    // `combatRules` (`reducer-site.ts`, `site-repeated-attack.ts`), threaded
    // onto the ahunt combat here so `cancel-attack` legal actions are
    // suppressed (`uncancelable`) and weapon prowess bonuses are ignored
    // during strike resolution (`weaponsIneffective`).
    ...(effect.combatRules?.includes('cannot-be-canceled') ? { uncancelable: true } : {}),
    ...(effect.combatRules?.includes('weapons-ineffective') ? { weaponsIneffective: true } : {}),
    detainment: effect.detainmentAgainstMinion
      ? isMinionOrBalrog(state.players[activePlayerIndex]) && !normalOverride.defenderForcesNormalAttacks
      : effect.detainmentMatchesAttachedFactionAlignment && attachedFaction && isFactionCard(attachedFaction)
        ? isMinionOrBalrog(state.players[activePlayerIndex]) === isMinionFactionAlignment(attachedFaction.alignment)
          && !normalOverride.defenderForcesNormalAttacks
        : isDetainmentAttack({
          attackRace: effectiveRace,
          defendingAlignment: state.players[activePlayerIndex].alignment,
          ...normalOverride,
        }),
  });
}

/**
 * Handle the order-effects step (CoE step 4).
 *
 * Scans cardsInPlay for ahunt-attack long-events whose region lists
 * overlap the current company's movement path. Each matching ahunt
 * effect initiates a creature-like combat (one at a time, tracked by
 * ahuntAttacksResolved). After all ahunt combats are resolved,
 * transitions to draw-cards.
 */
export function handleOrderEffects(state: GameState, mhState: MovementHazardPhaseState): ReducerResult {
  const matchingAhunts = collectMatchingAhuntAttacks(state, mhState);

  if (mhState.ahuntAttacksResolved >= matchingAhunts.length) {
    // Foes Shall Fall (dm-59): after the Ahunts, the company faces an attack
    // from each creature held off to the side with one of its characters.
    const heldAttack = startNextHeldCreatureAttack(state, mhState);
    if (heldAttack) return heldAttack;
    // All ahunt attacks for this company are resolved. Evaluate any ahunt
    // group rewards (e.g. Mordor in Arms dm-72) before continuing.
    const rewardedState = applyAhuntGroupRewards(state, mhState, matchingAhunts);
    // Spread the fresh `mhState` argument (which carries hazardLimitAtReveal,
    // resolvedSitePath, step, etc.), NOT rewardedState.phaseState — in the
    // auto-advance path state.phaseState is stale (the updated mhState is passed
    // as an argument, never written back into state). applyAhuntGroupRewards
    // touches players/activeConstraints only, so phaseState from mhState is authoritative.
    const clearedMhState = { ...mhState, ahuntGroupOutcomes: [] };
    return transitionToDrawCards({ ...rewardedState, phaseState: clearedMhState }, clearedMhState);
  }

  const { instanceId, effect } = matchingAhunts[mhState.ahuntAttacksResolved];

  logDetail(`Order-effects: ahunt attack ${mhState.ahuntAttacksResolved + 1}/${matchingAhunts.length}`);

  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activePlayerIndex].companies[mhState.activeCompanyIndex];
  if (!company) {
    logDetail(`Order-effects: no active company — skipping ahunt`);
    return transitionToDrawCards(state, mhState);
  }

  const combat = buildAhuntCombat(state, company, instanceId, effect);

  return {
    state: {
      ...state,
      combat,
      phaseState: {
        ...mhState,
        ahuntAttacksResolved: mhState.ahuntAttacksResolved + 1,
      },
    },
  };
}

/**
 * Start-of-M/H recurring attack of a creature held off to the side with a
 * `held-creature-attack` hazard (Foes Shall Fall dm-59) borne by a character
 * in the active company: "Target character's company faces an attack from
 * creature at the start of each movement/hazard phase if creature is
 * playable." Each holder is handled once per company M/H phase (tracked in
 * `heldCreatureAttacksFaced`). "Playable" is the creature's ordinary keying
 * against this company's site path and site (`findCreatureKeyingMatches`, the
 * same check a play from hand uses); an unplayable creature simply does not
 * attack this phase and stays with its holder. Returns null once no holder
 * remains, so the caller proceeds to the Ahunt rewards / draw step. After the
 * combat ends, `autoAdvanceMHOrderEffects` re-enters `handleOrderEffects`.
 */
function startNextHeldCreatureAttack(state: GameState, mhState: MovementHazardPhaseState): ReducerResult | null {
  let working = state;
  let workingMh = mhState;
  for (;;) {
    const next = nextHeldCreatureAttack(working, workingMh);
    if (!next) {
      return workingMh === mhState ? null : handleOrderEffectsAfterHeld(working, workingMh);
    }
    workingMh = {
      ...workingMh,
      heldCreatureAttacksFaced: [...(workingMh.heldCreatureAttacksFaced ?? []), next.host.instanceId],
    };
    const creatureDef = defById(working, next.creature.definitionId);
    const creatureName = creatureDef?.name ?? (next.creature.definitionId as string);
    const activeIdx = getPlayerIndex(working, working.activePlayer!);
    const company = working.players[activeIdx].companies[workingMh.activeCompanyIndex];
    const matches = creatureDef && creatureDef.cardType === 'hazard-creature' && company
      ? findCreatureKeyingMatches(creatureDef, workingMh, working, company)
      : [];
    if (matches.length === 0) {
      logDetail(`Held creature "${creatureName}" (with ${cardName(working, next.host.definitionId)}) is not playable on company ${company ? (company.id as string) : '?'} — no attack this phase`);
      continue;
    }
    logDetail(`Held creature "${creatureName}" (with ${cardName(working, next.host.definitionId)}) attacks company ${company.id as string} at the start of its movement/hazard phase (keyed by ${matches[0].method} ${String(matches[0].value)})`);
    const lifted = liftHeldCreature({ ...working, phaseState: workingMh }, next.host.instanceId);
    const started = initiateHeldCreatureCombat(lifted, next.creature, next.host.instanceId, matches[0]);
    if (!started.combat) {
      // The attack was canceled outright on initiation (e.g. Hidden Haven):
      // never defeated, so the creature stays with its holder.
      logDetail(`Held creature "${creatureName}": attack did not start — returning it to its holder`);
      working = restoreHeldCreature(started, next.host.instanceId, next.creature);
      continue;
    }
    return { state: { ...started, phaseState: workingMh } };
  }
}

/**
 * Continue the order-effects step with the held-creature bookkeeping carried
 * forward when every remaining holder was skipped without an attack.
 */
function handleOrderEffectsAfterHeld(state: GameState, mhState: MovementHazardPhaseState): ReducerResult {
  return handleOrderEffects({ ...state, phaseState: mhState }, mhState);
}

/**
 * Trigger an ahunt-attack combat immediately when a hazard long-event
 * resolves into play mid-movement and its `ahunt-attack` effect matches the
 * currently active company's declared region path.
 *
 * CoE event rules: "the effects of a long-event are immediately implemented
 * when it is played." Step 4 (Establish Order of Ongoing Effects) only
 * replays ahunt-attack cards already in play *before* this company's
 * movement/hazard phase began; a card freshly played during Step 7 (Play
 * Hazards) of this very phase would otherwise sit dormant until some future
 * company's Step 4, even though the moving company is, right now, "moving
 * in" one of its keyed regions. Called after every long-event resolution
 * (see {@link resolveLongEvent} in chain-reducer.ts) — a no-op unless the
 * newly-played card actually introduces a fresh, unresolved match.
 */
export function triggerAhuntOnLongEventPlay(state: GameState): GameState {
  if (state.phaseState.phase !== Phase.MovementHazard || state.combat) return state;
  const mhState = state.phaseState;

  const activePlayerIndex = getPlayerIndex(state, state.activePlayer!);
  const company = state.players[activePlayerIndex]?.companies[mhState.activeCompanyIndex];
  if (!company) return state;

  const matchingAhunts = collectMatchingAhuntAttacks(state, mhState);
  if (mhState.ahuntAttacksResolved >= matchingAhunts.length) return state;

  const { instanceId, effect } = matchingAhunts[mhState.ahuntAttacksResolved];
  logDetail(`Long-event ahunt-attack matches the active company's path on play — triggering immediately`);
  const combat = buildAhuntCombat(state, company, instanceId, effect);

  return {
    ...state,
    combat,
    phaseState: {
      ...mhState,
      ahuntAttacksResolved: mhState.ahuntAttacksResolved + 1,
    },
  };
}

/**
 * Apply a resolved {@link resolveDrawModifier} result to a printed draw count.
 *
 * A `min` on a *reduction* floors how far the count can be pushed down; it is
 * never a grant. "…draws one less card to a minimum of one" (Smaug at Home
 * td-71) must not hand a draw to a company that had none to begin with — a
 * resource pool of 0 because no character has mind ≥ 3 (CoE 2.IV.v) stays 0 —
 * so a net negative adjustment is also clamped to the unmodified count.
 */
function applyDrawModifier(base: number, mod: { adjustment: number; min: number }): number {
  const adjusted = Math.max(mod.min, base + mod.adjustment);
  return mod.adjustment < 0 ? Math.min(base, adjusted) : adjusted;
}

/**
 * Transition from order-effects to draw-cards (CoE step 5).
 *
 * If the company is not moving, skip draws entirely and go to play-hazards.
 * Otherwise, compute the max draw counts from the appropriate site card:
 * - New site if moving to a non-haven
 * - Site of origin if moving to a haven
 *
 * The resource player may only draw if the company contains an avatar
 * (wizard/ringwraith with mind null) or a character with mind ≥ 3.
 *
 * The company may also be **gone**. An ahunt attack resolved during
 * order-effects can eliminate every character in the moving company, and the
 * company is removed with its last character — so by the time the step
 * advances, `activeCompanyIndex` addresses nothing. `handleOrderEffects` has
 * always known this: its `if (!company)` guard chose *this function* as the
 * recovery. It just could not survive being handed the condition it was called
 * to handle. A company that no longer exists is not moving, so it takes the
 * same branch a stationary one does, which is what that guard meant to reach.
 */
export function transitionToDrawCards(state: GameState, mhState: MovementHazardPhaseState): ReducerResult {
  const player = playerById(state, state.activePlayer)!;
  const company = player.companies[mhState.activeCompanyIndex];

  // Non-moving company — or no company left at all: skip draws entirely.
  if (!company?.destinationSite) {
    logDetail(`Movement/Hazard: ${company ? 'company not moving' : 'no active company'} `
      + `— skipping draw-cards → play-hazards`);
    return {
      state: {
        ...state,
        phaseState: {
          ...mhState,
          step: 'play-hazards' as const,
        },
      },
    };
  }

  // Determine which site card provides draw numbers
  const destDefId2 = company.destinationSite ? company.destinationSite.definitionId : undefined;
  const destDef = destDefId2 ? defById(state, destDefId2) : undefined;
  const originDef = company.currentSite ? defById(state, company.currentSite.definitionId) : undefined;

  // Use new site for non-haven destination, site of origin for haven destination.
  // MEWH §7: a Fallen-wizard always draws based on the site he moves *to*, even
  // when it is one of his Wizardhavens — the "draw from origin at a haven"
  // exception never applies to him.
  // MEBA: likewise for a Balrog player — "when one of your Balrog companies
  // moves to a site, you and your opponent draw cards based upon the site being
  // moved to. This applies even if moving to one of your Darkhavens."
  const movingToHaven = player.alignment !== 'fallen-wizard'
    && player.alignment !== 'balrog'
    && !!destDef && isSiteCard(destDef) && destDef.siteType === 'haven';
  const drawSite = movingToHaven ? originDef : destDef;

  let resourceDrawMax = 0;
  let hazardDrawMax = 0;

  if (drawSite && isSiteCard(drawSite)) {
    hazardDrawMax = drawSite.hazardDraws;

    // Resource player may only draw if company has an avatar or character with mind ≥ 3
    const hasEligibleCharacter = company.characters.some(charInstId => {
      const cDefId = resolveInstanceId(state, charInstId);
      if (!cDefId) return false;
      const def = defById(state, cDefId);
      if (!def || !isCharacterCard(def)) return false;
      return def.mind === null || def.mind >= 3;
    });

    if (hasEligibleCharacter) {
      resourceDrawMax = drawSite.resourceDraws;
    } else {
      logDetail(`No avatar or character with mind ≥ 3 — resource player cannot draw`);
    }
  }

  // Apply draw-modifier effects from company characters (e.g. Alatar reduces
  // hazard draws; Radagast adds one resource draw per Wilderness in the path)
  const sitePathCounts = {
    ...regionTypeCounts(mhState.resolvedSitePath),
    // Total number of regions in the site path (all types). Exposed so
    // effects can gate/scale on path length, e.g. A Short Rest (td-95):
    // "draw an extra card for each region less than four in its site path"
    // via the expression "4 - sitePath.regionCount".
    regionCount: mhState.resolvedSitePath.length,
  };
  // Expose the movement type so a draw-modifier can require an actual region
  // site path. A Short Rest only works for companies with a site path — never
  // under-deeps or special movement (CRF 22 ruling) — both of which resolve to
  // an empty path / movementType 'under-deeps' | 'special'.
  const drawContext: ResolverContext = {
    reason: 'draw-modifier',
    sitePath: sitePathCounts,
    movementType: mhState.movementType,
    // The moving company's own alignment, for "no effect on a minion
    // player" gating (In the Heart of his Realm dm-67) — mirrors the
    // `player.minion` context `force-return-to-origin`/`tap-sites-in-play`
    // already expose for the same clause on Foul Fumes (tw-36).
    player: { minion: isMinionOrBalrog(player) },
  };
  const allDrawEffects = company.characters.flatMap(charInstId => {
    const char = player.characters[charInstId];
    if (!char) return [];
    return collectCharacterEffects(state, char, drawContext);
  });
  // Draw-modifiers may also come from the moving player's own in-play
  // events/environments (resource long-events like A Short Rest td-95), not
  // just company characters. Collecting from the *active* player's cardsInPlay
  // scopes the bonus to their companies only — the opponent never benefits.
  const activePlayerIndex = state.players.findIndex(p => p.id === state.activePlayer);
  if (activePlayerIndex >= 0) {
    allDrawEffects.push(...collectPlayerInPlayEffects(state, activePlayerIndex, drawContext));
    // A draw-modifier that speaks of "each moving company" (Smaug at Home
    // td-71: "each moving company draws one less card") reaches across the
    // table: the hazard player holds the card, but it shrinks the *moving*
    // player's draws. Only modifiers that opt in with
    // `appliesTo: 'any-company'` are collected from the opponent — everything
    // else (A Short Rest, Radagast, Alatar) stays scoped to its own player's
    // companies.
    const opponentIndex = activePlayerIndex === 0 ? 1 : 0;
    const crossTable = collectPlayerInPlayEffects(state, opponentIndex, drawContext)
      .filter(({ effect }) => effect.type === 'draw-modifier' && effect.appliesTo === 'any-company');
    if (crossTable.length > 0) {
      logDetail(`draw-modifier: ${crossTable.length} opponent-sourced modifier(s) apply to any moving company`);
      allDrawEffects.push(...crossTable);
    }
  }
  const exprContext = drawContext as unknown as Record<string, unknown>;
  const hazardMod = resolveDrawModifier(allDrawEffects, 'hazard', exprContext);
  if (hazardMod.adjustment !== 0) {
    const before = hazardDrawMax;
    hazardDrawMax = applyDrawModifier(hazardDrawMax, hazardMod);
    logDetail(`draw-modifier: hazard draws ${before} → ${hazardDrawMax} (adjustment ${hazardMod.adjustment}, min ${hazardMod.min})`);
  }
  const resourceMod = resolveDrawModifier(allDrawEffects, 'resource', exprContext);
  if (resourceMod.adjustment !== 0) {
    const before = resourceDrawMax;
    resourceDrawMax = applyDrawModifier(resourceDrawMax, resourceMod);
    logDetail(`draw-modifier: resource draws ${before} → ${resourceDrawMax} (adjustment ${resourceMod.adjustment}, min ${resourceMod.min})`);
  }

  // Apply hazard-draw-multiplier constraints (e.g. Great-road doubles opponent
  // draws) — skipped when an in-play `cancel-card-effects` card names the
  // constraint's source card (Earth-tremors dm-53: "cancels the effects of
  // ... Great Road ...").
  for (const c of state.activeConstraints) {
    if (c.kind.type !== 'hazard-draw-multiplier') continue;
    if (c.target.kind !== 'company' || c.target.companyId !== company.id) continue;
    const sourceName = defById(state, c.sourceDefinitionId)?.name;
    if (isCardNameEffectCanceled(state, sourceName)) {
      logDetail(`hazard-draw-multiplier from "${sourceName}" suppressed by an in-play cancel-card-effects card`);
      continue;
    }
    const before = hazardDrawMax;
    hazardDrawMax = Math.round(hazardDrawMax * c.kind.multiplier);
    logDetail(`hazard-draw-multiplier: hazard draws ${before} → ${hazardDrawMax} (×${c.kind.multiplier} from ${c.sourceDefinitionId as string})`);
  }

  logDetail(`Movement/Hazard: order-effects done → draw-cards (resource max: ${resourceDrawMax}, hazard max: ${hazardDrawMax}, site: ${drawSite && isSiteCard(drawSite) ? drawSite.name : '?'})`);

  return {
    state: {
      ...state,
      phaseState: {
        ...mhState,
        step: 'draw-cards' as const,
        resourceDrawMax,
        hazardDrawMax,
        resourceDrawCount: 0,
        hazardDrawCount: 0,
        resourceCardsDrawn: 0,
      },
    },
  };
}

/**
 * Handle actions during the draw-cards step (CoE step 5).
 *
 * Both players draw simultaneously. Each gets `draw-cards` (count: 1)
 * to draw one card at a time. After the first mandatory draw, `pass`
 * becomes available to stop drawing early. Once a player has drawn
 * their max or passed, they are done. When both are done, advance
 * to play-hazards.
 */


/**
 * Handle actions during the draw-cards step (CoE step 5).
 *
 * Both players draw simultaneously. Each gets `draw-cards` (count: 1)
 * to draw one card at a time. After the first mandatory draw, `pass`
 * becomes available to stop drawing early. Once a player has drawn
 * their max or passed, they are done. When both are done, advance
 * to play-hazards.
 */
export function handleDrawCards(
  state: GameState,
  action: GameAction,
  mhState: MovementHazardPhaseState,
): ReducerResult {
  const isResourcePlayer = action.player === state.activePlayer;
  const actingIndex = getPlayerIndex(state, action.player);

  const drawnSoFar = isResourcePlayer ? mhState.resourceDrawCount : mhState.hazardDrawCount;
  const drawMax = isResourcePlayer ? mhState.resourceDrawMax : mhState.hazardDrawMax;
  const playerLabel = isResourcePlayer ? 'resource' : 'hazard';

  // Pass during deck exhaust exchange sub-flow: complete the exhaust
  if (action.type === 'pass' && state.players[actingIndex].deckExhaustPending) {
    logDetail(`Movement/Hazard draw-cards: ${playerLabel} player completed deck exhaust exchange`);
    const exhaustedState = completeDeckExhaust(state, actingIndex);

    // Rule 2.4: if this player had already reached their draw max before
    // the exhaust started (the reshuffle was triggered by the coincidental
    // last-card draw) and the other player is also done, the step must now
    // advance to play-hazards — completeDeckExhaust doesn't touch
    // phaseState, so without this the draw-cards step would silently offer
    // no actions to either player.
    const otherDone = otherPlayerDoneDrawing(exhaustedState, mhState, isResourcePlayer);

    if (drawnSoFar >= drawMax && otherDone) {
      logDetail(`Movement/Hazard draw-cards: both players done after exhaust → advancing to play-hazards`);
      return {
        state: {
          ...exhaustedState,
          phaseState: { ...mhState, step: 'play-hazards' as const },
        },
      };
    }

    return { state: exhaustedState };
  }

  if (action.type === 'pass') {
    logDetail(`Movement/Hazard draw-cards: ${playerLabel} player passed (drew ${drawnSoFar}/${drawMax})`);
    return advanceDrawCards(state, mhState, isResourcePlayer, drawMax);
  }

  if (action.type === 'deck-exhaust') {
    return { state: startDeckExhaust(state, actingIndex) };
  }

  if (action.type === 'exchange-sideboard') {
    return handleExchangeSideboard(state, action);
  }

  // Granted-action activation (e.g. River on a company that arrived this
  // M/H phase — the cancel window stays open through the draw-cards step).
  // Offered by the constraint pass-through in every step; must be routed,
  // never rejected.
  if (action.type === 'activate-granted-action') {
    return handleGrantActionApply(state, action);
  }

  if (action.type !== 'draw-cards' || action.count !== 1) {
    return { state, error: `Expected 'draw-cards' (count: 1), 'deck-exhaust', 'exchange-sideboard', or 'pass' during draw-cards step, got '${action.type}'` };
  }

  // Draw 1 card from play deck into hand
  const player = state.players[actingIndex];
  if (player.playDeck.length === 0) {
    logDetail(`Movement/Hazard draw-cards: ${playerLabel} player has no cards to draw`);
    return advanceDrawCards(state, mhState, isResourcePlayer, drawMax);
  }

  const drawnCard = player.playDeck[0];
  const drawnState = updatePlayer(state, actingIndex, p => ({
    ...p,
    hand: [...p.hand, drawnCard],
    playDeck: p.playDeck.slice(1),
  }));

  const newDrawCount = drawnSoFar + 1;
  logDetail(`Movement/Hazard draw-cards: ${playerLabel} player drew card ${newDrawCount}/${drawMax}`);

  let newMhState: MovementHazardPhaseState = {
    ...mhState,
    ...(isResourcePlayer
      ? { resourceDrawCount: newDrawCount, resourceCardsDrawn: (mhState.resourceCardsDrawn ?? 0) + 1 }
      : { hazardDrawCount: newDrawCount }),
  };

  // Shadow of Mordor (td-68) under Doors of Night: every resource card drawn
  // beyond the first lets the hazard player draw additional card(s). The
  // extra draws stay optional (`pass` is offered once a card has been drawn),
  // and re-open the hazard player's drawing even if they already finished.
  if (isResourcePlayer && (newMhState.resourceCardsDrawn ?? 0) > 1) {
    const extraHazardDraws = extraDrawHazardDrawBonus(state);
    if (extraHazardDraws > 0) {
      logDetail(`hazard-draw-per-extra-draw: hazard draws ${newMhState.hazardDrawMax} → ${newMhState.hazardDrawMax + extraHazardDraws}`);
      newMhState = { ...newMhState, hazardDrawMax: newMhState.hazardDrawMax + extraHazardDraws };
    }
  }

  // Rule 2.4: this draw may have emptied the play deck on the exact same
  // action that also reached drawMax. The exhaust/reshuffle must still run
  // before this step can be considered complete for this player — otherwise
  // the step silently advances to play-hazards with an empty, un-reshuffled
  // play deck (bug report: deck stuck at 0 across subsequent phases).
  const drawnPlayer = drawnState.players[actingIndex];
  const actingNeedsExhaust = drawnPlayer.playDeck.length === 0 && drawnPlayer.discardPile.length > 0;

  // If this player just hit their max, check if both are done
  if (newDrawCount >= drawMax && !actingNeedsExhaust) {
    const otherDone = otherPlayerDoneDrawing(drawnState, newMhState, isResourcePlayer);

    if (otherDone) {
      logDetail(`Movement/Hazard draw-cards: both players done → advancing to play-hazards`);
      return {
        state: {
          ...drawnState,
          phaseState: { ...newMhState, step: 'play-hazards' as const },
        },
      };
    }
  }

  return {
    state: {
      ...drawnState,
      phaseState: newMhState,
    },
  };
}

/**
 * Extra hazard draws granted for one resource card drawn beyond the first, by
 * every in-play `hazard-draw-per-extra-draw` effect (from either player's
 * cards) whose `when` holds against the names of cards in play — Shadow of
 * Mordor (td-68) gated on Doors of Night.
 */
function extraDrawHazardDrawBonus(state: GameState): number {
  let bonus = 0;
  let inPlayNames: readonly string[] | undefined;
  for (const player of state.players) {
    for (const card of player.cardsInPlay) {
      for (const effect of getCardEffects(defById(state, card.definitionId))) {
        if (effect.type !== 'hazard-draw-per-extra-draw') continue;
        if (effect.when) {
          inPlayNames ??= buildInPlayNames(state);
          if (!matchesCondition(effect.when, { inPlay: inPlayNames } as Record<string, unknown>)) continue;
        }
        bonus += effect.value;
      }
    }
  }
  return bonus;
}

/**
 * Whether the player other than the acting one is finished with the
 * draw-cards step. Reaching the draw max is not enough: a player whose
 * last draw emptied their play deck must still run (or is in the middle
 * of) the rule 2.4 exhaust sub-flow, and advancing to play-hazards while
 * that exchange window is open strands it — the sideboard exchange is
 * only offered during draw-cards (bug report: hazard player could not
 * exchange with their sideboard after the resource player passed).
 */
function otherPlayerDoneDrawing(
  state: GameState,
  mhState: MovementHazardPhaseState,
  isResourcePlayer: boolean,
): boolean {
  const reachedMax = isResourcePlayer
    ? mhState.hazardDrawCount >= mhState.hazardDrawMax
    : mhState.resourceDrawCount >= mhState.resourceDrawMax;
  if (!reachedMax) return false;
  const other = state.players.find(p => (p.id === state.activePlayer) !== isResourcePlayer);
  if (!other) return true;
  if (other.deckExhaustPending) return false;
  return !(other.playDeck.length === 0 && other.discardPile.length > 0);
}

/**
 * Mark a player as done drawing and advance to play-hazards if both are done.
 */


/**
 * Mark a player as done drawing and advance to play-hazards if both are done.
 */
export function advanceDrawCards(
  state: GameState,
  mhState: MovementHazardPhaseState,
  isResourcePlayer: boolean,
  drawMax: number,
): ReducerResult {
  // Mark this player as done by setting their draw count to max
  const newMhState = {
    ...mhState,
    ...(isResourcePlayer
      ? { resourceDrawCount: drawMax }
      : { hazardDrawCount: drawMax }),
  };

  const otherDone = otherPlayerDoneDrawing(state, newMhState, isResourcePlayer);

  if (otherDone) {
    logDetail(`Movement/Hazard draw-cards: both players done → advancing to play-hazards`);
    return {
      state: {
        ...state,
        phaseState: { ...newMhState, step: 'play-hazards' as const },
      },
    };
  }

  return {
    state: {
      ...state,
      phaseState: newMhState,
    },
  };
}

// handleMHWoundCorruptionCheck removed: wound corruption checks are
// now handled by `applyCorruptionCheckResolution` in
// `engine/pending-reducers.ts`.
