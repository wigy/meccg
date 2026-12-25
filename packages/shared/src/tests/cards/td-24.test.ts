/**
 * @module td-24.test
 *
 * Card test: Fever of Unrest (td-24)
 * Type: hazard-event (short), non-unique
 *
 * Card text:
 *   "A Dragon hazard creature can attack a company with four Wildernesses
 *    [{w}] in its site path. Alternatively, Leucaruth can attack a company
 *    with three Wildernesses [{w}] in her site path."
 *
 * Effects:
 * | # | Effect                                     | Notes                                                        |
 * |---|--------------------------------------------|--------------------------------------------------------------|
 * | 1 | site-creature-keying-grant `dragon`        | `bind: company`, `when` ≥4 Wildernesses → one Dragon may attack the company regardless of keying |
 * | 2 | site-creature-keying-grant `leucaruth`     | `bind: company`, `when` ≥3 Wildernesses → Leucaruth may attack the company |
 *
 * Each mode installs a `creature-keying-bypass` constraint bound to the
 * active company for its movement/hazard phase; the first matching creature
 * played via `keying-bypass` consumes it.
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  resetMint, buildTestState, makeMHState, buildHazardMovingState, Phase,
  viableActionsForHandCard, findHandCardId, dispatch, resolveChain,
  PLAYER_1, PLAYER_2, HAZARD_PLAYER,
  ARAGORN, GIMLI, LEGOLAS,
  MORIA, RIVENDELL, LORIEN, MINAS_TIRITH,
} from '../test-helpers.js';
import { reduce, RegionType, SiteType } from '../../index.js';
import type { CardDefinitionId, GameState, MovementHazardPhaseState, PlayHazardAction } from '../../index.js';

const FEVER = 'td-24' as CardDefinitionId;
const SMAUG = 'tw-90' as CardDefinitionId;
const LEUCARUTH = 'tw-48' as CardDefinitionId;

const W = RegionType.Wilderness;

describe('Fever of Unrest (td-24)', () => {
  beforeEach(() => resetMint());

  // ─── Playability by site path ────────────────────────────────────────────

  test('four Wildernesses: both modes offered', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FEVER], [ARAGORN], { sitePath: [W, W, W, W] });
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FEVER).map(a => a.action as PlayHazardAction).map(p => p.optionId)).toEqual(['dragon', 'leucaruth']);
  });

  test('three Wildernesses: only the Leucaruth mode is offered', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FEVER], [ARAGORN], { sitePath: [W, W, RegionType.Border, W] });
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FEVER).map(a => a.action as PlayHazardAction).map(p => p.optionId)).toEqual(['leucaruth']);
  });

  test('two Wildernesses: not playable', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FEVER], [ARAGORN], { sitePath: [W, W, RegionType.Shadow] });
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FEVER).map(a => a.action as PlayHazardAction)).toHaveLength(0);
  });

  test('reducer rejects the Dragon mode with only three Wildernesses', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FEVER], [ARAGORN], { sitePath: [W, W, W] });
    const result = reduce(state, {
      type: 'play-hazard',
      player: PLAYER_2,
      cardInstanceId: findHandCardId(state, HAZARD_PLAYER, FEVER),
      targetCompanyId: state.players[0].companies[0].id,
      optionId: 'dragon',
    });
    expect(result.error).toBeDefined();
  });

  // ─── Dragon mode ─────────────────────────────────────────────────────────

  test('Dragon mode: a Dragon not otherwise keyable may attack the company; the grant is one-shot', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FEVER, SMAUG, SMAUG], [ARAGORN], { sitePath: [W, W, W, W] });
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, SMAUG).map(a => a.action as PlayHazardAction)).toHaveLength(0);

    const play = viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FEVER).map(a => a.action as PlayHazardAction).find(p => p.optionId === 'dragon')!;
    const after = resolveChain(dispatch(state, play));
    expect(after.players[HAZARD_PLAYER].discardPile.map(c => c.definitionId)).toEqual([FEVER]);

    const smaugPlays = viableActionsForHandCard(after, PLAYER_2, 'play-hazard', HAZARD_PLAYER, SMAUG).map(a => a.action as PlayHazardAction);
    expect(smaugPlays.length).toBeGreaterThan(0);
    expect(smaugPlays[0].keyedBy?.method).toBe('keying-bypass');

    const played = reduce(after, smaugPlays[0]);
    expect(played.error).toBeUndefined();
    expect(played.state.activeConstraints.some(c => c.kind.type === 'creature-keying-bypass')).toBe(false);
  });

  test('Dragon mode: the grant is bound to the company, not to another company', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        {
          id: PLAYER_1,
          companies: [
            { site: RIVENDELL, characters: [ARAGORN], destinationSite: MORIA },
            { site: RIVENDELL, characters: [GIMLI], destinationSite: MINAS_TIRITH },
          ],
          hand: [],
          siteDeck: [],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [FEVER, SMAUG], siteDeck: [] },
      ],
    });
    const state: GameState = {
      ...base,
      phaseState: makeMHState({ hazardLimitAtReveal: 4, resolvedSitePath: [W, W, W, W], destinationSiteName: 'Moria', destinationSiteType: SiteType.ShadowHold }),
    };
    const after = resolveChain(dispatch(state, viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FEVER).map(a => a.action as PlayHazardAction).find(p => p.optionId === 'dragon')!));
    expect(viableActionsForHandCard(after, PLAYER_2, 'play-hazard', HAZARD_PLAYER, SMAUG).map(a => a.action as PlayHazardAction).length).toBeGreaterThan(0);

    const second: GameState = {
      ...after,
      phaseState: {
        ...(after.phaseState as MovementHazardPhaseState),
        activeCompanyIndex: 1,
        destinationSiteName: 'Minas Tirith',
        destinationSiteType: SiteType.FreeHold,
        hazardsPlayedThisCompany: 0,
      },
    };
    expect(viableActionsForHandCard(second, PLAYER_2, 'play-hazard', HAZARD_PLAYER, SMAUG).map(a => a.action as PlayHazardAction)).toHaveLength(0);
  });

  // ─── Leucaruth mode ──────────────────────────────────────────────────────

  test('Leucaruth mode: only Leucaruth (not another Dragon) may attack the company', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FEVER, LEUCARUTH, SMAUG], [ARAGORN], { sitePath: [W, W, W] });
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, LEUCARUTH).map(a => a.action as PlayHazardAction)).toHaveLength(0);

    const play = viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FEVER).map(a => a.action as PlayHazardAction).find(p => p.optionId === 'leucaruth')!;
    const after = resolveChain(dispatch(state, play));

    const leuPlays = viableActionsForHandCard(after, PLAYER_2, 'play-hazard', HAZARD_PLAYER, LEUCARUTH).map(a => a.action as PlayHazardAction);
    expect(leuPlays.length).toBeGreaterThan(0);
    expect(leuPlays[0].keyedBy?.method).toBe('keying-bypass');
    expect(viableActionsForHandCard(after, PLAYER_2, 'play-hazard', HAZARD_PLAYER, SMAUG).map(a => a.action as PlayHazardAction)).toHaveLength(0);

    const played = reduce(after, leuPlays[0]);
    expect(played.error).toBeUndefined();
    expect(played.state.activeConstraints.some(c => c.kind.type === 'creature-keying-bypass')).toBe(false);
  });
});
