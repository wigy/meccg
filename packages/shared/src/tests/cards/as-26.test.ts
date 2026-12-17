/**
 * @module as-26.test
 *
 * Card test: Early Harvest (as-26)
 * Type: hazard-event (short)
 *
 * "Playable on a faction that is normally playable at a Border-hold [{B}]
 *  (except Army of the Dead). Make a roll modified by -1 if the faction is a
 *  minion faction. Return the faction to opponent's hand if the result plus
 *  the normal marshalling points the faction gives is greater than 12."
 *
 * Effects:
 * - `play-target` faction, filtered on `target.playableSiteTypes` including
 *   `border-hold` and `target.name` ≠ "Army of the Dead". The faction's
 *   playable site types come from `factionPlayableSiteTypes` (named sites are
 *   looked up in the faction's own alignment).
 * - `faction-return-check` (threshold 12, `gt`, -1 roll modifier for a
 *   `minion-resource-faction`): on resolution the card's player (hazard
 *   player) rolls; roll + modifier + the faction's printed MP > 12 returns
 *   the faction to its owner's hand, otherwise nothing happens.
 *
 * Tests verify:
 * 1. Only border-hold factions are targetable — a free-hold faction and Army
 *    of the Dead (also border-hold) are not.
 * 2. Not playable when the opponent has no qualifying faction.
 * 3. The hazard player (not the faction's owner) makes the roll.
 * 4. Hero faction: roll + MP > 12 returns it to its owner's hand.
 * 5. Hero faction: roll + MP = 12 leaves it in play.
 * 6. Minion faction: the -1 modifier applies (exactly 12 after -1 stays, 13
 *    returns).
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  buildTestState, resetMint, makeWildernessMHState,
  playFactionHazardAndResolve, rollDiceCheck, viableActions,
  RESOURCE_PLAYER, HAZARD_PLAYER,
} from '../test-helpers.js';
import { ARAGORN, LEGOLAS, LORIEN, RIVENDELL } from '../../card-ids.js';
import { Phase, CardStatus } from '../../index.js';
import type { CardInPlay, CardInstanceId, CardDefinitionId, PlayHazardAction } from '../../index.js';

const EARLY_HARVEST = 'as-26' as CardDefinitionId;

// Hero factions
const RANGERS_OF_THE_NORTH = 'tw-311' as CardDefinitionId; // Bree (border-hold), 3 MP
const RIDERS_OF_ROHAN = 'tw-317' as CardDefinitionId;      // Edoras (free-hold)
const ARMY_OF_THE_DEAD = 'tw-193' as CardDefinitionId;     // Vale of Erech (border-hold), excepted

// Minion side
const DUNLENDINGS_MINION = 'le-263' as CardDefinitionId;   // Dunnish Clan-hold (border-hold), 4 MP
const ORCS_OF_MORIA = 'le-278' as CardDefinitionId;        // Moria (shadow-hold)
const GORBAG = 'le-11' as CardDefinitionId;
const MORIA_MINION = 'le-392' as CardDefinitionId;
const MINAS_MORGUL = 'le-390' as CardDefinitionId;

const rangers: CardInPlay = { instanceId: 'f-rangers' as CardInstanceId, definitionId: RANGERS_OF_THE_NORTH, status: CardStatus.Untapped };
const riders: CardInPlay = { instanceId: 'f-riders' as CardInstanceId, definitionId: RIDERS_OF_ROHAN, status: CardStatus.Untapped };
const army: CardInPlay = { instanceId: 'f-army' as CardInstanceId, definitionId: ARMY_OF_THE_DEAD, status: CardStatus.Untapped };
const dunlendings: CardInPlay = { instanceId: 'f-dunlendings' as CardInstanceId, definitionId: DUNLENDINGS_MINION, status: CardStatus.Untapped };
const moriaOrcs: CardInPlay = { instanceId: 'f-moria-orcs' as CardInstanceId, definitionId: ORCS_OF_MORIA, status: CardStatus.Untapped };

const hazardSide = {
  id: PLAYER_2,
  companies: [{ site: RIVENDELL, characters: [LEGOLAS] }],
  hand: [EARLY_HARVEST],
  siteDeck: [LORIEN],
};

const heroSide = (cardsInPlay: CardInPlay[]) => ({
  id: PLAYER_1,
  companies: [{ site: LORIEN, characters: [ARAGORN] }],
  hand: [],
  siteDeck: [RIVENDELL],
  cardsInPlay,
});

const minionSide = (cardsInPlay: CardInPlay[]) => ({
  id: PLAYER_1,
  companies: [{ site: MORIA_MINION, characters: [GORBAG] }],
  hand: [],
  siteDeck: [MINAS_MORGUL],
  cardsInPlay,
});

describe('Early Harvest (as-26)', () => {
  beforeEach(() => resetMint());

  test('targets only border-hold factions, excluding Army of the Dead', () => {
    const state = buildTestState({ activePlayer: PLAYER_1, phase: Phase.MovementHazard, recompute: true, players: [heroSide([rangers, riders, army]), hazardSide] });
    const mh = { ...state, phaseState: makeWildernessMHState() };
    const targets = viableActions(mh, PLAYER_2, 'play-hazard')
      .map(a => (a.action as PlayHazardAction).targetFactionInstanceId)
      .filter(id => id != null);
    expect(targets).toEqual([rangers.instanceId]);
  });

  test('a minion faction qualifies by its own playable site type', () => {
    const state = buildTestState({ activePlayer: PLAYER_1, phase: Phase.MovementHazard, recompute: true, players: [minionSide([dunlendings, moriaOrcs]), hazardSide] });
    const mh = { ...state, phaseState: makeWildernessMHState() };
    const targets = viableActions(mh, PLAYER_2, 'play-hazard')
      .map(a => (a.action as PlayHazardAction).targetFactionInstanceId)
      .filter(id => id != null);
    expect(targets).toEqual([dunlendings.instanceId]);
  });

  test('not playable without a qualifying faction', () => {
    const state = buildTestState({ activePlayer: PLAYER_1, phase: Phase.MovementHazard, recompute: true, players: [heroSide([riders, army]), hazardSide] });
    const mh = { ...state, phaseState: makeWildernessMHState() };
    const targets = viableActions(mh, PLAYER_2, 'play-hazard')
      .filter(a => (a.action as PlayHazardAction).targetFactionInstanceId != null);
    expect(targets).toHaveLength(0);
  });

  test('the card\'s player makes the roll; roll + MP > 12 returns the faction to its owner\'s hand', () => {
    const state = buildTestState({ activePlayer: PLAYER_1, phase: Phase.MovementHazard, recompute: true, players: [heroSide([rangers]), hazardSide] });
    const pending = playFactionHazardAndResolve({ ...state, phaseState: makeWildernessMHState() }, rangers.instanceId);

    // The hazard player rolls, not the faction's owner.
    expect(viableActions(pending, PLAYER_1, 'resolve-dice-check')).toHaveLength(0);

    // Rangers of the North: 3 MP. Roll 10 + 3 = 13 > 12.
    const s = rollDiceCheck(pending, PLAYER_2, 10);
    const owner = s.players[RESOURCE_PLAYER];
    expect(owner.cardsInPlay.some(c => c.instanceId === rangers.instanceId)).toBe(false);
    expect(owner.hand.some(c => c.instanceId === rangers.instanceId)).toBe(true);
    expect(owner.discardPile.some(c => c.instanceId === rangers.instanceId)).toBe(false);
    expect(s.players[HAZARD_PLAYER].hand.some(c => c.instanceId === rangers.instanceId)).toBe(false);
  });

  test('faction stays in play when roll + MP is exactly 12', () => {
    const state = buildTestState({ activePlayer: PLAYER_1, phase: Phase.MovementHazard, recompute: true, players: [heroSide([rangers]), hazardSide] });
    const pending = playFactionHazardAndResolve({ ...state, phaseState: makeWildernessMHState() }, rangers.instanceId);

    // Roll 9 + 3 = 12, not greater than 12.
    const s = rollDiceCheck(pending, PLAYER_2, 9);
    expect(s.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === rangers.instanceId)).toBe(true);
    expect(s.players[RESOURCE_PLAYER].hand.some(c => c.instanceId === rangers.instanceId)).toBe(false);
  });

  test('minion faction: roll modified by -1 (9 - 1 + 4 = 12 stays)', () => {
    const state = buildTestState({ activePlayer: PLAYER_1, phase: Phase.MovementHazard, recompute: true, players: [minionSide([dunlendings]), hazardSide] });
    const pending = playFactionHazardAndResolve({ ...state, phaseState: makeWildernessMHState() }, dunlendings.instanceId);
    const s = rollDiceCheck(pending, PLAYER_2, 9);
    expect(s.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === dunlendings.instanceId)).toBe(true);
  });

  test('minion faction: roll modified by -1 (10 - 1 + 4 = 13 returns to hand)', () => {
    const state = buildTestState({ activePlayer: PLAYER_1, phase: Phase.MovementHazard, recompute: true, players: [minionSide([dunlendings]), hazardSide] });
    const pending = playFactionHazardAndResolve({ ...state, phaseState: makeWildernessMHState() }, dunlendings.instanceId);
    const s = rollDiceCheck(pending, PLAYER_2, 10);
    expect(s.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === dunlendings.instanceId)).toBe(false);
    expect(s.players[RESOURCE_PLAYER].hand.some(c => c.instanceId === dunlendings.instanceId)).toBe(true);
  });
});
