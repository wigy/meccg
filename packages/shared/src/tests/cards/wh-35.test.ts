/**
 * @module wh-35.test
 *
 * Card test: The White Council (wh-35)
 * Type: hero-resource-event (permanent), Wizard alignment, not unique.
 * MP 1 (misc).
 *
 * Printed text:
 *   "Playable during your organization phase in your marshalling point pile
 *    if your Wizard is in a Haven [{H}] and you have more marshalling points
 *    than your opponent. Your opponent must be a Fallen-wizard or a Wizard.
 *    Cannot be duplicated on a given turn."
 *
 * Only the printed marshalling-point value is covered here: each copy in play
 * is worth 1 miscellaneous marshalling point (a bug report noted the card
 * scored nothing because the data carried MP 0).
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER,
  Phase, Alignment, CardStatus,
  buildTestState, resetMint,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
} from '../test-helpers.js';
import type { CardDefinitionId, CardInPlay, CardInstanceId } from '../../index.js';

const THE_WHITE_COUNCIL = 'wh-35' as CardDefinitionId;
const PALLANDO = 'tw-175' as CardDefinitionId;

describe('The White Council (wh-35)', () => {
  beforeEach(() => resetMint());

  test('each copy in play scores 1 miscellaneous marshalling point', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1, alignment: Alignment.Wizard,
          companies: [{ site: RIVENDELL, characters: [PALLANDO] }],
          hand: [], siteDeck: [MORIA],
          cardsInPlay: ['p1-901', 'p1-902', 'p1-903'].map((id): CardInPlay => ({
            instanceId: id as CardInstanceId, definitionId: THE_WHITE_COUNCIL, status: CardStatus.Untapped,
          })),
        },
        {
          id: PLAYER_2, alignment: Alignment.Wizard,
          companies: [{ site: MINAS_TIRITH, characters: [] }],
          hand: [], siteDeck: [LORIEN],
        },
      ],
    });
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(3);
  });
});
