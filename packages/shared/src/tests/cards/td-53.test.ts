/**
 * @module td-53.test
 *
 * Card test: Passion of Wrath (td-53)
 * Type: hazard-event (short)
 *
 * "A strike from a Dragon attack is modified by +2 prowess and -1 body.
 *  Alternatively, a strike from an attack by a manifestation of Smaug is
 *  modified by +4 prowess and -2 body."
 *
 * Engine Support:
 * | # | Rule                                          | Status      | Notes                                         |
 * |---|-----------------------------------------------|-------------|-----------------------------------------------|
 * | 1 | Played on a strike from a Dragon attack        | IMPLEMENTED | play-window combat/resolve-strike +           |
 * |   |                                                |             | play-target filter `attack.race: dragon`.     |
 * | 2 | +2 prowess / -1 body to that strike            | IMPLEMENTED | play-option `dragon-attack` →                 |
 * |   |                                                |             | modify-current-strike-prowess value 2,        |
 * |   |                                                |             | bodyModifier -1 (strikeCreatureBodyModifier). |
 * | 3 | Alternatively vs a manifestation of Smaug:     | IMPLEMENTED | play-option `smaug-manifestation` gated on    |
 * |   | +4 prowess / -2 body                           |             | `attack.manifestationOf` $includes tw-90      |
 * |   |                                                |             | (creature Smaug, Smaug Ahunt, Smaug at Home's |
 * |   |                                                |             | augmented attack — not the lair's printed     |
 * |   |                                                |             | Dragon attack, g.man.3).                      |
 *
 * The hazard player chooses the mode: one `play-hazard` action per
 * applicable option, carrying `optionId`. The card is a short event and
 * discards immediately.
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  resetMint, executeAction, makeSingleCharCombatState,
  PLAYER_1, PLAYER_2, ARAGORN,
  findCharInstanceId, dispatch, viableActions, expectInDiscardPile,
  RESOURCE_PLAYER, HAZARD_PLAYER,
} from '../test-helpers.js';
import type { CardDefinitionId, CardInPlay, CardInstanceId, GameState, PlayHazardAction } from '../../index.js';
import { CardStatus, Race } from '../../index.js';

const PASSION_OF_WRATH = 'td-53' as CardDefinitionId;
const SMAUG = 'tw-90' as CardDefinitionId;
const DAELOMIN = 'tw-26' as CardDefinitionId;
const WOLVES = 'tw-114' as CardDefinitionId;
const SMAUG_AHUNT = 'td-70' as CardDefinitionId;
const SMAUG_AT_HOME = 'td-71' as CardDefinitionId;
const LONELY_MOUNTAIN = 'tw-428' as CardDefinitionId;

/** Instance id of the card the attack comes from (creature / Ahunt / At-Home). */
const SOURCE_ID = 'pow-source-1' as CardInstanceId;
const sourceCard = (definitionId: CardDefinitionId): CardInPlay[] =>
  [{ instanceId: SOURCE_ID, definitionId, status: CardStatus.Untapped } as CardInPlay];

/** Aragorn (prowess 6, body 9) facing one strike from `creature` (a real in-play card). */
const creatureCombat = (creature: CardDefinitionId, race: Race, prowess: number, body: number | null): GameState =>
  makeSingleCharCombatState({
    heroDefId: ARAGORN, creatureRace: race, creatureProwess: prowess, creatureBody: body, preAssigned: true,
    hazardHand: [PASSION_OF_WRATH], hazardCardsInPlay: sourceCard(creature),
    attackSource: { type: 'creature', instanceId: SOURCE_ID },
  });

/** Aragorn at The Lonely Mountain facing automatic-attack `attackIndex` (1 = Smaug at Home's augmentation). */
const lairCombat = (attackIndex: number, prowess: number, body: number | null): GameState =>
  makeSingleCharCombatState({
    heroDefId: ARAGORN, creatureRace: Race.Dragon, creatureProwess: prowess, creatureBody: body, preAssigned: true,
    site: LONELY_MOUNTAIN, hazardHand: [PASSION_OF_WRATH], hazardCardsInPlay: sourceCard(SMAUG_AT_HOME),
    attackSource: st => ({
      type: 'automatic-attack',
      siteInstanceId: st.players[RESOURCE_PLAYER].companies[0].currentSite!.instanceId,
      attackIndex,
    }),
  });

const plays = (state: GameState): PlayHazardAction[] =>
  (viableActions(state, PLAYER_2, 'play-hazard') as { action: PlayHazardAction }[]).map(p => p.action);
const optionIds = (state: GameState): (string | undefined)[] => plays(state).map(a => a.optionId).sort();

describe('Passion of Wrath (td-53)', () => {
  beforeEach(() => resetMint());

  // ─── Rule 1: only on a strike from a Dragon attack ───────────────────────

  test('not offered against a Wolf attack', () => {
    const state = creatureCombat(WOLVES, Race.Wolf, 8, null);
    expect(plays(state)).toHaveLength(0);
  });

  test('not playable in the movement/hazard phase outside combat', () => {
    const state = creatureCombat(DAELOMIN, Race.Dragon, 13, 8);
    const noCombat: GameState = { ...state, combat: null };
    expect(plays(noCombat).filter(a => a.cardInstanceId === state.players[HAZARD_PLAYER].hand[0].instanceId)).toHaveLength(0);
  });

  test('a non-Smaug Dragon attack offers only the +2/-1 mode', () => {
    const state = creatureCombat(DAELOMIN, Race.Dragon, 13, 8);
    expect(optionIds(state)).toEqual(['dragon-attack']);
  });

  // ─── Rule 2: +2 prowess, -1 body ─────────────────────────────────────────

  test('Dragon mode: +2 strike prowess and -1 body on the current strike; card discards', () => {
    const state = creatureCombat(DAELOMIN, Race.Dragon, 13, 8);
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const action = plays(state).find(a => a.optionId === 'dragon-attack')!;
    const next = dispatch(state, action);

    const strike = next.combat!.strikeAssignments[0];
    // +2 to the strike == -2 to the defender (engine convention).
    expect(strike.strikeProwessBonus).toBe(-2);
    expect(strike.strikeCreatureBodyModifier).toBe(-1);
    expect(next.players[RESOURCE_PLAYER].characters[aragornId].hazards).toHaveLength(0);
    expectInDiscardPile(next, HAZARD_PLAYER, PASSION_OF_WRATH);
  });

  test('Dragon mode: the -1 body applies to the creature body check of that strike', () => {
    // Strike prowess 5 (+2 = 7). Aragorn taps: 6 + roll 12 = 18 > 7 → strike defeated.
    // Creature body 8 - 1 = 7: a body-check roll of 8 kills it (8 > 7).
    const state = creatureCombat(DAELOMIN, Race.Dragon, 5, 8);
    const action = plays(state).find(a => a.optionId === 'dragon-attack')!;
    const afterPlay = dispatch(state, action);
    const afterStrike = executeAction(afterPlay, PLAYER_1, 'resolve-strike', 12, true);
    expect(afterStrike.combat!.bodyCheckTarget).toBe('creature');
    const afterBody = executeAction(afterStrike, PLAYER_1, 'body-check-roll', 8);
    // Creature eliminated → combat over, Daelomin goes to the defender's kill pile.
    expect(afterBody.combat).toBeNull();
    expect(afterBody.players[RESOURCE_PLAYER].killPile.some(c => c.definitionId === DAELOMIN)).toBe(true);
  });

  test('without the card the same body-check roll of 8 does not kill a body-8 creature', () => {
    const state = creatureCombat(DAELOMIN, Race.Dragon, 5, 8);
    const noCard: GameState = {
      ...state,
      players: [state.players[0], { ...state.players[1], hand: [] }] as unknown as GameState['players'],
    };
    const afterStrike = executeAction(noCard, PLAYER_1, 'resolve-strike', 12, true);
    expect(afterStrike.combat!.bodyCheckTarget).toBe('creature');
    const afterBody = executeAction(afterStrike, PLAYER_1, 'body-check-roll', 8);
    expect(afterBody.players[RESOURCE_PLAYER].killPile.some(c => c.definitionId === DAELOMIN)).toBe(false);
  });

  // ─── Rule 3: alternatively, +4/-2 vs a manifestation of Smaug ────────────

  test('Smaug creature attack offers both modes', () => {
    const state = creatureCombat(SMAUG, Race.Dragon, 17, 8);
    expect(optionIds(state)).toEqual(['dragon-attack', 'smaug-manifestation']);
  });

  test('Smaug mode: +4 strike prowess and -2 body on the current strike', () => {
    const state = creatureCombat(SMAUG, Race.Dragon, 17, 8);
    const action = plays(state).find(a => a.optionId === 'smaug-manifestation')!;
    const next = dispatch(state, action);
    const strike = next.combat!.strikeAssignments[0];
    expect(strike.strikeProwessBonus).toBe(-4);
    expect(strike.strikeCreatureBodyModifier).toBe(-2);
    expectInDiscardPile(next, HAZARD_PLAYER, PASSION_OF_WRATH);
  });

  test('Smaug mode: the -2 body applies to the creature body check', () => {
    // Strike prowess 3 (+4 = 7); Aragorn taps and rolls 12 → defeated.
    // Body 8 - 2 = 6: a body-check roll of 7 kills Smaug.
    const state = creatureCombat(SMAUG, Race.Dragon, 3, 8);
    const action = plays(state).find(a => a.optionId === 'smaug-manifestation')!;
    const afterStrike = executeAction(dispatch(state, action), PLAYER_1, 'resolve-strike', 12, true);
    expect(afterStrike.combat!.bodyCheckTarget).toBe('creature');
    const afterBody = executeAction(afterStrike, PLAYER_1, 'body-check-roll', 7);
    expect(afterBody.combat).toBeNull();
    expect(afterBody.players[RESOURCE_PLAYER].killPile.some(c => c.definitionId === SMAUG)).toBe(true);
  });

  test('Smaug Ahunt attack is a manifestation of Smaug — both modes offered', () => {
    const state = makeSingleCharCombatState({
      heroDefId: ARAGORN, creatureRace: Race.Dragon, creatureProwess: 15, creatureBody: 7, preAssigned: true,
      hazardHand: [PASSION_OF_WRATH], hazardCardsInPlay: sourceCard(SMAUG_AHUNT),
      attackSource: { type: 'ahunt', longEventInstanceId: SOURCE_ID },
    });
    expect(optionIds(state)).toEqual(['dragon-attack', 'smaug-manifestation']);
  });

  test("Smaug at Home's augmented Lonely Mountain attack is a manifestation of Smaug", () => {
    const state = lairCombat(1, 18, 8);
    expect(optionIds(state)).toEqual(['dragon-attack', 'smaug-manifestation']);
  });

  test("The Lonely Mountain's printed Dragon automatic-attack is not a manifestation — only the +2/-1 mode", () => {
    const state = lairCombat(0, 14, null);
    expect(optionIds(state)).toEqual(['dragon-attack']);
  });
});
