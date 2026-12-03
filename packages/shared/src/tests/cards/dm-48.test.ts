/**
 * @module dm-48.test
 *
 * Card test: Bring Our Curses Home (dm-48)
 * Type: hazard-event (permanent), keyword Corruption
 *
 * "Corruption. Playable on a non-Wizard character whose company is facing a
 *  hazard creature attack. Discard this card if no character is eliminated by
 *  the attack. If any character is eliminated, place creature's card with this
 *  card—creature is considered off to the side. Target character's company
 *  faces an attack from creature at the start of each movement/hazard phase if
 *  creature is playable. Discard associated creature's card if this card is
 *  discarded. Discard this card if associated creature is defeated."
 *
 * Engine Support:
 * | # | Rule                                          | Status      | Notes                                        |
 * |---|-----------------------------------------------|-------------|----------------------------------------------|
 * | 1 | Playable on a non-Wizard character whose      | IMPLEMENTED | play-window combat/resolve-strike +           |
 * |   | company is facing a hazard creature attack    |             | play-target targetScope defending-company,    |
 * |   | (not outside an attack)                       |             | attack.holdableCreature                       |
 * | 2 | No character eliminated → discard this card   | IMPLEMENTED | hold-creature-if-character-eliminated         |
 * | 3 | A character eliminated → creature held        | IMPLEMENTED | CardInPlay.heldCreature on the attached card  |
 * | 4 | Company faces creature's attack at start of   | IMPLEMENTED | held-creature-attack (shared with dm-59)      |
 * |   | each M/H phase if creature is playable        |             |                                               |
 * | 5 | Discard creature if this card is discarded    | IMPLEMENTED | sweepOrphanedHeldCreatures (shared)           |
 * | 6 | Discard this card if the creature is defeated | IMPLEMENTED | settleHeldCreatureAttack (shared)             |
 *
 * Regression (game mwl3wgwf-37zaex): the card had no effects, so it was
 * offered as a plain permanent-event during the M/H play-hazards step outside
 * any attack, was not offered while the company faced an attack, and did
 * nothing once in play.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase, makeMHState,
  setupCombatWithCaveDrake, setupCombatStrikeAssignedTo,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS, GIMLI, GANDALF,
  MORIA, LORIEN, MINAS_TIRITH, RIVENDELL,
  findCharInstanceId, dispatch, viableActions, executeAction,
  expectInDiscardPile, assertEveryInstanceReachable,
  RESOURCE_PLAYER, HAZARD_PLAYER,
} from '../test-helpers.js';
import type { CardDefinitionId, GameState, PlayHazardAction } from '../../index.js';

const BRING_OUR_CURSES_HOME = 'dm-48' as CardDefinitionId;
// Land-drake: Drake, 1 strike, 8 prowess, no body; keyed to Wilderness.
const LAND_DRAKE = 'td-40' as CardDefinitionId;

describe('Bring Our Curses Home (dm-48)', () => {
  beforeEach(() => resetMint());

  test('NOT playable during the M/H phase outside an attack', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [GIMLI] }], hand: [BRING_OUR_CURSES_HOME], siteDeck: [RIVENDELL] },
      ],
    });
    const state: GameState = { ...base, phaseState: makeMHState() };
    const plays = viableActions(state, PLAYER_2, 'play-hazard');
    expect(plays).toHaveLength(0);
  });

  test('playable during a hazard creature attack on any non-Wizard character of the company', () => {
    const state = setupCombatStrikeAssignedTo({
      heroChars: [ARAGORN, LEGOLAS], creatureDefId: LAND_DRAKE, extraHazardHand: [BRING_OUR_CURSES_HOME], strikeTargetDefId: LEGOLAS,
    });
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const legolasId = findCharInstanceId(state, RESOURCE_PLAYER, LEGOLAS);
    const plays = viableActions(state, PLAYER_2, 'play-hazard') as { action: PlayHazardAction }[];
    expect(plays.map(p => p.action.targetCharacterId).sort()).toEqual([aragornId, legolasId].sort());
  });

  test('NOT offered on a Wizard', () => {
    const combat = setupCombatWithCaveDrake({
      heroChars: [GANDALF], creatureDefId: LAND_DRAKE, extraHazardHand: [BRING_OUR_CURSES_HOME],
    });
    const gandalfId = findCharInstanceId(combat, RESOURCE_PLAYER, GANDALF);
    const atStrike = dispatch(combat, { type: 'assign-strike', player: PLAYER_1, characterId: gandalfId });
    expect(viableActions(atStrike, PLAYER_2, 'play-hazard')).toHaveLength(0);
  });

  test('if no character is eliminated by the attack, the card is discarded', () => {
    const state = setupCombatStrikeAssignedTo({
      heroChars: [ARAGORN, LEGOLAS], creatureDefId: LAND_DRAKE, extraHazardHand: [BRING_OUR_CURSES_HOME], strikeTargetDefId: LEGOLAS,
    });
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const play = (viableActions(state, PLAYER_2, 'play-hazard') as { action: PlayHazardAction }[])
      .find(p => p.action.targetCharacterId === aragornId)!;
    const afterPlay = dispatch(state, play.action);
    expect(afterPlay.players[RESOURCE_PLAYER].characters[aragornId].hazards.map(h => h.definitionId))
      .toContain(BRING_OUR_CURSES_HOME);

    // Tie: Legolas is unharmed, nobody eliminated.
    const legolasProwess = afterPlay.players[RESOURCE_PLAYER].characters[findCharInstanceId(afterPlay, RESOURCE_PLAYER, LEGOLAS)].effectiveStats.prowess;
    const done = executeAction(afterPlay, PLAYER_1, 'resolve-strike', 8 - legolasProwess, true);
    expect(done.combat).toBeNull();
    expect(done.players[RESOURCE_PLAYER].characters[aragornId].hazards).toHaveLength(0);
    expectInDiscardPile(done, HAZARD_PLAYER, BRING_OUR_CURSES_HOME);
    assertEveryInstanceReachable(done);
  });

  test('if a character is eliminated, the creature is placed off to the side with the card', () => {
    const state = setupCombatStrikeAssignedTo({
      heroChars: [ARAGORN, LEGOLAS], creatureDefId: LAND_DRAKE, extraHazardHand: [BRING_OUR_CURSES_HOME], strikeTargetDefId: LEGOLAS,
    });
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const legolasId = findCharInstanceId(state, RESOURCE_PLAYER, LEGOLAS);
    const play = (viableActions(state, PLAYER_2, 'play-hazard') as { action: PlayHazardAction }[])
      .find(p => p.action.targetCharacterId === aragornId)!;
    const afterPlay = dispatch(state, play.action);

    // Roll 2, untapped: Legolas is wounded; body check 12 eliminates him.
    const wounded = executeAction(afterPlay, PLAYER_1, 'resolve-strike', 2, false);
    expect(wounded.combat?.phase).toBe('body-check');
    const done = executeAction(wounded, PLAYER_2, 'body-check-roll', 12);

    expect(done.combat).toBeNull();
    expect(done.players[RESOURCE_PLAYER].characters[legolasId]).toBeUndefined();
    const host = done.players[RESOURCE_PLAYER].characters[aragornId].hazards
      .find(h => h.definitionId === BRING_OUR_CURSES_HOME);
    expect(host?.heldCreature?.definitionId).toBe(LAND_DRAKE);
    expect(done.players[HAZARD_PLAYER].discardPile.some(c => c.definitionId === LAND_DRAKE)).toBe(false);
    assertEveryInstanceReachable(done);
  });
});
