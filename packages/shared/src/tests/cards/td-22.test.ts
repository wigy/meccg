/**
 * @module td-22.test
 *
 * Card test: Eärcaraxë at Home (td-22)
 * Type: hazard-event (permanent), keyword `dragon-manifestation`, manifestId td-20
 *
 * Text:
 *   "Unique. Unless Eärcaraxë Ahunt is in play, Isle of the Ulond has an
 *    additional automatic-attack: Dragon — 2 strikes at 18/7 (attacker chooses
 *    defending characters). In addition, the hazard limit against any moving
 *    company with a Coastal Sea [{c}] region in its site path is increased by
 *    one."
 *
 * Effects:
 * | # | Effect Type               | Status | Notes                                                              |
 * |---|---------------------------|--------|--------------------------------------------------------------------|
 * | 1 | dragon-at-home            | OK     | +Dragon (2 strikes, 18/7) on Isle of the Ulond                     |
 * | 2 | hazard-limit-environment  | OK     | +1, moving companies only, gated on `company.regionTypes` ∋ coastal |
 *
 * This file covers effect #2 — the hazard-limit clause. The at-home
 * automatic-attack is covered by the dragon-at-home rules tests.
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, HAZARD_PLAYER,
  ARAGORN, LEGOLAS,
  RIVENDELL, LORIEN, MORIA,
  buildTestState, resetMint, dispatch, addCardInPlay, makeMHState,
} from '../test-helpers.js';
import { Phase, RegionType } from '../../index.js';
import type { CardDefinitionId, MovementHazardPhaseState } from '../../index.js';

const EARCARAXE_AT_HOME = 'td-22' as CardDefinitionId;

describe('Eärcaraxë at Home (td-22)', () => {
  beforeEach(() => resetMint());

  test('a moving company with a Coastal Sea in its site path gets +1 hazard limit', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: MORIA }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
      ],
    });
    const coastalPath = [RegionType.Wilderness, RegionType.Coastal, RegionType.Border];
    const ready = { ...base, phaseState: makeMHState({ step: 'set-hazard-limit', activeCompanyIndex: 0, resolvedSitePath: coastalPath }) };
    const withCard = addCardInPlay(ready, HAZARD_PLAYER, EARCARAXE_AT_HOME);

    const limitWithout = (dispatch(ready, { type: 'pass', player: PLAYER_1 }).phaseState as MovementHazardPhaseState).hazardLimitAtReveal;
    const limitWith = (dispatch(withCard, { type: 'pass', player: PLAYER_1 }).phaseState as MovementHazardPhaseState).hazardLimitAtReveal;

    expect(limitWithout).toBe(2);
    expect(limitWith).toBe(3);
  });

  test('a single +1 regardless of how many Coastal Seas are in the site path', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: MORIA }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
      ],
    });
    const ready = {
      ...base,
      phaseState: makeMHState({ step: 'set-hazard-limit', activeCompanyIndex: 0, resolvedSitePath: [RegionType.Coastal, RegionType.Coastal, RegionType.Coastal] }),
    };
    const withCard = addCardInPlay(ready, HAZARD_PLAYER, EARCARAXE_AT_HOME);

    const limitWith = (dispatch(withCard, { type: 'pass', player: PLAYER_1 }).phaseState as MovementHazardPhaseState).hazardLimitAtReveal;

    expect(limitWith).toBe(3);
  });

  test('a moving company without a Coastal Sea in its site path gets no change', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: MORIA }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
      ],
    });
    const ready = {
      ...base,
      phaseState: makeMHState({ step: 'set-hazard-limit', activeCompanyIndex: 0, resolvedSitePath: [RegionType.Wilderness, RegionType.Border] }),
    };
    const withCard = addCardInPlay(ready, HAZARD_PLAYER, EARCARAXE_AT_HOME);

    const limitWith = (dispatch(withCard, { type: 'pass', player: PLAYER_1 }).phaseState as MovementHazardPhaseState).hazardLimitAtReveal;

    expect(limitWith).toBe(2);
  });
});
