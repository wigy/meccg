/**
 * @module played-card-popup
 *
 * Briefly pops up the face of a card the opponent just played, so it is
 * obvious *which* card changed the board (bug report b3a53307555466b0, game
 * mwro8q6q-396enh seq 157: the AI played Risky Blow on a strike and the only
 * trace was a line in the game log, leaving the player puzzled by the
 * defender's changed prowess).
 *
 * The opponent's own plays go straight to the screen; the local player's
 * plays are not popped up (they just chose the card from their hand).
 */

import type { CardDefinition, CardDefinitionId, CardInstanceId, GameAction } from '@meccg/shared';
import { createCardImageFromDefId } from './render-utils.js';

/**
 * Action types that play a card face-up from hand (or use one) whose identity
 * is public once played. Face-down plays (on-guard placement, agent hazards)
 * are deliberately absent so the popup never leaks hidden information.
 */
const POPUP_ACTION_TYPES: ReadonlySet<string> = new Set([
  'play-strike-event',
  'play-short-event',
  'play-hazard',
  'play-long-event',
  'play-permanent-event',
  'play-hero-resource',
  'play-minor-item',
  'cancel-attack',
  'cancel-strike',
  'dodge-strike',
  'halve-strikes',
  'enable-multi-strike-option',
]);

/** How long the popup stays fully visible before fading out. */
const POPUP_VISIBLE_MS = 2500;

/** Duration of the fade-out transition (see `.played-card-popup` in style.css). */
const POPUP_FADE_MS = 400;

/**
 * Resolve the definition ID of the card an opponent action played, or `null`
 * when the action is the local player's own, is not a face-up card play, or
 * the card's identity is unknown to this client.
 */
export function playedCardDefIdForPopup(
  action: GameAction,
  selfId: string,
  lookup: (id: CardInstanceId) => CardDefinitionId | undefined,
  cardPool: Readonly<Record<string, CardDefinition>>,
): CardDefinitionId | null {
  if ((action.player as string) === selfId) return null;
  if (!POPUP_ACTION_TYPES.has(action.type)) return null;
  const instanceId = (action as { cardInstanceId?: CardInstanceId }).cardInstanceId;
  if (!instanceId) return null;
  const defId = lookup(instanceId);
  if (!defId || !cardPool[defId as string]) return null;
  return defId;
}

/**
 * Show `defId`'s card image in a transient overlay that fades out on its own.
 * A newer popup replaces any one still showing.
 */
export function showPlayedCardPopup(
  defId: CardDefinitionId,
  cardPool: Readonly<Record<string, CardDefinition>>,
): void {
  const img = createCardImageFromDefId(defId, cardPool, 'played-card-popup-img');
  if (!img) return;
  document.getElementById('played-card-popup')?.remove();
  const popup = document.createElement('div');
  popup.id = 'played-card-popup';
  popup.className = 'played-card-popup';
  popup.appendChild(img);
  document.body.appendChild(popup);
  setTimeout(() => popup.classList.add('played-card-popup--fading'), POPUP_VISIBLE_MS);
  setTimeout(() => popup.remove(), POPUP_VISIBLE_MS + POPUP_FADE_MS);
}
