/**
 * @module tw-233.test
 *
 * Card test: Fair Travels in Border-lands (tw-233)
 * Type: hero-resource-event (short)
 * Effects: 4
 *   1. play-window: organization, step end-of-org
 *   2. play-target company, DSL filter { company.moving: true }
 *   3. on-event self-enters-play → add-constraint `hazard-limit-modifier` (`regionType`),
 *      scope:turn, target:target-company, regionType:border, value:-1, floor:2
 *   4. duplication-limit scope:company, max:1
 *
 * Text:
 *   "Playable at the end of the organization phase if target company plays a
 *    new site card. The hazard limit for the target company decreases by one
 *    for every Border-land [{b}] in its site path (to a minimum of two).
 *    Cannot be duplicated on the same company."
 *
 * Same mechanism as Fair Sailing (tw-232) and Fair Travels in Wilderness
 * (tw-237), with `regionType` switched to Border-land.
 *
 * Engine Support:
 * | # | Rule (card text)                                          | Status      | Mechanism                                                  |
 * |---|------------------------------------------------------------|-------------|--------------------------------------------------------------|
 * | 1 | Playable at the end of the organization phase               | IMPLEMENTED | play-window phase:organization step:end-of-org               |
 * | 2 | if target company plays a new site card                     | IMPLEMENTED | play-target company filter { company.moving: true }          |
 * | 3 | hazard limit decreases by one per Border-land in site path   | IMPLEMENTED | hazard-limit-modifier (perRegionType) constraint, read in snapshotHazardLimit |
 * | 4 | to a minimum of two                                          | IMPLEMENTED | floor:2                                                       |
 * | 5 | Cannot be duplicated on the same company                     | IMPLEMENTED | duplication-limit scope:company                               |
 *
 * Playable: YES
 * Certified: 2026-12-17
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, mint, Phase,
  makeMHState, viableActions,
  companyIdAt, findHandCardId, RESOURCE_PLAYER,
  PLAYER_1, PLAYER_2,
  endOfOrgCompanyEventState, playShortEventOnCompany, snapshotHazardLimitWithPath,
} from '../test-helpers.js';
import {
  Alignment, RegionType, ARAGORN, LEGOLAS, GIMLI, FRODO, LORIEN, RIVENDELL, MORIA,
} from '../../index.js';
import type {
  CardDefinitionId, GameState, PlayShortEventAction,
} from '../../index.js';
import { sweepExpired, addConstraint } from '../../engine/pending.js';

const FAIR_TRAVELS_IN_BORDER_LANDS = 'tw-233' as CardDefinitionId;

describe('Fair Travels in Border-lands (tw-233)', () => {
  beforeEach(() => resetMint());

  test('playable at the end of the organization phase on a moving company', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_BORDER_LANDS, [ARAGORN], MORIA);
    const plays = viableActions(base, PLAYER_1, 'play-short-event');
    expect(plays).toHaveLength(1);
    expect((plays[0].action as PlayShortEventAction).targetCompanyId).toBe(companyIdAt(base, RESOURCE_PLAYER));
  });

  test('not playable on a company that is not moving', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_BORDER_LANDS, [ARAGORN]);
    expect(viableActions(base, PLAYER_1, 'play-short-event')).toHaveLength(0);
  });

  test('not playable outside the organization phase (M/H phase)', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_BORDER_LANDS, [ARAGORN], MORIA);
    const inMH: GameState = { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
    expect(viableActions(inMH, PLAYER_1, 'play-short-event')).toHaveLength(0);
  });

  test('playing it installs a per-Border-land hazard-limit constraint on the company and discards the card', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_BORDER_LANDS, [ARAGORN], MORIA);
    const cardId = findHandCardId(base, RESOURCE_PLAYER, FAIR_TRAVELS_IN_BORDER_LANDS);
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const next = playShortEventOnCompany(base, FAIR_TRAVELS_IN_BORDER_LANDS, companyId);

    expect(next.activeConstraints).toHaveLength(1);
    const constraint = next.activeConstraints[0];
    expect(constraint.kind).toEqual({
      type: 'hazard-limit-modifier',
      perRegionType: RegionType.Border,
      value: -1,
      floor: 2,
    });
    expect(constraint.scope.kind).toBe('turn');
    expect(constraint.target).toEqual({ kind: 'company', companyId });
    expect(next.players[0].hand.some(c => c.instanceId === cardId)).toBe(false);
    expect(next.players[0].discardPile.some(c => c.instanceId === cardId)).toBe(true);
  });

  test('hazard limit decreases by one for a single Border-land in the site path', () => {
    // 4 characters → base limit 4; one Border-land → 3.
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_BORDER_LANDS, [ARAGORN, LEGOLAS, GIMLI, FRODO], MORIA);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_BORDER_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(snapshotHazardLimitWithPath(played, [RegionType.Wilderness, RegionType.Border])).toBe(3);
  });

  test('hazard limit decreases by one for every Border-land', () => {
    // 4 characters → base limit 4; two Border-lands → 2.
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_BORDER_LANDS, [ARAGORN, LEGOLAS, GIMLI, FRODO], MORIA);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_BORDER_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(snapshotHazardLimitWithPath(played, [RegionType.Border, RegionType.Free, RegionType.Border])).toBe(2);
  });

  test('hazard limit is floored at a minimum of two', () => {
    // 3 characters → base limit 3; three Border-lands would be 0, floored to 2.
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_BORDER_LANDS, [ARAGORN, LEGOLAS, GIMLI], MORIA);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_BORDER_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(snapshotHazardLimitWithPath(played, [RegionType.Border, RegionType.Border, RegionType.Border])).toBe(2);
  });

  test('no reduction when the site path has no Border-land', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_BORDER_LANDS, [ARAGORN, LEGOLAS, GIMLI, FRODO], MORIA);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_BORDER_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(snapshotHazardLimitWithPath(played, [RegionType.Wilderness, RegionType.Shadow])).toBe(4);
  });

  test('cannot be duplicated on the same company', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Wizard,
          companies: [
            { site: RIVENDELL, characters: [ARAGORN], destinationSite: MORIA },
            { site: LORIEN, characters: [GIMLI], destinationSite: MORIA },
          ],
          hand: [FAIR_TRAVELS_IN_BORDER_LANDS],
          siteDeck: [MORIA],
          playDeck: [],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [], playDeck: [] },
      ],
    });
    const [companyA, companyB] = state.players[0].companies;
    const constrained = addConstraint(state, {
      source: mint(),
      sourceDefinitionId: FAIR_TRAVELS_IN_BORDER_LANDS,
      scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyA.id },
      kind: { type: 'hazard-limit-modifier', perRegionType: RegionType.Border, value: -1, floor: 2 },
    });

    const plays = viableActions(constrained, PLAYER_1, 'play-short-event');
    expect(plays).toHaveLength(1);
    expect((plays[0].action as PlayShortEventAction).targetCompanyId).toBe(companyB.id);
  });

  test('the constraint clears at turn-end', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_BORDER_LANDS, [ARAGORN], MORIA);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_BORDER_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(played.activeConstraints).toHaveLength(1);
    expect(sweepExpired(played, { kind: 'turn-end' }).activeConstraints).toHaveLength(0);
  });
});
