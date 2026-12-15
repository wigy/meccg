/**
 * @module tw-325.test
 *
 * Card test: Secret Passage (tw-325)
 * Type: hero-resource-event (short)
 * Effects: 3
 *   1. play-window: organization, step end-of-org
 *   2. play-target company
 *   3. on-event self-enters-play → add-constraint
 *      only-creatures-keyed-to-site { requiresDestinationSiteType:
 *      ruins-and-lairs }, scope:turn, target:target-company
 *
 * Text:
 *   "Playable only at the end of the organization phase. If the company that
 *    it is played on moves to a Ruins & Lairs [{R}] site, opponent may only
 *    play hazard creatures that are keyed to the company's new site."
 *
 * The restriction is gated on the destination: only a move to a Ruins & Lairs
 * makes the opponent limited to creatures keyed to that site (by site-type or
 * site-name). A move to any other site, or no move at all, leaves hazard
 * creature play untouched. This is the hero twin of Down Down to Goblin-town
 * (le-181), which uses the same gated constraint.
 *
 * Engine Support:
 * | # | Rule (card text)                                      | Status      | Mechanism                                               |
 * |---|-------------------------------------------------------|-------------|---------------------------------------------------------|
 * | 1 | Playable only at the end of the organization phase    | IMPLEMENTED | play-window phase:organization step:end-of-org          |
 * | 2 | played on a company                                   | IMPLEMENTED | play-target company                                     |
 * | 3 | If the company moves to a Ruins & Lairs: only creatures | IMPLEMENTED | only-creatures-keyed-to-site requiresDestinationSiteType |
 * |   |   keyed to the new site may be played                 |             | + isCreatureKeyedToDestinationSite allow-list            |
 * | 4 | (inert when moving to a non-R&L site or not moving)   | IMPLEMENTED | R&L gate returns the hazard plays unchanged             |
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS,
  RIVENDELL, LORIEN, MINAS_TIRITH,
  CAVE_DRAKE, HOBGOBLINS,
  makeMHState,
  viableActions, dispatch,
  companyIdAt, findHandCardId,
  RESOURCE_PLAYER, HAZARD_PLAYER,
} from '../test-helpers.js';
import { RegionType, SiteType, ETTENMOORS_HERO } from '../../index.js';
import type { CardDefinitionId, GameState, PlayHazardAction, PlayShortEventAction } from '../../index.js';

const SECRET_PASSAGE = 'tw-325' as CardDefinitionId;

describe('Secret Passage (tw-325)', () => {
  beforeEach(() => resetMint());

  test('playable during the organization phase, targeting the company', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: ETTENMOORS_HERO }], hand: [SECRET_PASSAGE], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const cardId = findHandCardId(base, RESOURCE_PLAYER, SECRET_PASSAGE);
    const plays = viableActions(base, PLAYER_1, 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction)
      .filter(a => a.cardInstanceId === cardId);
    expect(plays).toHaveLength(1);
    expect(plays[0].targetCompanyId).toBe(companyIdAt(base, RESOURCE_PLAYER));
  });

  test('not playable outside the organization phase (M/H phase)', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: ETTENMOORS_HERO }], hand: [SECRET_PASSAGE], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const cardId = findHandCardId(base, RESOURCE_PLAYER, SECRET_PASSAGE);
    const inMH: GameState = { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
    const plays = viableActions(inMH, PLAYER_1, 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction)
      .filter(a => a.cardInstanceId === cardId);
    expect(plays).toHaveLength(0);
  });

  test('playing it adds the R&L-gated only-creatures-keyed-to-site constraint (turn scope)', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: ETTENMOORS_HERO }], hand: [SECRET_PASSAGE], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [HOBGOBLINS, CAVE_DRAKE], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const next = dispatch(base, {
      type: 'play-short-event',
      player: PLAYER_1,
      cardInstanceId: findHandCardId(base, RESOURCE_PLAYER, SECRET_PASSAGE),
      targetCompanyId: companyId,
    });

    expect(next.activeConstraints).toHaveLength(1);
    const constraint = next.activeConstraints[0];
    expect(constraint.kind).toEqual({ type: 'only-creatures-keyed-to-site', requiresDestinationSiteType: SiteType.RuinsAndLairs });
    expect(constraint.scope.kind).toBe('turn');
    expect(constraint.target).toEqual({ kind: 'company', companyId });
  });

  test('moving to a Ruins & Lairs: only creatures keyed to the new site may be played', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: ETTENMOORS_HERO }], hand: [SECRET_PASSAGE], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [HOBGOBLINS, CAVE_DRAKE], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const hobId = findHandCardId(base, HAZARD_PLAYER, HOBGOBLINS);
    const drakeId = findHandCardId(base, HAZARD_PLAYER, CAVE_DRAKE);
    // Two wildernesses so Hobgoblins ({w}{w}) is keyable via terrain; Cave-drake
    // is additionally keyed to the Ruins & Lairs site type.
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness, RegionType.Wilderness],
      resolvedSitePathNames: ['Rhudaur', 'Rhudaur'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Ettenmoors',
    });

    // Baseline: both creatures are playable against the company at the R&L.
    const before = new Set(viableActions({ ...base, phaseState: mhState }, PLAYER_2, 'play-hazard')
      .map(ea => ea.action as PlayHazardAction)
      .filter(a => a.targetCompanyId === companyId)
      .map(a => a.cardInstanceId));
    expect(before.has(hobId)).toBe(true);
    expect(before.has(drakeId)).toBe(true);

    const played = dispatch(base, {
      type: 'play-short-event',
      player: PLAYER_1,
      cardInstanceId: findHandCardId(base, RESOURCE_PLAYER, SECRET_PASSAGE),
      targetCompanyId: companyId,
    });

    // With Secret Passage: the region-keyed Hobgoblins is dropped, the
    // site-keyed Cave-drake survives.
    const after = new Set(viableActions({ ...played, phaseState: mhState }, PLAYER_2, 'play-hazard')
      .map(ea => ea.action as PlayHazardAction)
      .filter(a => a.targetCompanyId === companyId)
      .map(a => a.cardInstanceId));
    expect(after.has(hobId)).toBe(false);
    expect(after.has(drakeId)).toBe(true);
  });

  test('moving to a non-Ruins & Lairs site: region-keyed creatures are still allowed', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: MINAS_TIRITH }], hand: [SECRET_PASSAGE], siteDeck: [ETTENMOORS_HERO] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [HOBGOBLINS], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const hobId = findHandCardId(base, HAZARD_PLAYER, HOBGOBLINS);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness, RegionType.Wilderness],
      resolvedSitePathNames: ['Rhudaur', 'Rhudaur'],
      destinationSiteType: SiteType.FreeHold,
      destinationSiteName: 'Minas Tirith',
    });

    const played = dispatch(base, {
      type: 'play-short-event',
      player: PLAYER_1,
      cardInstanceId: findHandCardId(base, RESOURCE_PLAYER, SECRET_PASSAGE),
      targetCompanyId: companyId,
    });
    expect(played.activeConstraints).toHaveLength(1);

    // The destination is a Free-hold, so the card imposes nothing: the
    // region-keyed Hobgoblins (not keyed to Minas Tirith) remains playable.
    const plays = viableActions({ ...played, phaseState: mhState }, PLAYER_2, 'play-hazard')
      .map(ea => ea.action as PlayHazardAction)
      .filter(a => a.targetCompanyId === companyId && a.cardInstanceId === hobId);
    expect(plays.length).toBeGreaterThan(0);
  });

  test('company does not move: hazard creature play is unchanged', () => {
    // A company staying at a Ruins & Lairs has not "moved to" it. With no site
    // path, only creatures keyed to its current site are playable anyway, and
    // Secret Passage must not change that set.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: ETTENMOORS_HERO, characters: [ARAGORN] }], hand: [SECRET_PASSAGE], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [HOBGOBLINS, CAVE_DRAKE], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const drakeId = findHandCardId(base, HAZARD_PLAYER, CAVE_DRAKE);
    // Non-moving company: empty site path, "destination" is its current site
    // (as mh-steps sets it for a company that does not move).
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Ettenmoors',
    });

    const before = viableActions({ ...base, phaseState: mhState }, PLAYER_2, 'play-hazard')
      .map(ea => ea.action as PlayHazardAction)
      .filter(a => a.targetCompanyId === companyId)
      .map(a => a.cardInstanceId);
    expect(before).toContain(drakeId);

    const played = dispatch(base, {
      type: 'play-short-event',
      player: PLAYER_1,
      cardInstanceId: findHandCardId(base, RESOURCE_PLAYER, SECRET_PASSAGE),
      targetCompanyId: companyId,
    });
    expect(played.activeConstraints).toHaveLength(1);

    const after = viableActions({ ...played, phaseState: mhState }, PLAYER_2, 'play-hazard')
      .map(ea => ea.action as PlayHazardAction)
      .filter(a => a.targetCompanyId === companyId)
      .map(a => a.cardInstanceId);
    expect(after).toEqual(before);
  });
});
