/**
 * @module le-85.test
 *
 * Card test: Orc-raiders (le-85)
 * Type: hazard-creature (Orc)
 *
 * Text:
 *   "Orcs. Four strikes."
 *
 * Base stats: strikes 4, prowess 6, body —, kill MP 1, race orc.
 *
 * Canonical cost (`attributes.playable`): {b}{w}{R} — a Border-land or a
 * Wilderness region in the site path, or arriving at a Ruins-and-Lairs site.
 * Encoded as a single `keyedTo` entry whose fields are alternatives (OR'd):
 * `regionTypes: [wilderness, border]` OR `siteTypes: [ruins-and-lairs]`.
 *
 * Effects: none — the card is a plain creature whose stats and keying are
 * handled structurally by the engine.
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS, GIMLI,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
  buildTestState, resetMint,
  makeMHState, makeWildernessMHState,
  playCreatureHazardAndResolve,
  handCardId, companyIdAt,
  viableActions,
  RESOURCE_PLAYER, HAZARD_PLAYER,
  type BuildTestStateOpts,
} from '../test-helpers.js';
import { Phase, RegionType, SiteType } from '../../index.js';
import type { CardDefinitionId, GameState } from '../../index.js';

const ORC_RAIDERS = 'le-85' as CardDefinitionId;

const WILDERNESS_KEYING = { method: 'region-type' as const, value: RegionType.Wilderness };
const BORDER_KEYING = { method: 'region-type' as const, value: RegionType.Border };
const RUINS_KEYING = { method: 'site-type' as const, value: SiteType.RuinsAndLairs };

const STATE_OPTS: BuildTestStateOpts = {
  activePlayer: PLAYER_1,
  phase: Phase.MovementHazard,
  recompute: true,
  players: [
    { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN, LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
    { id: PLAYER_2, companies: [{ site: LORIEN, characters: [GIMLI] }], hand: [ORC_RAIDERS], siteDeck: [RIVENDELL] },
  ],
};

type KeyedBy = { method: string; value: string };

describe('Orc-raiders (le-85)', () => {
  beforeEach(() => resetMint());

  test('attack is 4 strikes at prowess 6, race orc, no body', () => {
    const state = buildTestState(STATE_OPTS);
    const ready: GameState = { ...state, phaseState: makeWildernessMHState() };
    const raidersId = handCardId(ready, HAZARD_PLAYER);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);

    const after = playCreatureHazardAndResolve(ready, PLAYER_2, raidersId, companyId, WILDERNESS_KEYING);

    expect(after.combat).not.toBeNull();
    expect(after.combat!.strikesTotal).toBe(4);
    expect(after.combat!.strikeProwess).toBe(6);
    expect(after.combat!.creatureRace).toBe('orc');
    expect(after.combat!.creatureBody).toBeNull();
  });

  test('keyable by a Wilderness region in the site path', () => {
    const state = buildTestState(STATE_OPTS);
    const ready: GameState = {
      ...state,
      phaseState: makeMHState({
        resolvedSitePath: [RegionType.Wilderness],
        resolvedSitePathNames: ['Rhudaur'],
        destinationSiteType: SiteType.BorderHold,
        destinationSiteName: 'Bree',
      }),
    };

    const ks = viableActions(ready, PLAYER_2, 'play-hazard')
      .map(p => (p.action as { keyedBy?: KeyedBy }).keyedBy);
    expect(ks).toContainEqual(WILDERNESS_KEYING);
  });

  test('keyable by a Border-land region in the site path', () => {
    const state = buildTestState(STATE_OPTS);
    const ready: GameState = {
      ...state,
      phaseState: makeMHState({
        resolvedSitePath: [RegionType.Border],
        resolvedSitePathNames: ['Andrast'],
        destinationSiteType: SiteType.BorderHold,
        destinationSiteName: 'Bree',
      }),
    };

    const ks = viableActions(ready, PLAYER_2, 'play-hazard')
      .map(p => (p.action as { keyedBy?: KeyedBy }).keyedBy);
    expect(ks).toContainEqual(BORDER_KEYING);
  });

  test('keyable by a Ruins-and-Lairs destination without wilderness or border in path', () => {
    const state = buildTestState(STATE_OPTS);
    const ready: GameState = {
      ...state,
      phaseState: makeMHState({
        resolvedSitePath: [RegionType.Free],
        resolvedSitePathNames: ['Cardolan'],
        destinationSiteType: SiteType.RuinsAndLairs,
        destinationSiteName: 'Moria',
      }),
    };

    const ks = viableActions(ready, PLAYER_2, 'play-hazard')
      .map(p => (p.action as { keyedBy?: KeyedBy }).keyedBy);
    expect(ks).toContainEqual(RUINS_KEYING);
    expect(ks.some(k => k?.method === 'region-type')).toBe(false);
  });

  test('NOT keyable on a pure-shadow path arriving at a Shadow-hold', () => {
    const state = buildTestState(STATE_OPTS);
    const ready: GameState = {
      ...state,
      phaseState: makeMHState({
        resolvedSitePath: [RegionType.Shadow],
        resolvedSitePathNames: ['Imlad Morgul'],
        destinationSiteType: SiteType.ShadowHold,
        destinationSiteName: 'Minas Morgul',
      }),
    };

    expect(viableActions(ready, PLAYER_2, 'play-hazard')).toHaveLength(0);
  });
});
