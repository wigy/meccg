/**
 * @module td-26.test
 *
 * Card test: Frenzy of Madness (td-26)
 * Type: hazard-event (short), non-unique
 *
 * Card text:
 *   "Playable on a Shadow-hold [{S}] not in Gorgoroth, Nurn, Udûn, or Imlad
 *    Morgul. If you discard (from your hand) a hazard creature playable at
 *    the site, one Dragon hazard creature may be played this turn keyed to
 *    the site. Alternatively, Daelomin may be played at the site this turn
 *    (without discarding a creature)."
 *
 * Effects:
 * | # | Effect                                   | Notes                                                        |
 * |---|------------------------------------------|--------------------------------------------------------------|
 * | 1 | play-condition company-site              | site is a Shadow-hold, region not Gorgoroth/Nurn/Udûn/Imlad Morgul |
 * | 2 | site-creature-keying-grant `dragon`      | discard a hazard creature playable at the site → one Dragon keyed to the site this turn |
 * | 3 | site-creature-keying-grant `daelomin`    | no cost → Daelomin may be played at the site this turn        |
 *
 * The grant installs a turn-scoped `creature-keying-bypass` bound to the
 * resource player and the site definition; the first matching creature
 * played via `keying-bypass` consumes it.
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  resetMint, buildTestState, makeMHState, Phase,
  viableActionsForHandCard, findHandCardId, dispatch, resolveChain,
  buildHazardMovingState,
  PLAYER_1, PLAYER_2, HAZARD_PLAYER,
  ARAGORN, GIMLI, LEGOLAS,
  ORC_PATROL,
  MORIA, MINAS_TIRITH, RIVENDELL, LORIEN,
} from '../test-helpers.js';
import { reduce, SiteType } from '../../index.js';
import type { CardDefinitionId, GameState, MovementHazardPhaseState, PlayHazardAction } from '../../index.js';

const FRENZY = 'td-26' as CardDefinitionId;
const SMAUG = 'tw-90' as CardDefinitionId;
const DAELOMIN = 'tw-26' as CardDefinitionId;
const SHELOBS_LAIR = 'tw-424' as CardDefinitionId;

describe('Frenzy of Madness (td-26)', () => {
  beforeEach(() => resetMint());

  // ─── Playability ──────────────────────────────────────────────────────────

  test('playable on a company moving to a Shadow-hold outside the excluded regions (Moria)', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FRENZY, ORC_PATROL, SMAUG]);
    const plays = viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FRENZY).map(a => a.action as PlayHazardAction);
    // Dragon mode: one action per hazard creature in hand playable at the
    // site — Orc-patrol (keyed to Shadow-holds) qualifies, Smaug (keyed to
    // The Lonely Mountain) does not. Daelomin mode: one cost-free action.
    expect(plays.map(p => [p.optionId, p.costDiscardInstanceId ?? null])).toEqual([
      ['dragon', findHandCardId(state, HAZARD_PLAYER, ORC_PATROL)],
      ['daelomin', null],
    ]);
  });

  test('not playable on a company moving to a non-Shadow-hold (Minas Tirith)', () => {
    const state = buildHazardMovingState(MINAS_TIRITH, 'Minas Tirith', [FRENZY, ORC_PATROL]);
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FRENZY).map(a => a.action as PlayHazardAction)).toHaveLength(0);
  });

  test('not playable on a Shadow-hold in Imlad Morgul (Shelob\'s Lair)', () => {
    const state = buildHazardMovingState(SHELOBS_LAIR, 'Shelob’s Lair', [FRENZY, ORC_PATROL]);
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FRENZY).map(a => a.action as PlayHazardAction)).toHaveLength(0);
  });

  test('Dragon mode is not offered without a hazard creature playable at the site to discard', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FRENZY, SMAUG]);
    const plays = viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FRENZY).map(a => a.action as PlayHazardAction);
    expect(plays.map(p => p.optionId)).toEqual(['daelomin']);
  });

  test('reducer rejects the Dragon mode when the discarded card is not playable at the site', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FRENZY, SMAUG]);
    const result = reduce(state, {
      type: 'play-hazard',
      player: PLAYER_2,
      cardInstanceId: findHandCardId(state, HAZARD_PLAYER, FRENZY),
      targetCompanyId: state.players[0].companies[0].id,
      optionId: 'dragon',
      costDiscardInstanceId: findHandCardId(state, HAZARD_PLAYER, SMAUG),
    });
    expect(result.error).toBeDefined();
  });

  // ─── Dragon mode ──────────────────────────────────────────────────────────

  test('Dragon mode: discards the chosen creature and lets one Dragon be played keyed to the site', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FRENZY, ORC_PATROL, SMAUG]);
    // Smaug is not normally playable against a company moving to Moria.
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, SMAUG).map(a => a.action as PlayHazardAction)).toHaveLength(0);

    const frenzyPlay = viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FRENZY).map(a => a.action as PlayHazardAction).find(p => p.optionId === 'dragon')!;
    const after = resolveChain(dispatch(state, frenzyPlay));

    const discard = after.players[HAZARD_PLAYER].discardPile.map(c => c.definitionId);
    expect(discard).toContain(FRENZY);
    expect(discard).toContain(ORC_PATROL);
    expect(after.players[HAZARD_PLAYER].hand.map(c => c.definitionId)).toEqual([SMAUG]);

    const smaugPlays = viableActionsForHandCard(after, PLAYER_2, 'play-hazard', HAZARD_PLAYER, SMAUG).map(a => a.action as PlayHazardAction);
    expect(smaugPlays.length).toBeGreaterThan(0);
    expect(smaugPlays[0].keyedBy?.method).toBe('keying-bypass');

    // Playing the Dragon consumes the one-shot grant.
    const played = reduce(after, smaugPlays[0]);
    expect(played.error).toBeUndefined();
    expect(played.state.activeConstraints.some(c => c.kind.type === 'creature-keying-bypass')).toBe(false);
  });

  test('Dragon mode: grant does not enable a non-Dragon creature', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FRENZY, ORC_PATROL, ORC_PATROL]);
    const frenzyPlay = viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FRENZY).map(a => a.action as PlayHazardAction).find(p => p.optionId === 'dragon')!;
    const after = resolveChain(dispatch(state, frenzyPlay));
    const bypass = after.activeConstraints.find(c => c.kind.type === 'creature-keying-bypass');
    expect(bypass).toBeDefined();
    // The remaining Orc-patrol is played through its own keying, never the
    // Dragon-only bypass.
    const orcPlays = viableActionsForHandCard(after, PLAYER_2, 'play-hazard', HAZARD_PLAYER, ORC_PATROL).map(a => a.action as PlayHazardAction);
    expect(orcPlays.length).toBeGreaterThan(0);
    expect(orcPlays.every(p => p.keyedBy?.method !== 'keying-bypass')).toBe(true);
  });

  test('Dragon mode: the grant is bound to the site, not to other sites this turn', () => {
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
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [FRENZY, ORC_PATROL, SMAUG], siteDeck: [] },
      ],
    });
    const state: GameState = {
      ...base,
      phaseState: makeMHState({ hazardLimitAtReveal: 4, destinationSiteName: 'Moria', destinationSiteType: SiteType.ShadowHold }),
    };
    const frenzyPlay = viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FRENZY).map(a => a.action as PlayHazardAction).find(p => p.optionId === 'dragon')!;
    const after = resolveChain(dispatch(state, frenzyPlay));
    expect(viableActionsForHandCard(after, PLAYER_2, 'play-hazard', HAZARD_PLAYER, SMAUG).map(a => a.action as PlayHazardAction).length).toBeGreaterThan(0);

    // Second company's M/H phase, moving to Minas Tirith: the Moria-bound
    // grant does not apply.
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

  // ─── Daelomin mode ────────────────────────────────────────────────────────

  test('Daelomin mode: no discard, and only Daelomin (not another Dragon) may be played at the site', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [FRENZY, DAELOMIN, SMAUG]);
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, DAELOMIN).map(a => a.action as PlayHazardAction)).toHaveLength(0);

    const frenzyPlay = viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, FRENZY).map(a => a.action as PlayHazardAction).find(p => p.optionId === 'daelomin')!;
    expect(frenzyPlay.costDiscardInstanceId).toBeUndefined();
    const after = resolveChain(dispatch(state, frenzyPlay));

    // Nothing but Frenzy itself was discarded.
    expect(after.players[HAZARD_PLAYER].discardPile.map(c => c.definitionId)).toEqual([FRENZY]);

    const daelominPlays = viableActionsForHandCard(after, PLAYER_2, 'play-hazard', HAZARD_PLAYER, DAELOMIN).map(a => a.action as PlayHazardAction);
    expect(daelominPlays.length).toBeGreaterThan(0);
    expect(daelominPlays[0].keyedBy?.method).toBe('keying-bypass');
    // Smaug is a Dragon but not Daelomin.
    expect(viableActionsForHandCard(after, PLAYER_2, 'play-hazard', HAZARD_PLAYER, SMAUG).map(a => a.action as PlayHazardAction)).toHaveLength(0);

    const played = reduce(after, daelominPlays[0]);
    expect(played.error).toBeUndefined();
    expect(played.state.activeConstraints.some(c => c.kind.type === 'creature-keying-bypass')).toBe(false);
  });
});
