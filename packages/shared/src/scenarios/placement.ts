/**
 * @module scenarios/placement
 *
 * Card-placement helpers shared by the scenario builder and the test harness:
 * the instance-id mint and the two placement primitives that put a card into
 * a player's hand or into play. They live in non-test code so scenarios and
 * tests build positions with one implementation; `tests/test-helpers-core.ts`
 * imports (and re-exports) them from here.
 */

import type { CardDefinitionId, CardInstanceId, CompanyId } from '../types/common.js';
import type { CardInPlay, GameState } from '../types/state.js';
import { CardStatus } from '../types/common.js';

let nextInstanceCounter = 1;

/** Mint a fresh `inst-N` CardInstanceId. Call {@link resetMint} between tests. */
export function mint(): CardInstanceId {
  return `inst-${nextInstanceCounter++}` as CardInstanceId;
}

/** Reset the instance counter so tests get deterministic IDs. */
export function resetMint(): void {
  nextInstanceCounter = 1;
}

/**
 * Consume and return the next number of the shared instance counter, for
 * callers that build ids with another prefix (e.g. `<playerId>-inst<N>` so
 * that `ownerOf` resolves to a given player).
 */
export function nextInstanceNumber(): number {
  return nextInstanceCounter++;
}

/**
 * Add a card (by definition ID) to a player's hand. Mints a new instance
 * (or uses `instanceId` when given — scenarios pass owner-prefixed ids) and
 * appends it.
 */
export function addCardToHand(
  state: GameState,
  playerIdx: number,
  defId: CardDefinitionId,
  instanceId: CardInstanceId = mint(),
): GameState {
  const card = { instanceId, definitionId: defId };
  const updated = { ...state.players[playerIdx], hand: [...state.players[playerIdx].hand, card] };
  const p0 = playerIdx === 0 ? updated : state.players[0];
  const p1 = playerIdx === 1 ? updated : state.players[1];
  return { ...state, players: [p0, p1] as unknown as typeof state.players };
}

/**
 * Append a CardInPlay entry to a player's `cardsInPlay` (e.g. a
 * permanent event). Mints a fresh `<playerId>-<n>` instance ID so
 * `ownerOf` resolves to the owning player. The counter starts
 * high (1000) to avoid colliding with IDs produced during initial state
 * setup. Pass `companyId` to bind the card to a specific company (e.g.
 * for testing CoE rule 2.07 — company permanent-events discarded when
 * the company loses all characters).
 */
export function addCardInPlay(state: GameState, ownerIdx: 0 | 1, defId: CardDefinitionId, companyId?: CompanyId): GameState {
  const ownerId = state.players[ownerIdx].id;
  const counter = 1000 + state.players[ownerIdx].cardsInPlay.length;
  const card: CardInPlay = {
    instanceId: `${ownerId as string}-${counter}` as CardInstanceId,
    definitionId: defId,
    status: CardStatus.Untapped,
    ...(companyId !== undefined ? { companyId } : {}),
  };
  const updated = { ...state.players[ownerIdx], cardsInPlay: [...state.players[ownerIdx].cardsInPlay, card] };
  const players = ownerIdx === 0 ? [updated, state.players[1]] : [state.players[0], updated];
  return { ...state, players: players as unknown as typeof state.players };
}
