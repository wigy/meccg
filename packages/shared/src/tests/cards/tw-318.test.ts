/**
 * @module tw-318.test
 *
 * Card test: Ringlore (tw-318)
 * Type: hero-resource-event (short, alignment: wizard)
 * Effects: play-window (site), play-target (sage, cost tap), play-condition×2
 * (site-has-resource information, company-has-item gold-ring), play-flag
 * (untapped-site-required), on-event self-enters-play →
 * enqueue-ring-play-offer { anyRing: true, excludeCategories: [the-one-ring] }
 *
 * "Sage only. Playable only during the site phase if a sage is untapped at an
 *  untapped site where Information is playable, and only if a character in
 *  his company has a gold ring. Tap the sage and the site. Test the gold
 *  ring, no roll is used, the player may discard the gold ring and play any
 *  ring to replace it (except for The One Ring)."
 *
 * | # | Rule fragment                                          | Status      |
 * |---|--------------------------------------------------------|-------------|
 * | 1 | Playable only during the site phase                    | IMPLEMENTED |
 * | 2 | Sage only — untapped sage                              | IMPLEMENTED |
 * | 3 | Untapped site                                          | IMPLEMENTED |
 * | 4 | Site where Information is playable                     | IMPLEMENTED |
 * | 5 | Character in the sage's company has a gold ring        | IMPLEMENTED |
 * | 6 | Tap the sage and the site                              | IMPLEMENTED |
 * | 7 | Test the gold ring, no roll — gold ring discarded      | IMPLEMENTED |
 * | 8 | May play any ring to replace it (optional)             | IMPLEMENTED |
 * | 9 | …except The One Ring                                   | IMPLEMENTED |
 *
 * Fixture alignment: hero (wizard) — TW hero characters, sites and rings.
 *   - ELROND (tw-145): sage; ARAGORN: non-sage
 *   - DIMRILL_DALE (tw-385): Information playable; MORIA (tw-413): not
 *   - PRECIOUS_GOLD_RING (tw-306): gold ring (table has no spirit-ring row)
 *   - LESSER_RING (tw-266), MAGIC_RING_OF_STEALTH (tw-274),
 *     DWARVEN_RING_OF_BARIN (tw-213), THE_ONE_RING (tw-347): special rings
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  ELROND, ARAGORN, LEGOLAS,
  MORIA, LORIEN, MINAS_TIRITH,
  buildTestState, buildSitePhaseState, resetMint,
  viableActions, findCharInstanceId, getCharacter, setCharStatus,
  attachItemToChar,
  dispatch,
  RESOURCE_PLAYER,
  expectCharStatus, expectInDiscardPile,
  CardStatus,
} from '../test-helpers.js';
import type { CardDefinitionId, PlayShortEventAction } from '../../index.js';
import { Phase } from '../../index.js';

const RINGLORE = 'tw-318' as CardDefinitionId;
const DIMRILL_DALE = 'tw-385' as CardDefinitionId;
const PRECIOUS_GOLD_RING = 'tw-306' as CardDefinitionId;
const LESSER_RING = 'tw-266' as CardDefinitionId;
const MAGIC_RING_OF_STEALTH = 'tw-274' as CardDefinitionId;
const DWARVEN_RING_OF_BARIN = 'tw-213' as CardDefinitionId;
const THE_ONE_RING = 'tw-347' as CardDefinitionId;

describe('Ringlore (tw-318)', () => {
  beforeEach(() => resetMint());

  // ── Playability gating ────────────────────────────────────────────────────

  test('offered on an untapped sage at an untapped Information site with a gold ring in company', () => {
    const base = buildSitePhaseState({ site: DIMRILL_DALE, characters: [ELROND], hand: [RINGLORE] });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ELROND, PRECIOUS_GOLD_RING);
    const acts = viableActions(state, PLAYER_1, 'play-short-event').map(a => a.action as PlayShortEventAction);
    expect(acts).toHaveLength(1);
    expect(acts[0].targetScoutInstanceId).toBe(findCharInstanceId(state, RESOURCE_PLAYER, ELROND));
    expect(acts[0].targetGoldRingInstanceId).toBe(getCharacter(state, RESOURCE_PLAYER, ELROND).items[0].instanceId);
  });

  test('not playable outside the site phase', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: DIMRILL_DALE, characters: [ELROND] }], hand: [RINGLORE], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ELROND, PRECIOUS_GOLD_RING);
    expect(viableActions(state, PLAYER_1, 'play-short-event')).toHaveLength(0);
  });

  test('not playable when the sage is tapped', () => {
    const base = buildSitePhaseState({ site: DIMRILL_DALE, characters: [ELROND], hand: [RINGLORE] });
    const state = setCharStatus(attachItemToChar(base, RESOURCE_PLAYER, ELROND, PRECIOUS_GOLD_RING), RESOURCE_PLAYER, ELROND, CardStatus.Tapped);
    expect(viableActions(state, PLAYER_1, 'play-short-event')).toHaveLength(0);
  });

  test('not playable without a sage in the company', () => {
    const base = buildSitePhaseState({ site: DIMRILL_DALE, characters: [ARAGORN], hand: [RINGLORE] });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ARAGORN, PRECIOUS_GOLD_RING);
    expect(viableActions(state, PLAYER_1, 'play-short-event')).toHaveLength(0);
  });

  test('not playable at a tapped site', () => {
    const base = buildSitePhaseState({ site: DIMRILL_DALE, characters: [ELROND], hand: [RINGLORE], siteStatus: CardStatus.Tapped });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ELROND, PRECIOUS_GOLD_RING);
    expect(viableActions(state, PLAYER_1, 'play-short-event')).toHaveLength(0);
  });

  test('not playable at a site where Information is not playable', () => {
    const base = buildSitePhaseState({ site: MORIA, characters: [ELROND], hand: [RINGLORE] });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ELROND, PRECIOUS_GOLD_RING);
    expect(viableActions(state, PLAYER_1, 'play-short-event')).toHaveLength(0);
  });

  test('not playable when no character in the company has a gold ring', () => {
    const state = buildSitePhaseState({ site: DIMRILL_DALE, characters: [ELROND], hand: [RINGLORE] });
    expect(viableActions(state, PLAYER_1, 'play-short-event')).toHaveLength(0);
  });

  test('a gold ring borne by a non-sage companion qualifies', () => {
    const base = buildSitePhaseState({ site: DIMRILL_DALE, characters: [ELROND, ARAGORN], hand: [RINGLORE] });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ARAGORN, PRECIOUS_GOLD_RING);
    const acts = viableActions(state, PLAYER_1, 'play-short-event').map(a => a.action as PlayShortEventAction);
    expect(acts).toHaveLength(1);
    expect(acts[0].targetGoldRingInstanceId).toBe(getCharacter(state, RESOURCE_PLAYER, ARAGORN).items[0].instanceId);
  });

  // ── Resolution ────────────────────────────────────────────────────────────

  test('taps the sage and the site, discards the gold ring and Ringlore, rolls no dice', () => {
    const base = buildSitePhaseState({ site: DIMRILL_DALE, characters: [ELROND], hand: [RINGLORE] });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ELROND, PRECIOUS_GOLD_RING);
    const after = dispatch(state, viableActions(state, PLAYER_1, 'play-short-event')[0].action);
    expectCharStatus(after, RESOURCE_PLAYER, ELROND, CardStatus.Tapped);
    expect(after.players[RESOURCE_PLAYER].companies[0].currentSite?.status).toBe(CardStatus.Tapped);
    expect(getCharacter(after, RESOURCE_PLAYER, ELROND).items).toHaveLength(0);
    expectInDiscardPile(after, RESOURCE_PLAYER, PRECIOUS_GOLD_RING);
    expectInDiscardPile(after, RESOURCE_PLAYER, RINGLORE);
    const pending = after.pendingResolutions.filter(r => r.actor === PLAYER_1);
    expect(pending).toHaveLength(1);
    expect(pending[0].kind.type).toBe('ring-play-offer');
  });

  test('any ring category is eligible — even one absent from the gold ring\'s test table — except The One Ring', () => {
    const base = buildSitePhaseState({ site: DIMRILL_DALE, characters: [ELROND], hand: [RINGLORE] });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ELROND, PRECIOUS_GOLD_RING);
    const after = dispatch(state, viableActions(state, PLAYER_1, 'play-short-event')[0].action);
    const offer = after.pendingResolutions.find(r => r.kind.type === 'ring-play-offer');
    if (offer?.kind.type !== 'ring-play-offer') throw new Error('expected ring-play-offer');
    // Precious Gold Ring's table has no spirit-ring row; Ringlore still offers it.
    expect([...offer.kind.eligibleCategories].sort()).toEqual(
      ['dwarven-ring', 'lesser-ring', 'magic-ring', 'spirit-ring'],
    );
  });

  test('offers Lesser, Magic and Dwarven rings from hand but never The One Ring', () => {
    const base = buildSitePhaseState({
      site: DIMRILL_DALE, characters: [ELROND],
      hand: [RINGLORE, LESSER_RING, MAGIC_RING_OF_STEALTH, DWARVEN_RING_OF_BARIN, THE_ONE_RING],
    });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ELROND, PRECIOUS_GOLD_RING);
    const ringlore = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === RINGLORE)!;
    const play = viableActions(state, PLAYER_1, 'play-short-event')
      .find(a => (a.action as PlayShortEventAction).cardInstanceId === ringlore.instanceId)!;
    const after = dispatch(state, play.action);
    const hand = after.players[RESOURCE_PLAYER].hand;
    const offeredDefs = new Set(viableActions(after, PLAYER_1, 'play-ring-after-test').map(a => {
      const id = (a.action as { ringInstanceId: string }).ringInstanceId;
      return hand.find(h => h.instanceId === id)?.definitionId;
    }));
    expect(offeredDefs).toEqual(new Set([LESSER_RING, MAGIC_RING_OF_STEALTH, DWARVEN_RING_OF_BARIN]));
  });

  test('playing a replacement ring attaches it to the former gold-ring bearer', () => {
    const base = buildSitePhaseState({ site: DIMRILL_DALE, characters: [ELROND, ARAGORN], hand: [RINGLORE, DWARVEN_RING_OF_BARIN] });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ARAGORN, PRECIOUS_GOLD_RING);
    const after = dispatch(state, viableActions(state, PLAYER_1, 'play-short-event')[0].action);
    const ringPlays = viableActions(after, PLAYER_1, 'play-ring-after-test');
    expect(ringPlays).toHaveLength(1);
    const final = dispatch(after, ringPlays[0].action);
    expect(getCharacter(final, RESOURCE_PLAYER, ARAGORN).items.map(i => i.definitionId)).toEqual([DWARVEN_RING_OF_BARIN]);
    expect(final.pendingResolutions.filter(r => r.actor === PLAYER_1)).toHaveLength(0);
  });

  test('replacement is optional — the player may pass', () => {
    const base = buildSitePhaseState({ site: DIMRILL_DALE, characters: [ELROND], hand: [RINGLORE, LESSER_RING] });
    const state = attachItemToChar(base, RESOURCE_PLAYER, ELROND, PRECIOUS_GOLD_RING);
    const after = dispatch(state, viableActions(state, PLAYER_1, 'play-short-event')[0].action);
    const passes = viableActions(after, PLAYER_1, 'pass');
    expect(passes.length).toBeGreaterThanOrEqual(1);
    const final = dispatch(after, passes[0].action);
    expect(final.pendingResolutions.filter(r => r.actor === PLAYER_1)).toHaveLength(0);
    expect(final.players[RESOURCE_PLAYER].hand.map(c => c.definitionId)).toEqual([LESSER_RING]);
    expect(getCharacter(final, RESOURCE_PLAYER, ELROND).items).toHaveLength(0);
  });
});
