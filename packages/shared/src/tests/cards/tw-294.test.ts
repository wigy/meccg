/**
 * @module tw-294.test
 *
 * Card test: Old Road (tw-294)
 * Type: hero-resource-event (short)
 *
 * "Tap a character at a Haven during the site phase. The character makes an
 *  attempt to bring a faction into play (reveal the faction with the card).
 *  The length of the site path from this Haven to the site at which the
 *  faction can be played must be two or less (this must be verified by an
 *  available site card). The influence check for this attempt is modified by
 *  -1 and is not modified by the influencing character's direct influence."
 *  (CoE IE 2018 erratum, CRF 22)
 *
 * Effects:
 * - remote-faction-influence (maxSitePathLength 2, checkModifier -1,
 *   ignoresDirectInfluence)
 *
 * Regression: game mxzus30n-g10j12 seq 468 — at the Grey Havens in the site
 * phase, Old Road was reported as "not playable during site phase".
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, ARAGORN, RESOURCE_PLAYER,
  BLUE_MOUNTAIN_DWARVES, BLUE_MOUNTAIN_DWARF_HOLD, RIVENDELL, MORIA,
  buildSitePhaseState, resetMint, findHandCardId, dispatch, resolveChain,
  viableActions, findCharInstanceId,
} from '../test-helpers.js';
import { computeLegalActions, CardStatus, GREY_HAVENS } from '../../index.js';
import type { GameState, CardDefinitionId, InfluenceAttemptAction, FactionInfluenceRollAction } from '../../index.js';

const OLD_ROAD = 'tw-294' as CardDefinitionId;

/** The viable Old Road influence attempts for PLAYER_1. */
function oldRoadAttempts(state: GameState): InfluenceAttemptAction[] {
  return viableActions(state, PLAYER_1, 'influence-attempt')
    .map(a => a.action as InfluenceAttemptAction)
    .filter(a => a.viaEvent !== undefined);
}

describe('Old Road (tw-294)', () => {
  beforeEach(() => resetMint());

  test('at the Grey Havens, influences a faction at a site two regions away (game mxzus30n-g10j12 seq 468)', () => {
    const state = buildSitePhaseState({
      characters: [ARAGORN],
      site: GREY_HAVENS,
      hand: [OLD_ROAD, BLUE_MOUNTAIN_DWARVES],
      siteDeck: [BLUE_MOUNTAIN_DWARF_HOLD],
    });
    const oldRoadId = findHandCardId(state, RESOURCE_PLAYER, OLD_ROAD);
    const factionId = findHandCardId(state, RESOURCE_PLAYER, BLUE_MOUNTAIN_DWARVES);

    const notPlayable = computeLegalActions(state, PLAYER_1)
      .filter(ea => !ea.viable && (ea.action as { cardInstanceId?: string }).cardInstanceId === oldRoadId);
    expect(notPlayable).toHaveLength(0);

    const attempts = oldRoadAttempts(state);
    expect(attempts).toHaveLength(1);
    const attempt = attempts[0];
    expect(attempt.factionInstanceId).toBe(factionId);
    expect(attempt.viaEvent?.eventInstanceId).toBe(oldRoadId);
    expect(attempt.viaEvent?.siteDefinitionId).toBe(BLUE_MOUNTAIN_DWARF_HOLD);
    // Influence # 10; Aragorn's DI 3 does not count; -1 from Old Road.
    expect(attempt.need).toBe(11);

    // Declaring discards Old Road and taps Aragorn.
    const declared = dispatch(state, attempt);
    const p1 = declared.players[0];
    expect(p1.hand).toHaveLength(0);
    expect(p1.discardPile.map(c => c.instanceId)).toContain(oldRoadId);
    expect(p1.characters[findCharInstanceId(declared, RESOURCE_PLAYER, ARAGORN)].status).toBe(CardStatus.Tapped);

    // The pending roll keeps the Old Road terms (need 11) and success brings
    // the faction into play, tapping the Haven (CRF 22).
    const resolved = resolveChain(declared);
    const rolls = viableActions(resolved, PLAYER_1, 'faction-influence-roll');
    expect(rolls).toHaveLength(1);
    const roll = rolls[0].action as FactionInfluenceRollAction;
    expect(roll.need).toBe(11);
    const after = dispatch({ ...resolved, cheatRollTotal: 12 }, roll);
    expect(after.players[0].cardsInPlay.map(c => c.instanceId)).toContain(factionId);
    expect(after.players[0].companies[0].currentSite?.status).toBe(CardStatus.Tapped);
  });

  test('not offered without an available site card in range', () => {
    const state = buildSitePhaseState({
      characters: [ARAGORN],
      site: GREY_HAVENS,
      hand: [OLD_ROAD, BLUE_MOUNTAIN_DWARVES],
      siteDeck: [MORIA],
    });
    expect(oldRoadAttempts(state)).toHaveLength(0);
  });

  test('not offered at a Haven other than the faction site\'s nearest Haven', () => {
    const state = buildSitePhaseState({
      characters: [ARAGORN],
      site: RIVENDELL,
      hand: [OLD_ROAD, BLUE_MOUNTAIN_DWARVES],
      siteDeck: [BLUE_MOUNTAIN_DWARF_HOLD],
    });
    expect(oldRoadAttempts(state)).toHaveLength(0);
  });
});
