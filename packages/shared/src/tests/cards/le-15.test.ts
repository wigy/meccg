/**
 * @module le-15.test
 *
 * Card test: Hendolen (le-15)
 * Type: minion-character (elf, sage/diplomat), alignment ringwraith.
 * Stats: prowess 3, body 7, mind 6, direct influence 2. Homesite: Minas Morgul.
 *
 * Card text:
 *   "Unique. May tap to cancel a detainment attack against his company.
 *    +2 direct influence against Elves and Elf factions."
 *
 * Engine Support:
 * | # | Rule                                              | Status      | Notes                                                        |
 * |---|---------------------------------------------------|-------------|--------------------------------------------------------------|
 * | 1 | Tap to cancel a detainment attack vs his company  | IMPLEMENTED | `cancel-attack` `cost.tap: self` + `attack.detainment: true` |
 * | 2 | Not usable against a normal (non-detainment) attack | IMPLEMENTED | `when` gate on `attack.detainment`                        |
 * | 3 | +2 DI against Elves (character control)           | IMPLEMENTED | `stat-modifier` `reason: influence-check`, `target.race`     |
 * | 4 | +2 DI against Elf factions                        | IMPLEMENTED | `stat-modifier` `reason: faction-influence-check`, `faction.race` |
 *
 * No minion Elf faction exists in the card pool, so rule 4 is exercised by
 * re-racing Goblins of Goblin-gate to "elf" in the test state's card pool.
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, buildSitePhaseState, resetMint, Phase,
  viableActions, dispatch, viablePlayCharacterActions,
  findCharInstanceId, makeCancelWindowCombat,
  PLAYER_1, PLAYER_2, ARAGORN,
  RESOURCE_PLAYER, HAZARD_PLAYER,
  expectInDiscardPile, setCharStatus,
} from '../test-helpers.js';
import { Alignment, CardStatus, Race, computeLegalActions } from '../../index.js';
import type {
  CardDefinitionId, CancelAttackAction, GameState, InfluenceAttemptAction, CardDefinition,
} from '../../index.js';

const HENDOLEN = 'le-15' as CardDefinitionId;
const NIMLOTH = 'dm-20' as CardDefinitionId;     // minion elf, mind 4, homesite Sarn Goriwing
const SARN_GORIWING = 'le-401' as CardDefinitionId;
const GRISHNAKH = 'le-12' as CardDefinitionId;   // minion orc, mind 3
const LUITPRAND = 'le-23' as CardDefinitionId;   // minion man, mind 1
const MINAS_MORGUL = 'le-390' as CardDefinitionId;
const DOL_GULDUR = 'le-367' as CardDefinitionId;
const BARAD_DUR = 'le-352' as CardDefinitionId;
const MORIA_MINION = 'le-392' as CardDefinitionId;
const GOBLIN_GATE = 'le-378' as CardDefinitionId;
const MINAS_TIRITH = 'tw-407' as CardDefinitionId;
const GOBLINS_OF_GOBLIN_GATE = 'le-265' as CardDefinitionId; // orc faction, influence# 9
const ORC_PATROL = 'tw-074' as CardDefinitionId;

/** M/H state with Hendolen's Ringwraith company at Dol Guldur. */
const COMBAT_BASE: Parameters<typeof buildTestState>[0] = {
  activePlayer: PLAYER_1,
  phase: Phase.MovementHazard,
  recompute: true,
  players: [
    {
      id: PLAYER_1,
      alignment: Alignment.Ringwraith,
      companies: [{ site: DOL_GULDUR, characters: [HENDOLEN, LUITPRAND] }],
      hand: [],
      siteDeck: [MINAS_MORGUL],
    },
    {
      id: PLAYER_2,
      alignment: Alignment.Wizard,
      companies: [{ site: MINAS_TIRITH, characters: [ARAGORN] }],
      hand: [],
      siteDeck: [],
    },
  ],
};

describe('Hendolen (le-15)', () => {
  beforeEach(() => resetMint());

  // ─── Rule 1/2: tap to cancel a detainment attack ───────────────────────────

  test('cancel-attack is offered by tapping Hendolen against a detainment attack', () => {
    const window = makeCancelWindowCombat(buildTestState(COMBAT_BASE), { creatureDefId: ORC_PATROL, creatureRace: Race.Orc });
    const state: GameState = { ...window, combat: { ...window.combat!, detainment: true } };
    const cancels = viableActions(state, PLAYER_1, 'cancel-attack');
    expect(cancels).toHaveLength(1);
    const hendolenId = findCharInstanceId(state, RESOURCE_PLAYER, HENDOLEN);
    expect((cancels[0].action as CancelAttackAction).cardInstanceId).toBe(hendolenId);
  });

  test('executing the cancel taps Hendolen, ends combat and discards the creature', () => {
    const window = makeCancelWindowCombat(buildTestState(COMBAT_BASE), { creatureDefId: ORC_PATROL, creatureRace: Race.Orc });
    const state: GameState = { ...window, combat: { ...window.combat!, detainment: true } };
    const cancels = viableActions(state, PLAYER_1, 'cancel-attack');
    const after = dispatch(state, cancels[0].action);

    expect(after.combat).toBeNull();
    const hendolenId = findCharInstanceId(after, RESOURCE_PLAYER, HENDOLEN);
    expect(after.players[RESOURCE_PLAYER].characters[hendolenId].status).toBe(CardStatus.Tapped);
    expectInDiscardPile(after, HAZARD_PLAYER, ORC_PATROL);
  });

  test('cancel works against a detainment automatic-attack too', () => {
    const window = makeCancelWindowCombat(buildTestState(COMBAT_BASE), { creatureRace: Race.Orc, attackSourceType: 'automatic-attack' });
    const state: GameState = { ...window, combat: { ...window.combat!, detainment: true } };
    const cancels = viableActions(state, PLAYER_1, 'cancel-attack');
    expect(cancels).toHaveLength(1);
  });

  test('cancel-attack is NOT offered against a normal (non-detainment) attack', () => {
    const state = makeCancelWindowCombat(buildTestState(COMBAT_BASE), { creatureDefId: ORC_PATROL, creatureRace: Race.Orc });
    expect(state.combat!.detainment).toBe(false);
    expect(viableActions(state, PLAYER_1, 'cancel-attack')).toHaveLength(0);
  });

  test('cancel-attack is NOT offered when Hendolen is already tapped', () => {
    const window = makeCancelWindowCombat(buildTestState(COMBAT_BASE), { creatureDefId: ORC_PATROL, creatureRace: Race.Orc });
    const detained: GameState = { ...window, combat: { ...window.combat!, detainment: true } };
    const state = setCharStatus(detained, RESOURCE_PLAYER, HENDOLEN, CardStatus.Tapped);
    expect(viableActions(state, PLAYER_1, 'cancel-attack')).toHaveLength(0);
  });

  // ─── Rule 3: +2 DI against Elves ───────────────────────────────────────────

  test('+2 DI vs Elves lets Hendolen (DI 2) control Nimloth (elf, mind 4)', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: SARN_GORIWING, characters: [HENDOLEN] }], hand: [NIMLOTH], siteDeck: [MORIA_MINION] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: BARAD_DUR, characters: [LUITPRAND] }], hand: [], siteDeck: [MORIA_MINION] },
      ],
    });
    const hendolenId = findCharInstanceId(state, RESOURCE_PLAYER, HENDOLEN);
    const underHendolen = viablePlayCharacterActions(state, PLAYER_1).filter(a => a.controlledBy === hendolenId);
    expect(underHendolen.length).toBeGreaterThanOrEqual(1);
  });

  test('the DI bonus does not apply to non-Elves (Grishnákh, orc, mind 3)', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters: [HENDOLEN] }], hand: [GRISHNAKH], siteDeck: [MORIA_MINION] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: BARAD_DUR, characters: [LUITPRAND] }], hand: [], siteDeck: [MORIA_MINION] },
      ],
    });
    const hendolenId = findCharInstanceId(state, RESOURCE_PLAYER, HENDOLEN);
    const underHendolen = viablePlayCharacterActions(state, PLAYER_1).filter(a => a.controlledBy === hendolenId);
    expect(underHendolen).toHaveLength(0);
  });

  // ─── Rule 4: +2 DI against Elf factions ────────────────────────────────────

  test('+2 DI applies when influencing an Elf faction', () => {
    const built = buildSitePhaseState({ characters: [HENDOLEN], site: GOBLIN_GATE, hand: [GOBLINS_OF_GOBLIN_GATE] });
    const factionDef = built.cardPool[GOBLINS_OF_GOBLIN_GATE];
    const state: GameState = {
      ...built,
      cardPool: { ...built.cardPool, [GOBLINS_OF_GOBLIN_GATE]: { ...factionDef, race: 'elf' } as CardDefinition },
    };
    const hendolenId = findCharInstanceId(state, RESOURCE_PLAYER, HENDOLEN);
    const attempt = computeLegalActions(state, PLAYER_1)
      .filter(a => a.viable && a.action.type === 'influence-attempt')
      .map(a => a.action as InfluenceAttemptAction)
      .find(a => a.influencingCharacterId === hendolenId);
    // influenceNumber 9 - DI 2 - bonus 2 = 5
    expect(attempt?.need).toBe(5);
  });

  test('no DI bonus when influencing a non-Elf faction', () => {
    const built = buildSitePhaseState({ characters: [HENDOLEN], site: GOBLIN_GATE, hand: [GOBLINS_OF_GOBLIN_GATE] });
    const factionDef = built.cardPool[GOBLINS_OF_GOBLIN_GATE];
    const state: GameState = {
      ...built,
      cardPool: { ...built.cardPool, [GOBLINS_OF_GOBLIN_GATE]: { ...factionDef, race: 'orc' } as CardDefinition },
    };
    const hendolenId = findCharInstanceId(state, RESOURCE_PLAYER, HENDOLEN);
    const attempt = computeLegalActions(state, PLAYER_1)
      .filter(a => a.viable && a.action.type === 'influence-attempt')
      .map(a => a.action as InfluenceAttemptAction)
      .find(a => a.influencingCharacterId === hendolenId);
    // influenceNumber 9 - DI 2 = 7
    expect(attempt?.need).toBe(7);
  });
});
