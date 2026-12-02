/**
 * @module tw-82.test
 *
 * Card test: Pûkel-men (tw-82)
 * Type: hazard-creature
 * Effects: 0 (no special effects)
 *
 * "Pûkel-creature. Two strikes. May also be played at Ruins & Lairs [{R}]
 *  sites in the following regions: Andrast, Anfalas, Anórien, Dunland,
 *  Enedhwaith, Gap of Isen, Lamedon, Old Pûkel Gap, Old Pûkel-land, and Rohan."
 *
 * Stats: prowess 11, strikes 2, kill-marshalling-points 1
 * Race: pûkel-creature
 *
 * Keying:
 *   - Base {S}{D}: shadow-hold or dark-hold destination site
 *   - Alt: Ruins & Lairs destination site located in one of the 10 named
 *     Pûkel regions (the card does NOT allow keying to the regions
 *     themselves — a company merely moving through e.g. Enedhwaith to a
 *     non-R&L site cannot be attacked by it)
 *
 * Engine support:
 * | # | Feature                            | Status      | Notes                             |
 * |---|-------------------------------------|-------------|-----------------------------------|
 * | 1 | Two strikes, prowess 11             | IMPLEMENTED | structural data                   |
 * | 2 | Base keying {S}{D}: shadow/dark-hold| IMPLEMENTED | siteTypes in keyedTo              |
 * | 3 | Alt keying: R&L in Pûkel regions    | IMPLEMENTED | siteTypes + destinationSite.region|
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
  buildTestState, resetMint,
  makeMHState, makeShadowMHState,
  playCreatureHazardAndResolve,
  handCardId, companyIdAt,
  viableActions,
  RESOURCE_PLAYER, HAZARD_PLAYER,
} from '../test-helpers.js';
import { Phase, RegionType, SiteType } from '../../index.js';
import type { CardDefinitionId, GameState } from '../../index.js';

const PUKEL_MEN = 'tw-82' as CardDefinitionId;
const SHADOW_HOLD_KEYING = { method: 'site-type' as const, value: 'shadow-hold' };
const DARK_HOLD_KEYING = { method: 'site-type' as const, value: 'dark-hold' };
const RL_KEYING = { method: 'site-type' as const, value: 'ruins-and-lairs' };

/** Ruins & Lairs in Enedhwaith — inside the Pûkel regions. */
const RUINED_SIGNAL_TOWER = 'tw-422' as CardDefinitionId;
/** Border-hold in Rohan — inside the Pûkel regions, but not a R&L. */
const DUNHARROW = 'tw-389' as CardDefinitionId;
/** Border-hold in Cardolan — outside the Pûkel regions. */
const OLD_FOREST = 'tw-417' as CardDefinitionId;

describe('Pûkel-men (tw-82)', () => {
  beforeEach(() => resetMint());

  function baseState(hand: CardDefinitionId[]) {
    return buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand, siteDeck: [RIVENDELL] },
      ],
    });
  }

  // ─── Base keying: shadow-hold ─────────────────────────────────────────────

  test('playable keyed to shadow-hold destination (base keying {S})', () => {
    const state = baseState([PUKEL_MEN]);
    const ready = { ...state, phaseState: makeShadowMHState() };
    const pukelId = handCardId(ready, HAZARD_PLAYER);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);

    const afterChain = playCreatureHazardAndResolve(ready, PLAYER_2, pukelId, companyId, SHADOW_HOLD_KEYING);
    expect(afterChain.combat).not.toBeNull();
    expect(afterChain.combat!.strikesTotal).toBe(2);
    expect(afterChain.combat!.strikeProwess).toBe(11);
  });

  // ─── Base keying: dark-hold ───────────────────────────────────────────────

  test('playable keyed to dark-hold destination (base keying {D})', () => {
    const state = baseState([PUKEL_MEN]);
    const mhState = makeMHState({
      resolvedSitePath: [RegionType.Dark],
      resolvedSitePathNames: ['Mordor'],
      destinationSiteType: SiteType.DarkHold,
      destinationSiteName: 'Barad-dûr',
    });
    const ready = { ...state, phaseState: mhState };
    const pukelId = handCardId(ready, HAZARD_PLAYER);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);

    const afterChain = playCreatureHazardAndResolve(ready, PLAYER_2, pukelId, companyId, DARK_HOLD_KEYING);
    expect(afterChain.combat).not.toBeNull();
    expect(afterChain.combat!.strikesTotal).toBe(2);
    expect(afterChain.combat!.strikeProwess).toBe(11);
  });

  // ─── Alt keying: R&L sites in the named Pûkel regions ─────────────────────

  /** State where PLAYER_1's company is moving to `dest` and PLAYER_2 holds Pûkel-men. */
  function movingTo(dest: CardDefinitionId): GameState {
    return buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: dest }], hand: [], siteDeck: [dest] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [PUKEL_MEN], siteDeck: [MINAS_TIRITH] },
      ],
    });
  }

  function pukelPlays(ready: GameState) {
    const pukelId = handCardId(ready, HAZARD_PLAYER);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);
    return viableActions(ready, PLAYER_2, 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && (a.action).cardInstanceId === pukelId
        && (a.action).targetCompanyId === companyId);
  }

  test('playable at Ruined Signal Tower (R&L in Enedhwaith) via site-type keying', () => {
    const state = movingTo(RUINED_SIGNAL_TOWER);
    const ready: GameState = {
      ...state,
      phaseState: makeMHState({
        resolvedSitePath: [RegionType.Wilderness],
        resolvedSitePathNames: ['Enedhwaith'],
        destinationSiteType: SiteType.RuinsAndLairs,
        destinationSiteName: 'Ruined Signal Tower',
      }),
    };
    const pukelId = handCardId(ready, HAZARD_PLAYER);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);

    const afterChain = playCreatureHazardAndResolve(ready, PLAYER_2, pukelId, companyId, RL_KEYING);
    expect(afterChain.combat).not.toBeNull();
    expect(afterChain.combat!.strikesTotal).toBe(2);
    expect(afterChain.combat!.strikeProwess).toBe(11);
  });

  test('NOT playable at Dunharrow (Border-hold in Rohan) — wrong site type', () => {
    const state = movingTo(DUNHARROW);
    const ready: GameState = {
      ...state,
      phaseState: makeMHState({
        resolvedSitePath: [RegionType.Border],
        resolvedSitePathNames: ['Rohan'],
        destinationSiteType: SiteType.BorderHold,
        destinationSiteName: 'Dunharrow',
      }),
    };
    expect(pukelPlays(ready)).toHaveLength(0);
  });

  test('NOT keyable to a Pûkel region on the path (Enedhwaith → Old Forest)', () => {
    // Regression (game mx3azlk4-nwjkvo): Pûkel-men was offered keyed to the
    // region Enedhwaith for a company moving through it to Old Forest, a
    // Border-hold in Cardolan. The card only allows R&L sites in the regions.
    const state = movingTo(OLD_FOREST);
    const ready: GameState = {
      ...state,
      phaseState: makeMHState({
        resolvedSitePath: [RegionType.Wilderness, RegionType.Wilderness],
        resolvedSitePathNames: ['Enedhwaith', 'Cardolan'],
        destinationSiteType: SiteType.BorderHold,
        destinationSiteName: 'Old Forest',
      }),
    };
    expect(pukelPlays(ready)).toHaveLength(0);
  });

  // ─── Not playable: unrelated path ────────────────────────────────────────

  test('NOT playable on wilderness path to non-Pûkel R&L site', () => {
    const state = baseState([PUKEL_MEN]);
    const mhState = makeMHState({
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Rhudaur'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Weathertop',
    });
    const ready = { ...state, phaseState: mhState };
    const pukelId = handCardId(ready, HAZARD_PLAYER);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);

    const viable = viableActions(ready, PLAYER_2, 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && (a.action).cardInstanceId === pukelId
        && (a.action).targetCompanyId === companyId)
      .filter(a => a.viable);
    expect(viable).toHaveLength(0);
  });

  test('NOT playable on free-domain path to free-hold', () => {
    const state = baseState([PUKEL_MEN]);
    const mhState = makeMHState({
      resolvedSitePath: [RegionType.Free],
      resolvedSitePathNames: ['Shire'],
      destinationSiteType: SiteType.FreeHold,
      destinationSiteName: 'Rivendell',
    });
    const ready = { ...state, phaseState: mhState };
    const pukelId = handCardId(ready, HAZARD_PLAYER);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);

    const viable = viableActions(ready, PLAYER_2, 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && (a.action).cardInstanceId === pukelId
        && (a.action).targetCompanyId === companyId)
      .filter(a => a.viable);
    expect(viable).toHaveLength(0);
  });
});
