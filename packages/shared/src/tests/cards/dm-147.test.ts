/**
 * @module dm-147.test
 *
 * Card test: Knowledge of the Enemy (dm-147)
 * Type: hero-resource-event (permanent), Stolen Knowledge, non-unique.
 * Marshalling points: (1) miscellaneous — printed in parentheses, so the point
 * is received only once the card is stored (card `marshallingPoints` 0).
 *
 * Card text: "Stolen Knowledge. Playable on an untapped character at a
 * Shadow-hold [{S}] or Dark-hold [{D}] or if his company faced an agent attack
 * and all of its strikes failed. Tap character. Can be stored at a Haven
 * [{H}]—only if stored do you receive its marshalling point. If stored, you
 * may discard this card and force one non-unique hazard to be removed from the
 * game as you see your opponent discard it through a mechanism of the game."
 *
 * | # | Rule                                                      | Mechanism |
 * |---|-----------------------------------------------------------|-----------|
 * | 1 | Playable on an untapped character at a {S} or {D}         | play-condition site-type [shadow-hold, dark-hold] + play-target character (target.status untapped) |
 * | 2 | … or if his company faced an agent attack, all strikes failed | play-window combat/after-attack, `additional: true`, when attack.source agent ∧ attack.allStrikesFailed |
 * | 3 | Tap character                                             | play-target cost { tap: "character" } |
 * | 4 | Stored at a Haven → its marshalling point                  | storable-at [haven], marshallingPoints 1 |
 * | 5 | If stored, discard to remove a non-unique hazard the opponent discards from the game | remove-discarded-hazard { filter: unique false } |
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  CardStatus, Phase,
  buildTestState, buildSitePhaseState, makePlayDeck, resetMint, addStoredCard, setCharStatus,
  findCharInstanceId, viableActions, dispatch, resolveChain,
  withResolvedAttackStrikes, withDiscardedCard,
  ARAGORN, LEGOLAS, GIMLI, LORIEN, MORIA, MINAS_TIRITH, ORC_PATROL, CAVE_DRAKE,
} from '../test-helpers.js';
import type { CardDefinitionId, GameState, PlayPermanentEventAction } from '../../index.js';
import { enqueuePostAttackPlayOffers } from '../../engine/post-attack-play.js';
import { applyDiscardedHazardRemovalOffers } from '../../engine/discarded-hazard-removal.js';
import { recomputeDerived } from '../../engine/recompute-derived.js';

const KNOWLEDGE = 'dm-147' as CardDefinitionId;
const CARN_DUM = 'tw-380' as CardDefinitionId;  // hero dark-hold
const BERT = 'tw-016' as CardDefinitionId;      // unique hazard creature
const BAG_END = 'tw-372' as CardDefinitionId;   // hero free-hold

describe('Knowledge of the Enemy (dm-147)', () => {
  beforeEach(() => resetMint());

  // ── Rule 1 + 3: untapped character at a Shadow-hold / Dark-hold ───────────

  test.each([
    ['Shadow-hold (Moria)', MORIA],
    ['Dark-hold (Carn Dûm)', CARN_DUM],
  ])('organization phase: playable on an untapped character at a %s', (_label, site) => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site, characters: [ARAGORN, GIMLI] }], hand: [KNOWLEDGE], siteDeck: [LORIEN], playDeck: makePlayDeck() },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const state = setCharStatus(base, RESOURCE_PLAYER, GIMLI, CardStatus.Tapped);
    const targets = viableActions(state, PLAYER_1, 'play-permanent-event')
      .map(ea => (ea.action as PlayPermanentEventAction).targetCharacterId);
    expect(targets).toEqual([findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN)]);
  });

  test('NOT playable at a Free-hold without an agent attack', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: BAG_END, characters: [ARAGORN] }], hand: [KNOWLEDGE], siteDeck: [LORIEN], playDeck: makePlayDeck() },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('site phase at a Shadow-hold: playing it taps the character and attaches the card, no MP yet', () => {
    const state = buildSitePhaseState({ characters: [ARAGORN], site: MORIA, hand: [KNOWLEDGE] });
    const plays = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(plays).toHaveLength(1);
    const played = recomputeDerived(resolveChain(dispatch(state, plays[0].action)));
    const aragorn = played.players[RESOURCE_PLAYER].characters[findCharInstanceId(played, RESOURCE_PLAYER, ARAGORN)];
    expect(aragorn.status).toBe(CardStatus.Tapped);
    expect(aragorn.items.some(i => i.definitionId === KNOWLEDGE)).toBe(true);
    expect(played.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);
  });

  // ── Rule 2: after an agent attack whose strikes all failed ────────────────

  test.each([
    ['all defeated', ['success', 'success'] as const],
    ['one defeated, one failed but agent survived', ['success', 'survived'] as const],
  ])('an agent attack whose strikes all failed (%s) opens the window, even at a Free-hold', (_label, results) => {
    const base = buildSitePhaseState({ characters: [ARAGORN, GIMLI, LEGOLAS], site: BAG_END, hand: [KNOWLEDGE] });
    const prev = withResolvedAttackStrikes(base, results);
    const after = enqueuePostAttackPlayOffers(prev, { ...prev, combat: null });
    expect(after.pendingResolutions.some(r => r.kind.type === 'post-attack-play-offer')).toBe(true);
  });

  test.each([
    ['one strike wounded a character', ['success', 'wounded'] as const],
    ['one strike was a tie (ineffectual, not failed)', ['success', 'tie'] as const],
    ['the attack was canceled (no strikes)', [] as const],
  ])('no window when %s', (_label, results) => {
    const base = buildSitePhaseState({ characters: [ARAGORN, GIMLI], site: BAG_END, hand: [KNOWLEDGE] });
    const prev = withResolvedAttackStrikes(base, results);
    const after = enqueuePostAttackPlayOffers(prev, { ...prev, combat: null });
    expect(after.pendingResolutions.some(r => r.kind.type === 'post-attack-play-offer')).toBe(false);
  });

  test('no window after a hazard-creature (non-agent) attack whose strikes all failed', () => {
    const base = buildSitePhaseState({ characters: [ARAGORN, GIMLI], site: BAG_END, hand: [KNOWLEDGE] });
    const prev = withResolvedAttackStrikes(base, ['success'], 'creature');
    const after = enqueuePostAttackPlayOffers(prev, { ...prev, combat: null });
    expect(after.pendingResolutions.some(r => r.kind.type === 'post-attack-play-offer')).toBe(false);
  });

  test('played from the window on an untapped character: taps him and attaches the card', () => {
    const base = buildSitePhaseState({ characters: [ARAGORN, GIMLI], site: BAG_END, hand: [KNOWLEDGE] });
    const prev = withResolvedAttackStrikes(setCharStatus(base, RESOURCE_PLAYER, ARAGORN, CardStatus.Tapped), ['success']);
    const offered = enqueuePostAttackPlayOffers(prev, { ...prev, combat: null });
    const plays = viableActions(offered, PLAYER_1, 'play-permanent-event');
    const gimliId = findCharInstanceId(offered, RESOURCE_PLAYER, GIMLI);
    expect(plays.map(ea => (ea.action as PlayPermanentEventAction).targetCharacterId)).toEqual([gimliId]);

    const played = recomputeDerived(resolveChain(dispatch(offered, plays[0].action)));
    const gimli = played.players[RESOURCE_PLAYER].characters[gimliId];
    expect(gimli.status).toBe(CardStatus.Tapped);
    expect(gimli.items.some(i => i.definitionId === KNOWLEDGE)).toBe(true);
  });

  // ── Rule 4: stored at a Haven → 1 MP ──────────────────────────────────────

  test('storable at a Haven, then worth 1 misc MP', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: LORIEN, characters: [{ defId: ARAGORN, items: [KNOWLEDGE] }] }], hand: [], siteDeck: [MORIA], playDeck: makePlayDeck() },
        { id: PLAYER_2, companies: [{ site: MORIA, characters: [LEGOLAS] }], hand: [], siteDeck: [LORIEN] },
      ],
    });
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);
    const store = viableActions(state, PLAYER_1, 'store-item');
    expect(store).toHaveLength(1);
    const stored = recomputeDerived(dispatch(state, store[0].action));
    expect(stored.players[RESOURCE_PLAYER].killPile.find(c => c.definitionId === KNOWLEDGE)?.storedAtSite).toBeDefined();
    expect(stored.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(1);
  });

  test('NOT storable away from a Haven', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [{ defId: ARAGORN, items: [KNOWLEDGE] }] }], hand: [], siteDeck: [LORIEN], playDeck: makePlayDeck() },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'store-item')).toHaveLength(0);
  });

  // ── Rule 5: stored → remove a non-unique hazard the opponent discards ─────

  test('stored: opponent discarding a non-unique hazard opens the offer; accepting removes it from the game', () => {
    const base = buildSitePhaseState({ characters: [ARAGORN], site: LORIEN });
    const { state: withStored, instanceId: storedId } = addStoredCard(base, RESOURCE_PLAYER, KNOWLEDGE, LORIEN);
    const prev = recomputeDerived(withStored);
    expect(prev.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(1);
    const { state: next, instanceId: hazardId } = withDiscardedCard(prev, HAZARD_PLAYER, ORC_PATROL);

    const offered = applyDiscardedHazardRemovalOffers(prev, next);
    const offer = offered.pendingResolutions.find(r => r.kind.type === 'discarded-hazard-removal-offer');
    expect(offer?.actor).toBe(PLAYER_1);

    const removes = viableActions(offered, PLAYER_1, 'remove-hazard-from-game');
    expect(removes).toHaveLength(1);
    expect(removes[0].action).toMatchObject({ storedCardInstanceId: storedId, hazardInstanceId: hazardId });

    const after = recomputeDerived(dispatch(offered, removes[0].action));
    expect(after.players[HAZARD_PLAYER].outOfPlayPile.some(c => c.instanceId === hazardId)).toBe(true);
    expect(after.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === hazardId)).toBe(false);
    expect(after.players[RESOURCE_PLAYER].killPile.some(c => c.instanceId === storedId)).toBe(false);
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === storedId)).toBe(true);
    expect(after.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);
    expect(after.pendingResolutions.some(r => r.kind.type === 'discarded-hazard-removal-offer')).toBe(false);
  });

  test('declining leaves the hazard discarded and keeps the stored card', () => {
    const base = buildSitePhaseState({ characters: [ARAGORN], site: LORIEN });
    const { state: prev, instanceId: storedId } = addStoredCard(base, RESOURCE_PLAYER, KNOWLEDGE, LORIEN);
    const { state: next, instanceId: hazardId } = withDiscardedCard(prev, HAZARD_PLAYER, CAVE_DRAKE);
    const offered = applyDiscardedHazardRemovalOffers(prev, next);
    const declined = dispatch(offered, { type: 'pass', player: PLAYER_1 });
    expect(declined.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === hazardId)).toBe(true);
    expect(declined.players[RESOURCE_PLAYER].killPile.some(c => c.instanceId === storedId)).toBe(true);
    expect(declined.pendingResolutions.some(r => r.kind.type === 'discarded-hazard-removal-offer')).toBe(false);
  });

  test('a unique hazard discarded by the opponent does not open the offer', () => {
    const base = buildSitePhaseState({ characters: [ARAGORN], site: LORIEN });
    const { state: prev } = addStoredCard(base, RESOURCE_PLAYER, KNOWLEDGE, LORIEN);
    const { state: next } = withDiscardedCard(prev, HAZARD_PLAYER, BERT);
    const offered = applyDiscardedHazardRemovalOffers(prev, next);
    expect(offered.pendingResolutions.some(r => r.kind.type === 'discarded-hazard-removal-offer')).toBe(false);
  });

  test('a card the player discards himself does not open the offer', () => {
    const base = buildSitePhaseState({ characters: [ARAGORN], site: LORIEN });
    const { state: prev } = addStoredCard(base, RESOURCE_PLAYER, KNOWLEDGE, LORIEN);
    const { state: next } = withDiscardedCard(prev, RESOURCE_PLAYER, ORC_PATROL);
    const offered = applyDiscardedHazardRemovalOffers(prev, next);
    expect(offered.pendingResolutions.some(r => r.kind.type === 'discarded-hazard-removal-offer')).toBe(false);
  });

  test('not stored (borne by a character): the opponent\'s discard does not open the offer', () => {
    const prev: GameState = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: LORIEN, characters: [{ defId: ARAGORN, items: [KNOWLEDGE] }] }], hand: [], siteDeck: [MORIA], playDeck: makePlayDeck() },
        { id: PLAYER_2, companies: [{ site: MORIA, characters: [LEGOLAS] }], hand: [], siteDeck: [LORIEN] },
      ],
    });
    const { state: next } = withDiscardedCard(prev, HAZARD_PLAYER, ORC_PATROL);
    const offered = applyDiscardedHazardRemovalOffers(prev, next);
    expect(offered.pendingResolutions.some(r => r.kind.type === 'discarded-hazard-removal-offer')).toBe(false);
  });
});
