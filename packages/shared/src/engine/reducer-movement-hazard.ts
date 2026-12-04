/**
 * @module reducer-movement-hazard
 *
 * Movement/Hazard phase handlers for the game reducer. Covers company selection,
 * site revelation, hazard play, creature keying, on-guard placement, draw cards,
 * and hand reset sub-steps.
 */

import type { GameState, MovementHazardPhaseState, GameAction } from '../index.js';
import { getPlayerIndex, requirePhaseState } from '../state-utils.js';
import { Phase } from '../types/state-phases.js';
import { resolveHandSize } from './effects/index.js';
import { logDetail } from './legal-actions/log.js';
import type { ReducerResult } from './reducer-utils.js';
import { findById, removeById, updatePlayer, wrongActionType, playerById, defById, completeDeckExhaust, drawCardsExhausting, handleExchangeSideboard } from './reducer-utils.js';
import { isResourceEventCard } from '../types/cards.js';
import { handlePlayShortEvent, handlePlayResourceShortEvent, dispatchShortEventByCardType, handlePlayPermanentEvent } from './reducer-events.js';
import { handlePlayHazards, handlePlayHazardCard, advanceAfterCompanyMH, handleGangwaysOffer, handleExtraMHMoveOffer, handleAllyTapExtraMHOffer, handleCharacterTapExtraMHOffer } from './mh-hazard-play.js';
import { enterSetHazardLimitAndAutoAdvance, handleSelectCompany, handleRevealNewSite, handleUnderDeepsRoll, handleOrderEffects, handleDrawCards } from './mh-steps.js';
import { handleGrantActionApply } from './grant-action-apply.js';
import { underDeepsPreRollHazardPlays } from './legal-actions/movement-hazard.js';


/**
 * Handle actions during the Movement/Hazard phase.
 *
 * The phase begins with the 'select-company' step where the resource player
 * picks which company to handle next. After all companies are handled, the
 * phase advances to the Site phase.
 */
type MHHandler = (state: GameState, action: GameAction, mhState: MovementHazardPhaseState) => ReducerResult;

/**
 * The `under-deeps-roll` step. Before the resource player rolls, the hazard
 * player has a pre-roll window (The Reach of Ulmo dm-82: "May be played when
 * an Under-deeps site is revealed as a new site card (before the roll is
 * made)"): a `play-hazard` of a window card enters the chain through the
 * ordinary hazard-play path, and a `pass` declines. Either closes the window;
 * the roll itself is handled by {@link handleUnderDeepsRoll}, which
 * re-evaluates the required roll so a just-resolved modifier applies.
 */
function handleUnderDeepsRollStep(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.player !== state.activePlayer && (action.type === 'play-hazard' || action.type === 'pass')) {
    const offered = underDeepsPreRollHazardPlays(state, mhState);
    if (offered.length === 0) return { state, error: 'No Under-deeps pre-roll window is open' };
    const closed: MovementHazardPhaseState = { ...mhState, underDeepsPreRollWindowClosed: true };
    if (action.type === 'pass') {
      logDetail('Under-deeps pre-roll window: hazard player passes');
      return { state: { ...state, phaseState: closed } };
    }
    if (!offered.some(a => a.cardInstanceId === action.cardInstanceId)) {
      return { state, error: 'Card is not playable before the Under-deeps roll' };
    }
    logDetail('Under-deeps pre-roll window: hazard player plays a hazard before the roll');
    return handlePlayHazardCard({ ...state, phaseState: closed }, action, closed);
  }
  return handleUnderDeepsRoll(state, action, mhState);
}

/**
 * Per-step dispatch for the Movement/Hazard phase. Pending wound corruption
 * checks (Barrow-wight et al.) are intercepted by the unified
 * pending-resolution dispatcher before this table is consulted.
 */
const MH_STEP_HANDLERS: Readonly<Record<MovementHazardPhaseState['step'], MHHandler>> = {
  'select-company': handleSelectCompanyStep,
  'reveal-new-site': handleRevealNewSite,
  'under-deeps-roll': handleUnderDeepsRollStep,
  'set-hazard-limit': handleSetHazardLimit,
  'order-effects': handleOrderEffectsStep,
  'draw-cards': handleDrawCards,
  'play-hazards': handlePlayHazards,
  'reset-hand': handleResetHand,
  'gangways-offer': handleGangwaysOffer,
  'extra-mh-move-offer': handleExtraMHMoveOffer,
  'ally-tap-mh-offer': handleAllyTapExtraMHOffer,
  'character-tap-mh-offer': handleCharacterTapExtraMHOffer,
  'region-shortcut-attack': handleRegionShortcutAttackStep,
};

export function handleMovementHazard(state: GameState, action: GameAction): ReducerResult {
  const mhState = requirePhaseState(state, Phase.MovementHazard);
  const handler = MH_STEP_HANDLERS[mhState.step];
  if (!handler) return { state, error: `Unexpected step '${mhState.step as string}' in movement/hazard phase` };
  const result = handler(state, action, mhState);
  // Chains and pending resolutions open short-event response windows in
  // every step; if a rigid step handler rejected one, fall back to the
  // shared by-card-type dispatch so an advertised action is never refused.
  if (result.error && action.type === 'play-short-event') {
    logDetail(`M/H step '${mhState.step as string}' rejected play-short-event (${result.error}) — dispatching via shared short-event flow`);
    return dispatchShortEventByCardType(state, action);
  }
  // Rule 2.1.1 lets the active player play resource permanent-events during
  // any phase of their turn, and an open chain offers them as responses in
  // EVERY M/H step (chain.ts's resourceEventChainActions) — including rigid
  // pass-only steps like order-effects (q/2 bench seed 11400048: A More Evil
  // Hour ba-48 offered as a chain response during order-effects, rejected by
  // handleOrderEffectsStep). Route the rejected play exactly like the
  // short-event fallback above; handlePlayPermanentEvent pushes the card
  // onto the open chain.
  if (result.error && action.type === 'play-permanent-event') {
    logDetail(`M/H step '${mhState.step as string}' rejected play-permanent-event (${result.error}) — dispatching via the shared permanent-event flow`);
    return handlePlayPermanentEvent(state, action);
  }
  // The granted-action constraint pass-through (phase-less constraints like
  // River tw-84) offers `activate-granted-action` in every step too — same
  // engine-gap class, same fallback (select-company and reset-hand already
  // route it in-handler; this covers the rigid pass-only steps).
  if (result.error && action.type === 'activate-granted-action') {
    logDetail(`M/H step '${mhState.step as string}' rejected activate-granted-action (${result.error}) — dispatching via handleGrantActionApply`);
    return handleGrantActionApply(state, action);
  }
  return result;
}

/**
 * Auto-advance through the order-effects step.
 *
 * Called when the state lands on order-effects with no active combat —
 * specifically after each ahunt combat resolves — to immediately process
 * the next ahunt or transition to draw-cards without requiring a player pass.
 * Exported so reducer.ts can apply it as a post-combat-resolution hook.
 */
export function autoAdvanceMHOrderEffects(state: GameState, mhState: MovementHazardPhaseState): ReducerResult {
  logDetail(`Movement/Hazard: auto-advancing through order-effects (post-ahunt or initial entry)`);
  return handleOrderEffects(state, mhState);
}

/**
 * Handle the select-company step, plus the pass that closes a phase with no
 * company left to select.
 *
 * Rule 2.IV.1 skips the movement/hazard phase for a resource player with no
 * companies, and reducer-events applies that at the long-event → M/H
 * transition. It cannot apply it to a company that dissolves *after* the phase
 * has begun: the player's last character can fail a corruption check while the
 * phase sits at select-company, which leaves nothing to select and no way out —
 * `legal-actions/movement-hazard.ts` offers the pass, and it must be accepted
 * here or the engine would refuse an action it advertised as legal.
 *
 * `advanceAfterCompanyMH` finalizes the vanished company slot and, finding no
 * companies at all, skips the site phase too (rule 2.V.7) on to end-of-turn.
 * Mirror of the site phase's equivalent (reducer-site.ts).
 */
function handleSelectCompanyStep(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type === 'pass') {
    const player = playerById(state, state.activePlayer);
    const handled = new Set(mhState.handledCompanyIds);
    const unhandled = player ? player.companies.filter(c => !handled.has(c.id)) : [];
    if (unhandled.length > 0) {
      return { state, error: 'Cannot pass the movement/hazard phase while companies remain unhandled' };
    }
    logDetail('Movement/Hazard: no companies left to select → ending the phase (rule 2.IV.1)');
    return advanceAfterCompanyMH(state, mhState);
  }
  return handleSelectCompany(state, action, mhState);
}

/** @deprecated No longer reachable; set-hazard-limit is now auto-advanced. Kept for step dispatch map. */
function handleSetHazardLimit(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'pass') return wrongActionType(state, action, 'pass', 'set-hazard-limit step');
  return enterSetHazardLimitAndAutoAdvance(state, mhState);
}

/** Advance from the order-effects step once the hazard player passes. */
function handleOrderEffectsStep(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'pass') return wrongActionType(state, action, 'pass', 'order-effects step');
  return handleOrderEffects(state, mhState);
}

/**
 * Advance from the region-shortcut-attack window (Ash Mountains tw-194 and
 * its "movement enhancer" family) once its forced attack has resolved (this
 * step is only reached once `state.combat` is already clear — see
 * `legal-actions/movement-hazard.ts`), continuing straight to
 * set-hazard-limit exactly like `handleSetHazardLimit`.
 */
function handleRegionShortcutAttackStep(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'pass') return wrongActionType(state, action, 'pass', 'region-shortcut-attack step');
  return enterSetHazardLimitAndAutoAdvance(state, mhState);
}

/**
 * Whether every player has finished the reset-hand step: at or below hand
 * size and not in the middle of a deck-exhaust sideboard exchange.
 */
function resetHandComplete(state: GameState): boolean {
  return state.players.every((p, i) => !p.deckExhaustPending && p.hand.length <= resolveHandSize(state, i));
}

/**
 * Handle the reset-hand step: players with hand > HAND_SIZE must discard.
 * Each discard-card action removes one card. A player whose step-8 draw
 * exhausted their play deck first runs the exhaust sub-flow (CoE 2.4):
 * `exchange-sideboard` swaps cards, and `pass` completes the reshuffle and
 * resumes the draw up to hand size. Once both players are done, advance to
 * the next company or Site phase.
 */
function handleResetHand(
  state: GameState,
  action: GameAction,
  mhState: MovementHazardPhaseState,
): ReducerResult {
  // Granted-action activation (e.g. River: ranger taps to cancel the
  // constraint on an arriving company). CRF 22 gives the ranger's player
  // until the beginning of the site phase to tap, so the cancel window
  // must stay open through reset-hand — the last M/H step before Site.
  // The constraint pass-through offers this action in every step, so every
  // step handler must route it (engine gap class: an offered action must
  // never be rejected by the reducer).
  if (action.type === 'activate-granted-action') {
    return handleGrantActionApply(state, action);
  }

  // A short event may legally arrive during reset-hand — e.g. a
  // corruption-check-boost offered by a pending resolution whose resolver
  // delegates the play to the phase reducer. Dispatch it like the
  // organization phase does.
  if (action.type === 'play-short-event') {
    const player = playerById(state, action.player);
    const card = action.cardInstanceId ? player?.hand.find(c => c.instanceId === action.cardInstanceId) : undefined;
    const def = card ? defById(state, card.definitionId) : undefined;
    return isResourceEventCard(def)
      ? handlePlayResourceShortEvent(state, action)
      : handlePlayShortEvent(state, action);
  }

  if (action.type === 'exchange-sideboard') {
    return handleExchangeSideboard(state, action);
  }

  // Pass during the deck-exhaust exchange sub-flow: complete the reshuffle
  // and resume the step-8 draw from the new play deck.
  if (action.type === 'pass' && playerById(state, action.player)?.deckExhaustPending) {
    const playerIndex = getPlayerIndex(state, action.player);
    logDetail(`Reset-hand: player ${state.players[playerIndex].name} completed deck exhaust exchange`);
    let exhausted = completeDeckExhaust(state, playerIndex);
    const p = exhausted.players[playerIndex];
    const wanted = resolveHandSize(exhausted, playerIndex) - p.hand.length;
    if (wanted > 0) {
      const { state: afterDraw, drawnCards } = drawCardsExhausting(exhausted, playerIndex, wanted);
      logDetail(`Reset-hand: player ${p.name} resumes drawing ${drawnCards.length} card(s) from the reshuffled deck`);
      exhausted = updatePlayer(afterDraw, playerIndex, pl => ({ ...pl, hand: [...pl.hand, ...drawnCards] }));
    }
    if (resetHandComplete(exhausted)) {
      logDetail('Reset-hand: all players done after exhaust → advancing');
      return advanceAfterCompanyMH(exhausted, mhState);
    }
    return { state: exhausted };
  }

  // Pass is legal only when every player is already at hand size (the step
  // was entered with nothing to discard) — it simply advances.
  if (action.type === 'pass') {
    if (resetHandComplete(state)) {
      logDetail('Reset-hand: all players at hand size — advancing');
      return advanceAfterCompanyMH(state, mhState);
    }
    return { state, error: 'Cannot pass the reset-hand step while a hand exceeds the hand size' };
  }

  if (action.type !== 'discard-card') return wrongActionType(state, action, 'discard-card', 'reset-hand step');

  const playerIndex = getPlayerIndex(state, action.player);
  const player = state.players[playerIndex];
  const discardedCard = findById(player.hand, action.cardInstanceId);
  if (!discardedCard) return { state, error: 'Card not found in hand' };
  const newHand = removeById(player.hand, discardedCard.instanceId);

  const updatedState = updatePlayer(state, playerIndex, p => ({
    ...p,
    hand: newHand,
    discardPile: [...p.discardPile, discardedCard],
  }));

  logDetail(`Reset-hand: player ${player.name} discards 1 card (hand now ${newHand.length})`);

  // Check if both players are now at hand size
  if (resetHandComplete(updatedState)) {
    logDetail(`Reset-hand: all players at hand size → advancing`);
    return advanceAfterCompanyMH(updatedState, mhState);
  }

  return { state: updatedState };
}

/**
 * Advance to the next company's M/H sub-phase or to the Site phase
 * after the current company's step 8 is fully resolved.
 */

