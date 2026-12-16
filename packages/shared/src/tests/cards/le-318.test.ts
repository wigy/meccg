/**
 * @module le-318.test
 *
 * Card test: Magic Ring of Fury (le-318)
 * Type: minion-resource-item (subtype: special, alignment: ringwraith)
 * Keywords: ring, magic-ring
 * Corruption: 2, Marshalling Points: 2 (item)
 *
 * "Magic Ring. Playable only with a gold ring and after a test indicates a
 *  Magic Ring. Gives the bearer warrior skill. If the bearer is already a
 *  warrior, he gets +2 to prowess. Cannot be duplicated on a given
 *  character."
 *
 * Minion counterpart of Magic Ring of Courage (tw-271, certified); same DSL.
 *
 * Engine support:
 * | # | Rule                                                 | Status      | Notes                                         |
 * |---|------------------------------------------------------|-------------|-----------------------------------------------|
 * | 1 | Playable only after a gold-ring test rolls Magic Ring| IMPLEMENTED | `magic-ring` keyword matched vs ring-test-table|
 * | 2 | Gives the bearer warrior skill                       | IMPLEMENTED | grant-skill + getEffectiveSkills()            |
 * | 3 | Natural warrior gets +2 prowess                      | IMPLEMENTED | stat-modifier when bearer.naturalSkills       |
 * | 4 | Ring-only warrior does not get +2                    | IMPLEMENTED | gate reads printed skills only                |
 * | 5 | Cannot be duplicated on a given character            | IMPLEMENTED | duplication-limit scope:character max:1       |
 *
 * Rule 1 also fixes a data bug: the card carried only the `ring` keyword, so
 * the ring-play-offer path (which matches hand cards' keywords against the
 * rolled RingCategory) could never offer it.
 *
 * Fixtures (minion):
 * - GORBAG (le-11): warrior/scout, prowess 6 — natural warrior.
 * - LAYOS (le-19): sage/diplomat, prowess 3 — not a warrior.
 * - SHAGRAT (le-39): opponent dummy.
 * - THE_LEAST_OF_GOLD_RINGS (le-315): minion gold ring, Magic Ring on 1–7.
 * - BLACK_MACE (le-299): "Warrior only: +3 prowess" — observes the granted
 *   warrior skill (its gate reads effective `bearer.skills`).
 */

import { describe, test, expect, beforeEach } from 'vitest';
import { Alignment, type CardDefinitionId } from '../../index.js';
import {
  PLAYER_1, PLAYER_2,
  Phase,
  buildTestState, resetMint, recomputeDerived, getCharacter,
  findCharInstanceId, viableActions, dispatch,
  attachItemToChar, addCardToHand,
  RESOURCE_PLAYER,
  enqueueGoldRingTest,
} from '../test-helpers.js';

const MAGIC_RING_OF_FURY = 'le-318' as CardDefinitionId;
const THE_LEAST_OF_GOLD_RINGS = 'le-315' as CardDefinitionId;
const BLACK_MACE = 'le-299' as CardDefinitionId;

const GORBAG = 'le-11' as CardDefinitionId;
const LAYOS = 'le-19' as CardDefinitionId;
const SHAGRAT = 'le-39' as CardDefinitionId;

const DOL_GULDUR = 'le-367' as CardDefinitionId;
const MINAS_MORGUL = 'le-390' as CardDefinitionId;
const MORIA = 'le-392' as CardDefinitionId;
const BARAD_DUR = 'le-352' as CardDefinitionId;

describe('Magic Ring of Fury (le-318)', () => {
  beforeEach(() => resetMint());

  // ── Rule 1: playable only after a gold-ring test indicates a Magic Ring ──

  test('offered after a gold-ring test rolls within the Magic Ring range, and moves onto the bearer', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: MORIA, characters: [GORBAG] }], hand: [], siteDeck: [DOL_GULDUR] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters: [SHAGRAT] }], hand: [], siteDeck: [BARAD_DUR] },
      ],
    });

    const gorbagId = findCharInstanceId(base, RESOURCE_PLAYER, GORBAG);
    const withGold = attachItemToChar(base, RESOURCE_PLAYER, GORBAG, THE_LEAST_OF_GOLD_RINGS);
    const goldId = withGold.players[RESOURCE_PLAYER].characters[gorbagId].items[0].instanceId;
    const withHand = addCardToHand(withGold, RESOURCE_PLAYER, MAGIC_RING_OF_FURY);

    const pending = enqueueGoldRingTest(withHand, PLAYER_1, goldId, gorbagId);
    const afterRoll = dispatch(
      { ...pending, cheatRollTotal: 4 },
      viableActions(pending, PLAYER_1, 'gold-ring-test-roll')[0].action,
    );

    const plays = viableActions(afterRoll, PLAYER_1, 'play-ring-after-test');
    expect(plays).toHaveLength(1);

    const afterPlay = dispatch(afterRoll, plays[0].action);
    expect(afterPlay.players[RESOURCE_PLAYER].hand.some(c => c.definitionId === MAGIC_RING_OF_FURY)).toBe(false);
    expect(
      afterPlay.players[RESOURCE_PLAYER].characters[gorbagId].items.some(i => i.definitionId === MAGIC_RING_OF_FURY),
    ).toBe(true);
  });

  test('not offered when the gold-ring test roll is outside the Magic Ring range', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: MORIA, characters: [GORBAG] }], hand: [], siteDeck: [DOL_GULDUR] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters: [SHAGRAT] }], hand: [], siteDeck: [BARAD_DUR] },
      ],
    });

    const gorbagId = findCharInstanceId(base, RESOURCE_PLAYER, GORBAG);
    const withGold = attachItemToChar(base, RESOURCE_PLAYER, GORBAG, THE_LEAST_OF_GOLD_RINGS);
    const goldId = withGold.players[RESOURCE_PLAYER].characters[gorbagId].items[0].instanceId;
    const withHand = addCardToHand(withGold, RESOURCE_PLAYER, MAGIC_RING_OF_FURY);

    const pending = enqueueGoldRingTest(withHand, PLAYER_1, goldId, gorbagId);
    const afterRoll = dispatch(
      { ...pending, cheatRollTotal: 9 },
      viableActions(pending, PLAYER_1, 'gold-ring-test-roll')[0].action,
    );

    expect(viableActions(afterRoll, PLAYER_1, 'play-ring-after-test')).toHaveLength(0);
  });

  // ── Rule 2: gives the bearer warrior skill ───────────────────────────────

  test('non-warrior bearer (Layos) qualifies for a "Warrior only" Black Mace bonus with the ring', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [LAYOS] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters: [SHAGRAT] }], hand: [], siteDeck: [BARAD_DUR] },
      ],
    });

    const maceOnly = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, LAYOS, BLACK_MACE));
    expect(getCharacter(maceOnly, RESOURCE_PLAYER, LAYOS).effectiveStats.prowess).toBe(3); // no warrior → no mace bonus

    const withRing = recomputeDerived(attachItemToChar(maceOnly, RESOURCE_PLAYER, LAYOS, MAGIC_RING_OF_FURY));
    expect(getCharacter(withRing, RESOURCE_PLAYER, LAYOS).effectiveStats.prowess).toBe(6); // 3 + 3 (mace, now warrior)
  });

  // ── Rules 3 & 4: +2 prowess only for a natural warrior ───────────────────

  test('natural warrior bearer (Gorbag) gets +2 prowess', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [GORBAG] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters: [SHAGRAT] }], hand: [], siteDeck: [BARAD_DUR] },
      ],
    });
    expect(getCharacter(base, RESOURCE_PLAYER, GORBAG).effectiveStats.prowess).toBe(6);

    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, GORBAG, MAGIC_RING_OF_FURY));
    expect(getCharacter(state, RESOURCE_PLAYER, GORBAG).effectiveStats.prowess).toBe(8);
  });

  test('non-warrior bearer (Layos) gets no +2, despite gaining warrior skill from the ring', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [LAYOS] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters: [SHAGRAT] }], hand: [], siteDeck: [BARAD_DUR] },
      ],
    });

    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, LAYOS, MAGIC_RING_OF_FURY));
    expect(getCharacter(state, RESOURCE_PLAYER, LAYOS).effectiveStats.prowess).toBe(3);
  });

  // ── Rule 5: cannot be duplicated on a given character ────────────────────

  test('a character already bearing a copy is not offered a second one after the gold-ring test', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: MORIA, characters: [GORBAG] }], hand: [], siteDeck: [DOL_GULDUR] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters: [SHAGRAT] }], hand: [], siteDeck: [BARAD_DUR] },
      ],
    });

    const gorbagId = findCharInstanceId(base, RESOURCE_PLAYER, GORBAG);
    const withExisting = attachItemToChar(base, RESOURCE_PLAYER, GORBAG, MAGIC_RING_OF_FURY);
    const withGold = attachItemToChar(withExisting, RESOURCE_PLAYER, GORBAG, THE_LEAST_OF_GOLD_RINGS);
    const goldId = withGold.players[RESOURCE_PLAYER].characters[gorbagId].items
      .find(i => i.definitionId === THE_LEAST_OF_GOLD_RINGS)!.instanceId;
    const withHand = addCardToHand(withGold, RESOURCE_PLAYER, MAGIC_RING_OF_FURY);

    const pending = enqueueGoldRingTest(withHand, PLAYER_1, goldId, gorbagId);
    const afterRoll = dispatch(
      { ...pending, cheatRollTotal: 4 },
      viableActions(pending, PLAYER_1, 'gold-ring-test-roll')[0].action,
    );

    expect(viableActions(afterRoll, PLAYER_1, 'play-ring-after-test')).toHaveLength(0);
  });
});
