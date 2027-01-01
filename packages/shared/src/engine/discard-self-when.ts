/**
 * @module discard-self-when
 *
 * Post-action housekeeping for the `discard-self-when` card effect: an in-play
 * card that leaves play the moment a player-state condition holds — to its
 * controller's discard pile by default, or to their **hand** with
 * `to: "hand"`. The condition is evaluated against the card controller's
 * player-state context (the same `player.avatar` / `player.stagePoints` /
 * `player.factionCount` context used by the `play-condition`
 * `requires: "player-state"` gate), so an effect can express "stays in play
 * only while …".
 *
 * Used by Prophet of Doom (wh-106): "Discard if you have fewer than 5 factions
 * in play." — `{ "player.factionCount": { "$lt": 5 } }` — and by Last Child of
 * Ungoliant (le-153): "Return her to your hand if Shelob is played." —
 * `to: "hand"`, `{ "inPlayAnywhere": "Shelob" }`.
 *
 * Distinct from the play-condition (which gates *entry* to play); this gates
 * *remaining* in play and runs as a `postReduce` sweep after every action.
 *
 * The sweep covers bare cards in `cardsInPlay`, **items** attached to a
 * character (The White Wizard wh-36, a permanent-event played
 * `play-target: "character"` and filed under `CharacterInPlay.items`) and
 * **allies** attached to a character (Last Child of Ungoliant). Discards are
 * swept before returns, so a hand-return condition sees cards discarded by
 * their own `discard-self-when` in the same step as already gone.
 */
import type { GameState, CardInstance, PlayerState } from '../index.js';
import { Phase } from '../types/state-phases.js';
import { matchesCondition } from '../effects/index.js';
import { logDetail } from './legal-actions/log.js';
import { defById, toCardInstance, findCardEffect } from './reducer-utils.js';
import { buildPlayerStateContext } from './legal-actions/organization.js';

/** Where a `discard-self-when` card goes when its condition holds. */
type SelfWhenDestination = 'discard' | 'hand';

/**
 * Moves any in-play card carrying a `discard-self-when` effect whose condition
 * currently holds against its controller's player-state context out of play —
 * discard-pile cards first, then hand returns. Skipped during setup
 * (starting-stage cards must never be swept before the game proper begins).
 */
export function sweepDiscardSelfWhen(state: GameState): GameState {
  if (state.phaseState.phase === Phase.Setup) return state;
  return sweepSelfWhenTo(sweepSelfWhenTo(state, 'discard'), 'hand');
}

/** One pass of {@link sweepDiscardSelfWhen} for the effects bound for `to`. */
function sweepSelfWhenTo(state: GameState, to: SelfWhenDestination): GameState {
  let changed = false;
  const players = state.players.map((player): PlayerState => {
    const ctx = buildPlayerStateContext(state, player, player.id);
    const removed: CardInstance[] = [];
    const stays = (card: CardInstance): boolean => {
      const def = defById(state, card.definitionId);
      const effect = findCardEffect(def, 'discard-self-when');
      if (!effect || (effect.to ?? 'discard') !== to || !matchesCondition(effect.condition, ctx)) return true;
      logDetail(`discard-self-when: moving "${def?.name ?? (card.definitionId as string)}" to ${player.name}'s ${to} — condition holds`);
      removed.push(toCardInstance(card));
      return false;
    };

    const cardsInPlay = player.cardsInPlay.filter(stays);
    const characters = { ...player.characters };
    for (const charId of Object.keys(characters) as (keyof typeof characters)[]) {
      const char = characters[charId];
      const items = char.items.filter(stays);
      const allies = char.allies.filter(stays);
      if (items.length !== char.items.length || allies.length !== char.allies.length) {
        characters[charId] = { ...char, items, allies };
      }
    }

    if (removed.length === 0) return player;
    changed = true;
    return to === 'hand'
      ? { ...player, cardsInPlay, characters, hand: [...player.hand, ...removed] }
      : { ...player, cardsInPlay, characters, discardPile: [...player.discardPile, ...removed] };
  }) as unknown as GameState['players'];

  return changed ? { ...state, players } : state;
}
