/**
 * @module dm-133.test
 *
 * Card test: Free to Choose (dm-133)
 * Type: hero-resource-event (permanent), alignment: wizard
 *
 * Text:
 *   "Playable on an item that normally gives 3 corruption points or more.
 *    Target item gives 2 fewer corruption points (3 fewer if Gates of Morning
 *    is in play). Discard after its bearer makes a corruption check. Cannot be
 *    duplicated on a given item."
 *
 * Modeling:
 *  - `play-target` `target: "item"`, filter `{ target.corruptionPoints:
 *    { $gte: 3 } }` — the item-attached permanent-event shape (Barrow-blade
 *    dm-119), matched against the item's *printed* corruption ("normally
 *    gives"). With no site-type condition and no bearer tap, it is playable
 *    in any phase of the player's turn (rule 2.1.1) on an item borne by any of
 *    the player's characters.
 *  - `in-play-item-modifier` `attachedItemOnly: true`, `corruptionPoints: -2`
 *    plus a `-1` one gated `when: { inPlay: "Gates of Morning" }` — lowers the
 *    host item's own corruption points (never below 0).
 *  - `play-flag: discard-after-bearer-corruption-check` — discarded once the
 *    item's bearer rolls a corruption check.
 *  - `duplication-limit` `scope: "item"` — one copy per item.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER,
  buildTestState, buildSitePhaseState, resetMint, mint,
  dispatch, viableActions, findItemInstanceId, findCharInstanceId,
  getCharacter, playPermanentEventAndResolve, addP1CardsInPlay,
  recomputeDerived, enqueueCorruptionCheck,
} from '../test-helpers.js';
import {
  ARAGORN, LEGOLAS, SCROLL_OF_ISILDUR, THE_MITHRIL_COAT, GATES_OF_MORNING,
  RIVENDELL, MINAS_TIRITH, LORIEN,
  Phase, CardStatus, computeLegalActions,
} from '../../index.js';
import type { CardDefinitionId, CardInstanceId, CorruptionCheckAction, GameState } from '../../index.js';

const FREE_TO_CHOOSE = 'dm-133' as CardDefinitionId;

/** Organization-phase state: Aragorn bears the given items, P1 holds the given hand. */
const orgState = (items: CardDefinitionId[], hand: CardDefinitionId[] = [FREE_TO_CHOOSE]): GameState => buildTestState({
  activePlayer: PLAYER_1,
  phase: Phase.Organization,
  recompute: true,
  players: [
    { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [{ defId: ARAGORN, items }] }], hand, siteDeck: [MINAS_TIRITH] },
    { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
  ],
});

const targetOf = (a: { action: unknown }): CardInstanceId | undefined =>
  (a.action as { targetItemInstanceId?: CardInstanceId }).targetItemInstanceId;

describe('Free to Choose (dm-133)', () => {
  beforeEach(() => resetMint());

  // ── Playability ────────────────────────────────────────────────────────────

  test('playable during the organization phase only on an item that normally gives 3+ corruption points', () => {
    const state = orgState([SCROLL_OF_ISILDUR, THE_MITHRIL_COAT]);
    const scrollId = findItemInstanceId(state, RESOURCE_PLAYER, SCROLL_OF_ISILDUR);
    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    // Scroll of Isildur (3 CP) qualifies; The Mithril-coat (2 CP) does not.
    expect(actions.map(targetOf)).toEqual([scrollId]);
  });

  test('not playable when no borne item gives 3 or more corruption points', () => {
    const state = orgState([THE_MITHRIL_COAT]);
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('also playable during the site phase (no site-phase restriction on its text)', () => {
    const state = buildSitePhaseState({
      site: MINAS_TIRITH,
      characters: [{ defId: ARAGORN, items: [SCROLL_OF_ISILDUR] }],
      hand: [FREE_TO_CHOOSE],
    });
    const scrollId = findItemInstanceId(state, RESOURCE_PLAYER, SCROLL_OF_ISILDUR);
    expect(viableActions(state, PLAYER_1, 'play-permanent-event').map(targetOf)).toContain(scrollId);
  });

  // ── Corruption reduction ───────────────────────────────────────────────────

  test('attaches to the target item, which then gives 2 fewer corruption points (bearer not tapped)', () => {
    const base = orgState([SCROLL_OF_ISILDUR, THE_MITHRIL_COAT]);
    const scrollId = findItemInstanceId(base, RESOURCE_PLAYER, SCROLL_OF_ISILDUR);
    const cardId = base.players[RESOURCE_PLAYER].hand[0].instanceId;
    const before = getCharacter(base, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints;
    expect(before).toBe(5); // 3 (Scroll) + 2 (Mithril-coat)

    const after = playPermanentEventAndResolve(base, PLAYER_1, cardId, undefined, { targetItemInstanceId: scrollId });

    expect(after.players[RESOURCE_PLAYER].cardsInPlay.some(
      c => c.instanceId === cardId && c.attachedToItem === scrollId,
    )).toBe(true);
    // Only the Scroll is reduced (3 → 1); the Mithril-coat still gives 2.
    expect(getCharacter(after, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints).toBe(3);
    expect(getCharacter(after, RESOURCE_PLAYER, ARAGORN).status).toBe(CardStatus.Untapped);
  });

  test('gives 3 fewer corruption points while Gates of Morning is in play', () => {
    let base = orgState([SCROLL_OF_ISILDUR, THE_MITHRIL_COAT]);
    base = recomputeDerived(addP1CardsInPlay(base, [{ instanceId: mint(), definitionId: GATES_OF_MORNING, status: CardStatus.Untapped }]));
    const scrollId = findItemInstanceId(base, RESOURCE_PLAYER, SCROLL_OF_ISILDUR);
    const cardId = base.players[RESOURCE_PLAYER].hand[0].instanceId;

    const after = playPermanentEventAndResolve(base, PLAYER_1, cardId, undefined, { targetItemInstanceId: scrollId });

    // Scroll 3 → 0; Mithril-coat 2.
    expect(getCharacter(after, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints).toBe(2);
  });

  // ── Discard after a corruption check ───────────────────────────────────────

  test('discarded after its bearer makes a corruption check, restoring the item\'s corruption points', () => {
    const base = orgState([SCROLL_OF_ISILDUR, THE_MITHRIL_COAT]);
    const scrollId = findItemInstanceId(base, RESOURCE_PLAYER, SCROLL_OF_ISILDUR);
    const aragornId = findCharInstanceId(base, RESOURCE_PLAYER, ARAGORN);
    const cardId = base.players[RESOURCE_PLAYER].hand[0].instanceId;
    const played = playPermanentEventAndResolve(base, PLAYER_1, cardId, undefined, { targetItemInstanceId: scrollId });

    const withCheck = { ...enqueueCorruptionCheck(played, PLAYER_1, aragornId), cheatRollTotal: 12 };
    const roll = computeLegalActions(withCheck, PLAYER_1)
      .find(ea => ea.viable && ea.action.type === 'corruption-check')!.action as CorruptionCheckAction;
    // The check is made against the reduced total.
    expect(roll.corruptionPoints).toBe(3);
    const after = dispatch(withCheck, roll);

    expect(after.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === cardId)).toBe(false);
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === cardId)).toBe(true);
    // Aragorn passed and keeps the Scroll, now back to its full 3 CP.
    expect(getCharacter(after, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints).toBe(5);
  });

  test('stays in play while its bearer makes no corruption check', () => {
    const base = orgState([SCROLL_OF_ISILDUR]);
    const scrollId = findItemInstanceId(base, RESOURCE_PLAYER, SCROLL_OF_ISILDUR);
    const cardId = base.players[RESOURCE_PLAYER].hand[0].instanceId;
    const played = playPermanentEventAndResolve(base, PLAYER_1, cardId, undefined, { targetItemInstanceId: scrollId });
    expect(played.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === cardId)).toBe(true);
    expect(getCharacter(played, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints).toBe(1);
  });

  // ── Cannot be duplicated on a given item ───────────────────────────────────

  test('a second copy cannot be played on the same item', () => {
    const base = orgState([SCROLL_OF_ISILDUR], [FREE_TO_CHOOSE, FREE_TO_CHOOSE]);
    const scrollId = findItemInstanceId(base, RESOURCE_PLAYER, SCROLL_OF_ISILDUR);
    const cardId = base.players[RESOURCE_PLAYER].hand[0].instanceId;
    const played = playPermanentEventAndResolve(base, PLAYER_1, cardId, undefined, { targetItemInstanceId: scrollId });

    expect(viableActions(played, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });
});
