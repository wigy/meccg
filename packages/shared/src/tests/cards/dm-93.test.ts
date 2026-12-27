/**
 * @module dm-93.test
 *
 * Card test: Tribal Banner (dm-93)
 * Type: hazard-event (short), non-unique
 *
 * Card text:
 *   "Playable on an Orc or Troll attack before strikes are assigned; does not
 *    count against the hazard limit. The prowess and body of target attack are
 *    each reduced by one. All body checks resulting from successful strikes of
 *    this attack are modified by +1. Cannot be duplicated on a given attack."
 *
 * Effects:
 *   1. play-flag: no-hazard-limit — the play never consumes a hazard slot.
 *   2. play-window: combat — only offered inside a combat window, never as a
 *      plain movement/hazard play.
 *   3. modify-attack (fromHand, player "attacker", prowessModifier -1,
 *      bodyModifier -1, bodyCheckModifier +1) gated `when` enemy.race
 *      $in [orc, troll].
 *   4. duplication-limit — scope "attack", max 1.
 *
 * Engine support:
 * | # | Rule                                                  | Status      | Notes                                                     |
 * |---|-------------------------------------------------------|-------------|-----------------------------------------------------------|
 * | 1 | Playable only on an Orc or Troll attack                | IMPLEMENTED | `when`: enemy.race $in [orc, troll]                        |
 * | 2 | Playable before strikes are assigned                   | IMPLEMENTED | `modifyAttackActions` gates on empty `strikeAssignments`   |
 * | 3 | Does not count against the hazard limit                | IMPLEMENTED | `play-flag: no-hazard-limit`                               |
 * | 4 | Attack prowess and body each -1                        | IMPLEMENTED | `prowessModifier` / `bodyModifier` (`handleModifyAttack`)  |
 * | 5 | Body checks from successful strikes +1                 | IMPLEMENTED | `bodyCheckModifier` → `CombatState.bodyCheckModifier`      |
 * | 6 | Cannot be duplicated on a given attack                 | IMPLEMENTED | `duplication-limit` scope `attack`                         |
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase,
  viableActions, dispatch, reduce, nonViableOfType, executeAction,
  makeCancelWindowCombat, makeMHState, findCharInstanceId,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS,
  MORIA, LORIEN, RIVENDELL, MINAS_TIRITH,
  RESOURCE_PLAYER, HAZARD_PLAYER,
} from '../test-helpers.js';
import { Alignment, CardStatus, Race, RegionType, SiteType, computeLegalActions } from '../../index.js';
import type { CardDefinitionId, GameState, MovementHazardPhaseState } from '../../index.js';

const TRIBAL_BANNER = 'dm-93' as CardDefinitionId;

/** Base two-Wizard state with the hazard player (PLAYER_2) holding the given hand. */
function baseWithHands(hazardHand: CardDefinitionId[], resourceHand: CardDefinitionId[] = []): GameState {
  return buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: resourceHand, siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: hazardHand, siteDeck: [RIVENDELL] },
    ],
  });
}

/** A pre-assignment combat against the lone Aragorn (prowess 6, body 9). */
function combatWith(
  hazardHand: CardDefinitionId[],
  race: Race,
  opts: { creatureBody?: number | null; strikeProwess?: number; automatic?: boolean; resourceHand?: CardDefinitionId[] } = {},
): GameState {
  const combat = makeCancelWindowCombat(baseWithHands(hazardHand, opts.resourceHand), {
    attackSourceType: opts.automatic ? 'automatic-attack' : 'creature',
    creatureRace: race,
    strikesTotal: 1,
    strikeProwess: opts.strikeProwess ?? 10,
  });
  return opts.creatureBody !== undefined
    ? { ...combat, combat: { ...combat.combat!, creatureBody: opts.creatureBody } }
    : combat;
}

describe('Tribal Banner (dm-93)', () => {
  beforeEach(() => resetMint());

  // ─── Playability gate ───────────────────────────────────────────────────

  test('playable by the attacker on an Orc attack', () => {
    const state = combatWith([TRIBAL_BANNER], Race.Orc);
    expect(viableActions(state, PLAYER_2, 'modify-attack')).toHaveLength(1);
  });

  test('playable by the attacker on a Troll attack', () => {
    const state = combatWith([TRIBAL_BANNER], Race.Troll);
    expect(viableActions(state, PLAYER_2, 'modify-attack')).toHaveLength(1);
  });

  test('playable on an Orc automatic-attack', () => {
    const state = combatWith([TRIBAL_BANNER], Race.Orc, { automatic: true });
    expect(viableActions(state, PLAYER_2, 'modify-attack')).toHaveLength(1);
  });

  test('NOT playable on a non-Orc, non-Troll attack', () => {
    for (const race of [Race.Wolf, Race.Undead, Race.Dragon, Race.Man]) {
      const state = combatWith([TRIBAL_BANNER], race);
      expect(viableActions(state, PLAYER_2, 'modify-attack')).toHaveLength(0);
    }
  });

  test('defender cannot play it (attacker-only effect)', () => {
    const state = combatWith([], Race.Orc, { resourceHand: [TRIBAL_BANNER] });
    expect(viableActions(state, PLAYER_1, 'modify-attack')).toHaveLength(0);
  });

  test('NOT playable once strikes are being assigned', () => {
    const state = combatWith([TRIBAL_BANNER], Race.Orc);
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const assigned = reduce(state, { type: 'assign-strike', player: PLAYER_1, characterId: aragornId });
    expect(assigned.error).toBeUndefined();
    expect(viableActions(assigned.state, PLAYER_2, 'modify-attack')).toHaveLength(0);
  });

  test('NOT playable as an open hazard during the movement/hazard phase', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [TRIBAL_BANNER], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const state: GameState = {
      ...base,
      phaseState: makeMHState({ resolvedSitePath: [RegionType.Wilderness], destinationSiteType: SiteType.RuinsAndLairs }),
    };
    const inst = state.players[HAZARD_PLAYER].hand[0].instanceId;
    const viable = viableActions(state, PLAYER_2, 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && a.action.cardInstanceId === inst);
    expect(viable).toHaveLength(0);
    const gated = nonViableOfType(computeLegalActions(state, PLAYER_2), 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && a.action.cardInstanceId === inst);
    expect(gated).toHaveLength(0);
  });

  test('does not count against the hazard limit (offered at cap, no slot consumed)', () => {
    const combat = combatWith([TRIBAL_BANNER], Race.Orc);
    const atCap: GameState = {
      ...combat,
      phaseState: {
        ...(combat.phaseState as MovementHazardPhaseState),
        hazardsPlayedThisCompany: 2,
        hazardLimitAtReveal: 2,
      },
    };
    const actions = viableActions(atCap, PLAYER_2, 'modify-attack');
    expect(actions).toHaveLength(1);
    const after = dispatch(atCap, actions[0].action);
    expect((after.phaseState as MovementHazardPhaseState).hazardsPlayedThisCompany).toBe(2);
  });

  // ─── The effect ─────────────────────────────────────────────────────────

  test('reduces attack prowess and body by one, adds +1 body-check modifier, and discards the card', () => {
    const state = combatWith([TRIBAL_BANNER], Race.Troll, { creatureBody: 8, strikeProwess: 10 });
    const after = dispatch(state, viableActions(state, PLAYER_2, 'modify-attack')[0].action);

    expect(after.combat!.strikeProwess).toBe(9);
    expect(after.combat!.creatureBody).toBe(7);
    expect(after.combat!.strikesTotal).toBe(1);
    expect(after.combat!.bodyCheckModifier).toBe(1);

    expect(after.players[HAZARD_PLAYER].hand).toHaveLength(0);
    expect(after.players[HAZARD_PLAYER].discardPile.some(c => c.definitionId === TRIBAL_BANNER)).toBe(true);
  });

  test('end-to-end: the -1 prowess turns a wounding roll into an ineffectual one', () => {
    // Aragorn prowess 6 vs strike prowess 10. Roll 3: 3+6 = 9 < 10 wounds him
    // against the unmodified attack; against the banner's 9 prowess it is a tie.
    for (const withBanner of [false, true]) {
      let state = combatWith(withBanner ? [TRIBAL_BANNER] : [], Race.Orc, { strikeProwess: 10 });
      if (withBanner) state = dispatch(state, viableActions(state, PLAYER_2, 'modify-attack')[0].action);
      const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
      const r = reduce(state, { type: 'assign-strike', player: PLAYER_1, characterId: aragornId });
      expect(r.error).toBeUndefined();
      const resolved = executeAction(r.state, PLAYER_1, 'resolve-strike', 3, true);
      const wounded = resolved.players[RESOURCE_PLAYER].characters[aragornId].status === CardStatus.Inverted;
      expect(wounded).toBe(!withBanner);
    }
  });

  test('end-to-end: a successful strike\'s body check is +1 (roll 9 eliminates body-9 Aragorn)', () => {
    // Without the banner a body-check roll of 9 does not exceed Aragorn's body 9;
    // with the +1 modifier the effective 10 eliminates him.
    const runBodyCheck = (withBanner: boolean): GameState => {
      let state = combatWith(withBanner ? [TRIBAL_BANNER] : [], Race.Orc, { strikeProwess: 14 });
      if (withBanner) state = dispatch(state, viableActions(state, PLAYER_2, 'modify-attack')[0].action);
      const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
      const r = reduce(state, { type: 'assign-strike', player: PLAYER_1, characterId: aragornId });
      expect(r.error).toBeUndefined();
      // Roll 2: 2+6 = 8 < 13/14 — the strike succeeds and wounds Aragorn.
      const wounded = executeAction(r.state, PLAYER_1, 'resolve-strike', 2, true);
      expect(wounded.players[RESOURCE_PLAYER].characters[aragornId].status).toBe(CardStatus.Inverted);
      expect(wounded.combat!.phase).toBe('body-check');
      return executeAction(wounded, PLAYER_2, 'body-check-roll', 9);
    };

    const withBanner = runBodyCheck(true);
    const withoutBanner = runBodyCheck(false);
    const eliminated = (s: GameState): boolean => Object.keys(s.players[RESOURCE_PLAYER].characters).length === 0;

    expect(eliminated(withoutBanner)).toBe(false);
    expect(eliminated(withBanner)).toBe(true);
  });

  // ─── Duplication limit (scope: attack) ──────────────────────────────────

  test('cannot be duplicated on a given attack', () => {
    const state = combatWith([TRIBAL_BANNER, TRIBAL_BANNER], Race.Orc);
    expect(viableActions(state, PLAYER_2, 'modify-attack')).toHaveLength(2);
    const after = dispatch(state, viableActions(state, PLAYER_2, 'modify-attack')[0].action);
    expect(after.players[HAZARD_PLAYER].hand).toHaveLength(1);
    expect(viableActions(after, PLAYER_2, 'modify-attack')).toHaveLength(0);
  });
});
