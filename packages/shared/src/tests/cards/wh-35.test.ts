/**
 * @module wh-35.test
 *
 * Card test: The White Council (wh-35)
 * Type: hero-resource-event (permanent), Wizard alignment, non-unique. MP 1 (misc).
 *
 * Text: "Playable during your organization phase in your marshalling point
 * pile if your Wizard is in a Haven [{H}] and you have more marshalling points
 * than your opponent. Your opponent must be a Fallen-wizard or a Wizard.
 * Cannot be duplicated on a given turn."
 *
 * Effects:
 * | # | Effect Type                     | Notes                                                    |
 * |---|---------------------------------|----------------------------------------------------------|
 * | 1 | play-condition phase            | organization only                                        |
 * | 2 | play-condition player-state     | avatarSiteType haven AND mpLead > 0 AND opponent is a    |
 * |   |                                 | wizard / fallen-wizard                                   |
 * | 3 | duplication-limit turn, max 1   | marker recorded at declaration                           |
 * | 4 | mp-in-pile misc 1               | resolves into the player's MP pile (killPile), scores 1  |
 *
 * Playable: YES
 *
 * Fixtures: Gandalf (tw-156) is the player's Wizard avatar; Rivendell is the
 * Haven, Moria a non-Haven. Raw MP totals are seeded via `marshallingPoints`
 * (state built without `recompute`, so the seed stands until the first reduce).
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER,
  Phase, Alignment,
  buildTestState, resetMint,
  viableActions, playPermanentEventAndResolve,
  addToPile, mint, recomputeDerived,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
} from '../test-helpers.js';
import type { CardDefinitionId, CardInstance, PlayPermanentEventAction } from '../../index.js';

const THE_WHITE_COUNCIL = 'wh-35' as CardDefinitionId;
const GANDALF = 'tw-156' as CardDefinitionId;
const ARAGORN = 'tw-120' as CardDefinitionId;
const MINAS_MORGUL = 'le-390' as CardDefinitionId;

describe('The White Council (wh-35)', () => {
  beforeEach(() => resetMint());

  test('playable in organization when the Wizard is at a Haven and leads on MP vs a Wizard', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [GANDALF] }], hand: [THE_WHITE_COUNCIL], siteDeck: [MORIA], marshallingPoints: { character: 3 } },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MINAS_TIRITH, characters: [ARAGORN] }], hand: [], siteDeck: [LORIEN], marshallingPoints: { character: 2 } },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(1);
  });

  test('resolves into the marshalling point pile (not in play) and gives 1 misc MP', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [GANDALF] }], hand: [THE_WHITE_COUNCIL], siteDeck: [MORIA], marshallingPoints: { character: 3 } },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MINAS_TIRITH, characters: [ARAGORN] }], hand: [], siteDeck: [LORIEN], marshallingPoints: { character: 2 } },
      ],
    });
    const action = viableActions(state, PLAYER_1, 'play-permanent-event')[0].action as PlayPermanentEventAction;
    const after = playPermanentEventAndResolve(state, PLAYER_1, action.cardInstanceId);
    const p1 = after.players[RESOURCE_PLAYER];
    expect(p1.killPile.some(c => c.instanceId === action.cardInstanceId)).toBe(true);
    expect(p1.cardsInPlay.some(c => c.instanceId === action.cardInstanceId)).toBe(false);
    expect(p1.hand.some(c => c.instanceId === action.cardInstanceId)).toBe(false);
    expect(p1.marshallingPoints.misc).toBe(1);
  });

  test('cannot be duplicated on a given turn', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [GANDALF] }], hand: [THE_WHITE_COUNCIL, THE_WHITE_COUNCIL], siteDeck: [MORIA], marshallingPoints: { character: 3 } },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MINAS_TIRITH, characters: [ARAGORN] }], hand: [], siteDeck: [LORIEN], marshallingPoints: { character: 2 } },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(2);
    const action = viableActions(state, PLAYER_1, 'play-permanent-event')[0].action as PlayPermanentEventAction;
    const after = playPermanentEventAndResolve(state, PLAYER_1, action.cardInstanceId);
    // Player 1 still leads (1 misc MP vs 0) — only the turn limit blocks the second copy.
    expect(after.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(1);
    expect(after.players[RESOURCE_PLAYER].hand.some(c => c.definitionId === THE_WHITE_COUNCIL)).toBe(true);
    expect(viableActions(after, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('NOT playable when the Wizard is not at a Haven', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: MORIA, characters: [GANDALF] }], hand: [THE_WHITE_COUNCIL], siteDeck: [RIVENDELL], marshallingPoints: { character: 3 } },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MINAS_TIRITH, characters: [ARAGORN] }], hand: [], siteDeck: [LORIEN], marshallingPoints: { character: 2 } },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('NOT playable when the player has no Wizard in play (only a non-Wizard at the Haven)', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [THE_WHITE_COUNCIL], siteDeck: [MORIA], marshallingPoints: { character: 3 } },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MINAS_TIRITH, characters: [] }], hand: [], siteDeck: [LORIEN], marshallingPoints: { character: 2 } },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('NOT playable when MP are tied with the opponent', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [GANDALF] }], hand: [THE_WHITE_COUNCIL], siteDeck: [MORIA], marshallingPoints: { character: 2 } },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MINAS_TIRITH, characters: [ARAGORN] }], hand: [], siteDeck: [LORIEN], marshallingPoints: { item: 2 } },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('NOT playable when the player trails the opponent on MP', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [GANDALF] }], hand: [THE_WHITE_COUNCIL], siteDeck: [MORIA], marshallingPoints: { character: 1 } },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MINAS_TIRITH, characters: [ARAGORN] }], hand: [], siteDeck: [LORIEN], marshallingPoints: { item: 4 } },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('playable against a Fallen-wizard opponent', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [GANDALF] }], hand: [THE_WHITE_COUNCIL], siteDeck: [MORIA], marshallingPoints: { character: 3 } },
        { id: PLAYER_2, alignment: Alignment.FallenWizard, companies: [{ site: MINAS_TIRITH, characters: [] }], hand: [], siteDeck: [LORIEN], marshallingPoints: { character: 1 } },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(1);
  });

  test('NOT playable against a Ringwraith opponent', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [GANDALF] }], hand: [THE_WHITE_COUNCIL], siteDeck: [MORIA], marshallingPoints: { character: 3 } },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters: [] }], hand: [], siteDeck: [], marshallingPoints: { character: 1 } },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('NOT playable outside the organization phase', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.LongEvent,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [GANDALF] }], hand: [THE_WHITE_COUNCIL], siteDeck: [MORIA], marshallingPoints: { character: 3 } },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MINAS_TIRITH, characters: [ARAGORN] }], hand: [], siteDeck: [LORIEN], marshallingPoints: { character: 2 } },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('each copy in the marshalling point pile scores 1 miscellaneous marshalling point', () => {
    // The turn limit caps a player at one copy per turn, but copies accumulate
    // across turns: three in the pile are worth 3 misc MP (the printed value is
    // 1 per copy — the card data carried 0 and scored nothing before).
    let state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [GANDALF] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MINAS_TIRITH, characters: [ARAGORN] }], hand: [], siteDeck: [LORIEN] },
      ],
    });
    for (let i = 0; i < 3; i++) {
      const copy: CardInstance = { instanceId: mint(), definitionId: THE_WHITE_COUNCIL };
      state = addToPile(state, RESOURCE_PLAYER, 'killPile', copy);
    }
    state = recomputeDerived(state);
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(3);
  });
});
