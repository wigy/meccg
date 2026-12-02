/**
 * @module movement-preview.test
 *
 * The informational movement preview (`computeMovementPreview`) shown on the
 * client map in every phase — e.g. while choosing what to discard at the end
 * of the turn — must list exactly the destinations the next Organization
 * phase would offer as `plan-movement` actions when nothing changes in
 * between. Both are driven by the same engine helper
 * (`computeCompanyMovementPreview`), so the preview can never promise a move
 * the engine would refuse, or hide one it would allow.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, viableFor, Phase,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS,
  RIVENDELL, BREE, MORIA, MINAS_TIRITH, LORIEN,
} from '../../test-helpers.js';
import { computeMovementPreview, BARROW_DOWNS } from '../../../index.js';
import type { CardDefinitionId } from '../../../index.js';
import type { PlanMovementAction } from '../../../types/actions-organization.js';

const SITE_DECK: CardDefinitionId[] = [BREE, MORIA, MINAS_TIRITH, LORIEN, BARROW_DOWNS];

describe('Movement preview', () => {
  beforeEach(() => resetMint());

  test('in Organization, the preview lists exactly the plan-movement destinations', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: SITE_DECK },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const companyId = state.players[0].companies[0].id as string;

    const planned = viableFor(state, PLAYER_1)
      .filter(a => a.action.type === 'plan-movement')
      .map(a => (a.action as PlanMovementAction).destinationSite as string);
    const preview = computeMovementPreview(state, PLAYER_1)[companyId];

    expect(planned.length).toBeGreaterThan(0);
    expect(preview.destinations.map(d => d.instanceId as string)).toEqual(planned);
    expect(preview.note).toBeUndefined();
    expect(preview.destinations.every(d => d.source === 'site-deck')).toBe(true);
  });

  test('at end of turn, the preview matches what the next Organization phase would offer', () => {
    const players: Parameters<typeof buildTestState>[0]['players'] = [
      { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: SITE_DECK },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
    ];
    const endOfTurn = buildTestState({ activePlayer: PLAYER_1, phase: Phase.EndOfTurn, players });
    const organization = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, players });
    const companyId = endOfTurn.players[0].companies[0].id as string;

    // No plan-movement is legal at end of turn, yet the preview is available.
    expect(viableFor(endOfTurn, PLAYER_1).some(a => a.action.type === 'plan-movement')).toBe(false);
    const eotPreview = computeMovementPreview(endOfTurn, PLAYER_1)[companyId];
    const orgPlanned = viableFor(organization, PLAYER_1)
      .filter(a => a.action.type === 'plan-movement')
      .map(a => (a.action as PlanMovementAction).destinationSite as string);
    expect(eotPreview.destinations.map(d => d.instanceId as string)).toEqual(orgPlanned);
  });

  test('a site card no longer in the site deck is not previewed', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.EndOfTurn,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: SITE_DECK },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const companyId = state.players[0].companies[0].id as string;
    const before = computeMovementPreview(state, PLAYER_1)[companyId].destinations;
    const bree = state.players[0].siteDeck.find(c => c.definitionId === BREE)!;
    expect(before.some(d => d.instanceId === bree.instanceId)).toBe(true);

    const without = {
      ...state,
      players: [
        { ...state.players[0], siteDeck: state.players[0].siteDeck.filter(c => c.instanceId !== bree.instanceId) },
        state.players[1],
      ] as typeof state.players,
    };
    const after = computeMovementPreview(without, PLAYER_1)[companyId].destinations;
    expect(after.some(d => d.siteDefinitionId === BREE)).toBe(false);
    expect(after.length).toBe(before.length - 1);
  });

  test('only the requesting player\'s companies are previewed', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.EndOfTurn,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: SITE_DECK },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const preview = computeMovementPreview(state, PLAYER_1);
    expect(Object.keys(preview)).toEqual([state.players[0].companies[0].id as string]);
  });
});
