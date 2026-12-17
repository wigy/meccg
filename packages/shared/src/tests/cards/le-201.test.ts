/**
 * @module le-201.test
 *
 * Card test: Kill All But NOT the Halflings (le-201)
 * Type: minion-resource-event (permanent), ringwraith
 *
 * "Playable during the site phase on a company at Bag End. It faces a Hobbit
 *  attack (4 strikes with 6 prowess). If no characters are untapped after the
 *  attack, discard this card. Otherwise, you may tap one character in the
 *  company and put this card under his control. No marshalling points are
 *  received and that character may not untap until this card is stored at
 *  Barad-dûr during his organization phase. Only the first Kill All But NOT the
 *  Halflings stored is worth 5 marshalling points, all others are only worth 1
 *  point each. Cannot be included in a Balrog's/Fallen-wizard's deck."
 *
 * Effects:
 *   - deck-restriction ×2 (Fallen-wizard / Balrog decks)
 *   - play-target site { name: "Bag End" }
 *   - play-target character (bearer chosen after the attack)
 *   - trigger-attack-on-play Hobbit 4×6
 *   - play-flag bearer-cannot-untap-until-stored
 *   - storable-at sites ["Barad-dûr"], 5 MP, subsequentMarshallingPoints 1
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  RESOURCE_PLAYER,
  CardStatus,
  Phase, Alignment,
  buildSitePhaseState, buildTestState, makePlayDeck,
  resetMint, mint, addToPile,
  viableActions, dispatch,
  playPermanentEventAndResolve,
  runCardTriggeredAttackCombat,
  findCharInstanceId,
} from '../test-helpers.js';
import type { CardDefinitionId, PlayPermanentEventAction, SelectCardBearerAction } from '../../index.js';
import { recomputeDerived } from '../../engine/recompute-derived.js';

const KILL_ALL = 'le-201' as CardDefinitionId;

const GORBAG = 'le-11' as CardDefinitionId;
const SHAGRAT = 'le-39' as CardDefinitionId;
const THE_MOUTH = 'le-24' as CardDefinitionId;
const LIEUTENANT = 'le-21' as CardDefinitionId;
const ORC_CAPTAIN = 'le-31' as CardDefinitionId;
const CALENDAL = 'le-4' as CardDefinitionId;
const ASTERNAK = 'le-1' as CardDefinitionId;

const BAG_END = 'le-350' as CardDefinitionId;
const BARAD_DUR = 'le-352' as CardDefinitionId;
const DOL_GULDUR = 'le-367' as CardDefinitionId;

const FIVE_CHARS = [GORBAG, SHAGRAT, THE_MOUTH, LIEUTENANT, ORC_CAPTAIN];

describe('Kill All But NOT the Halflings (le-201)', () => {
  beforeEach(() => resetMint());

  test('playable during the site phase at Bag End (untapped site is fine)', () => {
    const state = buildSitePhaseState({ site: BAG_END, characters: [GORBAG], hand: [KILL_ALL], alignment: Alignment.Ringwraith });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event').length).toBe(1);
  });

  test('NOT playable at a site other than Bag End', () => {
    const state = buildSitePhaseState({ site: BARAD_DUR, characters: [GORBAG], hand: [KILL_ALL], alignment: Alignment.Ringwraith });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event').length).toBe(0);
  });

  test('NOT playable during the organization phase', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: BAG_END, characters: [GORBAG] }], hand: [KILL_ALL], siteDeck: [DOL_GULDUR], playDeck: makePlayDeck() },
        { id: PLAYER_2, companies: [{ site: DOL_GULDUR, characters: [ASTERNAK] }], hand: [], siteDeck: [BAG_END] },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event').length).toBe(0);
  });

  test('company faces a Hobbit attack of 4 strikes with 6 prowess', () => {
    const after = playPermanentEventAndResolve(
      buildSitePhaseState({ site: BAG_END, characters: FIVE_CHARS, hand: [KILL_ALL], alignment: Alignment.Ringwraith }),
      PLAYER_1,
      (viableActions(
        buildSitePhaseState({ site: BAG_END, characters: FIVE_CHARS, hand: [KILL_ALL], alignment: Alignment.Ringwraith }),
        PLAYER_1, 'play-permanent-event',
      )[0].action as PlayPermanentEventAction).cardInstanceId,
    );
    expect(after.combat).not.toBeNull();
    expect(after.combat!.strikesTotal).toBe(4);
    expect(after.combat!.strikeProwess).toBe(6);
    expect(after.combat!.creatureRace).toBe('hobbit');
    expect(after.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.definitionId === KILL_ALL)).toBe(true);
  });

  test('discarded when no characters are untapped after the attack', () => {
    const state = buildSitePhaseState({ site: BAG_END, characters: [GORBAG, SHAGRAT], hand: [KILL_ALL], alignment: Alignment.Ringwraith });
    const afterPlay = playPermanentEventAndResolve(state, PLAYER_1, (viableActions(state, PLAYER_1, 'play-permanent-event')[0].action as PlayPermanentEventAction).cardInstanceId);
    const afterCombat = runCardTriggeredAttackCombat(afterPlay, [
      { characterDefId: GORBAG, roll: 12 },
      { characterDefId: SHAGRAT, roll: 12 },
    ]);
    expect(afterCombat.combat).toBeNull();
    const p = afterCombat.players[RESOURCE_PLAYER];
    expect(p.discardPile.some(c => c.definitionId === KILL_ALL)).toBe(true);
    expect(p.cardsInPlay.some(c => c.definitionId === KILL_ALL)).toBe(false);
    expect(viableActions(afterCombat, PLAYER_1, 'select-card-bearer').length).toBe(0);
  });

  test('otherwise an untapped character taps to take control; he cannot untap; no MP while borne', () => {
    const state = buildSitePhaseState({ site: BAG_END, characters: [...FIVE_CHARS, CALENDAL], hand: [KILL_ALL], alignment: Alignment.Ringwraith });
    const calendalId = findCharInstanceId(state, RESOURCE_PLAYER, CALENDAL);
    const afterPlay = playPermanentEventAndResolve(state, PLAYER_1, (viableActions(state, PLAYER_1, 'play-permanent-event')[0].action as PlayPermanentEventAction).cardInstanceId);
    const afterCombat = runCardTriggeredAttackCombat(afterPlay, [
      { characterDefId: GORBAG, roll: 12 },
      { characterDefId: SHAGRAT, roll: 12 },
      { characterDefId: THE_MOUTH, roll: 12 },
      { characterDefId: LIEUTENANT, roll: 12 },
    ]);
    expect(afterCombat.combat).toBeNull();

    const bearerActions = viableActions(afterCombat, PLAYER_1, 'select-card-bearer');
    // Only untapped characters may take the card (Calendal and Orc Captain).
    const candidates = bearerActions.map(ea => (ea.action as SelectCardBearerAction).characterId);
    expect(candidates).toContain(calendalId);
    expect(candidates).not.toContain(findCharInstanceId(state, RESOURCE_PLAYER, GORBAG));
    const pick = bearerActions.find(ea => (ea.action as SelectCardBearerAction).characterId === calendalId)!;
    const afterSelect = recomputeDerived(dispatch(afterCombat, pick.action));

    const calendal = afterSelect.players[RESOURCE_PLAYER].characters[calendalId];
    expect(calendal.status).toBe(CardStatus.Tapped);
    expect(calendal.items.some(i => i.definitionId === KILL_ALL)).toBe(true);
    expect(afterSelect.activeConstraints.some(
      c => c.kind.type === 'bearer-cannot-untap' && c.target.kind === 'character' && c.target.characterId === calendalId,
    )).toBe(true);
    expect(afterSelect.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);

    const inUntap = {
      ...afterSelect,
      phaseState: {
        phase: Phase.Untap,
        untapped: false,
        hazardSideboardDestination: null,
        hazardSideboardFetched: 0,
        hazardSideboardAccessed: false,
        resourcePlayerPassed: false,
        hazardPlayerPassed: false,
      } as typeof afterSelect.phaseState,
    };
    const afterUntap = dispatch(inUntap, { type: 'untap', player: PLAYER_1 });
    expect(afterUntap.players[RESOURCE_PLAYER].characters[calendalId].status).toBe(CardStatus.Tapped);
  });

  test('storable at Barad-dûr during organization, but not at a Darkhaven', () => {
    for (const [site, expected] of [[BARAD_DUR, 1], [DOL_GULDUR, 0]] as const) {
      const state = buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Organization,
        players: [
          { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site, characters: [{ defId: GORBAG, items: [KILL_ALL] }] }], hand: [], siteDeck: [BAG_END], playDeck: makePlayDeck() },
          { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [ASTERNAK] }], hand: [], siteDeck: [BAG_END] },
        ],
      });
      expect(viableActions(state, PLAYER_1, 'store-item').length).toBe(expected);
    }
  });

  test('the first copy stored is worth 5 MP; every later copy only 1 MP', () => {
    let state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: BARAD_DUR, characters: [{ defId: GORBAG, items: [KILL_ALL] }, { defId: SHAGRAT, items: [KILL_ALL] }] }],
          hand: [],
          siteDeck: [BAG_END],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [ASTERNAK] }], hand: [], siteDeck: [BAG_END] },
      ],
    });
    // No marshalling points while the copies are borne.
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);

    const storeActions = viableActions(state, PLAYER_1, 'store-item');
    expect(storeActions.length).toBe(2);
    state = dispatch(state, storeActions[0].action);
    // Storing a non-item event makes no corruption check (CoE 2.II.4.1).
    expect(state.pendingResolutions.some(r => r.kind.type === 'corruption-check')).toBe(false);
    state = recomputeDerived(state);
    expect(state.players[RESOURCE_PLAYER].killPile.filter(c => c.definitionId === KILL_ALL).length).toBe(1);
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(5);

    const secondStore = viableActions(state, PLAYER_1, 'store-item');
    expect(secondStore.length).toBe(1);
    state = recomputeDerived(dispatch(state, secondStore[0].action));
    expect(state.players[RESOURCE_PLAYER].killPile.filter(c => c.definitionId === KILL_ALL).length).toBe(2);
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(6);

    // A third copy already in the pile also counts only 1.
    state = recomputeDerived(addToPile(state, RESOURCE_PLAYER, 'killPile', { instanceId: mint(), definitionId: KILL_ALL }));
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(7);
  });
});
