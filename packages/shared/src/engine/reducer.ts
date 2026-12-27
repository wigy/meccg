/**
 * @module reducer
 *
 * The core game state reducer implementing the pure `(state, action) → state`
 * pattern. Every game mutation flows through {@link reduce}, which validates
 * the action, checks phase legality, and dispatches to the appropriate
 * phase handler.
 *
 * Phase-specific logic is split into dedicated modules:
 * - {@link module:reducer-utils} — shared utilities (cloning, dice, deck exhaust)
 * - {@link module:reducer-setup} — character/item draft, site selection, initiative
 * - {@link module:reducer-untap} — untap and hazard sideboard access
 * - {@link module:reducer-organization} — company management, movement planning
 * - {@link module:reducer-events} — permanent, short, and long event play
 * - {@link module:reducer-movement-hazard} — hazard play, creature keying, draws
 * - {@link module:reducer-site} — site entry, attacks, resource play, influence
 * - {@link module:reducer-end-of-turn} — discard, hand reset, game-end signal
 * - {@link module:reducer-free-council} — final corruption checks, scoring
 * - {@link module:reducer-combat} — strike assignment, resolution, body checks
 *
 * The reducer never mutates its input — it always returns a new state object
 * (or the original state plus an error string if the action was illegal).
 */

import type { GameState, GameAction, GameEffect, PlayerId } from '../index.js';
import { describeAttackLogEntry } from '../format-attack.js';
import { baseAttackEntry, newAttackLogEntries } from './attack-log.js';
import { Phase } from '../types/state-phases.js';
import { logHeading, logDetail } from './legal-actions/log.js';
import { recomputeDerived } from './recompute-derived.js';
import { sweepSuspendedShortEventConstraints } from './short-event-suspension.js';
import { applyManifestationCascade } from './manifestations.js';
import { handleChainAction } from './chain-reducer.js';
import { accrueRevealedInstances } from './visibility.js';
import { sweepSetAside } from './set-aside.js';
import { sweepPressGang } from './press-gang.js';
import { sweepNoBetterUseCaptures } from './no-better-use.js';
import { sweepFallenWizardSpecific } from './fallen-wizard-specific.js';
import { sweepGreatHuntDiscards } from './great-hunt.js';
import { sweepDiscardSelfWhen } from './discard-self-when.js';
import { sweepAlliesAwayFromHome } from './ally-home-haven.js';
import { sweepCvccCapture } from './cvcc-capture.js';
import { sweepDiscardSelfWhenCompany } from './company-composition.js';
import { sweepKeywordReplaced } from './keyword-replaced.js';
import { sweepSacrificeOfForm, sweepSacrificeOfFormReturn } from './sacrifice-of-form.js';
import { sweepOrphanedStoredCreatures } from './creature-storage.js';
import { sweepOrphanedHeldCreatures } from './held-creature.js';
import { applyNeverUntapsLock } from './never-untaps.js';
import { applySiteEntryProgress, sweepAllyBoundItems } from './site-entry-progress.js';

/**
 * Post-action housekeeping: sweep manifestation cascades (METD §4.2) and
 * orphaned "off to the side" cards (MEAS §1) whose host has left play, discard a
 * Fallen-wizard's wizard-specific stage cards once their avatar leaves (MEWH
 * §12), then re-derive aggregates so MP/influence totals reflect any cards
 * moved, then record any newly-revealed card identities from public locations.
 * `action` is the action that produced `state`; the hand-discard triggers use
 * it to tell a card *played* from hand apart from one *discarded* from hand.
 */
function postReduce(state: GameState, prevState?: GameState, action?: GameAction): GameState {
  // A More Evil Hour (ba-48): tap the card when the opponent just played a
  // card giving them 3+ marshalling points. Runs first, on the raw post-action
  // state, so the later sweeps/recompute see the tapped status.
  const tapped = prevState ? applyEvilHourTaps(prevState, state) : state;
  // Alliance of Free Peoples (as-45): discard the card when a matching faction
  // just left its controller's play area. Prev/next diff, so it runs on the raw
  // post-action state before the single-state sweeps and recompute below.
  const afterDiscardOnLeaves = clearOrphanedContainedBy(prevState ? applyDiscardOnCardLeaves(prevState, tapped) : tapped);
  // Black Horse (as-72): return the controller to hand when such an ally just
  // left play. Prev/next diff for the same reason as the sweep above.
  const afterLeaves = prevState ? applyReturnControllerOnLeave(prevState, afterDiscardOnLeaves) : afterDiscardOnLeaves;
  // Legendary Hoard (td-127): a hoarded at-home Dragon that just left play by
  // any path (combat defeat, the manifestation cascade below, a discard) is
  // pulled back and held inverted with the hoard. Runs right after the
  // cascade so a cascade-swept at-home is caught too.
  const afterCascade = applyManifestationCascade(afterLeaves);
  const afterHoardInversion = prevState ? invertHoardedDragons(prevState, afterCascade) : afterCascade;
  // Sack Over the Head (as-99): place captives, release them when the Troll
  // is wounded/leaves play, discard an empty host. Runs before sweepSetAside
  // so released captives are never discarded as orphans.
  const afterCvccCapture = sweepCvccCapture(prevState, afterHoardInversion);
  const swept = sweepAllyBoundItems(sweepTapAtSiteItems(sweepKeywordReplaced(sweepProhibitedCompanyEvents(sweepDiscardSelfWhenCompany(sweepDiscardSelfWhen(sweepGreatHuntDiscards(sweepFallenWizardSpecific(sweepNoBetterUseCaptures(sweepPressGang(sweepSetAside(discardOrphanedLongEventAttachedEvents(discardOrphanedFactionAttachedEvents(discardOrphanedPermanentEventAttachedTraps(discardOrphanedStoredAttachedEvents(discardOrphanedItemAttachedEvents(discardOrphanedConvertedAllyEvents(discardOrphanedAgentAttachedEvents(discardOrphanedSiteAttachedEvents(discardOrphanedControlledFactions(discardOrphanedHoards(sweepAlliesAwayFromHome(afterCvccCapture))))))))))))))))))))));
  // The Will of Sauron (tw-100): when the card retaining hazard long-events left
  // play this step, every hazard long-event goes with it. Runs *after* the
  // single-state sweeps so a retainer discarded by its own `discard-self-when`
  // (Doors of Night gone) is already absent from the state being compared.
  const afterRetention = prevState ? sweepRetainedHazardLongEvents(prevState, swept) : swept;
  // Echo of All Joy (td-110): when the card protecting an attached resource
  // long-event left play this step (its own `discard-self-when` /
  // `play-deck-exhausted` self-discard), the protected long-event goes with
  // it. Same prev/next-diff shape as the retention sweep above.
  const afterLongEventProtection = prevState ? sweepProtectedLongEventCascade(prevState, afterRetention) : afterRetention;
  // No News of Our Riding (le-211): an attack that just ended opens the
  // "immediately after his company faces …" resource play window for the
  // defending player. Another prev/next diff — every combat teardown path
  // (strikes resolved, canceled on the chain, canceled by tap) is covered by
  // the single `prev.combat → next.combat` transition.
  const afterAttackWindow = prevState ? enqueuePostAttackPlayOffers(prevState, afterLongEventProtection) : afterLongEventProtection;
  // Pale Dream-maker (dm-78): a corruption check for each card the bearer's
  // controller discards from hand during their own turn. Another prev/next
  // diff — hand discards happen through several independent code paths with
  // no single call site to instrument.
  const afterHandDiscardChecks = prevState
    ? applyHandDiscardCorruptionChecks(prevState, afterAttackWindow, action)
    : afterAttackWindow;
  // Enduring Tales (dm-125): offer to recycle a card either player just
  // discarded from hand to the top of their play deck instead of their
  // discard pile. Same prev/next hand→discardPile diff shape as the check
  // above, but scanning both players (the card text says "any player").
  const afterHandDiscardRecycleOffers = prevState
    ? applyHandDiscardRecycleOffers(prevState, afterHandDiscardChecks, action)
    : afterHandDiscardChecks;
  // Knowledge of the Enemy (dm-147): offer a player with a stored
  // `remove-discarded-hazard` card to remove a hazard their opponent just
  // discarded from the game. Prev/next discard-pile diff, like the above.
  const afterHazardRemovalOffers = prevState
    ? applyDiscardedHazardRemovalOffers(prevState, afterHandDiscardRecycleOffers)
    : afterHandDiscardRecycleOffers;
  // Sacrifice of Form (tw-321): once the attack it was played into has fully
  // ended (same prev/next `combat` diff as the after-attack window above),
  // discard the sacrificed Wizard and set his items aside.
  const afterSacrifice = prevState ? sweepSacrificeOfForm(prevState, afterHazardRemovalOffers) : afterHazardRemovalOffers;
  // Reverse direction: if a Wizard previously sacrificed this way is put back
  // into play by any means, reattach the host card and return his items.
  const afterSacrificeReturn = prevState ? sweepSacrificeOfFormReturn(prevState, afterSacrifice) : afterSacrifice;
  // Elven Rope (ba-34): rescue any creature whose storing item left play
  // through a path that didn't know to release it explicitly — see
  // `creature-storage.ts` for why this needs to be a generic prev/next diff.
  const afterStoredCreatureSweep = prevState
    ? sweepOrphanedStoredCreatures(prevState, afterSacrificeReturn)
    : afterSacrificeReturn;
  // To Get You Away (dm-92): discard the prisoner-taking permanent-event once
  // its agent attack ends without a capture (prev/next `combat` diff).
  const afterAgentPrisonerSweep = prevState
    ? sweepUnusedAgentPrisonerHost(prevState, afterStoredCreatureSweep)
    : afterStoredCreatureSweep;
  // Foes Shall Fall (dm-59): discard a held creature whose holder left play
  // through a path that didn't know about it (see `held-creature.ts`).
  const afterHeldCreatureSweep = prevState
    ? sweepOrphanedHeldCreatures(prevState, afterAgentPrisonerSweep)
    : afterAgentPrisonerSweep;
  // Endless Whispers (dm-54): a character bearing a `bearer-never-untaps`
  // card who just became untapped — by any of the many untap/heal paths — is
  // put back to tapped instead (prev/next status diff).
  const afterNeverUntaps = prevState
    ? applyNeverUntapsLock(prevState, afterHeldCreatureSweep)
    : afterHeldCreatureSweep;
  // Padding Feet (as-96): a `progress-on-site-entry` card advances
  // untapped → tapped → inverted when its bearer's company has just entered
  // its site (prev/next `siteEntered` edge).
  const afterSiteEntryProgress = prevState
    ? applySiteEntryProgress(prevState, afterNeverUntaps)
    : afterNeverUntaps;
  // Noose of the Sea (td-51): lift organization-phase resource short-event
  // constraints out of play for affected companies (and restore them once
  // the suspension lapses) — see `short-event-suspension.ts`.
  const afterSuspension = sweepSuspendedShortEventConstraints(afterSiteEntryProgress);
  // Legendary Hoard (td-127): a hoard that left play by a path unaware of its
  // held inverted Dragon releases the Dragon to the pile it was headed for.
  const afterHoardRelease = releaseInvertedDragons(prevState ? [prevState, afterHoardInversion] : [afterHoardInversion], afterSuspension);
  return accrueRevealedInstances(recomputeDerived(afterHoardRelease));
}

export type { ReducerResult } from './reducer-utils.js';
import type { ReducerResult } from './reducer-utils.js';
import { handleFetchFromPile, resolvePendingEffect, discardOrphanedControlledFactions, discardOrphanedSiteAttachedEvents, discardOrphanedAgentAttachedEvents, discardOrphanedConvertedAllyEvents, discardOrphanedItemAttachedEvents, discardOrphanedFactionAttachedEvents, discardOrphanedPermanentEventAttachedTraps, discardOrphanedStoredAttachedEvents, sweepProhibitedCompanyEvents, sweepTapAtSiteItems } from './reducer-utils.js';
import { applyTapDiscardInPlay } from './short-event-discard.js';
import { applyTapTakeItem } from './tap-take-item.js';
import { recordCardPlayed } from './card-play-prohibition.js';
import { rotateHoardsOnManifestationPlay, invertHoardedDragons, discardOrphanedHoards, releaseInvertedDragons } from './legendary-hoard.js';
import { topResolutionFor } from './pending.js';
import { applyEvilHourTaps } from './evil-hour.js';
import { applyDiscardedHazardRemovalOffers } from './discarded-hazard-removal.js';
import { applyDiscardOnCardLeaves, clearOrphanedContainedBy } from './discard-on-card-leaves.js';
import { applyReturnControllerOnLeave } from './return-controller-on-leave.js';
import { sweepRetainedHazardLongEvents } from './retain-hazard-long-events.js';
import { discardOrphanedLongEventAttachedEvents, sweepProtectedLongEventCascade } from './protected-long-event.js';
import { enqueuePostAttackPlayOffers } from './post-attack-play.js';
import { sweepUnusedAgentPrisonerHost } from './combat-hazard-play.js';
import { applyHandDiscardCorruptionChecks } from './hand-discard-trigger.js';
import { applyHandDiscardRecycleOffers } from './hand-discard-recycle-trigger.js';
import { applyResolution } from './pending-handlers.js';
import { applyPairResourceWithCof } from './pending-reducers.js';
import { handleSetup } from './reducer-setup.js';
import { handleUntap } from './reducer-untap.js';
import { handleOrganization } from './reducer-organization.js';
import { handleLongEvent } from './reducer-events.js';
import { handleMovementHazard, autoAdvanceMHOrderEffects } from './reducer-movement-hazard.js';
import { triggerAhuntOnLongEventPlay } from './mh-steps.js';
import { handleSite } from './reducer-site.js';
import { handleEndOfTurn, reshuffleCardFromHand, handleEarlyCouncilAction } from './reducer-end-of-turn.js';
import { applyBannedVsBalrogSwap } from './balrog-banned-swap.js';
import { handleFreeCouncil, endGame } from './reducer-free-council.js';
import { handleCombatAction, COMBAT_ACTION_TYPES } from './reducer-combat.js';
import { handleWithdrawSupport, updateWithdrawableSupport } from './withdraw-support.js';

/**
 * Applies a single game action to the current state.
 *
 * The reducer trusts that the action has already been validated upstream
 * by membership lookup against the legal-action set sent to the player.
 * It dispatches to the appropriate sub-state handler (chain, combat,
 * pending resolution, pending effect) before falling through to the
 * phase reducer.
 *
 * @param state - The current authoritative game state.
 * @param action - The player action to apply.
 * @returns A {@link ReducerResult} with the new state or an error.
 */
export function reduce(state: GameState, action: GameAction): ReducerResult {
  const result = reduceAction(state, action);
  if (result.error) return result;
  const next = updateWithdrawableSupport(state, rotateHoardsOnManifestationPlay(state, recordCardPlayed(state, result.state, action), action), action);
  return annotateAttackLog(state, { ...result, state: next });
}

/**
 * Attack-log bookkeeping run after every successful action (see
 * `attack-log.ts`):
 *
 * 1. When this action started a new attack (no combat before, or a combat
 *    with a different `attackSource`), give it a fresh log holding only the
 *    `'base'` snapshot — dropping any log inherited from a previous attack
 *    whose combat object was spread into the new one.
 * 2. Announce every entry appended by this action as a text notification,
 *    so chain-less attack changes (halve strikes, modify-attack, cancel by
 *    tap …) reach both players' game logs instead of only the server log.
 */
function annotateAttackLog(prev: GameState, result: ReducerResult): ReducerResult {
  const combat = result.state.combat;
  if (!combat) return result;
  // Structural comparison: some paths rebuild `attackSource` for the same attack.
  const isNewAttack = !prev.combat
    || (prev.combat.attackSource !== combat.attackSource
      && JSON.stringify(prev.combat.attackSource) !== JSON.stringify(combat.attackSource));
  const inheritedLog = isNewAttack && prev.combat?.attackLog !== undefined
    && combat.attackLog?.[0] === prev.combat.attackLog[0];
  let next = result.state;
  if (isNewAttack && (!combat.attackLog || inheritedLog)) {
    logDetail(`Attack log: new attack (${combat.attackSource.type}) — ${combat.strikesTotal} strikes, ${combat.strikeProwess} prowess, body ${combat.creatureBody ?? 'n/a'}`);
    next = { ...next, combat: { ...combat, attackLog: [baseAttackEntry(combat)] } };
  }
  const fresh = newAttackLogEntries(prev.combat, next.combat);
  if (fresh.length === 0) return next === result.state ? result : { ...result, state: next };
  const nameOf = (id: PlayerId): string | undefined => next.players.find(p => p.id === id)?.name;
  const notes: GameEffect[] = fresh.map(entry => ({
    effect: 'text-notification',
    message: describeAttackLogEntry(entry, next.cardPool, nameOf),
  }));
  for (const note of notes) logDetail(`Attack log: ${(note as { message: string }).message}`);
  return { ...result, state: next, effects: [...(result.effects ?? []), ...notes] };
}

/** Dispatches `action` to the handler for the current sub-state or phase. */
function reduceAction(state: GameState, action: GameAction): ReducerResult {
  logHeading(`Reducer: action '${action.type}' from player ${action.player as string} in phase '${state.phaseState.phase}'`);

  // Capture any public-pile identities present in the input state before
  // the handler runs. This matters when a card's public occupancy is
  // about to change mid-reducer (e.g. Marvels Told moves a publicly-known
  // Foolish Words from the opponent's cardsInPlay to their private
  // discard in a single action). The postReduce accrual would otherwise
  // only see the final state and miss the pre-action public tenure.
  state = accrueRevealedInstances(state);

  const phase = state.phaseState.phase;

  // Concede takes priority over everything else — chain, combat, pending
  // resolutions/effects — so a player is never stuck unable to end a match
  // they no longer want to play, regardless of what sub-state is active.
  // Not offered once the game is already over (see legal-actions/index.ts).
  if (action.type === 'concede') {
    logDetail(`${action.player as string} concedes — ending the game immediately`);
    const opponent = state.players.find(p => p.id !== action.player);
    if (!opponent) return { state, error: 'Cannot concede: no opponent found' };
    return commit(state, { state: endGame(state, { kind: 'concession', concededBy: action.player }, opponent.id) }, action);
  }

  // Agreed early Free Council handshake — like concede, a human-only
  // meta-action handled ahead of chain/combat/pending dispatch so the
  // opponent can answer a proposal from any sub-state without disturbing it.
  if (action.type === 'propose-early-council' || action.type === 'accept-early-council' || action.type === 'decline-early-council') {
    return commit(state, handleEarlyCouncilAction(state, action), action);
  }

  // Taking back a support tap (see withdraw-support.ts) — a human-only
  // meta-action valid in whatever sub-state the support was given in, so it
  // is handled ahead of chain/combat/pending dispatch like concede.
  if (action.type === 'withdraw-support') {
    return commit(state, handleWithdrawSupport(state, action), action);
  }

  // Chain of effects: dispatch chain-specific actions when a chain is active
  if (state.chain != null && (action.type === 'pass-chain-priority' || action.type === 'order-passives' || action.type === 'reveal-on-guard' || action.type === 'cancel-return-to-origin' || action.type === 'cancel-hazard-event' || action.type === 'counter-cancel-roll' || action.type === 'counter-cancel-attack')) {
    logDetail(`Chain active — dispatching '${action.type}' to chain reducer`);
    const chainResult = handleChainAction(state, action);
    if (chainResult.error) return chainResult;
    // A hazard long-event (e.g. Bairanax Ahunt td-4) may have just resolved
    // into play mid-movement, matching the active company's declared
    // region path — trigger its ahunt combat immediately rather than
    // waiting for some future company's order-effects step. No-op unless
    // a fresh, unresolved match was just introduced.
    return commit(state, { ...chainResult, state: triggerAhuntOnLongEventPlay(chainResult.state) }, action);
  }

  // Combat: dispatch combat-specific actions when combat is active.
  // The routable set (COMBAT_ACTION_TYPES) is derived from the combat handler
  // map in reducer-combat.ts, so it can never drift from the handlers. It
  // includes play-short-event so resource short-events played between or during
  // strike sequences (rule 3.iv / 3.iv.5) are routed to the combat handler
  // rather than the site-phase reducer, which cannot accept them while the
  // automatic-attacks step is active.
  // When a chain is active, play-short-event may be a hazard chain response
  // (e.g. Searching Eye canceling Concealment). Route these through the phase
  // handler, which distinguishes resource vs hazard events correctly.
  const isChainShortEvent = state.chain != null && (action.type === 'play-short-event' || action.type === 'play-permanent-event');
  // A pending resolution queued for the acting player takes precedence over
  // combat routing: while a resolution is on the stack (e.g. Scourge of Fire's
  // discard-one-company-item during a CvCC), the legal actions are its
  // resolution actions only. Some resolution actions share a type with a combat
  // handler (e.g. `discard-item-from-company`, used both by An Article Missing's
  // combat sub-phase and the discard-one-company-item resolution), so without
  // this guard such an action would be misrouted to the combat handler.
  const combatPendingTop = topResolutionFor(state, action.player);
  // A pending card effect (e.g. a resource event's fetch-to-deck queued as the
  // chain collapsed alongside a creature entry that started combat) must resolve
  // before combat routing — its `fetch-from-pile`/`pass` is dispatched by the
  // pending-effects gate below. Without this guard the pending fetch was skipped
  // by the combat `pass` branch and lost (Smoke Rings dm-159 "disappeared
  // without effect", game mrs06zup-du4wde seq 128).
  if (state.combat != null && state.pendingEffects.length === 0 && combatPendingTop === null && !isChainShortEvent && (COMBAT_ACTION_TYPES.has(action.type) || (action.type === 'pass' && (state.combat.phase === 'assign-strikes' || state.combat.phase === 'item-salvage' || state.combat.phase === 'resolve-strike' || state.combat.phase === 'trophy-offer' || state.combat.phase === 'creature-storage-offer' || state.combat.phase === 'cancel-prisoner-taking-choice')))) {
    logDetail(`Combat active — dispatching '${action.type}' to combat handler`);
    const combatResult = handleCombatAction(state, action);
    if (!combatResult.error) {
      let finalState = combatResult.state;
      let finalEffects = combatResult.effects;
      // After ahunt combat resolves, auto-advance through order-effects to the
      // next ahunt attack or draw-cards without requiring a player pass.
      if (!finalState.combat && finalState.phaseState.phase === Phase.MovementHazard) {
        const ps = finalState.phaseState;
        if (ps.step === 'order-effects') {
          const advResult = autoAdvanceMHOrderEffects(finalState, ps);
          if (!advResult.error) {
            finalState = advResult.state;
            finalEffects = [...(finalEffects ?? []), ...(advResult.effects ?? [])];
          }
        }
      }
      return commit(state, { state: finalState, effects: finalEffects }, action);
    }
    return combatResult;
  }

  // While a chain is declaring, responses (e.g. play-permanent-event,
  // play-short-event) flow to the phase handlers, which push them onto the
  // chain; pending effects/resolutions only regain priority once the chain
  // resolves — mirroring the dispatch order of computeLegalActions.
  const chainDeclaring = state.chain != null && state.chain.mode !== 'resolving';

  // Pending effects: resolve card effects awaiting player interaction.
  // Checked BEFORE pending resolutions to mirror computeLegalActions, which
  // offers the effect's fetch-from-pile/pass to the effect's actor even
  // while a pending resolution (e.g. a corruption check) is also queued —
  // the reducer must accept exactly what was offered.
  const pendingEffectActor = !chainDeclaring && state.pendingEffects.length > 0
    ? (state.pendingEffects[0].actor ?? state.activePlayer)
    : null;
  if (pendingEffectActor === action.player) {
    const effectResult = dispatchPendingEffect(state, action);
    if (effectResult) return effectResult;
  }

  // Pending resolutions: dispatch through the unified resolver before
  // delegating to the per-phase reducer. The handler is responsible for
  // dequeuing the resolution it consumes. Skipped while a chain is
  // declaring (see chainDeclaring above).
  const topResolution = chainDeclaring ? null : topResolutionFor(state, action.player);
  if (topResolution !== null) {
    logDetail(`Pending resolution active (${topResolution.kind.type}) — dispatching to applyResolution`);
    const resolutionResult = applyResolution(state, action, topResolution);
    if (resolutionResult !== null) return commit(state, resolutionResult, action);
    // Stub returned null — fall through to legacy phase reducer.
  }

  // Crown of Flowers (dm-121): pairing a resource with an in-play Crown of
  // Flowers is a non-blocking organization-phase action (not a pending
  // resolution), so it is dispatched here directly. Its legality is gated by
  // `cofPairResourceActions` in `legal-actions/organization.ts`.
  if (action.type === 'pair-resource-with-cof') {
    return commit(state, applyPairResourceWithCof(state, action), action);
  }

  // Cross-phase `reshuffle-card-from-hand` (e.g. Sudden Call, le-235):
  // dispatched before phase handlers so it works in every strategy step.
  if (action.type === 'reshuffle-card-from-hand') {
    const newState = reshuffleCardFromHand(state, action.player, action.cardInstanceId);
    if (newState === null) {
      return { state, error: `Card ${action.cardInstanceId as string} not found in ${action.player as string}'s hand` };
    }
    return commit(state, { state: newState }, action);
  }

  // Cross-phase `swap-banned-vs-balrog` (CoE 1.8.2 / rule 1.36): the rule
  // grants the trade "at any time", so like the reshuffle above it is
  // dispatched ahead of the phase handlers.
  if (action.type === 'swap-banned-vs-balrog') {
    return commit(state, applyBannedVsBalrogSwap(state, action.player, action.cardInstanceId, action.sideboardCardInstanceId), action);
  }

  // Pending effects whose actor is the opponent of the acting player were
  // handled above; any remaining fetch-from-pile/pass for a queued effect
  // still routes to the effect handler (legacy path for effects without an
  // explicit actor when the active player differs).
  if (state.pendingEffects.length > 0) {
    const effectResult = dispatchPendingEffect(state, action);
    if (effectResult) return effectResult;
  }

  // Dispatch to phase handler
  let result: ReducerResult;
  switch (phase) {
    case Phase.Setup:
      result = handleSetup(state, action);
      break;
    case Phase.Untap:
      result = handleUntap(state, action);
      break;
    case Phase.Organization:
      result = handleOrganization(state, action);
      break;
    case Phase.LongEvent:
      result = handleLongEvent(state, action);
      break;
    case Phase.MovementHazard:
      result = handleMovementHazard(state, action);
      break;
    case Phase.Site:
      result = handleSite(state, action);
      break;
    case Phase.EndOfTurn:
      result = handleEndOfTurn(state, action);
      break;
    case Phase.FreeCouncil:
      result = handleFreeCouncil(state, action);
      break;
    case Phase.GameOver: {
      if (action.type === 'finished') {
        const goState = state.phaseState;
        if (goState.finishedPlayers.includes(action.player as string)) {
          return { state, error: 'Already finished' };
        }
        return {
          state: {
            ...state,
            phaseState: {
              ...goState,
              finishedPlayers: [...goState.finishedPlayers, action.player as string],
            },
          },
        };
      }
      return { state, error: 'Game is over' };
    }
    default:
      return { state, error: `Unknown phase: ${String(phase satisfies never)}` };
  }

  // Recompute derived values (MPs, general influence) from ground truth
  // and increment the state sequence number for log tracking.
  // Clear reverseActions whenever the phase changes.
  result = commit(state, result, action);
  if (!result.error && result.state.phaseState.phase !== state.phaseState.phase) {
    result = { ...result, state: { ...result.state, reverseActions: [] } };
  }
  return result;
}

/**
 * Finishes a successful sub-handler step: runs {@link postReduce}
 * housekeeping against the pre-action state and bumps `stateSeq` for log
 * tracking. `action` is the action that produced `result`, for the
 * post-action triggers that must tell a played card from a discarded one.
 * Errors pass through untouched.
 */
function commit(prev: GameState, result: ReducerResult, action: GameAction): ReducerResult {
  if (result.error) return result;
  const recomputed = postReduce(result.state, prev, action);
  return { state: { ...recomputed, stateSeq: recomputed.stateSeq + 1 }, effects: result.effects };
}

/**
 * Routes an action answering the queued pending card effect (fetch from a
 * pile, tap-discard, tap-take, or pass) to its handler and commits the
 * result. Returns `null` for any other action type so the caller keeps
 * dispatching.
 */
function dispatchPendingEffect(state: GameState, action: GameAction): ReducerResult | null {
  if (action.type !== 'fetch-from-pile' && action.type !== 'tap-discard-in-play' && action.type !== 'tap-take-item' && action.type !== 'pass') return null;
  logDetail(`Pending effect active — dispatching '${action.type}' to effect handler`);
  switch (action.type) {
    case 'fetch-from-pile': return commit(state, handleFetchFromPile(state, action), action);
    case 'tap-discard-in-play': return commit(state, applyTapDiscardInPlay(state, action), action);
    case 'tap-take-item': return commit(state, applyTapTakeItem(state, action), action);
    case 'pass': return commit(state, resolvePendingEffect(state), action);
  }
}
