/**
 * @module sealed/play
 *
 * Who may play whom: a game is either sealed on both sides or on neither, and a
 * sealed deck must be legal and its pool unexpired. The opened cards of both
 * seats go to the game server, which checks the decks that are actually joined
 * against them.
 *
 * The format of a player is that of the deck they have selected for play.
 */

import { loadCardPool, validateDeck } from '@meccg/shared';
import type { CardDefinitionId, DeckList } from '@meccg/shared';
import { getCurrentDeck, isSealedDeckId } from '../players/store.js';
import { currentAiSealedWeek, loadAiSealedWeeks } from './ai-deck.js';
import { getSealedSession } from './store.js';

/** Opened cards by player name, as the game server takes them. */
export type SealedPools = Readonly<Record<string, readonly CardDefinitionId[]>>;

/** Whether two seats may play, and what the game server needs to know about them. */
export type Pairing =
  | { readonly ok: true; readonly sealedPools?: SealedPools }
  | { readonly ok: false; readonly error: string };

/** `deckId` a client sends to play against the AI's sealed deck of the week. */
export const AI_SEALED_DECK = 'sealed';

/** The stored id of one week's AI deck. Only the server uses it, to rejoin a game. */
const WEEK_PREFIX = `${AI_SEALED_DECK}:`;

/** Whether the player has their sealed deck selected for play. */
export function hasSealedDeckSelected(player: string): boolean {
  const deckId = getCurrentDeck(player);
  return deckId !== null && isSealedDeckId(player, deckId);
}

/** Every card the player has opened. */
function openedCards(player: string): readonly CardDefinitionId[] {
  const result = getSealedSession(player);
  return result.ok ? result.session.products.flatMap(p => p.cards ?? []) : [];
}

/** Why the player's sealed deck cannot be played, or null if it can. */
function sealedDeckProblem(player: string, now: Date): string | null {
  const result = getSealedSession(player, now);
  if (!result.ok || !result.session.deck) return 'sealed deck has not been built';
  if (result.session.expired) return 'sealed pool has expired';
  const errors = validateDeck(result.session.deck, loadCardPool(), { sealedPool: openedCards(player) });
  return errors.length > 0 ? `sealed deck is not legal yet (${errors[0].section}: ${errors[0].message})` : null;
}

/**
 * Check that two players may play each other with the decks they have selected.
 * `name` gives the name to use for a player in an error message.
 */
export function pairPlayers(player1: string, player2: string, name: (player: string) => string, now = new Date()): Pairing {
  const players = [player1, player2];
  const sealed = players.filter(hasSealedDeckSelected);
  if (sealed.length === 0) return { ok: true };
  if (sealed.length === 1) {
    const other = players.find(p => p !== sealed[0])!;
    return {
      ok: false,
      error: `${name(sealed[0])} has a sealed deck selected and ${name(other)} does not. Sealed decks only play each other.`,
    };
  }
  for (const player of players) {
    const problem = sealedDeckProblem(player, now);
    if (problem) return { ok: false, error: `${name(player)}’s ${problem}.` };
  }
  return { ok: true, sealedPools: sealedPoolsOf(player1, player2) };
}

/** The opened cards of two players who both have their sealed deck selected; undefined otherwise. */
export function sealedPoolsOf(player1: string, player2: string): SealedPools | undefined {
  if (!hasSealedDeckSelected(player1) || !hasSealedDeckSelected(player2)) return undefined;
  return { [player1]: openedCards(player1), [player2]: openedCards(player2) };
}

/** The AI's side of a sealed game. */
export interface AiSealedSeat {
  /** Names the week, so that a rejoined game keeps the deck it started with. */
  readonly id: string;
  readonly deck: DeckList;
  readonly sealedPools: SealedPools;
}

/** The AI's current sealed deck, or the one of the week named by a stored id. */
export function aiSealedSeat(player: string, aiName: string, storedId?: string): AiSealedSeat | null {
  const week = storedId === undefined
    ? currentAiSealedWeek()
    : loadAiSealedWeeks().find(w => WEEK_PREFIX + w.week === storedId);
  if (!week) return null;
  return {
    id: WEEK_PREFIX + week.week,
    deck: week.deck,
    sealedPools: { [player]: openedCards(player), [aiName]: week.products.flatMap(p => p.opened) },
  };
}

/** Whether an AI deck id stands for a sealed deck. */
export function isAiSealedDeckId(deckId: string): boolean {
  return deckId === AI_SEALED_DECK || deckId.startsWith(WEEK_PREFIX);
}

/**
 * Why the player may not start a game against the AI playing `aiDeckId`, or null.
 * A sealed deck plays the AI's current sealed deck, and nothing else does.
 */
export function aiGameProblem(player: string, aiDeckId: string, now = new Date()): string | null {
  if (!hasSealedDeckSelected(player)) {
    return isAiSealedDeckId(aiDeckId) || isSealedDeckId(player, aiDeckId)
      ? 'Sealed decks only play each other. Select your sealed deck first.' : null;
  }
  const problem = sealedDeckProblem(player, now);
  if (problem) return `Your ${problem}. See the Sealed page.`;
  if (aiDeckId !== AI_SEALED_DECK) return 'A sealed deck can only play the AI’s own sealed deck.';
  return currentAiSealedWeek() ? null : 'The AI has no sealed deck yet. Please try again later.';
}
