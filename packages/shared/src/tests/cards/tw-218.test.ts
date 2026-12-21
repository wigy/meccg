/**
 * @module tw-218.test
 *
 * Card test: Dwarven Ring of Thélor's Tribe (tw-218)
 * Type: hero-resource-item (special), unique
 *
 * "Unique. Dwarven Ring. Playable only with a gold ring and after a test
 *  indicates a Dwarven Ring. Values in parentheses and brackets apply to a
 *  Dwarf bearer. Tap a Dwarf bearer to search your play deck and/or discard
 *  pile for any one or two minor items; place these items in your hand and
 *  reshuffle your play deck. Bearer makes a corruption check modified by +2."
 *
 * Printed attributes (data/cards.json TW-218): corruption 3(5), marshalling
 * points 4(6), prowess +2(4), direct influence +2(7), body "-" — the
 * parenthesised value applying to a Dwarf bearer (cycle-wide pattern from
 * tw-214/tw-216/tw-217). The minion twin, as-123, shares the same search
 * ability shape.
 *
 * Engine Support:
 * | # | Rule                                                  | Status      | Notes                                                 |
 * |---|-------------------------------------------------------|-------------|-------------------------------------------------------|
 * | 1 | Unique, Dwarven Ring, playable only after gold-ring    | IMPLEMENTED | unique + keyword dwarven-ring → ring-play-offer       |
 * |   |   test indicates a Dwarven Ring                        |             |   (shared ring-test mechanic, subtype special)        |
 * | 2 | +2 prowess (Dwarf bearer +4)                           | IMPLEMENTED | stat-modifier id/overrides when bearer.race dwarf     |
 * | 3 | +2 direct influence (Dwarf bearer +7)                  | IMPLEMENTED | stat-modifier id/overrides when bearer.race dwarf     |
 * | 4 | 3 corruption points (Dwarf bearer 5)                   | IMPLEMENTED | stat-modifier corruption-points +2 when dwarf         |
 * | 5 | 4 marshalling points (Dwarf bearer 6)                  | IMPLEMENTED | mp-modifier +2 when dwarf                             |
 * | 6 | Tap a Dwarf bearer to search deck and/or discard for   | IMPLEMENTED | grant-action tw218-search-items, cost tap:bearer,     |
 * |   |   one or two minor items, placed in hand               |             |   enqueue-pending-fetch deck+discard → hand, count 2  |
 * | 7 | Reshuffle play deck                                    | IMPLEMENTED | fetchShuffle: true                                    |
 * | 8 | Bearer makes corruption check modified by +2           | IMPLEMENTED | postCorruptionCheck + modifier 2                      |
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase, CardStatus,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER,
  ARAGORN, GIMLI, LEGOLAS,
  MORIA, LORIEN, MINAS_TIRITH,
  pool,
  getCharacter, findCharInstanceId,
  viableActions, dispatch, mint, addP2CardsInPlay,
} from '../test-helpers.js';
import { recomputeDerived } from '../../engine/recompute-derived.js';
import type { CardDefinitionId, CharacterCard } from '../../index.js';
import type { ActivateGrantedAction } from '../../types/actions-organization.js';
import type { FetchFromPileAction } from '../../types/actions-short-event.js';

const DWARVEN_RING = 'tw-218' as CardDefinitionId;
const DAGGER = 'tw-206' as CardDefinitionId;      // Dagger of Westernesse — minor
const HORN_OF_ANOR = 'tw-259' as CardDefinitionId; // minor
const ELVEN_CLOAK = 'tw-225' as CardDefinitionId;  // minor
const DURINS_AXE = 'tw-212' as CardDefinitionId;   // major — must not be offered

describe("Dwarven Ring of Thélor's Tribe (tw-218)", () => {
  beforeEach(() => resetMint());

  // ── Stats: prowess, direct influence, corruption, MP ──────────────────────

  test('non-dwarf bearer: +2 prowess, +2 direct influence, no body change, 3 CP', () => {
    const def = pool[ARAGORN as string] as CharacterCard;
    expect(def.race).not.toBe('dwarf');
    const stats = getCharacter(recomputeDerived(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players: [{ id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: ARAGORN, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH] }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] }] })), RESOURCE_PLAYER, ARAGORN).effectiveStats;
    expect(stats.prowess).toBe(def.prowess + 2);
    expect(stats.directInfluence).toBe(def.directInfluence + 2);
    expect(stats.body).toBe(def.body);
    expect(stats.corruptionPoints).toBe(3);
  });

  test('dwarf bearer: +4 prowess, +7 direct influence, no body change, 5 CP', () => {
    const def = pool[GIMLI as string] as CharacterCard;
    expect(def.race).toBe('dwarf');
    const stats = getCharacter(recomputeDerived(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players: [{ id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH] }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] }] })), RESOURCE_PLAYER, GIMLI).effectiveStats;
    expect(stats.prowess).toBe(def.prowess + 4);
    expect(stats.directInfluence).toBe(def.directInfluence + 7);
    expect(stats.body).toBe(def.body);
    expect(stats.corruptionPoints).toBe(5);
  });

  test('item marshalling points: 4 for non-dwarf bearer, 6 for dwarf bearer', () => {
    expect(recomputeDerived(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players: [{ id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: ARAGORN, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH] }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] }] })).players[RESOURCE_PLAYER].marshallingPoints.item).toBe(4);
    expect(recomputeDerived(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players: [{ id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH] }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] }] })).players[RESOURCE_PLAYER].marshallingPoints.item).toBe(6);
  });

  // ── Tap ability: Dwarf bearer only ────────────────────────────────────────

  test('search ability is NOT offered for a non-Dwarf bearer', () => {
    const state = recomputeDerived(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players: [{ id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: ARAGORN, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH], discardPile: [DAGGER] }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] }] }));
    expect(viableActions(state, PLAYER_1, 'activate-granted-action').map(ea => ea.action as ActivateGrantedAction).filter(a => a.actionId === 'tw218-search-items')).toHaveLength(0);
  });

  test('search ability is offered for an untapped Dwarf bearer and taps him', () => {
    const state = recomputeDerived(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players: [{ id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH], discardPile: [DAGGER] }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] }] }));
    const grants = viableActions(state, PLAYER_1, 'activate-granted-action').map(ea => ea.action as ActivateGrantedAction).filter(a => a.actionId === 'tw218-search-items');
    expect(grants).toHaveLength(1);
    const gimliId = findCharInstanceId(state, RESOURCE_PLAYER, GIMLI);
    expect(grants[0].characterId).toBe(gimliId);

    const after = dispatch(state, grants[0]);
    expect(after.players[RESOURCE_PLAYER].characters[gimliId].status).toBe(CardStatus.Tapped);
    // Tapped bearer cannot use it again.
    expect(viableActions(after, PLAYER_1, 'activate-granted-action').map(ea => ea.action as ActivateGrantedAction).filter(a => a.actionId === 'tw218-search-items')).toHaveLength(0);
  });

  // ── Search: minor items only, from deck and/or discard ────────────────────

  test('offers minor items from both play deck and discard pile, but not major items', () => {
    const state = recomputeDerived(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players: [{ id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH], playDeck: [HORN_OF_ANOR, DURINS_AXE],
      discardPile: [DAGGER, DURINS_AXE], }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] }] }));
    const after = dispatch(state, viableActions(state, PLAYER_1, 'activate-granted-action').map(ea => ea.action as ActivateGrantedAction).filter(a => a.actionId === 'tw218-search-items')[0]);
    const fetches = viableActions(after, PLAYER_1, 'fetch-from-pile').map(ea => ea.action as FetchFromPileAction);
    expect(fetches.filter(f => f.source === 'deck')).toHaveLength(1);
    expect(fetches.filter(f => f.source === 'discard-pile')).toHaveLength(1);

    const offeredDefs = fetches.map(f => {
      const p = after.players[RESOURCE_PLAYER];
      const pile = f.source === 'deck' ? p.playDeck : p.discardPile;
      return pile.find(c => c.instanceId === f.cardInstanceId)!.definitionId as string;
    }).sort();
    expect(offeredDefs).toEqual([DAGGER as string, HORN_OF_ANOR as string].sort());
  });

  test('two minor items (one from deck, one from discard) go to hand; deck reshuffled; +2 corruption check follows', () => {
    const state = recomputeDerived(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players: [{ id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH], playDeck: [HORN_OF_ANOR, DURINS_AXE],
      discardPile: [DAGGER, ELVEN_CLOAK], }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] }] }));
    let s = dispatch(state, viableActions(state, PLAYER_1, 'activate-granted-action').map(ea => ea.action as ActivateGrantedAction).filter(a => a.actionId === 'tw218-search-items')[0]);

    const fromDeck = viableActions(s, PLAYER_1, 'fetch-from-pile').map(ea => ea.action as FetchFromPileAction).find(f => f.source === 'deck')!;
    s = dispatch(s, fromDeck);
    expect(s.players[RESOURCE_PLAYER].hand.map(c => c.definitionId as string)).toContain(HORN_OF_ANOR as string);
    expect(s.players[RESOURCE_PLAYER].playDeck.map(c => c.definitionId)).toEqual([DURINS_AXE]);

    // Second pick is offered (up to two items), with pass also available.
    expect(viableActions(s, PLAYER_1, 'pass')).toHaveLength(1);
    const fromDiscard = viableActions(s, PLAYER_1, 'fetch-from-pile').map(ea => ea.action as FetchFromPileAction).find(f => f.source === 'discard-pile')!;
    expect(fromDiscard).toBeDefined();
    s = dispatch(s, fromDiscard);

    const hand = s.players[RESOURCE_PLAYER].hand.map(c => c.definitionId as string);
    expect(hand).toHaveLength(2);
    expect(hand).toContain(HORN_OF_ANOR as string);
    expect(s.players[RESOURCE_PLAYER].discardPile).toHaveLength(1);

    // No third pick — fetch finished, corruption check +2 pending for Gimli.
    expect(s.pendingEffects).toHaveLength(0);
    const gimliId = findCharInstanceId(s, RESOURCE_PLAYER, GIMLI);
    const check = s.pendingResolutions.find(r => r.kind.type === 'corruption-check');
    expect(check).toBeDefined();
    if (check?.kind.type === 'corruption-check') {
      expect(check.kind.characterId).toBe(gimliId);
      expect(check.kind.modifier).toBe(2);
    }
  });

  test('may stop after one item; corruption check still follows', () => {
    const state = recomputeDerived(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players: [{ id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH], discardPile: [DAGGER, ELVEN_CLOAK] }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] }] }));
    let s = dispatch(state, viableActions(state, PLAYER_1, 'activate-granted-action').map(ea => ea.action as ActivateGrantedAction).filter(a => a.actionId === 'tw218-search-items')[0]);
    s = dispatch(s, viableActions(s, PLAYER_1, 'fetch-from-pile').map(ea => ea.action as FetchFromPileAction)[0]);
    expect(s.players[RESOURCE_PLAYER].hand.map(c => c.definitionId as string)).toHaveLength(1);

    s = dispatch(s, viableActions(s, PLAYER_1, 'pass')[0].action);
    expect(s.players[RESOURCE_PLAYER].hand.map(c => c.definitionId as string)).toHaveLength(1);
    expect(s.players[RESOURCE_PLAYER].discardPile).toHaveLength(1);
    const check = s.pendingResolutions.find(r => r.kind.type === 'corruption-check');
    expect(check).toBeDefined();
    if (check?.kind.type === 'corruption-check') expect(check.kind.modifier).toBe(2);
  });

  // ── Regression (sealed-deck win-rate tool, seed 6016): a canceled search is not offered ──

  test('search ability is not offered while Bane of the Ithil-stone cancels the hero\'s deck/discard searches; every offered action reduces', () => {
    const BANE_OF_THE_ITHIL_STONE = 'tw-13' as CardDefinitionId;
    const base = recomputeDerived(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players: [{ id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: GIMLI, items: [DWARVEN_RING] }] }], hand: [], siteDeck: [MINAS_TIRITH], playDeck: [HORN_OF_ANOR], discardPile: [DAGGER] }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] }] }));
    // Without the canceller the search is offered.
    expect(viableActions(base, PLAYER_1, 'activate-granted-action').map(ea => ea.action as ActivateGrantedAction).filter(a => a.actionId === 'tw218-search-items')).toHaveLength(1);

    const state = addP2CardsInPlay(base, [{ instanceId: mint(), definitionId: BANE_OF_THE_ITHIL_STONE, status: CardStatus.Untapped }]);
    const offered = viableActions(state, PLAYER_1, 'activate-granted-action').map(ea => ea.action as ActivateGrantedAction);
    expect(offered.filter(a => a.actionId === 'tw218-search-items')).toHaveLength(0);
    // Everything that is offered is accepted by the reducer.
    for (const action of offered) expect(() => dispatch(state, action)).not.toThrow();
  });
});
