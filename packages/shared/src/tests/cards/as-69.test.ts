/**
 * @module as-69.test
 *
 * Card test: The Ithil-stone (as-69)
 * Type: hero-resource-item (Special Item), unique, Palantír.
 * 5 MP (item), 4 corruption points.
 *
 * Card text: "Unique. Palantír. Playable at Barad-dûr. When a character taps
 * to play Ithil-stone, make a roll. If the result plus the number of scouts in
 * his company is greater than 9, The Ithil-stone is successfully played.
 * Otherwise, the bearer is eliminated and The Ithil-stone is placed in your
 * out-of-play pile. Bearer makes a corruption check at the end of each of his
 * untap phases. Bane of the Ithil-stone is discarded and cannot be played. If
 * The Lidless Eye is in play, its player's hand size decreases by two."
 *
 * | # | Rule                                           | Mechanism                                                       |
 * |---|------------------------------------------------|-----------------------------------------------------------------|
 * | 1 | Unique, Palantír                               | data `unique: true`, `keywords: ["palantir"]`                   |
 * | 2 | Playable at Barad-dûr (only)                   | `item-play-site sites: ["Barad-dûr"]`                           |
 * | 3 | Play roll: 2d6 + scouts in company > 9         | `item-play-roll` → `dice-check` (threshold 9, gt, +1 per scout) |
 * | 4 | Failure: bearer eliminated, stone out-of-play  | `onFail`: move target in-play → out-of-play, eliminate-character |
 * | 5 | Corruption check at end of each untap phase    | `on-event untap-phase-end` → `force-check corruption` (bearer)  |
 * | 6 | Bane of the Ithil-stone is discarded           | `onPass`: `discard-named-in-play` "Bane of the Ithil-stone"     |
 * | 7 | … and cannot be played                         | tw-13 `play-condition card-not-in-play` "The Ithil-stone"       |
 * | 8 | Lidless Eye player's hand size −2              | `hand-size-modifier -2 playerWithCardInPlay: "The Lidless Eye"` |
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, buildSitePhaseState, resetMint, makeMHState,
  Phase, Alignment, PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  CardStatus, ARAGORN, LEGOLAS, GIMLI, BILBO, LORIEN, RIVENDELL, MORIA, MINAS_TIRITH,
  dispatch, viableActions, viableActionsForHandCard, attachItemToChar, addCardInPlay,
  findCharInstanceId, playItemAndResolveRoll,
} from '../test-helpers.js';
import { HAND_SIZE } from '../../index.js';
import type { CardDefinitionId, CardInPlay, CardInstanceId, CorruptionCheckAction, GameState } from '../../index.js';
import { resolveHandSize } from '../../engine/effects/index.js';
import { recomputeDerived } from '../../engine/recompute-derived.js';

const ITHIL_STONE = 'as-69' as CardDefinitionId;
const BANE = 'tw-13' as CardDefinitionId;
const LIDLESS_EYE = 'le-203' as CardDefinitionId;
const BARAD_DUR = 'tw-374' as CardDefinitionId;   // hero Barad-dûr (dark-hold)
const CARN_DUM = 'tw-385' as CardDefinitionId;
const LUGDUSH = 'le-21' as CardDefinitionId;      // minion character
const MINAS_MORGUL = 'le-390' as CardDefinitionId;

describe('The Ithil-stone (as-69)', () => {
  beforeEach(() => resetMint());

  // ── Rule 2: playable at Barad-dûr only ─────────────────────────────────────

  test('playable at Barad-dûr', () => {
    const state = buildSitePhaseState({ site: BARAD_DUR, characters: [LEGOLAS], hand: [ITHIL_STONE] });
    expect(viableActionsForHandCard(state, PLAYER_1, 'play-hero-resource', RESOURCE_PLAYER, ITHIL_STONE)).toHaveLength(1);
  });

  test('not playable at another dark-hold', () => {
    const state = buildSitePhaseState({ site: CARN_DUM, characters: [LEGOLAS], hand: [ITHIL_STONE] });
    expect(viableActionsForHandCard(state, PLAYER_1, 'play-hero-resource', RESOURCE_PLAYER, ITHIL_STONE)).toHaveLength(0);
  });

  // ── Rule 1: unique ─────────────────────────────────────────────────────────

  test('a second Ithil-stone is not playable while one is in play', () => {
    const base = buildSitePhaseState({ site: BARAD_DUR, characters: [LEGOLAS, GIMLI], hand: [ITHIL_STONE] });
    const state = attachItemToChar(base, RESOURCE_PLAYER, GIMLI, ITHIL_STONE);
    expect(viableActionsForHandCard(state, PLAYER_1, 'play-hero-resource', RESOURCE_PLAYER, ITHIL_STONE)).toHaveLength(0);
  });

  // ── Rules 3/4: the play roll ───────────────────────────────────────────────

  test('playing taps the bearer and queues a play roll before the stone is secured', () => {
    const state = buildSitePhaseState({ site: BARAD_DUR, characters: [LEGOLAS], hand: [ITHIL_STONE] });
    const bearerId = findCharInstanceId(state, RESOURCE_PLAYER, LEGOLAS);
    const [play] = viableActionsForHandCard(state, PLAYER_1, 'play-hero-resource', RESOURCE_PLAYER, ITHIL_STONE);
    const played = dispatch(state, play.action);
    expect(played.players[RESOURCE_PLAYER].characters[bearerId].status).toBe(CardStatus.Tapped);
    const pending = played.pendingResolutions.filter(r => r.kind.type === 'dice-check');
    expect(pending).toHaveLength(1);
    if (pending[0].kind.type !== 'dice-check') return;
    expect(pending[0].actor).toBe(PLAYER_1);
    expect(pending[0].kind.threshold).toBe(9);
    expect(pending[0].kind.comparison).toBe('gt');
    // No scouts in Legolas's company → no bonus.
    expect(pending[0].kind.modifiers).toEqual([]);
  });

  test('roll of 10 with no scouts succeeds: the stone stays on the bearer', () => {
    const state = buildSitePhaseState({ site: BARAD_DUR, characters: [LEGOLAS], hand: [ITHIL_STONE] });
    const { after, bearerId, itemId: stoneId } = playItemAndResolveRoll(state, ITHIL_STONE, LEGOLAS, 10);
    const bearer = after.players[RESOURCE_PLAYER].characters[bearerId];
    expect(bearer).toBeDefined();
    expect(bearer.items.map(i => i.instanceId)).toContain(stoneId);
    expect(after.pendingResolutions.filter(r => r.kind.type === 'dice-check')).toHaveLength(0);
  });

  test('roll of 9 with no scouts fails: bearer eliminated, stone to the out-of-play pile', () => {
    const state = buildSitePhaseState({ site: BARAD_DUR, characters: [LEGOLAS], hand: [ITHIL_STONE] });
    const { after, bearerId, itemId: stoneId } = playItemAndResolveRoll(state, ITHIL_STONE, LEGOLAS, 9);
    const p1 = after.players[RESOURCE_PLAYER];
    expect(p1.characters[bearerId]).toBeUndefined();
    expect(p1.outOfPlayPile.some(c => c.instanceId === bearerId)).toBe(true);
    expect(p1.outOfPlayPile.some(c => c.instanceId === stoneId)).toBe(true);
    expect(p1.discardPile.some(c => c.instanceId === stoneId)).toBe(false);
  });

  test('each scout in the company adds +1: roll of 8 with two scouts succeeds', () => {
    // Legolas bears; Aragorn and Bilbo are scouts in his company (+2).
    const state = buildSitePhaseState({ site: BARAD_DUR, characters: [LEGOLAS, ARAGORN, BILBO], hand: [ITHIL_STONE] });
    const { played, after, bearerId, itemId: stoneId } = playItemAndResolveRoll(state, ITHIL_STONE, LEGOLAS, 8);
    const pending = played.pendingResolutions.find(r => r.kind.type === 'dice-check');
    expect(pending?.kind.type === 'dice-check' && pending.kind.modifiers).toEqual([{ kind: 'constant', value: 2 }]);
    expect(after.players[RESOURCE_PLAYER].characters[bearerId].items.map(i => i.instanceId)).toContain(stoneId);
  });

  test('a scout bearer counts himself: roll of 9 with the bearer as the only scout succeeds', () => {
    const state = buildSitePhaseState({ site: BARAD_DUR, characters: [ARAGORN], hand: [ITHIL_STONE] });
    const { after, bearerId, itemId: stoneId } = playItemAndResolveRoll(state, ITHIL_STONE, ARAGORN, 9);
    expect(after.players[RESOURCE_PLAYER].characters[bearerId].items.map(i => i.instanceId)).toContain(stoneId);
  });

  test('roll of 7 with two scouts (total 9) fails', () => {
    const state = buildSitePhaseState({ site: BARAD_DUR, characters: [LEGOLAS, ARAGORN, BILBO], hand: [ITHIL_STONE] });
    const { after, bearerId, itemId: stoneId } = playItemAndResolveRoll(state, ITHIL_STONE, LEGOLAS, 7);
    const p1 = after.players[RESOURCE_PLAYER];
    expect(p1.characters[bearerId]).toBeUndefined();
    expect(p1.outOfPlayPile.some(c => c.instanceId === stoneId)).toBe(true);
    // The rest of the company is unaffected.
    expect(p1.characters[findCharInstanceId(after, RESOURCE_PLAYER, ARAGORN)]).toBeDefined();
  });

  // ── Rule 6: Bane of the Ithil-stone is discarded ───────────────────────────

  test('a successful play discards Bane of the Ithil-stone from play', () => {
    const base = buildSitePhaseState({ site: BARAD_DUR, characters: [LEGOLAS], hand: [ITHIL_STONE] });
    const bane: CardInPlay = { instanceId: 'p2-bane' as CardInstanceId, definitionId: BANE, status: CardStatus.Untapped };
    const state: GameState = {
      ...base,
      players: [base.players[0], { ...base.players[1], cardsInPlay: [bane] }],
    };
    const { after } = playItemAndResolveRoll(state, ITHIL_STONE, LEGOLAS, 10);
    expect(after.players[HAZARD_PLAYER].cardsInPlay.some(c => c.instanceId === bane.instanceId)).toBe(false);
    expect(after.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === bane.instanceId)).toBe(true);
  });

  test('a failed play leaves Bane of the Ithil-stone in play', () => {
    const base = buildSitePhaseState({ site: BARAD_DUR, characters: [LEGOLAS], hand: [ITHIL_STONE] });
    const bane: CardInPlay = { instanceId: 'p2-bane' as CardInstanceId, definitionId: BANE, status: CardStatus.Untapped };
    const state: GameState = {
      ...base,
      players: [base.players[0], { ...base.players[1], cardsInPlay: [bane] }],
    };
    const { after } = playItemAndResolveRoll(state, ITHIL_STONE, LEGOLAS, 5);
    expect(after.players[HAZARD_PLAYER].cardsInPlay.some(c => c.instanceId === bane.instanceId)).toBe(true);
  });

  // ── Rule 7: Bane of the Ithil-stone cannot be played ───────────────────────

  test('Bane of the Ithil-stone is playable when the Ithil-stone is not in play', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [BANE], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const state: GameState = { ...base, phaseState: makeMHState() };
    expect(viableActions(state, PLAYER_2, 'play-hazard')).toHaveLength(1);
  });

  test('Bane of the Ithil-stone cannot be played while the Ithil-stone is in play', () => {
    const base = attachItemToChar(buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [BANE], siteDeck: [MINAS_TIRITH] },
      ],
    }), RESOURCE_PLAYER, ARAGORN, ITHIL_STONE);
    const state: GameState = { ...base, phaseState: makeMHState() };
    expect(viableActions(state, PLAYER_2, 'play-hazard')).toHaveLength(0);
  });

  // ── Rule 5: corruption check at the end of each untap phase ───────────────

  test('bearer makes a corruption check at the end of his untap phase', () => {
    const state = recomputeDerived(attachItemToChar(buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Untap,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [LEGOLAS] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [GIMLI] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    }), RESOURCE_PLAYER, LEGOLAS, ITHIL_STONE));
    const bearerId = findCharInstanceId(state, RESOURCE_PLAYER, LEGOLAS);
    const after = dispatch(dispatch(state, { type: 'untap', player: PLAYER_1 }), { type: 'pass', player: PLAYER_2 });
    expect(after.phaseState.phase).toBe(Phase.Organization);
    const pending = after.pendingResolutions.filter(r => r.kind.type === 'corruption-check');
    expect(pending).toHaveLength(1);
    if (pending[0].kind.type !== 'corruption-check') return;
    expect(pending[0].kind.characterId).toBe(bearerId);
    expect(pending[0].kind.reason).toBe('The Ithil-stone');
    const checks = viableActions(after, PLAYER_1, 'corruption-check');
    expect(checks).toHaveLength(1);
    expect((checks[0].action as CorruptionCheckAction).corruptionPoints).toBe(4);
  });

  test('no check during the opponent\'s untap phase', () => {
    const state = recomputeDerived(attachItemToChar(buildTestState({
      activePlayer: PLAYER_2,
      phase: Phase.Untap,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [LEGOLAS] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [GIMLI] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    }), RESOURCE_PLAYER, LEGOLAS, ITHIL_STONE));
    const after = dispatch(dispatch(state, { type: 'untap', player: PLAYER_2 }), { type: 'pass', player: PLAYER_1 });
    expect(after.pendingResolutions.filter(r => r.kind.type === 'corruption-check')).toHaveLength(0);
  });

  // ── Rule 8: The Lidless Eye's player's hand size decreases by two ─────────

  test('without the Ithil-stone, The Lidless Eye player keeps one extra card', () => {
    const state = addCardInPlay(buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters: [LUGDUSH] }], hand: [], siteDeck: [] },
      ],
    }), HAZARD_PLAYER, LIDLESS_EYE);
    expect(resolveHandSize(state, HAZARD_PLAYER)).toBe(HAND_SIZE + 1);
  });

  test('with the Ithil-stone in play, The Lidless Eye player\'s hand size drops by two', () => {
    const state = attachItemToChar(addCardInPlay(buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters: [LUGDUSH] }], hand: [], siteDeck: [] },
      ],
    }), HAZARD_PLAYER, LIDLESS_EYE), RESOURCE_PLAYER, ARAGORN, ITHIL_STONE);
    expect(resolveHandSize(state, HAZARD_PLAYER)).toBe(HAND_SIZE + 1 - 2);
    // The stone's own controller is unaffected.
    expect(resolveHandSize(state, RESOURCE_PLAYER)).toBe(HAND_SIZE);
  });

  test('with no Lidless Eye in play, no player\'s hand size changes', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ARAGORN, ITHIL_STONE);
    expect(resolveHandSize(state, RESOURCE_PLAYER)).toBe(HAND_SIZE);
    expect(resolveHandSize(state, HAZARD_PLAYER)).toBe(HAND_SIZE);
  });
});
