/**
 * @module tw-297.test
 *
 * Card test: Palantír of Annúminas (tw-297)
 * Type: hero-resource-item (greater), alignment wizard, unique.
 * Marshalling Points: 3. Corruption Points: 2. Keywords: palantir.
 *
 * "Unique. Palantír. With its bearer able to use a Palantír, tap Palantír
 *  of Annúminas to search through your play deck and discard pile for a
 *  'sage only' card. Put this card in your hand. Reshuffle your play deck.
 *  Bearer makes a corruption check."
 *
 * Effects & engine support:
 * | # | Rule                                         | Mechanism                                                                 |
 * |---|-----------------------------------------------|---------------------------------------------------------------------------|
 * | 1 | Tap: fetch a "sage only" card to hand         | grant-action annuminas-fetch-sage-only, when bearer.canUsePalantir →       |
 * |   | from play deck / discard pile, reshuffle,     | enqueue-pending-fetch fetchFrom [deck, discard-pile] → hand, fetchShuffle, |
 * |   | bearer makes a corruption check               | filter keywords $includes sage-only, postCorruptionCheck                   |
 *
 * This is the card's own native ability; Palantír of Amon Sûl (tw-296,
 * certified) borrows the identical apply via its `amon-sul-use-annuminas`
 * grant-action, so the whole mechanism (`enqueue-pending-fetch` +
 * `sage-only` keyword tagging across the pool) is established precedent.
 * Note the ability has no sage requirement on the bearer — "sage only"
 * restricts the cards fetched, not who may tap the Palantír.
 *
 * Fixtures: Saruman (tw-181, Wizard/sage, may tap to use a Palantír — pre-enabled
 * via `enablePalantirUse`) bears
 * Annúminas. Aragorn II (tw-120, non-sage, no Palantír use) proves the
 * `bearer.canUsePalantir` gate; adding Align Palantír (tw-190, a
 * `can-use-palantir` play-flag carrier) proves a non-sage bearer may still
 * activate the ability. Far-sight (tw-238) and Ringlore (tw-318) are "Sage
 * only" resource events carrying the `sage-only` fetch keyword.
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER,
  Phase, CardStatus,
  CardDefinitionId,
  buildTestState, enablePalantirUse, resetMint,
  viableActions, dispatch, makePlayDeck,
  findCharInstanceId,
  ARAGORN, SARUMAN, RIVENDELL, MORIA,
  makeMHState, buildPalantirFetchState,
} from '../test-helpers.js';
import type { ActivateGrantedAction, GameState, SupportCorruptionCheckAction } from '../../index.js';
import { computeLegalActions } from '../../index.js';

const ANNUMINAS = 'tw-297' as CardDefinitionId;
const ALIGN_PALANTIR = 'tw-190' as CardDefinitionId; // grants can-use-palantir, no sage requirement of its own
const FAR_SIGHT = 'tw-238' as CardDefinitionId;       // "Sage only" resource event
const RINGLORE = 'tw-318' as CardDefinitionId;        // "Sage only" resource event
const LORIEN = 'tw-408' as CardDefinitionId;
const FIREWORKS = 'dm-130' as CardDefinitionId;       // "Playable on an untapped sage" — sage only per CRF
const WHEN_YOU_KNOW_MORE = 'dm-163' as CardDefinitionId; // "Playable on a sage"
const DRAGON_LORE = 'td-108' as CardDefinitionId;        // "Playable on a sage"
const WHEN_I_KNOW_ANYTHING = 'td-166' as CardDefinitionId; // "Playable on a sage"

/** Hero organization-phase state; PLAYER_1's company bears Annúminas. */
function buildOrgState(opts: {
  bearer?: CardDefinitionId;
  bearerItems?: CardDefinitionId[];
  playDeck?: CardDefinitionId[];
  discardPile?: CardDefinitionId[];
}): GameState {
  return enablePalantirUse(buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Organization,
    players: [
      {
        id: PLAYER_1,
        companies: [{
          site: MORIA,
          characters: [
            { defId: opts.bearer ?? SARUMAN, items: opts.bearerItems ?? [ANNUMINAS] },
          ],
        }],
        hand: [],
        siteDeck: [RIVENDELL],
        playDeck: opts.playDeck ?? makePlayDeck(),
        discardPile: opts.discardPile ?? [],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [] }], hand: [], siteDeck: [MORIA] },
    ],
  }), SARUMAN);
}

/** All viable `activate-granted-action` actions carrying the given action id. */
function grantActions(state: GameState, actionId: string): ActivateGrantedAction[] {
  return viableActions(state, PLAYER_1, 'activate-granted-action')
    .map(ea => ea.action as ActivateGrantedAction)
    .filter(a => a.actionId === actionId);
}

describe('Palantír of Annúminas (tw-297)', () => {
  beforeEach(() => resetMint());

  test('fetch grant-action is available when the bearer can use a Palantír', () => {
    const state = buildOrgState({});
    expect(grantActions(state, 'annuminas-fetch-sage-only').length).toBe(1);
  });

  test('fetch grant-action is NOT available when the bearer cannot use a Palantír', () => {
    const state = buildOrgState({ bearer: ARAGORN });
    expect(grantActions(state, 'annuminas-fetch-sage-only').length).toBe(0);
  });

  test('a non-sage bearer may activate it — "sage only" restricts the fetched card, not the user', () => {
    // Align Palantír grants can-use-palantir with no sage requirement of its
    // own; Aragorn (not a sage) bears it plus the Palantír.
    const state = buildOrgState({ bearer: ARAGORN, bearerItems: [ANNUMINAS, ALIGN_PALANTIR] });
    expect(grantActions(state, 'annuminas-fetch-sage-only').length).toBe(1);
  });

  test('fetch grant-action is NOT available when the Palantír is already tapped', () => {
    const base = buildOrgState({});
    const sarumanId = findCharInstanceId(base, RESOURCE_PLAYER, SARUMAN);
    const bearer = base.players[0].characters[sarumanId];
    const tapped: GameState = {
      ...base,
      players: [
        {
          ...base.players[0],
          characters: {
            ...base.players[0].characters,
            [sarumanId]: {
              ...bearer,
              items: bearer.items.map(i =>
                i.definitionId === ANNUMINAS ? { ...i, status: CardStatus.Tapped } : i),
            },
          },
        },
        base.players[1],
      ] as typeof base.players,
    };
    expect(grantActions(tapped, 'annuminas-fetch-sage-only').length).toBe(0);
  });

  test('activating taps the Palantír and offers only "sage only" cards from the play deck and discard pile', () => {
    const state = buildOrgState({
      playDeck: [FAR_SIGHT, ARAGORN],
      discardPile: [RINGLORE],
    });
    const action = grantActions(state, 'annuminas-fetch-sage-only')[0];
    expect(action).toBeDefined();
    const afterActivation = dispatch(state, action);

    const sarumanId = findCharInstanceId(afterActivation, RESOURCE_PLAYER, SARUMAN);
    expect(afterActivation.players[0].characters[sarumanId].items[0].status).toBe(CardStatus.Tapped);

    expect(afterActivation.pendingEffects.length).toBe(1);
    expect(afterActivation.pendingEffects[0].effect.type).toBe('fetch-to-deck');

    const fetchActions = computeLegalActions(afterActivation, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'fetch-from-pile');
    // Only the two "Sage only" cards qualify — Aragorn (a character card in
    // the deck) does not carry the sage-only keyword.
    expect(fetchActions.length).toBe(2);
  });

  test('fetching moves the chosen card to hand, reshuffles the play deck, and enqueues a corruption check', () => {
    const state = buildOrgState({
      playDeck: [FAR_SIGHT],
      discardPile: [RINGLORE],
    });
    const action = grantActions(state, 'annuminas-fetch-sage-only')[0];
    const afterActivation = dispatch(state, action);

    const fetchActions = computeLegalActions(afterActivation, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'fetch-from-pile');
    const pickRinglore = fetchActions.find(ea => {
      const a = ea.action as { cardInstanceId: string };
      const card = [...afterActivation.players[0].playDeck, ...afterActivation.players[0].discardPile]
        .find(c => c.instanceId === a.cardInstanceId);
      return card?.definitionId === RINGLORE;
    })!;
    expect(pickRinglore).toBeDefined();

    const afterFetch = dispatch(afterActivation, pickRinglore.action);

    expect(afterFetch.players[0].hand.some(c => c.definitionId === RINGLORE)).toBe(true);
    expect(afterFetch.players[0].discardPile.some(c => c.definitionId === RINGLORE)).toBe(false);
    expect(afterFetch.pendingEffects.length).toBe(0);

    const pending = afterFetch.pendingResolutions.filter(r => r.actor === PLAYER_1);
    expect(pending.length).toBe(1);
    expect(pending[0].kind.type).toBe('corruption-check');
  });

  test('cards that require a sage to play without printing "Sage only" are fetchable (CRF: any card requiring a sage to play is a sage only card)', () => {
    // Regression: Fireworks in the play deck could not be fetched because it
    // lacked the sage-only keyword.
    const state = buildOrgState({
      playDeck: [FIREWORKS, WHEN_YOU_KNOW_MORE, DRAGON_LORE, ARAGORN],
      discardPile: [WHEN_I_KNOW_ANYTHING],
    });
    const action = grantActions(state, 'annuminas-fetch-sage-only')[0];
    const afterActivation = dispatch(state, action);

    const piles = [...afterActivation.players[0].playDeck, ...afterActivation.players[0].discardPile];
    const offered = computeLegalActions(afterActivation, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'fetch-from-pile')
      .map(ea => piles.find(c => c.instanceId === (ea.action as { cardInstanceId: string }).cardInstanceId)?.definitionId)
      .sort();
    expect(offered).toEqual([FIREWORKS, WHEN_YOU_KNOW_MORE, DRAGON_LORE, WHEN_I_KNOW_ANYTHING].sort());
  });

  test('Rule 2.1.1: Saruman can enable and then tap the Palantír during the movement/hazard phase', () => {
    // Regression: game my3wkivo-jal45x seq 1128 — Saruman bore an untapped
    // Palantír of Annúminas in the movement/hazard phase but neither his
    // "may tap to use a Palantír" ability nor the Palantír's fetch was
    // offered: neither text carries a phase restriction, so per Rule 2.1.1
    // both are usable in any phase of the resource player's turn.
    const org = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: MORIA, characters: [{ defId: SARUMAN, items: [ANNUMINAS] }] }],
          hand: [],
          siteDeck: [RIVENDELL],
          playDeck: [FAR_SIGHT, ...makePlayDeck()],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const state: GameState = { ...org, phaseState: makeMHState() };

    // Without Saruman's enabling tap the Palantír cannot yet be used.
    expect(grantActions(state, 'annuminas-fetch-sage-only').length).toBe(0);
    const enable = grantActions(state, 'saruman-use-palantir');
    expect(enable.length).toBe(1);

    const enabled = dispatch(state, enable[0]);
    expect(grantActions(enabled, 'annuminas-fetch-sage-only').length).toBe(1);
  });

  test('Rule 7.1.1: untapped company mates may tap in support of the corruption check after the fetch', () => {
    // Regression: game my7rxgcv-4ujrim seq 942 — only the roll was offered.
    const state = buildPalantirFetchState();
    const afterActivation = dispatch(state, grantActions(state, 'annuminas-fetch-sage-only')[0]);
    const piles = [...afterActivation.players[0].playDeck, ...afterActivation.players[0].discardPile];
    const pick = viableActions(afterActivation, PLAYER_1, 'fetch-from-pile')
      .find(ea => piles.find(c => c.instanceId === (ea.action as { cardInstanceId: string }).cardInstanceId)?.definitionId === RINGLORE)!;
    const afterFetch = dispatch(afterActivation, pick.action);

    const saruman = findCharInstanceId(afterFetch, RESOURCE_PLAYER, SARUMAN);
    const aragorn = findCharInstanceId(afterFetch, RESOURCE_PLAYER, ARAGORN);
    const pending = afterFetch.pendingResolutions.find(r => r.kind.type === 'corruption-check')!;
    expect(pending.kind).toMatchObject({ characterId: saruman, allowSupport: true });

    const supports = viableActions(afterFetch, PLAYER_1, 'support-corruption-check')
      .map(ea => ea.action as SupportCorruptionCheckAction);
    expect(supports).toHaveLength(1);
    expect(supports[0].supportingCharacterId).toBe(aragorn);
    expect(supports[0].targetCharacterId).toBe(saruman);
    expect(viableActions(afterFetch, PLAYER_1, 'corruption-check').length).toBe(1);

    const afterSupport = dispatch(afterFetch, supports[0]);
    expect(afterSupport.players[0].characters[aragorn].status).toBe(CardStatus.Tapped);
    expect(afterSupport.pendingResolutions.some(r => r.kind.type === 'corruption-check')).toBe(true);
    expect(viableActions(afterSupport, PLAYER_1, 'corruption-check').length).toBe(1);
  });

  test('Rule 7.1.1: passing without fetching queues a corruption check that allows support', () => {
    const state = buildPalantirFetchState();
    const afterActivation = dispatch(state, grantActions(state, 'annuminas-fetch-sage-only')[0]);
    const pass = computeLegalActions(afterActivation, PLAYER_1)
      .find(ea => ea.viable && ea.action.type === 'pass')!;
    expect(pass).toBeDefined();
    const afterPass = dispatch(afterActivation, pass.action);
    const pending = afterPass.pendingResolutions.find(r => r.kind.type === 'corruption-check');
    expect(pending?.kind).toMatchObject({ allowSupport: true });
  });
});
