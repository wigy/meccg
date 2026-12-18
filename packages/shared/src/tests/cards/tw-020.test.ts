/**
 * @module tw-020.test
 *
 * Card test: Cave-drake (tw-020)
 * Type: hazard-creature
 * Effects: 1
 *
 * "Dragon. Two strikes. Attacker chooses defending characters."
 *
 * This tests the single effect:
 * 1. combat-attacker-chooses-defenders — during strike assignment,
 *    the attacker (hazard player) assigns strikes instead of the defender.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS, GIMLI,
  CAVE_DRAKE, ORC_PATROL,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
  buildTestState, resetMint, makeWildernessMHState,
  resolveChain,
  handCardId, companyIdAt, dispatch,
  viableActions, viableFor, RESOURCE_PLAYER, HAZARD_PLAYER,
  makeSitePhase,
} from '../test-helpers.js';
import type { CardDefinitionId } from '../test-helpers.js';
import { Phase } from '../../index.js';

// Framsburg (td-175): opponent may play a creature from hand "treated in all
// ways as the site's automatic-attack".
const FRAMSBURG = 'td-175' as CardDefinitionId;
// ─── Tests ───────────────────────────────────────────────────────────────────

describe('Cave-drake (tw-020)', () => {
  beforeEach(() => resetMint());


  test('combat starts with attacker assignment phase (not defender)', () => {
    // Set up a M/H state: P1 active with 2 characters at Moria,
    // P2 (hazard player) has Cave-drake in hand.
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: MORIA, characters: [ARAGORN, LEGOLAS] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [GIMLI] }],
          hand: [CAVE_DRAKE],
          siteDeck: [RIVENDELL],
        },
      ],
    });

    // Set M/H phase to play-hazards with a wilderness site path (Cave-drake keys to wilderness)
    const mhState = makeWildernessMHState();
    const gameState = { ...state, phaseState: mhState };

    // P2 plays Cave-drake targeting P1's company
    const cavedrakeId = handCardId(gameState, HAZARD_PLAYER);
    const companyId = companyIdAt(gameState, RESOURCE_PLAYER);
    const afterPlay = dispatch(gameState, {
      type: 'play-hazard',
      player: PLAYER_2,
      cardInstanceId: cavedrakeId,
      targetCompanyId: companyId,
      keyedBy: { method: 'region-type' as const, value: 'wilderness' },
    });

    // Resolve the chain → combat initiates
    const afterChain = resolveChain(afterPlay);
    expect(afterChain.combat).not.toBeNull();
    expect(afterChain.combat!.phase).toBe('assign-strikes');
    // Key assertion: cancel-window before attacker assigns (attacker-chooses-defenders)
    expect(afterChain.combat!.assignmentPhase).toBe('cancel-window');
    expect(afterChain.combat!.strikesTotal).toBe(2);
    expect(afterChain.combat!.strikeProwess).toBe(10);
  });

  test('attacker (hazard player) gets assign-strike actions, defender does not', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: MORIA, characters: [ARAGORN, LEGOLAS] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [GIMLI] }],
          hand: [CAVE_DRAKE],
          siteDeck: [RIVENDELL],
        },
      ],
    });

    const mhState = makeWildernessMHState();
    const gameState = { ...state, phaseState: mhState };

    const cavedrakeId = handCardId(gameState, HAZARD_PLAYER);
    const companyId = companyIdAt(gameState, RESOURCE_PLAYER);
    const afterPlay = dispatch(gameState, {
      type: 'play-hazard',
      player: PLAYER_2,
      cardInstanceId: cavedrakeId,
      targetCompanyId: companyId,
      keyedBy: { method: 'region-type' as const, value: 'wilderness' },
    });
    const afterChain = resolveChain(afterPlay);

    // During cancel-window, defender gets pass only (no cancel cards in hand)
    expect(viableActions(afterChain, PLAYER_1, 'assign-strike')).toHaveLength(0);
    expect(viableActions(afterChain, PLAYER_1, 'pass')).toHaveLength(1);

    // Attacker has no actions during cancel-window
    expect(viableFor(afterChain, PLAYER_2)).toHaveLength(0);

    // After defender passes cancel-window, attacker gets assign-strike actions
    const afterPass = dispatch(afterChain, { type: 'pass', player: PLAYER_1 });
    expect(afterPass.combat!.assignmentPhase).toBe('attacker');
    expect(viableActions(afterPass, PLAYER_2, 'assign-strike')).toHaveLength(2);
  });

  test('normal creature (Orc-patrol) uses defender assignment phase', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: MORIA, characters: [ARAGORN, LEGOLAS] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [GIMLI] }],
          hand: [ORC_PATROL],
          siteDeck: [RIVENDELL],
        },
      ],
    });

    const mhState = makeWildernessMHState();
    const gameState = { ...state, phaseState: mhState };

    const orcId = handCardId(gameState, HAZARD_PLAYER);
    const companyId = companyIdAt(gameState, RESOURCE_PLAYER);
    const afterPlay = dispatch(gameState, {
      type: 'play-hazard',
      player: PLAYER_2,
      cardInstanceId: orcId,
      targetCompanyId: companyId,
      keyedBy: { method: 'region-type' as const, value: 'wilderness' },
    });
    const afterChain = resolveChain(afterPlay);

    expect(afterChain.combat).not.toBeNull();
    // Normal creature: defender assigns strikes
    expect(afterChain.combat!.assignmentPhase).toBe('defender');

    // Defender (P1) should have assign-strike actions
    const defenderAssignStrikes = viableActions(afterChain, PLAYER_1, 'assign-strike');
    expect(defenderAssignStrikes.length).toBeGreaterThan(0);
  });

  test('played as Framsburg\'s automatic-attack, attacker still chooses defending characters', () => {
    // Bug report (game mxsasdt1-8vj72d): Cave-drake played into Framsburg's
    // automatic-attack slot let the defender assign its strikes.
    const built = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Site,
      players: [
        { id: PLAYER_1, companies: [{ site: FRAMSBURG, characters: [ARAGORN, LEGOLAS] }], hand: [], siteDeck: [] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [GIMLI] }], hand: [CAVE_DRAKE], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const state = { ...built, phaseState: makeSitePhase({ step: 'play-site-auto-attack', siteEntered: false }) };

    const playActions = viableActions(state, PLAYER_2, 'play-site-auto-attack');
    expect(playActions).toHaveLength(1);
    const afterPlay = dispatch(state, playActions[0].action);

    expect(afterPlay.combat).not.toBeNull();
    expect(afterPlay.combat!.attackSource.type).toBe('played-auto-attack');
    expect(afterPlay.combat!.attackerChoosesDefenders).toBe(true);
    expect(afterPlay.combat!.assignmentPhase).toBe('cancel-window');
    // Defender may not assign strikes
    expect(viableActions(afterPlay, PLAYER_1, 'assign-strike')).toHaveLength(0);
  });
});
