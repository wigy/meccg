/**
 * @module discarded-hazard-removal
 *
 * The `remove-discarded-hazard` stored-card ability (Knowledge of the Enemy,
 * dm-147): "If stored, you may discard this card and force one non-unique
 * hazard to be removed from the game as you see your opponent discard it
 * through a mechanism of the game."
 *
 * There is no single call site for "a hazard reached its player's discard
 * pile" — resolved and canceled short-events, undefeated creatures, discarded
 * permanent/long-events and hand discards each get there independently — so,
 * like {@link module:hand-discard-recycle-trigger} (Enduring Tales), the
 * trigger is evaluated as a prev/next diff after every reducer step
 * ({@link applyDiscardedHazardRemovalOffers}, called from `postReduce`).
 *
 * A card counts as *visibly discarded* once it sits in its owner's discard
 * pile and is not on the chain of effects: the engine parks a declared short
 * event in the discard pile while it is still on the chain, so such a card is
 * only "discarded" once the chain resolves (or it is canceled). A hazard that
 * becomes visibly discarded this step, matches the effect's `filter`, and
 * belongs to the opponent of a player with a qualifying stored card opens a
 * `discarded-hazard-removal-offer` for that player.
 *
 * Accepting (`remove-hazard-from-game`) discards the stored card from the
 * marshalling point pile (its points are lost) and moves the hazard from the
 * opponent's discard pile to the opponent's out-of-play pile. One stored card
 * removes one hazard; if several hazards were discarded at once and the player
 * still has a stored copy, the offer is re-opened for the rest.
 */

import type { GameState, GameAction, PlayerId, PendingResolution, EvaluatedAction, CardInstanceId, PlayerState } from '../index.js';
import type { CardDefinition } from '../types/cards.js';
import type { RemoveDiscardedHazardEffect } from '../types/effects.js';
import { Phase } from '../types/state-phases.js';
import { getPlayerIndex } from '../state-utils.js';
import { matchesCondition } from '../effects/condition-matcher.js';
import type { ReducerResult } from './reducer-utils.js';
import { cardName, defById, findCardEffect, updatePlayer } from './reducer-utils.js';
import { dequeueResolution, enqueueResolution } from './pending.js';
import { cardsOnChain } from './hand-discard-trigger.js';
import { logDetail } from './legal-actions/log.js';

const HAZARD_CARD_TYPES: ReadonlySet<string> = new Set(['hazard-creature', 'hazard-event', 'hazard-corruption']);

/** The `remove-discarded-hazard` effect of a card definition, if any. */
function removalEffectOf(def: CardDefinition | undefined): RemoveDiscardedHazardEffect | undefined {
  return findCardEffect(def, 'remove-discarded-hazard');
}

/**
 * Instance ids of `player`'s genuinely stored cards (marshalling point pile
 * entries with `storedAtSite`) that carry a `remove-discarded-hazard` effect.
 */
export function storedHazardRemovers(state: GameState, player: PlayerState): CardInstanceId[] {
  return player.killPile
    .filter(c => c.storedAtSite && removalEffectOf(defById(state, c.definitionId)))
    .map(c => c.instanceId);
}

/** True when the hazard `def` satisfies the stored card's removal filter. */
function hazardQualifies(state: GameState, storedInstanceId: CardInstanceId, player: PlayerState, def: CardDefinition | undefined): boolean {
  if (!def || !HAZARD_CARD_TYPES.has(def.cardType)) return false;
  const stored = player.killPile.find(c => c.instanceId === storedInstanceId);
  const effect = stored ? removalEffectOf(defById(state, stored.definitionId)) : undefined;
  if (!effect) return false;
  return !effect.filter || matchesCondition(effect.filter, def as unknown as Record<string, unknown>);
}

/** Discard-pile instance ids of `player` that are not parked on the chain. */
function visibleDiscards(player: PlayerState, onChain: ReadonlySet<CardInstanceId>): Set<CardInstanceId> {
  return new Set(player.discardPile.map(c => c.instanceId).filter(id => !onChain.has(id)));
}

/**
 * Enqueues a `discarded-hazard-removal-offer` for each player holding a stored
 * `remove-discarded-hazard` card whose opponent visibly discarded at least one
 * qualifying hazard between `prev` and `next`.
 */
export function applyDiscardedHazardRemovalOffers(prev: GameState, next: GameState): GameState {
  if (next.phaseState.phase === Phase.Setup) return next;
  if (!next.players.some(p => storedHazardRemovers(next, p).length > 0)) return next;

  const prevOnChain = cardsOnChain(prev);
  const nextOnChain = cardsOnChain(next);
  let state = next;
  for (let pi = 0; pi < next.players.length; pi++) {
    const player = next.players[pi];
    const removers = storedHazardRemovers(next, player);
    if (removers.length === 0) continue;
    const oi = pi === 0 ? 1 : 0;
    const before = visibleDiscards(prev.players[oi], prevOnChain);
    const after = visibleDiscards(next.players[oi], nextOnChain);
    const fresh = next.players[oi].discardPile
      .filter(c => after.has(c.instanceId) && !before.has(c.instanceId))
      .filter(c => removers.some(r => hazardQualifies(next, r, player, defById(next, c.definitionId))))
      .map(c => c.instanceId);
    if (fresh.length === 0) continue;

    logDetail(`remove-discarded-hazard: ${next.players[oi].name} discarded ${fresh.map(id => cardName(next, next.players[oi].discardPile.find(c => c.instanceId === id)!.definitionId)).join(', ')} — offering ${player.name} to remove one from the game`);
    state = enqueueResolution(state, {
      source: null,
      actor: player.id,
      scope: { kind: 'phase', phase: state.phaseState.phase },
      kind: { type: 'discarded-hazard-removal-offer', hazardInstanceIds: fresh },
    });
  }
  return state;
}

/** The (stored card, hazard) pairs the actor may currently choose. */
function removalCandidates(
  state: GameState,
  actorIndex: number,
  hazardInstanceIds: readonly CardInstanceId[],
): { storedCardInstanceId: CardInstanceId; hazardInstanceId: CardInstanceId }[] {
  const player = state.players[actorIndex];
  const opponent = state.players[actorIndex === 0 ? 1 : 0];
  const out: { storedCardInstanceId: CardInstanceId; hazardInstanceId: CardInstanceId }[] = [];
  for (const hazardInstanceId of hazardInstanceIds) {
    const hazard = opponent.discardPile.find(c => c.instanceId === hazardInstanceId);
    if (!hazard) continue;
    const hazardDef = defById(state, hazard.definitionId);
    for (const storedCardInstanceId of storedHazardRemovers(state, player)) {
      if (hazardQualifies(state, storedCardInstanceId, player, hazardDef)) {
        out.push({ storedCardInstanceId, hazardInstanceId });
      }
    }
  }
  return out;
}

/** Legal actions for a queued `discarded-hazard-removal-offer`: `pass` plus one per pair. */
export function discardedHazardRemovalOfferActions(
  state: GameState,
  actor: PlayerId,
  top: PendingResolution,
): EvaluatedAction[] {
  if (top.kind.type !== 'discarded-hazard-removal-offer') return [];
  const actions: EvaluatedAction[] = [{ action: { type: 'pass', player: actor }, viable: true }];
  for (const c of removalCandidates(state, getPlayerIndex(state, actor), top.kind.hazardInstanceIds)) {
    actions.push({ action: { type: 'remove-hazard-from-game', player: actor, ...c }, viable: true });
  }
  return actions;
}

/**
 * Resolve a `discarded-hazard-removal-offer`. `pass` leaves the hazards
 * discarded; `remove-hazard-from-game` discards the stored card and moves the
 * chosen hazard to the opponent's out-of-play pile, re-opening the offer for
 * any remaining hazards while another stored copy is available.
 */
export function applyDiscardedHazardRemovalOfferResolution(
  state: GameState,
  rawAction: GameAction,
  top: PendingResolution,
): ReducerResult | null {
  if (top.kind.type !== 'discarded-hazard-removal-offer') return null;
  if (rawAction.type === 'pass') {
    logDetail('discarded-hazard-removal-offer: player declines — the hazards stay discarded');
    return { state: dequeueResolution(state, top.id) };
  }
  if (rawAction.type !== 'remove-hazard-from-game') {
    return { state, error: `Pending discarded-hazard-removal-offer requires 'remove-hazard-from-game' or pass, got '${rawAction.type}'` };
  }
  if (rawAction.player !== top.actor) {
    return { state, error: 'Wrong player for pending discarded-hazard-removal-offer' };
  }
  const kind = top.kind;
  const actorIndex = getPlayerIndex(state, rawAction.player);
  const opponentIndex = actorIndex === 0 ? 1 : 0;
  const legal = removalCandidates(state, actorIndex, kind.hazardInstanceIds).some(c =>
    c.storedCardInstanceId === rawAction.storedCardInstanceId && c.hazardInstanceId === rawAction.hazardInstanceId);
  if (!legal) return { state, error: 'discarded-hazard-removal-offer: that stored card cannot remove that hazard' };

  const stored = state.players[actorIndex].killPile.find(c => c.instanceId === rawAction.storedCardInstanceId)!;
  const hazard = state.players[opponentIndex].discardPile.find(c => c.instanceId === rawAction.hazardInstanceId)!;
  logDetail(`discarded-hazard-removal-offer: discarding stored ${cardName(state, stored.definitionId)} to remove ${cardName(state, hazard.definitionId)} from the game`);

  let next = updatePlayer(state, actorIndex, p => ({
    ...p,
    killPile: p.killPile.filter(c => c.instanceId !== stored.instanceId),
    discardPile: [...p.discardPile, { instanceId: stored.instanceId, definitionId: stored.definitionId }],
  }));
  next = updatePlayer(next, opponentIndex, p => ({
    ...p,
    discardPile: p.discardPile.filter(c => c.instanceId !== hazard.instanceId),
    outOfPlayPile: [...p.outOfPlayPile, { instanceId: hazard.instanceId, definitionId: hazard.definitionId }],
  }));
  next = dequeueResolution(next, top.id);

  const remaining = kind.hazardInstanceIds.filter(id => id !== hazard.instanceId);
  if (remaining.length > 0 && removalCandidates(next, actorIndex, remaining).length > 0) {
    logDetail('discarded-hazard-removal-offer: another stored copy may remove one of the remaining hazards');
    next = enqueueResolution(next, {
      source: null,
      actor: top.actor,
      scope: top.scope,
      kind: { type: 'discarded-hazard-removal-offer', hazardInstanceIds: remaining },
    });
  }
  return { state: next };
}
