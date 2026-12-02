/**
 * @module skip-next-untap
 *
 * One-shot `skip-next-untap` constraint interception (Fireworks dm-130,
 * Fled into Darkness ba-18): "The next time the character would otherwise
 * become untapped make him tapped instead and discard this card." Kept in a
 * leaf module so both the untap-phase reducer and the grant-action apply
 * subsystem (which `reducer-untap` itself imports) can share it without an
 * import cycle.
 */

import type { GameState } from '../types/state.js';
import type { CardInstanceId } from '../types/common.js';
import type { CardInstance } from '../types/state-cards.js';
import { logDetail } from './legal-actions/log.js';
import { toCardInstance, updatePlayer } from './reducer-utils.js';

/**
 * Whether a one-shot `skip-next-untap` constraint is active on the given
 * character, i.e. its next untap must be replaced by staying tapped.
 */
export function hasSkipNextUntap(state: GameState, characterId: CardInstanceId): boolean {
  return state.activeConstraints.some(
    c => c.target.kind === 'character'
      && c.target.characterId === characterId
      && c.kind.type === 'skip-next-untap',
  );
}

/**
 * Intercepts an attempt to set `characterId` to untapped outside of the
 * untap-phase sweep (e.g. a short event like And Forth He Hastened td-98
 * that untaps a character directly). If a one-shot `skip-next-untap`
 * constraint (Fireworks dm-130, Fled into Darkness ba-18) is active on the
 * character, the untap is intercepted here — the constraint is consumed
 * (removed) and its source card discarded to its owner's discard pile — so
 * the caller must leave the character tapped instead of applying the
 * requested untap. Returns `intercepted: false` (state unchanged) when no
 * such constraint applies, so the caller proceeds with the untap normally.
 */
export function interceptSkipNextUntap(
  state: GameState,
  characterId: CardInstanceId,
): { state: GameState; intercepted: boolean } {
  const constraint = state.activeConstraints.find(
    c => c.target.kind === 'character'
      && c.target.characterId === characterId
      && c.kind.type === 'skip-next-untap',
  );
  if (!constraint || constraint.kind.type !== 'skip-next-untap') return { state, intercepted: false };
  const cardInstanceId = constraint.kind.cardInstanceId;
  const ownerIndex = state.players.findIndex(p => (characterId as string) in p.characters);
  if (ownerIndex < 0) return { state, intercepted: false };

  logDetail(`skip-next-untap: intercepting untap of ${characterId as string} — stays tapped, discarding ${cardInstanceId as string}`);
  let discardedCard: CardInstance | undefined;
  let newState = updatePlayer(state, ownerIndex, p => {
    const cardsInPlay = p.cardsInPlay.filter(c => {
      if (c.instanceId !== cardInstanceId) return true;
      discardedCard = toCardInstance(c);
      return false;
    });
    const characters = Object.fromEntries(Object.entries(p.characters).map(([id, ch]) => {
      const items = ch.items.filter(item => {
        if (item.instanceId !== cardInstanceId) return true;
        discardedCard = toCardInstance(item);
        return false;
      });
      return [id, items.length === ch.items.length ? ch : { ...ch, items }];
    }));
    return {
      ...p,
      cardsInPlay,
      characters,
      discardPile: discardedCard ? [...p.discardPile, discardedCard] : p.discardPile,
    };
  });
  newState = {
    ...newState,
    activeConstraints: newState.activeConstraints.filter(c => c.id !== constraint.id),
  };
  return { state: newState, intercepted: true };
}
