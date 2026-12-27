/**
 * @module reveal-character-attack
 *
 * The `reveal-character-attack` hazard short-event — Ride Against the Enemy
 * (as-36): "Playable on a company moving through a Wilderness if you have a
 * character in your hand. Reveal the character. A single-strike hazard
 * creature attack is made on the company with the attributes of the revealed
 * character, except the prowess is increased by 7. Other cards have no effect
 * on this attack. The attack is detainment if the revealed character and the
 * company are both minion or both hero. If defeated, place the character in
 * your opponent's marshalling point pile— he receives the character's
 * marshalling points as kill points. Otherwise, discard the character."
 *
 * The play itself (one `play-hazard` per character card in hand, carrying
 * `revealedCharacterInstanceId`) goes through the ordinary hazard short-event
 * path; the revealed character stays in hand while the event is on the chain.
 * This module owns the two halves that are specific to the attack:
 *
 * - {@link startRevealCharacterAttack} — called by the chain resolver when the
 *   short-event resolves: moves the character to the hazard player's discard
 *   pile and builds the combat;
 * - {@link settleRevealCharacterAttack} — called at combat finalization: a
 *   defeated attack moves the character into the defending player's kill pile
 *   (scored from its printed MP by `recompute-derived.ts`); otherwise it stays
 *   discarded.
 */

import type { GameState, CombatState } from '../index.js';
import type { CardInstanceId, CompanyId, PlayerId } from '../types/common.js';
import type { RevealCharacterAttackEffect } from '../types/effects.js';
import { isCharacterCard } from '../types/cards.js';
import { getPlayerIndex, isMinionOrBalrog } from '../state-utils.js';
import { logDetail } from './legal-actions/log.js';
import { cardName, defById, findById, makeCombatState, removeById, updatePlayer } from './reducer-utils.js';

/**
 * Resolve a `reveal-character-attack` short-event: move the revealed
 * character from `hazardPlayerId`'s hand to their discard pile and return the
 * state with the attack's combat set. Returns `null` (attack does not happen)
 * when the character is no longer in hand or is not a character card.
 *
 * The attack is built straight from the character's printed attributes —
 * 1 strike, prowess + `effect.prowessBonus`, its body and race — without the
 * in-play attack modifiers other creatures receive ("Other cards have no
 * effect on this attack"), so it is uncancelable and flagged
 * `otherCardsNoEffect`. Detainment iff the character and the defending
 * player are on the same side (both minion or both hero); a detainment
 * conversion granted by another card is likewise ignored.
 */
export function startRevealCharacterAttack(
  state: GameState,
  eventInstanceId: CardInstanceId,
  hazardPlayerId: PlayerId,
  characterInstanceId: CardInstanceId,
  companyId: CompanyId,
  effect: RevealCharacterAttackEffect,
): GameState | null {
  const hazardIdx = getPlayerIndex(state, hazardPlayerId);
  const defIdx = 1 - hazardIdx;
  const charCard = findById(state.players[hazardIdx].hand, characterInstanceId);
  const charDef = charCard ? defById(state, charCard.definitionId) : undefined;
  if (!charCard || !charDef || !isCharacterCard(charDef)) {
    logDetail(`reveal-character-attack: revealed character ${characterInstanceId as string} is no longer a character in hand — no attack`);
    return null;
  }
  const defender = state.players[defIdx];
  const prowess = charDef.prowess + effect.prowessBonus;
  const charIsMinion = charDef.cardType === 'minion-character';
  const companyIsMinion = isMinionOrBalrog(defender);
  const detainment = charIsMinion === companyIsMinion;

  let next = updatePlayer(state, hazardIdx, p => ({
    ...p,
    hand: removeById(p.hand, charCard.instanceId),
    discardPile: [...p.discardPile, charCard],
  }));
  const combat: CombatState = makeCombatState(next, {
    attackSource: { type: 'reveal-character-attack', eventInstanceId, characterInstanceId },
    companyId,
    defendingPlayerId: defender.id,
    attackingPlayerId: hazardPlayerId,
    strikesTotal: 1,
    strikeProwess: prowess,
    creatureBody: charDef.body,
    creatureRace: charDef.race,
    assignmentPhase: 'defender',
    detainment,
    uncancelable: true,
    otherCardsNoEffect: true,
  });
  logDetail(
    `reveal-character-attack: ${charDef.name} (${charIsMinion ? 'minion' : 'hero'}) attacks company ${companyId as string} — `
    + `1 strike, prowess ${charDef.prowess}+${effect.prowessBonus}=${prowess}, body ${charDef.body}, race ${charDef.race}, `
    + `${detainment ? 'detainment (same side as the company)' : 'normal (opposite side)'}; uncancelable, other cards have no effect`,
  );
  next = { ...next, combat };
  return next;
}

/**
 * After a `reveal-character-attack` combat ends: a defeated attack moves the
 * revealed character from the attacking player's discard pile into the
 * defending player's kill pile ("he receives the character's marshalling
 * points as kill points"); otherwise it stays discarded. No-op for any other
 * attack source.
 */
export function settleRevealCharacterAttack(state: GameState, combat: CombatState, defeated: boolean): GameState {
  const src = combat.attackSource;
  if (src.type !== 'reveal-character-attack') return state;
  const atkIdx = getPlayerIndex(state, combat.attackingPlayerId);
  const defIdx = getPlayerIndex(state, combat.defendingPlayerId);
  const charCard = findById(state.players[atkIdx].discardPile, src.characterInstanceId);
  if (!charCard) {
    logDetail(`reveal-character-attack: character ${src.characterInstanceId as string} no longer in the discard pile — nothing to settle`);
    return state;
  }
  const name = cardName(state, charCard.definitionId, '?');
  if (!defeated) {
    logDetail(`reveal-character-attack: attack by ${name} not defeated — ${name} stays discarded`);
    return state;
  }
  let next = updatePlayer(state, atkIdx, p => ({ ...p, discardPile: removeById(p.discardPile, charCard.instanceId) }));
  next = updatePlayer(next, defIdx, p => ({ ...p, killPile: [...p.killPile, charCard] }));
  logDetail(`reveal-character-attack: attack by ${name} defeated — ${name} placed in the defending player's marshalling point pile (kill points)`);
  return next;
}
