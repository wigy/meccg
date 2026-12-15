/**
 * @module tw-219.test
 *
 * Card test: Dwarven Ring of Thrár's Tribe (tw-219)
 * Type: hero-resource-item (special), unique
 *
 * "Unique. Dwarven Ring. Playable only with a gold ring and after a test
 *  indicates a Dwarven Ring. Values in parentheses and brackets apply to a
 *  Dwarf bearer. Tap a Dwarf bearer to search your play deck and/or discard
 *  pile for any one or two minor items; place these items in your hand and
 *  reshuffle your play deck. Bearer makes a corruption check modified by +2."
 *
 * Printed attributes (data/cards.json TW-219): corruption 3(5), marshalling
 * points 4(6), prowess +2(4), direct influence +2(7). CRF 22 erratum for the
 * Dwarven Ring of Thélor's/Thrár's Tribe: the prowess/body line reads
 * "+2(4)/+1" — a flat +1 body for any bearer.
 *
 * "Playable only with a gold ring and after a test indicates a Dwarven Ring"
 * is enforced structurally by the ring-play-offer flow via the
 * `ring`/`dwarven-ring` keywords (shared by the whole cycle).
 *
 * Engine Support:
 * | # | Rule                                               | Status      | Notes                                              |
 * |---|----------------------------------------------------|-------------|----------------------------------------------------|
 * | 1 | +2 prowess (Dwarf bearer +4)                       | IMPLEMENTED | stat-modifier, id/overrides, when bearer.race dwarf |
 * | 2 | +1 body (any bearer, CRF erratum)                  | IMPLEMENTED | stat-modifier body +1                               |
 * | 3 | +2 direct influence (Dwarf bearer +7)              | IMPLEMENTED | stat-modifier, id/overrides                         |
 * | 4 | 3 corruption points (Dwarf bearer 5)               | IMPLEMENTED | stat-modifier corruption-points +2 when dwarf       |
 * | 5 | 4 marshalling points (Dwarf bearer 6)              | IMPLEMENTED | mp-modifier +2 when dwarf                           |
 * | 6 | Tap Dwarf bearer: fetch 1–2 minor items to hand    | IMPLEMENTED | grant-action → enqueue-pending-fetch deck+discard   |
 * | 7 | Bearer makes a corruption check modified by +2     | IMPLEMENTED | postCorruptionCheck / modifier 2                    |
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase, CardStatus,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER,
  ARAGORN, GIMLI, LEGOLAS,
  MORIA, LORIEN, MINAS_TIRITH,
  DAGGER_OF_WESTERNESSE, HORN_OF_ANOR, GLAMDRING,
  pool,
  getCharacter, findCharInstanceId,
  dispatch, grantedActionsFor,
} from '../test-helpers.js';
import { recomputeDerived } from '../../engine/recompute-derived.js';
import { computeLegalActions } from '../../index.js';
import type { CardDefinitionId, CharacterCard, FetchFromPileAction } from '../../index.js';

const DWARVEN_RING = 'tw-219' as CardDefinitionId;
const ACTION_ID = 'tw219-search-minor-items';

describe("Dwarven Ring of Thrár's Tribe (tw-219)", () => {
  beforeEach(() => resetMint());

  // ── Stat values: parenthesised values apply to a Dwarf bearer ──────────────

  test('non-Dwarf bearer: +2 prowess, +1 body, +2 direct influence, 3 CP, 4 MP', () => {
    const def = pool[ARAGORN as string] as CharacterCard;
    expect(def.race).not.toBe('dwarf');
    const state = recomputeDerived(buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: ARAGORN, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    }));
    const stats = getCharacter(state, RESOURCE_PLAYER, ARAGORN).effectiveStats;
    expect(stats.prowess).toBe(def.prowess + 2);
    expect(stats.body).toBe(def.body + 1);
    expect(stats.directInfluence).toBe(def.directInfluence + 2);
    expect(stats.corruptionPoints).toBe(3);
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.item).toBe(4);
  });

  test('Dwarf bearer: +4 prowess, +1 body, +7 direct influence, 5 CP, 6 MP', () => {
    const def = pool[GIMLI as string] as CharacterCard;
    expect(def.race).toBe('dwarf');
    const state = recomputeDerived(buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    }));
    const stats = getCharacter(state, RESOURCE_PLAYER, GIMLI).effectiveStats;
    expect(stats.prowess).toBe(def.prowess + 4);
    expect(stats.body).toBe(def.body + 1);
    expect(stats.directInfluence).toBe(def.directInfluence + 7);
    expect(stats.corruptionPoints).toBe(5);
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.item).toBe(6);
  });

  // ── Tap a Dwarf bearer to search ──────────────────────────────────────────

  test('search is offered to an untapped Dwarf bearer', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH], discardPile: [DAGGER_OF_WESTERNESSE] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const gimliId = findCharInstanceId(state, RESOURCE_PLAYER, GIMLI);
    expect(grantedActionsFor(state, gimliId, ACTION_ID, PLAYER_1)).toHaveLength(1);
  });

  test('search is NOT offered to a non-Dwarf bearer', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: ARAGORN, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH], discardPile: [DAGGER_OF_WESTERNESSE] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    expect(grantedActionsFor(state, aragornId, ACTION_ID, PLAYER_1)).toHaveLength(0);
  });

  test('search is NOT offered to a tapped Dwarf bearer', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING], status: CardStatus.Tapped }] }], hand: [], siteDeck: [MINAS_TIRITH], discardPile: [DAGGER_OF_WESTERNESSE] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const gimliId = findCharInstanceId(state, RESOURCE_PLAYER, GIMLI);
    expect(grantedActionsFor(state, gimliId, ACTION_ID, PLAYER_1)).toHaveLength(0);
  });

  test('activating taps the bearer and offers minor items from both play deck and discard pile, never non-minor items', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH],
          playDeck: [DAGGER_OF_WESTERNESSE, GLAMDRING], discardPile: [HORN_OF_ANOR, GLAMDRING],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const gimliId = findCharInstanceId(state, RESOURCE_PLAYER, GIMLI);
    const after = dispatch(state, grantedActionsFor(state, gimliId, ACTION_ID, PLAYER_1)[0]);

    expect(getCharacter(after, RESOURCE_PLAYER, GIMLI).status).toBe(CardStatus.Tapped);

    const offered = computeLegalActions(after, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'fetch-from-pile')
      .map(ea => (ea.action as FetchFromPileAction).cardInstanceId);
    const p = after.players[RESOURCE_PLAYER];
    const dagger = p.playDeck.find(c => c.definitionId === DAGGER_OF_WESTERNESSE)!;
    const horn = p.discardPile.find(c => c.definitionId === HORN_OF_ANOR)!;
    const glamdrings = [...p.playDeck, ...p.discardPile].filter(c => c.definitionId === GLAMDRING);
    expect(glamdrings).toHaveLength(2);
    expect(offered).toContain(dagger.instanceId);
    expect(offered).toContain(horn.instanceId);
    for (const g of glamdrings) expect(offered).not.toContain(g.instanceId);
  });

  test('takes two minor items (one from each pile) into hand, then the bearer makes a +2 corruption check', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH],
          playDeck: [DAGGER_OF_WESTERNESSE, GLAMDRING], discardPile: [HORN_OF_ANOR],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const gimliId = findCharInstanceId(state, RESOURCE_PLAYER, GIMLI);
    const afterActivate = dispatch(state, grantedActionsFor(state, gimliId, ACTION_ID, PLAYER_1)[0]);

    // First pick: Dagger of Westernesse from the play deck.
    const dagger = afterActivate.players[RESOURCE_PLAYER].playDeck.find(c => c.definitionId === DAGGER_OF_WESTERNESSE)!;
    const pick1 = computeLegalActions(afterActivate, PLAYER_1)
      .find(ea => ea.viable && ea.action.type === 'fetch-from-pile' && ea.action.cardInstanceId === dagger.instanceId)!;
    const afterPick1 = dispatch(afterActivate, pick1.action);
    expect(afterPick1.players[RESOURCE_PLAYER].hand.map(c => c.definitionId)).toContain(DAGGER_OF_WESTERNESSE);
    expect(afterPick1.players[RESOURCE_PLAYER].playDeck.map(c => c.definitionId)).not.toContain(DAGGER_OF_WESTERNESSE);
    // A second pick is still pending; the corruption check waits for it.
    expect(afterPick1.pendingEffects).toHaveLength(1);
    expect(afterPick1.pendingResolutions.some(r => r.kind.type === 'corruption-check')).toBe(false);

    // Second pick: Horn of Anor from the discard pile.
    const horn = afterPick1.players[RESOURCE_PLAYER].discardPile.find(c => c.definitionId === HORN_OF_ANOR)!;
    const pick2 = computeLegalActions(afterPick1, PLAYER_1)
      .find(ea => ea.viable && ea.action.type === 'fetch-from-pile' && ea.action.cardInstanceId === horn.instanceId)!;
    const afterPick2 = dispatch(afterPick1, pick2.action);
    const handIds = afterPick2.players[RESOURCE_PLAYER].hand.map(c => c.definitionId);
    expect(handIds).toContain(DAGGER_OF_WESTERNESSE);
    expect(handIds).toContain(HORN_OF_ANOR);
    expect(afterPick2.players[RESOURCE_PLAYER].discardPile.map(c => c.definitionId)).not.toContain(HORN_OF_ANOR);
    // The non-minor item stays in the play deck.
    expect(afterPick2.players[RESOURCE_PLAYER].playDeck.map(c => c.definitionId)).toEqual([GLAMDRING]);

    expect(afterPick2.pendingEffects).toHaveLength(0);
    const cc = afterPick2.pendingResolutions.find(r => r.kind.type === 'corruption-check' && r.kind.characterId === gimliId);
    expect(cc).toBeDefined();
    expect((cc!.kind as { modifier: number }).modifier).toBe(2);
  });

  test('taking only one item is allowed — the fetch ends when no minor item remains', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH], discardPile: [DAGGER_OF_WESTERNESSE] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const gimliId = findCharInstanceId(state, RESOURCE_PLAYER, GIMLI);
    const afterActivate = dispatch(state, grantedActionsFor(state, gimliId, ACTION_ID, PLAYER_1)[0]);
    const dagger = afterActivate.players[RESOURCE_PLAYER].discardPile.find(c => c.definitionId === DAGGER_OF_WESTERNESSE)!;
    const pick = computeLegalActions(afterActivate, PLAYER_1)
      .find(ea => ea.viable && ea.action.type === 'fetch-from-pile' && ea.action.cardInstanceId === dagger.instanceId)!;
    const after = dispatch(afterActivate, pick.action);

    expect(after.players[RESOURCE_PLAYER].hand.map(c => c.definitionId)).toContain(DAGGER_OF_WESTERNESSE);
    expect(after.pendingEffects).toHaveLength(0);
    const cc = after.pendingResolutions.find(r => r.kind.type === 'corruption-check' && r.kind.characterId === gimliId);
    expect((cc!.kind as { modifier: number }).modifier).toBe(2);
  });

  test('declining the search still requires the +2 corruption check', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH], discardPile: [DAGGER_OF_WESTERNESSE] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const gimliId = findCharInstanceId(state, RESOURCE_PLAYER, GIMLI);
    const afterActivate = dispatch(state, grantedActionsFor(state, gimliId, ACTION_ID, PLAYER_1)[0]);
    expect(afterActivate.pendingEffects).toHaveLength(1);

    const afterPass = dispatch(afterActivate, { type: 'pass', player: PLAYER_1 });
    expect(afterPass.pendingEffects).toHaveLength(0);
    expect(getCharacter(afterPass, RESOURCE_PLAYER, GIMLI).status).toBe(CardStatus.Tapped);
    const cc = afterPass.pendingResolutions.find(r => r.kind.type === 'corruption-check' && r.kind.characterId === gimliId);
    expect(cc).toBeDefined();
    expect((cc!.kind as { modifier: number }).modifier).toBe(2);
  });
});
