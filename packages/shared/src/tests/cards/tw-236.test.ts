/**
 * @module tw-236.test
 *
 * Card test: Fair Travels in Shadow-lands (tw-236)
 * Type: hero-resource-event (short)
 * Effects: 5
 *   1. play-window: organization, step end-of-org
 *   2. play-target company, DSL filter { company.moving: true }
 *   3. on-event self-enters-play, when { $not: { inPlay: Gates of Morning } }
 *      → add-constraint `hazard-limit-modifier`, scope:turn,
 *        ifPathHasRegionType:shadow, value:-1, floor:2
 *   4. on-event self-enters-play, when { inPlay: Gates of Morning }
 *      → same, value:-2
 *   5. duplication-limit scope:company, max:1
 *
 * Text:
 *   "Playable at the end of the organization phase if target company plays a
 *    new site card. If the site path has at least one Shadow-land [{s}], the
 *    hazard limit for the target company decreases by one (or by two if Gates
 *    of Morning is in play) to a minimum of two. Cannot be duplicated on the
 *    same company."
 *
 * Unlike Fair Travels in Wilderness (tw-237, "for every Wilderness"), the
 * reduction applies once if the path has at least one Shadow-land, however
 * many there are (`whenPathHasRegionType`, evaluated by
 * `hazardLimitModifierDelta`). Gates of Morning is checked when the card
 * resolves (end of organization phase) via the on-event `when` gate.
 *
 * Engine Support:
 * | # | Rule (card text)                                   | Status      | Mechanism                                            |
 * |---|----------------------------------------------------|-------------|------------------------------------------------------|
 * | 1 | Playable at the end of the organization phase       | IMPLEMENTED | play-window phase:organization step:end-of-org       |
 * | 2 | if target company plays a new site card             | IMPLEMENTED | play-target company filter { company.moving: true }  |
 * | 3 | at least one Shadow-land → hazard limit -1          | IMPLEMENTED | hazard-limit-modifier whenPathHasRegionType          |
 * | 4 | -2 instead if Gates of Morning is in play           | IMPLEMENTED | on-event `when` inPlay gate at play time             |
 * | 5 | to a minimum of two                                 | IMPLEMENTED | floor:2 via applyFlooredHazardLimitDelta             |
 * | 6 | Cannot be duplicated on the same company            | IMPLEMENTED | duplication-limit scope:company                      |
 *
 * Playable: YES
 * Certified: 2026-12-16
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, mint, Phase,
  makeMHState, viableActions, addCardInPlay,
  companyIdAt, findHandCardId, RESOURCE_PLAYER,
  PLAYER_1, PLAYER_2,
  endOfOrgCompanyEventState, playShortEventOnCompany, snapshotHazardLimitWithPath,
} from '../test-helpers.js';
import {
  Alignment, RegionType, ARAGORN, LEGOLAS, GIMLI, FRODO, LORIEN, RIVENDELL, MORIA,
  GATES_OF_MORNING,
} from '../../index.js';
import type {
  CardDefinitionId, GameState, PlayShortEventAction,
} from '../../index.js';
import { addConstraint, sweepExpired } from '../../engine/pending.js';

const FAIR_TRAVELS_IN_SHADOW_LANDS = 'tw-236' as CardDefinitionId;

describe('Fair Travels in Shadow-lands (tw-236)', () => {
  beforeEach(() => resetMint());

  test('playable at the end of the organization phase on a moving company', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN], MORIA);
    const cardId = findHandCardId(base, RESOURCE_PLAYER, FAIR_TRAVELS_IN_SHADOW_LANDS);
    const plays = viableActions(base, PLAYER_1, 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction)
      .filter(a => a.cardInstanceId === cardId);
    expect(plays).toHaveLength(1);
    expect(plays[0].targetCompanyId).toBe(companyIdAt(base, RESOURCE_PLAYER));
  });

  test('not playable on a company that is not moving', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN]);
    const cardId = findHandCardId(base, RESOURCE_PLAYER, FAIR_TRAVELS_IN_SHADOW_LANDS);
    const plays = viableActions(base, PLAYER_1, 'play-short-event')
      .filter(ea => (ea.action as PlayShortEventAction).cardInstanceId === cardId);
    expect(plays).toHaveLength(0);
  });

  test('not playable outside the organization phase', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN], MORIA);
    const cardId = findHandCardId(base, RESOURCE_PLAYER, FAIR_TRAVELS_IN_SHADOW_LANDS);
    const inMH: GameState = { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
    const plays = viableActions(inMH, PLAYER_1, 'play-short-event')
      .filter(ea => (ea.action as PlayShortEventAction).cardInstanceId === cardId);
    expect(plays).toHaveLength(0);
  });

  test('without Gates of Morning it installs a single -1 "at least one Shadow-land" modifier', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN], MORIA);
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const cardId = findHandCardId(base, RESOURCE_PLAYER, FAIR_TRAVELS_IN_SHADOW_LANDS);
    const next = playShortEventOnCompany(base, FAIR_TRAVELS_IN_SHADOW_LANDS, companyId);

    expect(next.activeConstraints).toHaveLength(1);
    const c = next.activeConstraints[0];
    expect(c.kind).toEqual({
      type: 'hazard-limit-modifier',
      whenPathHasRegionType: RegionType.Shadow,
      value: -1,
      floor: 2,
    });
    expect(c.scope.kind).toBe('turn');
    expect(c.target).toEqual({ kind: 'company', companyId });
    expect(next.players[0].discardPile.some(x => x.instanceId === cardId)).toBe(true);
  });

  test('with Gates of Morning in play it installs a single -2 modifier instead', () => {
    const base = addCardInPlay(endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN], MORIA), RESOURCE_PLAYER, GATES_OF_MORNING);
    const next = playShortEventOnCompany(base, FAIR_TRAVELS_IN_SHADOW_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(next.activeConstraints).toHaveLength(1);
    expect(next.activeConstraints[0].kind).toEqual({
      type: 'hazard-limit-modifier',
      whenPathHasRegionType: RegionType.Shadow,
      value: -2,
      floor: 2,
    });
  });

  test('one Shadow-land in the path reduces the hazard limit by one', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN, GIMLI, FRODO, LEGOLAS], MORIA);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_SHADOW_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(snapshotHazardLimitWithPath(played, [RegionType.Wilderness, RegionType.Shadow])).toBe(3);
  });

  test('several Shadow-lands still reduce it by only one (not per region)', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN, GIMLI, FRODO, LEGOLAS], MORIA);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_SHADOW_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(snapshotHazardLimitWithPath(played, [RegionType.Shadow, RegionType.Shadow, RegionType.Shadow])).toBe(3);
  });

  test('no Shadow-land in the path → no reduction', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN, GIMLI, FRODO, LEGOLAS], MORIA);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_SHADOW_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(snapshotHazardLimitWithPath(played, [RegionType.Wilderness, RegionType.Border, RegionType.Dark])).toBe(4);
  });

  test('with Gates of Morning in play the reduction is two', () => {
    const base = addCardInPlay(endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN, GIMLI, FRODO, LEGOLAS], MORIA), RESOURCE_PLAYER, GATES_OF_MORNING);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_SHADOW_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(snapshotHazardLimitWithPath(played, [RegionType.Shadow, RegionType.Shadow])).toBe(2);
  });

  test('to a minimum of two — Gates of Morning reduction on a limit of 3 stops at 2', () => {
    const base = addCardInPlay(endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN, GIMLI, FRODO], MORIA), RESOURCE_PLAYER, GATES_OF_MORNING);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_SHADOW_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(snapshotHazardLimitWithPath(played, [RegionType.Shadow])).toBe(2);
  });

  test('a limit already at the minimum is left unchanged', () => {
    // Company of 1 → base limit max(1, 2) = 2.
    const base = addCardInPlay(endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN], MORIA), RESOURCE_PLAYER, GATES_OF_MORNING);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_SHADOW_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(snapshotHazardLimitWithPath(played, [RegionType.Shadow])).toBe(2);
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
          hand: [FAIR_TRAVELS_IN_SHADOW_LANDS],
          siteDeck: [MORIA],
          playDeck: [],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [],
          playDeck: [],
        },
      ],
    });
    const [companyA, companyB] = state.players[0].companies;
    const cardId = findHandCardId(state, RESOURCE_PLAYER, FAIR_TRAVELS_IN_SHADOW_LANDS);
    const constrained = addConstraint(state, {
      source: mint(),
      sourceDefinitionId: FAIR_TRAVELS_IN_SHADOW_LANDS,
      scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyA.id },
      kind: { type: 'hazard-limit-modifier', whenPathHasRegionType: RegionType.Shadow, value: -1, floor: 2 },
    });
    const plays = viableActions(constrained, PLAYER_1, 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction)
      .filter(a => a.cardInstanceId === cardId);
    expect(plays).toHaveLength(1);
    expect(plays[0].targetCompanyId).toBe(companyB.id);
  });

  test('the constraint clears at turn-end (scope: turn)', () => {
    const base = endOfOrgCompanyEventState(FAIR_TRAVELS_IN_SHADOW_LANDS, [ARAGORN], MORIA);
    const played = playShortEventOnCompany(base, FAIR_TRAVELS_IN_SHADOW_LANDS, companyIdAt(base, RESOURCE_PLAYER));
    expect(played.activeConstraints).toHaveLength(1);
    expect(sweepExpired(played, { kind: 'turn-end' }).activeConstraints).toHaveLength(0);
  });
});
