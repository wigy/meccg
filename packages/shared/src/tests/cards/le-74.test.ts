/**
 * @module le-74.test
 *
 * Card test: Giant (le-74)
 * Type: hazard-creature
 * Race: Giant. One strike at prowess 13, no body. 1 kill MP.
 *
 * Card text:
 *   "Giant. One strike."
 *
 * Keying (canonical playable: {w}{w}):
 *   - Two wildernesses in the site path — `regionTypes: [wilderness, wilderness]`.
 *
 * Engine support:
 * | # | Feature                              | Status      | Notes                                   |
 * |---|--------------------------------------|-------------|-----------------------------------------|
 * | 1 | One strike, prowess 13               | IMPLEMENTED | structural data                         |
 * | 2 | No body (defeated strike → defeated) | IMPLEMENTED | `body: null` → no body check (tw-34)    |
 * | 3 | Keying: {w}{w} double-wilderness     | IMPLEMENTED | regionTypes: [wilderness, wilderness]   |
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
  buildTestState, resetMint,
  makeDoubleWildernessMHState, makeMHState,
  playCreatureHazardAndResolve, runCreatureCombat,
  handCardId, companyIdAt,
  viableActions, expectCharStatus, expectInPile,
  RESOURCE_PLAYER, HAZARD_PLAYER,
} from '../test-helpers.js';
import { Phase, RegionType, SiteType, CardStatus } from '../../index.js';
import type { CardDefinitionId } from '../../index.js';

const GIANT = 'le-74' as CardDefinitionId;
const WILDERNESS_KEYING = { method: 'region-type' as const, value: RegionType.Wilderness };

describe('Giant (le-74)', () => {
  beforeEach(() => resetMint());

  // ─── Keying: {w}{w} ───────────────────────────────────────────────────────

  test('playable keyed to a double-wilderness path', () => {
    const ready = { ...buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [GIANT], siteDeck: [RIVENDELL] },
      ],
    }), phaseState: makeDoubleWildernessMHState() };
    const giantId = handCardId(ready, HAZARD_PLAYER);
    const viable = viableActions(ready, PLAYER_2, 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && a.action.cardInstanceId === giantId && a.viable);
    expect(viable.length).toBeGreaterThan(0);
  });

  test('NOT playable on a single-wilderness path', () => {
    const mh = makeMHState({
      resolvedSitePath: [RegionType.Wilderness, RegionType.Border],
      resolvedSitePathNames: ['Rhudaur', 'Hollin'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    });
    const ready = { ...buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [GIANT], siteDeck: [RIVENDELL] },
      ],
    }), phaseState: mh };
    const giantId = handCardId(ready, HAZARD_PLAYER);
    const viable = viableActions(ready, PLAYER_2, 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && a.action.cardInstanceId === giantId && a.viable);
    expect(viable).toHaveLength(0);
  });

  test('NOT playable on a path with no wilderness', () => {
    const mh = makeMHState({
      resolvedSitePath: [RegionType.Shadow, RegionType.Border],
      resolvedSitePathNames: ['Imlad Morgul', 'Ithilien'],
      destinationSiteType: SiteType.ShadowHold,
      destinationSiteName: 'Minas Morgul',
    });
    const ready = { ...buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [GIANT], siteDeck: [RIVENDELL] },
      ],
    }), phaseState: mh };
    const giantId = handCardId(ready, HAZARD_PLAYER);
    const viable = viableActions(ready, PLAYER_2, 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && a.action.cardInstanceId === giantId && a.viable);
    expect(viable).toHaveLength(0);
  });

  // ─── One strike, prowess 13, no body ──────────────────────────────────────

  test('combat initiates with 1 strike at prowess 13 and no body', () => {
    const ready = { ...buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [GIANT], siteDeck: [RIVENDELL] },
      ],
    }), phaseState: makeDoubleWildernessMHState() };
    const afterChain = playCreatureHazardAndResolve(
      ready, PLAYER_2, handCardId(ready, HAZARD_PLAYER), companyIdAt(ready, RESOURCE_PLAYER), WILDERNESS_KEYING,
    );
    expect(afterChain.combat).not.toBeNull();
    expect(afterChain.combat!.strikesTotal).toBe(1);
    expect(afterChain.combat!.strikeProwess).toBe(13);
    expect(afterChain.combat!.creatureBody).toBeNull();
  });

  test('successful strike wounds the character; Giant goes to hazard player discard', () => {
    // Aragorn prowess 6 (untapped −3 = 3) + roll 2 < 13 → wounded; body roll 5 ≤ 9 → survives.
    const ready = { ...buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [GIANT], siteDeck: [RIVENDELL] },
      ],
    }), phaseState: makeDoubleWildernessMHState() };
    const afterChain = playCreatureHazardAndResolve(
      ready, PLAYER_2, handCardId(ready, HAZARD_PLAYER), companyIdAt(ready, RESOURCE_PLAYER), WILDERNESS_KEYING,
    );
    const after = runCreatureCombat(afterChain, ARAGORN, 2, 5);
    expect(after.combat).toBeNull();
    expectCharStatus(after, RESOURCE_PLAYER, ARAGORN, CardStatus.Inverted);
    expectInPile(after, HAZARD_PLAYER, 'discardPile', GIANT);
  });

  test('defeated strike defeats the body-less Giant outright — goes to kill pile', () => {
    // Aragorn taps to fight: prowess 6 + roll 12 = 18 > 13 → strike defeated.
    // No body → no body check; the Giant is defeated.
    const ready = { ...buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [GIANT], siteDeck: [RIVENDELL] },
      ],
    }), phaseState: makeDoubleWildernessMHState() };
    const afterChain = playCreatureHazardAndResolve(
      ready, PLAYER_2, handCardId(ready, HAZARD_PLAYER), companyIdAt(ready, RESOURCE_PLAYER), WILDERNESS_KEYING,
    );
    const after = runCreatureCombat(afterChain, ARAGORN, 12, null, true);
    expect(after.combat).toBeNull();
    expectCharStatus(after, RESOURCE_PLAYER, ARAGORN, CardStatus.Tapped);
    expectInPile(after, RESOURCE_PLAYER, 'killPile', GIANT);
  });
});
