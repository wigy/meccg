/**
 * @module held-ally
 *
 * Allies kept "off to the side" with a `held-ally-attack` hazard
 * permanent-event — Come at Need (as-25): "When this card is played, place
 * one ally from your hand 'off to the side' with it (the ally gives no
 * marshalling points). … If an opponent's company moves to a site where the
 * ally is playable, it faces a single-strike attack (with no type) with the
 * attributes of the ally, except the prowess is increased by 7. The attack is
 * detainment if the ally and the company are both minion or both hero; and
 * this card is discarded afterwards. If defeated, discard this card and place
 * the ally in your opponent's marshalling point pile—he receives the ally's
 * marshalling points as kill points."
 *
 * The ally is an ordinary set-aside card (`CardInPlay.setAsideHost`, placed by
 * the chain resolver via `play-set-aside-from-hand`). This module owns:
 *
 * - {@link startNextHeldAllyAttack} — the order-effects trigger (driven from
 *   `handleOrderEffects`, after Ahunts and held creatures);
 * - {@link settleHeldAllyAttack} — the after-attack disposal, called from both
 *   attack-teardown paths (normal finalization and cancellation).
 */

import type { GameState, CardInPlay, CombatState, MovementHazardPhaseState } from '../index.js';
import type { HeldAllyAttackEffect } from '../types/effects.js';
import { isAllyCard, isSiteCard } from '../types/cards.js';
import { getPlayerIndex, isMinionOrBalrog } from '../state-utils.js';
import { logDetail } from './legal-actions/log.js';
import { activeCompanyAt, cardName, defById, findCardEffect, isCardPlayableAtSiteDef, makeCombatState, toCardInstance, updatePlayer } from './reducer-utils.js';
import { normalAttackOverride } from './normal-attack-override.js';

/** The held ally (if any) currently kept off to the side with `host`. */
function heldAllyOf(state: GameState, ownerIdx: number, host: CardInPlay): CardInPlay | undefined {
  return state.players[ownerIdx].cardsInPlay.find(c =>
    c.setAsideHost === host.instanceId && isAllyCard(defById(state, c.definitionId)),
  );
}

/**
 * Start the next `held-ally-attack` against the active M/H company, or return
 * null when none remains. Each host is considered once per company
 * (`mhState.heldAllyAttacksFaced`); a host whose ally is not playable at the
 * company's new site — or whose company is not moving — is marked faced and
 * skipped. The attack is not a play and does not count against the hazard
 * limit.
 */
export function startNextHeldAllyAttack(
  state: GameState,
  mhState: MovementHazardPhaseState,
): { state: GameState } | null {
  const activeIdx = getPlayerIndex(state, state.activePlayer!);
  const hazardIdx = 1 - activeIdx;
  const { company } = activeCompanyAt(state, mhState.activeCompanyIndex);
  if (!company?.destinationSite || mhState.returnedToOrigin) return null;
  const siteDef = defById(state, company.destinationSite.definitionId);
  if (!siteDef || !isSiteCard(siteDef)) return null;

  let faced = mhState.heldAllyAttacksFaced ?? [];
  for (const host of state.players[hazardIdx].cardsInPlay) {
    if (host.setAsideHost !== undefined || faced.includes(host.instanceId)) continue;
    const hostDef = defById(state, host.definitionId);
    const effect = findCardEffect(hostDef, 'held-ally-attack');
    if (!effect) continue;
    faced = [...faced, host.instanceId];
    const ally = heldAllyOf(state, hazardIdx, host);
    const allyDef = ally ? defById(state, ally.definitionId) : undefined;
    if (!ally || !allyDef || !isAllyCard(allyDef)) {
      logDetail(`${hostDef!.name}: holds no ally — no attack`);
      continue;
    }
    if (!isCardPlayableAtSiteDef(allyDef, siteDef, state)) {
      logDetail(`${hostDef!.name}: ${allyDef.name} is not playable at ${siteDef.name} — no attack on company ${company.id as string}`);
      continue;
    }
    const combat = buildHeldAllyCombat(state, company.id, host, ally, effect);
    logDetail(`${hostDef!.name}: company ${company.id as string} moves to ${siteDef.name} where ${allyDef.name} is playable — attack (1 strike, ${combat.strikeProwess} prowess${combat.detainment ? ', detainment' : ''})`);
    return { state: { ...state, combat, phaseState: { ...mhState, heldAllyAttacksFaced: faced } } };
  }
  if (faced.length === (mhState.heldAllyAttacksFaced ?? []).length) return null;
  // Every remaining host was skipped — record them so the caller proceeds.
  return { state: { ...state, phaseState: { ...mhState, heldAllyAttacksFaced: faced } } };
}

/**
 * Build the single-strike, race-less attack of a held ally: the ally's body,
 * its printed prowess plus `effect.prowessBonus`. Detainment when the ally and
 * the defending company are on the same side (both minion or both hero),
 * unless the defender converts detainment attacks to normal.
 */
function buildHeldAllyCombat(
  state: GameState,
  companyId: import('../types/common.js').CompanyId,
  host: CardInPlay,
  ally: CardInPlay,
  effect: HeldAllyAttackEffect,
): CombatState {
  const allyDef = defById(state, ally.definitionId);
  const activeIdx = getPlayerIndex(state, state.activePlayer!);
  const defender = state.players[activeIdx];
  const attacker = state.players[1 - activeIdx];
  const prowess = (isAllyCard(allyDef) ? allyDef.prowess : 0) + effect.prowessBonus;
  const body = isAllyCard(allyDef) ? allyDef.body : null;
  const allyIsMinion = allyDef?.cardType === 'minion-resource-ally';
  const sameSide = allyIsMinion === isMinionOrBalrog(defender);
  const normalOverride = normalAttackOverride(state, defender, { companyId });
  return makeCombatState(state, {
    attackSource: { type: 'held-ally-attack', hostInstanceId: host.instanceId, allyInstanceId: ally.instanceId },
    companyId,
    defendingPlayerId: defender.id,
    attackingPlayerId: attacker.id,
    strikesTotal: 1,
    strikeProwess: prowess,
    creatureBody: body,
    assignmentPhase: 'defender',
    detainment: sameSide && !normalOverride.defenderForcesNormalAttacks,
  });
}

/**
 * After a held-ally attack ends (finalized or canceled):
 * - defeated → the host is discarded and the ally goes to the defending
 *   player's marshalling point pile (`killPile`), scoring its MP as kill
 *   points (`recompute-derived.ts`);
 * - otherwise, a detainment attack discards the host and the ally with it;
 * - otherwise both stay in play.
 * No-op for any other attack source, or when the host already left play.
 */
export function settleHeldAllyAttack(state: GameState, combat: CombatState, defeated: boolean): GameState {
  const src = combat.attackSource;
  if (src.type !== 'held-ally-attack') return state;
  const atkIdx = getPlayerIndex(state, combat.attackingPlayerId);
  const defIdx = getPlayerIndex(state, combat.defendingPlayerId);
  const host = state.players[atkIdx].cardsInPlay.find(c => c.instanceId === src.hostInstanceId);
  const ally = state.players[atkIdx].cardsInPlay.find(c => c.instanceId === src.allyInstanceId);
  if (!host) {
    logDetail(`Held ally attack: host ${src.hostInstanceId as string} already left play — nothing to settle`);
    return state;
  }
  const hostName = cardName(state, host.definitionId, '?');
  const allyName = ally ? cardName(state, ally.definitionId, '?') : '?';
  if (!defeated && !combat.detainment) {
    logDetail(`${hostName}: attack by ${allyName} not defeated — both stay in play`);
    return state;
  }
  const removeIds = new Set([host.instanceId as string, ...(ally ? [ally.instanceId as string] : [])]);
  let next = updatePlayer(state, atkIdx, p => ({
    ...p,
    cardsInPlay: p.cardsInPlay.filter(c => !removeIds.has(c.instanceId as string)),
    discardPile: [
      ...p.discardPile,
      toCardInstance(host),
      ...(ally && !defeated ? [toCardInstance(ally)] : []),
    ],
  }));
  if (defeated && ally) {
    next = updatePlayer(next, defIdx, p => ({ ...p, killPile: [...p.killPile, toCardInstance(ally)] }));
    logDetail(`${hostName}: attack by ${allyName} defeated — ${hostName} discarded, ${allyName} placed in the defending player's marshalling point pile (kill points)`);
  } else {
    logDetail(`${hostName}: detainment attack by ${allyName} over — ${hostName} discarded with ${allyName}`);
  }
  return next;
}
