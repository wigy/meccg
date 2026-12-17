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
 * | 1 | dragon-at-home            | OK     | +Dragon (2 strikes, 18/7, attacker-chooses-defenders) on Isle of  |
 * |   |                           |        | the Ulond (hero td-178, minion as-153, both lairOf td-20);         |
 * |   |                           |        | suppressed while Eärcaraxë Ahunt (td-21) is in play;              |
 * |   |                           |        | `recordsCompanyVictory: false` (King under the Mountain td-126)   |
 * | 2 | hazard-limit-environment  | OK     | +1, moving companies only, gated on `company.regionTypes` ∋ coastal |
 *
 * Playable: YES
 * Certified: 2026-12-17
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, HAZARD_PLAYER,
  ARAGORN, LEGOLAS, BALIN, ELROND, GLORFINDEL_II,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
  buildTestState, resetMint, dispatch, addCardInPlay, makeMHState,
  buildSitePhaseState, setupAutoAttackStep, runAutoAttackCombatMulti, viableActions,
} from '../test-helpers.js';
import { getActiveAutoAttacks } from '../../engine/manifestations.js';
import { Phase, RegionType, Alignment } from '../../index.js';
import type { CardDefinitionId, MovementHazardPhaseState, GameState, SiteCard } from '../../index.js';

const EARCARAXE_AT_HOME = 'td-22' as CardDefinitionId;
const EARCARAXE_AHUNT = 'td-21' as CardDefinitionId;
const ISLE_OF_THE_ULOND_HERO = 'td-178' as CardDefinitionId;   // lairOf td-20
const ISLE_OF_THE_ULOND_MINION = 'as-153' as CardDefinitionId; // lairOf td-20
const DANCING_SPIRE = 'tw-383' as CardDefinitionId;            // Daelomin's lair

function organizationState(): GameState {
  return buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Organization,
    recompute: true,
    players: [
      { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
    ],
  });
}

describe('Eärcaraxë at Home (td-22)', () => {
  beforeEach(() => resetMint());

  // ─── dragon-at-home: additional automatic-attack on Isle of the Ulond ─────

  test('without the card, Isle of the Ulond has only its printed Dragon attack', () => {
    const state = organizationState();
    const attacks = getActiveAutoAttacks(state, state.cardPool[ISLE_OF_THE_ULOND_HERO] as SiteCard);
    expect(attacks).toHaveLength(1);
    expect(attacks[0]).toMatchObject({ creatureType: 'Dragon', strikes: 1, prowess: 14 });
  });

  test('in play, both versions of Isle of the Ulond gain Dragon — 2 strikes at 18/7 (attacker chooses defenders)', () => {
    const state = addCardInPlay(organizationState(), HAZARD_PLAYER, EARCARAXE_AT_HOME);
    for (const siteId of [ISLE_OF_THE_ULOND_HERO, ISLE_OF_THE_ULOND_MINION]) {
      const attacks = getActiveAutoAttacks(state, state.cardPool[siteId] as SiteCard);
      expect(attacks).toHaveLength(2);
      expect(attacks[1]).toMatchObject({ creatureType: 'Dragon', strikes: 2, prowess: 18, body: 7 });
      expect(attacks[1].combatRules).toContain('attacker-chooses-defenders');
    }
  });

  test('Eärcaraxë Ahunt in play suppresses the additional automatic-attack', () => {
    const state = addCardInPlay(addCardInPlay(organizationState(), HAZARD_PLAYER, EARCARAXE_AT_HOME), HAZARD_PLAYER, EARCARAXE_AHUNT);
    expect(getActiveAutoAttacks(state, state.cardPool[ISLE_OF_THE_ULOND_HERO] as SiteCard)).toHaveLength(1);
    expect(getActiveAutoAttacks(state, state.cardPool[ISLE_OF_THE_ULOND_MINION] as SiteCard)).toHaveLength(1);
  });

  test("does not augment another Dragon's lair", () => {
    const state = addCardInPlay(organizationState(), HAZARD_PLAYER, EARCARAXE_AT_HOME);
    expect(getActiveAutoAttacks(state, state.cardPool[DANCING_SPIRE] as SiteCard)).toHaveLength(1);
  });

  test('in combat, the additional attack is 2 strikes at 18/7 and the attacker chooses defending characters', () => {
    const base = setupAutoAttackStep(buildSitePhaseState({
      site: ISLE_OF_THE_ULOND_HERO,
      characters: [BALIN, ELROND, GLORFINDEL_II],
    }));
    const state = addCardInPlay(base, HAZARD_PLAYER, EARCARAXE_AT_HOME);

    // Attack 0: the printed Dragon (1 strike at 14) — the defender assigns.
    const round1 = runAutoAttackCombatMulti(state, [{ characterDefId: BALIN, roll: 12 }]);
    expect(round1.state.combat).toBeNull();

    // Attack 1: Eärcaraxë at Home's augmented attack.
    const next = dispatch(round1.state, { type: 'pass', player: PLAYER_1 });
    expect(next.combat).not.toBeNull();
    expect(next.combat!.strikesTotal).toBe(2);
    expect(next.combat!.strikeProwess).toBe(18);
    expect(next.combat!.creatureBody).toBe(7);
    expect(next.combat!.attackerChoosesDefenders).toBe(true);
    // Defender's assignment step is skipped: cancel window, then the attacker assigns.
    expect(next.combat!.assignmentPhase).toBe('cancel-window');

    const afterCancel = dispatch(next, { type: 'pass', player: PLAYER_1 });
    expect(afterCancel.combat!.assignmentPhase).toBe('attacker');
    expect(viableActions(afterCancel, PLAYER_2, 'assign-strike').length).toBeGreaterThan(0);
    expect(viableActions(afterCancel, PLAYER_1, 'assign-strike')).toHaveLength(0);
  });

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
