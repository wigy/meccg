/**
 * @module as-70.test
 *
 * Card test: Jewel of Beleriand (as-70)
 * Type: hero-resource-item (minor, wizard alignment, hoard)
 *
 * Printed text:
 *   "Hoard item. Tap this item and make a roll —if the result is greater
 *    than 6, the bearer untaps if tapped. Cannot be duplicated on a given
 *    character."
 *
 * Effects (data):
 *   1. item-play-site — playable only at sites whose keywords include "hoard"
 *   2. grant-action — tap-roll-untap-bearer (cost: tap self); apply:
 *      roll-then-apply threshold 7 ("greater than 6"), onSuccess sets the
 *      bearer's status to untapped.
 *   3. duplication-limit — scope "character", max 1.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  GANDALF, ARAGORN, LEGOLAS,
  MORIA, LORIEN,
  Phase, CardStatus,
  resetMint,
  buildTestState,
  buildSitePhaseState,
  viableActions,
  attachItemToChar,
  charIdAt,
  findCharInstanceId,
  setCharStatus,
  dispatch,
  dispatchResult,
  expectCharStatus,
  RESOURCE_PLAYER,
  BILBO, RIVENDELL, viableFor, setItemStatus,
} from '../test-helpers.js';
import { reduce } from '../../index.js';
import type { TransferItemAction } from '../../types/actions-organization.js';
import type { CardDefinitionId, CardInstanceId, ActivateGrantedAction } from '../../index.js';

const JEWEL_OF_BELERIAND = 'as-70' as CardDefinitionId;
const LONELY_MOUNTAIN = 'tw-428' as CardDefinitionId; // Smaug's lair, hoard site

describe('Jewel of Beleriand (as-70)', () => {
  beforeEach(() => resetMint());

  // ─── Rule: Hoard-item site restriction ───────────────────────────────────

  test('playable at a hoard site (Lonely Mountain)', () => {
    const state = buildSitePhaseState({
      site: LONELY_MOUNTAIN,
      characters: [GANDALF],
      hand: [JEWEL_OF_BELERIAND],
    });

    const plays = viableActions(state, PLAYER_1, 'play-hero-resource');
    expect(plays.length).toBeGreaterThanOrEqual(1);
  });

  test('NOT playable at a non-hoard site (Moria)', () => {
    const state = buildSitePhaseState({
      site: MORIA,
      characters: [GANDALF],
      hand: [JEWEL_OF_BELERIAND],
    });

    const plays = viableActions(state, PLAYER_1, 'play-hero-resource');
    expect(plays).toHaveLength(0);
  });

  test('NOT playable at a haven (Lórien)', () => {
    const state = buildSitePhaseState({
      site: LORIEN,
      characters: [GANDALF],
      hand: [JEWEL_OF_BELERIAND],
    });

    const plays = viableActions(state, PLAYER_1, 'play-hero-resource');
    expect(plays).toHaveLength(0);
  });

  // ─── Rule: Cannot be duplicated on a given character ─────────────────────

  test('second Jewel of Beleriand cannot be played on a character who already bears one', () => {
    const state = buildSitePhaseState({
      site: LONELY_MOUNTAIN,
      characters: [
        { defId: GANDALF, items: [JEWEL_OF_BELERIAND] },
        ARAGORN,
      ],
      hand: [JEWEL_OF_BELERIAND],
    });

    const gandalfId = charIdAt(state, RESOURCE_PLAYER, 0, 0);
    const aragornId = charIdAt(state, RESOURCE_PLAYER, 0, 1);

    const plays = viableActions(state, PLAYER_1, 'play-hero-resource');
    const onGandalf = plays.find(
      ea => ea.action.type === 'play-hero-resource'
        && ea.action.attachToCharacterId === gandalfId
        && ea.viable,
    );
    expect(onGandalf).toBeUndefined();

    const onAragorn = plays.find(
      ea => ea.action.type === 'play-hero-resource'
        && ea.action.attachToCharacterId === aragornId
        && ea.viable,
    );
    expect(onAragorn).toBeDefined();
  });

  test('first Jewel of Beleriand is playable on an unburdened bearer', () => {
    const state = buildSitePhaseState({
      site: LONELY_MOUNTAIN,
      characters: [GANDALF],
      hand: [JEWEL_OF_BELERIAND],
    });

    const gandalfId = charIdAt(state, RESOURCE_PLAYER, 0, 0);
    const plays = viableActions(state, PLAYER_1, 'play-hero-resource');
    const onGandalf = plays.find(
      ea => ea.action.type === 'play-hero-resource'
        && ea.action.attachToCharacterId === gandalfId
        && ea.viable,
    );
    expect(onGandalf).toBeDefined();
  });

  // Bug report (game my7rxgcv-4ujrim, seq 677): a Jewel of Beleriand was
  // transferred to a character who already bore one. Tapped state is irrelevant.
  describe('transfer-item respects the character duplication limit', () => {
    function setup() {
      const base = buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Organization,
        players: [
          {
            id: PLAYER_1,
            companies: [{
              site: RIVENDELL,
              characters: [
                { defId: BILBO, items: [JEWEL_OF_BELERIAND] },
                { defId: ARAGORN, items: [JEWEL_OF_BELERIAND] },
                LEGOLAS,
              ],
            }],
            hand: [],
            siteDeck: [MORIA],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [GANDALF] }], hand: [], siteDeck: [MORIA] },
        ],
        recompute: true,
      });
      const state = setItemStatus(base, RESOURCE_PLAYER, ARAGORN, JEWEL_OF_BELERIAND, CardStatus.Tapped);
      const bilbo = findCharInstanceId(state, RESOURCE_PLAYER, BILBO);
      const aragorn = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
      const legolas = findCharInstanceId(state, RESOURCE_PLAYER, LEGOLAS);
      const chars = state.players[RESOURCE_PLAYER].characters;
      return { state, bilbo, aragorn, legolas, bilboJewel: chars[bilbo].items[0].instanceId, aragornJewel: chars[aragorn].items[0].instanceId };
    }
    function transfers(state: ReturnType<typeof setup>['state']) {
      return viableFor(state, PLAYER_1)
        .filter(a => a.action.type === 'transfer-item')
        .map(a => a.action as TransferItemAction);
    }

    test('no transfer of Aragorn\'s Jewel to Bilbo, who already has one', () => {
      const s = setup();
      expect(transfers(s.state).some(a => a.itemInstanceId === s.aragornJewel && a.toCharacterId === s.bilbo)).toBe(false);
    });

    test('no transfer of Bilbo\'s Jewel to Aragorn, who already has one', () => {
      const s = setup();
      expect(transfers(s.state).some(a => a.itemInstanceId === s.bilboJewel && a.toCharacterId === s.aragorn)).toBe(false);
    });

    test('transfer of Aragorn\'s Jewel to Legolas (no Jewel) is offered', () => {
      const s = setup();
      expect(transfers(s.state).some(a => a.itemInstanceId === s.aragornJewel && a.toCharacterId === s.legolas)).toBe(true);
    });

    test('reducer rejects the forbidden transfer and leaves state unchanged', () => {
      const s = setup();
      const result = reduce(s.state, {
        type: 'transfer-item',
        player: PLAYER_1,
        itemInstanceId: s.aragornJewel,
        fromCharacterId: s.aragorn,
        toCharacterId: s.bilbo,
      });
      expect(result.error).toBeDefined();
      expect(result.state.players[RESOURCE_PLAYER].characters[s.bilbo].items).toHaveLength(1);
      expect(result.state.players[RESOURCE_PLAYER].characters[s.aragorn].items).toHaveLength(1);
    });

    test('once Bilbo transfers his Jewel away, a Jewel may be transferred to him again', () => {
      const s = setup();
      const hop = reduce({ ...s.state, cheatRollTotal: 12 }, {
        type: 'transfer-item',
        player: PLAYER_1,
        itemInstanceId: s.bilboJewel,
        fromCharacterId: s.bilbo,
        toCharacterId: s.legolas,
      });
      expect(hop.error).toBeUndefined();
      const check = viableFor(hop.state, PLAYER_1).find(a => a.action.type === 'corruption-check')!.action;
      const after = reduce({ ...hop.state, cheatRollTotal: 12 }, check);
      expect(after.error).toBeUndefined();
      expect(transfers(after.state).some(a => a.itemInstanceId === s.aragornJewel && a.toCharacterId === s.bilbo)).toBe(true);
    });
  });

  // ─── Rule: Tap this item and make a roll — untap the bearer on > 6 ───────

  function orgStateWithJewel(bearerStatus: CardStatus) {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: LONELY_MOUNTAIN, characters: [GANDALF] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const withJewel = attachItemToChar(base, RESOURCE_PLAYER, GANDALF, JEWEL_OF_BELERIAND);
    return setCharStatus(withJewel, RESOURCE_PLAYER, GANDALF, bearerStatus);
  }

  test('grant-action is available during bearer\'s organization phase', () => {
    const state = orgStateWithJewel(CardStatus.Tapped);
    const actions = viableActions(state, PLAYER_1, 'activate-granted-action');
    const jewelActions = actions.filter(
      ea => (ea.action as ActivateGrantedAction).actionId === 'tap-roll-untap-bearer',
    );
    expect(jewelActions).toHaveLength(1);
  });

  test('roll greater than 6 taps the item and untaps a tapped bearer', () => {
    const state = orgStateWithJewel(CardStatus.Tapped);
    const gandalfId = findCharInstanceId(state, RESOURCE_PLAYER, GANDALF);
    const gandalfInPlay = state.players[RESOURCE_PLAYER].characters[gandalfId];
    const jewelInstId = gandalfInPlay.items[0].instanceId;
    expect(gandalfInPlay.items[0].status).toBe(CardStatus.Untapped);

    const action = viableActions(state, PLAYER_1, 'activate-granted-action').find(
      ea => (ea.action as ActivateGrantedAction).actionId === 'tap-roll-untap-bearer',
    )!.action;

    // Force a roll total of 7 (> 6).
    const result = dispatchResult({ ...state, cheatRollTotal: 7 }, action);
    const next = result.state;

    const jewelAfter = next.players[RESOURCE_PLAYER].characters[gandalfId].items
      .find(i => i.instanceId === jewelInstId)!;
    expect(jewelAfter.status).toBe(CardStatus.Tapped);
    expectCharStatus(next, RESOURCE_PLAYER, GANDALF, CardStatus.Untapped);
    expect(result.effects?.some(e => e.effect === 'dice-roll')).toBe(true);
  });

  test('roll of 6 or less taps the item but leaves the bearer tapped', () => {
    const state = orgStateWithJewel(CardStatus.Tapped);
    const gandalfId = findCharInstanceId(state, RESOURCE_PLAYER, GANDALF);
    const jewelInstId = state.players[RESOURCE_PLAYER].characters[gandalfId].items[0].instanceId;

    const action = viableActions(state, PLAYER_1, 'activate-granted-action').find(
      ea => (ea.action as ActivateGrantedAction).actionId === 'tap-roll-untap-bearer',
    )!.action;

    // Force a roll total of 6 (not > 6).
    const next = dispatch({ ...state, cheatRollTotal: 6 }, action);

    const jewelAfter = next.players[RESOURCE_PLAYER].characters[gandalfId].items
      .find(i => i.instanceId === jewelInstId)!;
    expect(jewelAfter.status).toBe(CardStatus.Tapped);
    expectCharStatus(next, RESOURCE_PLAYER, GANDALF, CardStatus.Tapped);
  });

  test('tapped Jewel of Beleriand cannot be activated again', () => {
    const state = orgStateWithJewel(CardStatus.Tapped);
    const gandalfId = findCharInstanceId(state, RESOURCE_PLAYER, GANDALF);
    const gandalfInPlay = state.players[RESOURCE_PLAYER].characters[gandalfId];
    const jewelInstId = gandalfInPlay.items[0].instanceId;
    const tappedJewel = {
      ...state,
      players: [
        {
          ...state.players[0],
          characters: {
            ...state.players[0].characters,
            [gandalfId as string]: {
              ...gandalfInPlay,
              items: gandalfInPlay.items.map(it =>
                it.instanceId === jewelInstId ? { ...it, status: CardStatus.Tapped } : it,
              ),
            },
          },
        },
        state.players[1],
      ] as const,
    };

    const actions = viableActions(tappedJewel, PLAYER_1, 'activate-granted-action');
    const jewelActions = actions.filter(
      ea => (ea.action as ActivateGrantedAction).actionId === 'tap-roll-untap-bearer',
    );
    expect(jewelActions).toHaveLength(0);
  });

  // Bug report (msg a1acf4ff5e9d2883): Jewel of Beleriand's untap-on-roll
  // let a Glorfindel II bearing a Reforging (tw-314) untap despite Reforging's
  // "the bearer may not untap until Reforging is stored" lock. The granted
  // action's `set-character-status`/`bearer` apply must honour the same
  // `bearer-cannot-untap` constraint the organization-phase untap sweep does.
  test('a successful roll does NOT untap a bearer locked by bearer-cannot-untap (e.g. Reforging)', () => {
    const state = orgStateWithJewel(CardStatus.Tapped);
    const gandalfId = findCharInstanceId(state, RESOURCE_PLAYER, GANDALF);
    const jewelInstId = state.players[RESOURCE_PLAYER].characters[gandalfId].items[0].instanceId;

    // The lock binds only while its source card is borne by the character
    // (a card-less lock is a stale leftover), so Gandalf carries the Reforging.
    const p1 = state.players[RESOURCE_PLAYER];
    const gandalf = p1.characters[gandalfId];
    const locked = {
      ...state,
      players: [
        {
          ...p1,
          characters: {
            ...p1.characters,
            [gandalfId]: {
              ...gandalf,
              items: [...gandalf.items, { instanceId: 'reforging-1' as CardInstanceId, definitionId: 'tw-314' as CardDefinitionId, status: CardStatus.Untapped }],
            },
          },
        },
        state.players[1],
      ] as typeof state.players,
      activeConstraints: [
        ...state.activeConstraints,
        {
          id: 'lock-1' as unknown as (typeof state.activeConstraints)[number]['id'],
          source: 'reforging-1' as CardInstanceId,
          sourceDefinitionId: 'tw-314' as CardDefinitionId,
          scope: { kind: 'until-cleared' as const },
          target: { kind: 'character' as const, characterId: gandalfId },
          kind: { type: 'bearer-cannot-untap' as const, cardInstanceId: 'reforging-1' as CardInstanceId },
        },
      ],
    };

    const action = viableActions(locked, PLAYER_1, 'activate-granted-action').find(
      ea => (ea.action as ActivateGrantedAction).actionId === 'tap-roll-untap-bearer',
    )!.action;

    // Force a roll total of 7 (> 6) — would untap the bearer if unlocked.
    const next = dispatch({ ...locked, cheatRollTotal: 7 }, action);

    const jewelAfter = next.players[RESOURCE_PLAYER].characters[gandalfId].items
      .find(i => i.instanceId === jewelInstId)!;
    expect(jewelAfter.status).toBe(CardStatus.Tapped);
    expectCharStatus(next, RESOURCE_PLAYER, GANDALF, CardStatus.Tapped);
  });

  test('roll can be attempted even when the bearer is already untapped (no-op untap)', () => {
    const state = orgStateWithJewel(CardStatus.Untapped);
    const action = viableActions(state, PLAYER_1, 'activate-granted-action').find(
      ea => (ea.action as ActivateGrantedAction).actionId === 'tap-roll-untap-bearer',
    )!.action;

    const next = dispatch({ ...state, cheatRollTotal: 7 }, action);
    expectCharStatus(next, RESOURCE_PLAYER, GANDALF, CardStatus.Untapped);
  });

  // ─── Rule 2.1.1: resource/character actions on cards in play are usable
  //     during any phase of the resource player's turn ─────────────────────

  test('grant-action is available during the bearer\'s site phase (rule 2.1.1)', () => {
    const state = buildSitePhaseState({
      site: LONELY_MOUNTAIN,
      characters: [{ defId: GANDALF, items: [JEWEL_OF_BELERIAND] }],
    });
    const gandalfId = charIdAt(state, RESOURCE_PLAYER, 0, 0);
    const tapped = setCharStatus(state, RESOURCE_PLAYER, GANDALF, CardStatus.Tapped);

    const actions = viableActions(tapped, PLAYER_1, 'activate-granted-action');
    const jewelActions = actions.filter(
      ea => (ea.action as ActivateGrantedAction).actionId === 'tap-roll-untap-bearer'
        && (ea.action as ActivateGrantedAction).characterId === gandalfId,
    );
    expect(jewelActions).toHaveLength(1);
  });
});
