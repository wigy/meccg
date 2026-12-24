/**
 * @module tw-181.test
 *
 * Card test: Saruman (tw-181)
 * Type: hero-character (wizard)
 * Effects: 2 (grant-action saruman-use-palantir, grant-action saruman-fetch-spell)
 *
 * "Unique. May tap to use a Palantír he bears. At the beginning of your
 * end-of-turn phase, you may tap Saruman to take one spell card from
 * your discard pile to your hand."
 *
 * Tests:
 * 1. Palantír use: Saruman must tap to enable a Palantír he bears for the
 *    turn; the Palantír's own ability is unavailable until he does
 * 2. Spell fetch: during end-of-turn discard step, Saruman can tap to take
 *    a spell card from discard pile to hand (including permanent-event
 *    spells such as Sacrifice of Form)
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  Phase, CardStatus,
  SARUMAN, ARAGORN,
  WIZARDS_LAUGHTER, VANISHMENT, GLAMDRING,
  PALANTIR_OF_ORTHANC,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
  buildTestState, resetMint,
  viableActions, dispatch, makePlayDeck,
  getCharacter, RESOURCE_PLAYER,
} from '../test-helpers.js';
import type { ActivateGrantedAction, CardDefinitionId } from '../../index.js';

const SACRIFICE_OF_FORM = 'tw-321' as CardDefinitionId;

describe('Saruman (tw-181)', () => {
  beforeEach(() => resetMint());

  // ── Palantír use ───────────────────────────────────────────────────────


  /** Organization-phase state with untapped Saruman bearing Palantír of Orthanc. */
  function sarumanWithOrthanc(sarumanStatus: CardStatus = CardStatus.Untapped) {
    return buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [{ defId: SARUMAN, status: sarumanStatus, items: [PALANTIR_OF_ORTHANC] }] }],
          hand: [],
          playDeck: makePlayDeck(),
          discardPile: [GLAMDRING],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
  }

  function grantActions(state: ReturnType<typeof sarumanWithOrthanc>, actionId: string): ActivateGrantedAction[] {
    return viableActions(state, PLAYER_1, 'activate-granted-action')
      .map(ea => ea.action as ActivateGrantedAction)
      .filter(a => a.actionId === actionId);
  }

  test('Palantír of Orthanc cannot be used until Saruman taps to use it', () => {
    const state = sarumanWithOrthanc();
    expect(grantActions(state, 'palantir-fetch-discard')).toHaveLength(0);
    expect(grantActions(state, 'saruman-use-palantir')).toHaveLength(1);
  });

  test('tapping Saruman enables the Palantír he bears; using it leaves Saruman tapped', () => {
    const state = sarumanWithOrthanc();
    const afterTap = dispatch(state, grantActions(state, 'saruman-use-palantir')[0]);

    const saruman = getCharacter(afterTap, RESOURCE_PLAYER, SARUMAN);
    expect(saruman.status).toBe(CardStatus.Tapped);
    expect(saruman.items[0].status).toBe(CardStatus.Untapped);

    const palantirActions = grantActions(afterTap, 'palantir-fetch-discard');
    expect(palantirActions).toHaveLength(1);
    const afterUse = dispatch(afterTap, palantirActions[0]);
    const sarumanAfter = getCharacter(afterUse, RESOURCE_PLAYER, SARUMAN);
    expect(sarumanAfter.status).toBe(CardStatus.Tapped);
    expect(sarumanAfter.items[0].status).toBe(CardStatus.Tapped);
  });

  test('a tapped Saruman cannot tap to use a Palantír', () => {
    const state = sarumanWithOrthanc(CardStatus.Tapped);
    expect(grantActions(state, 'saruman-use-palantir')).toHaveLength(0);
    expect(grantActions(state, 'palantir-fetch-discard')).toHaveLength(0);
  });

  // ── Spell fetch (grant-action saruman-fetch-spell) ─────────────────────

  test('spell fetch action is available during end-of-turn discard step', () => {
    const state = buildTestState({
      phase: Phase.EndOfTurn,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [SARUMAN] }],
          hand: [],
          discardPile: [WIZARDS_LAUGHTER],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'activate-granted-action');
    const fetchActions = actions.filter(
      ea => (ea.action as ActivateGrantedAction).actionId === 'saruman-fetch-spell',
    );
    expect(fetchActions.length).toBe(1);
    expect((fetchActions[0].action as ActivateGrantedAction).targetCardId).toBeDefined();
  });

  test('spell fetch moves spell card from discard pile to hand and taps Saruman', () => {
    const state = buildTestState({
      phase: Phase.EndOfTurn,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [SARUMAN] }],
          hand: [],
          discardPile: [WIZARDS_LAUGHTER],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'activate-granted-action');
    const fetchAction = actions.find(
      ea => (ea.action as ActivateGrantedAction).actionId === 'saruman-fetch-spell',
    )!;

    const newState = dispatch(state, fetchAction.action);

    // Spell card moved to hand
    expect(newState.players[0].hand.length).toBe(1);
    expect(newState.players[0].hand[0].definitionId).toBe(WIZARDS_LAUGHTER);

    // Spell card removed from discard
    expect(newState.players[0].discardPile.length).toBe(0);

    // Saruman is now tapped
    const saruman = getCharacter(newState, RESOURCE_PLAYER, SARUMAN);
    expect(saruman.status).toBe(CardStatus.Tapped);
  });

  test('spell fetch generates one action per spell card in discard', () => {
    const state = buildTestState({
      phase: Phase.EndOfTurn,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [SARUMAN] }],
          hand: [],
          discardPile: [WIZARDS_LAUGHTER, VANISHMENT],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'activate-granted-action');
    const fetchActions = actions.filter(
      ea => (ea.action as ActivateGrantedAction).actionId === 'saruman-fetch-spell',
    );
    expect(fetchActions.length).toBe(2);
  });

  test('spell fetch can take Sacrifice of Form (a permanent-event spell) from discard', () => {
    const state = buildTestState({
      phase: Phase.EndOfTurn,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [SARUMAN] }],
          hand: [],
          discardPile: [SACRIFICE_OF_FORM],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'activate-granted-action');
    const fetchAction = actions.find(
      ea => (ea.action as ActivateGrantedAction).actionId === 'saruman-fetch-spell',
    );
    expect(fetchAction).toBeDefined();

    const newState = dispatch(state, fetchAction!.action);
    expect(newState.players[0].hand.map(c => c.definitionId)).toEqual([SACRIFICE_OF_FORM]);
    expect(newState.players[0].discardPile.length).toBe(0);
  });

  test('spell fetch not available when Saruman is tapped', () => {
    const state = buildTestState({
      phase: Phase.EndOfTurn,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [{ defId: SARUMAN, status: CardStatus.Tapped }] }],
          hand: [],
          discardPile: [WIZARDS_LAUGHTER],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'activate-granted-action');
    expect(actions.length).toBe(0);
  });

  test('spell fetch not available when no spell cards in discard', () => {
    const state = buildTestState({
      phase: Phase.EndOfTurn,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [SARUMAN] }],
          hand: [],
          discardPile: [GLAMDRING],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'activate-granted-action');
    expect(actions.length).toBe(0);
  });

  test('spell fetch not available during the organization phase', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [SARUMAN] }],
          hand: [],
          discardPile: [WIZARDS_LAUGHTER],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'activate-granted-action');
    const fetchActions = actions.filter(
      ea => (ea.action as ActivateGrantedAction).actionId === 'saruman-fetch-spell',
    );
    expect(fetchActions.length).toBe(0);
  });

  test('spell fetch not available for the hazard player', () => {
    const state = buildTestState({
      phase: Phase.EndOfTurn,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: LORIEN, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        {
          id: PLAYER_2,
          companies: [{ site: RIVENDELL, characters: [SARUMAN] }],
          hand: [],
          discardPile: [WIZARDS_LAUGHTER],
          siteDeck: [MINAS_TIRITH],
        },
      ],
    });

    const actions = viableActions(state, PLAYER_2, 'activate-granted-action');
    expect(actions.length).toBe(0);
  });
});
