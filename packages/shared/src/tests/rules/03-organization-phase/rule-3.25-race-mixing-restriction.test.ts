/**
 * @module rule-3.25-race-mixing-restriction
 *
 * CoE Rules — Section 3: Organization Phase
 * Rule 3.25: Race Mixing Restriction
 *
 * Source: docs/coe-rules.txt
 */

/*
 * RULING:
 *
 * Dúnedain, Dwarves, Elves, and/or Hobbits cannot be in a company with Orcs and/or Trolls, unless at a haven.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import { Phase } from '../../../index.js';
import type { CardDefinitionId, GameState } from '../../../index.js';
import {
  buildTwoCompaniesAt, buildTestState, shareSiteInstances, resetMint,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER,
  ARAGORN, LEGOLAS, GIMLI, FRODO, BILBO,
  MORIA, LORIEN, RIVENDELL,
  Alignment,
  viableActions, runActions,
} from '../../test-helpers.js';
import type { MergeCompaniesAction, MoveToCompanyAction, PlanMovementAction, PlayCharacterAction } from '../../../types/actions-organization.js';

// Minion Orc character (for race mixing tests)
const ORC_CAPTAIN = 'le-31' as CardDefinitionId;   // Orc
const GRISHNAKH = 'le-12' as CardDefinitionId;       // Orc, mind 4

// Minion Dúnadan and Man characters
const BELEGORN = 'le-2' as CardDefinitionId;         // Dúnadan
const DORELAS = 'le-8' as CardDefinitionId;          // Man

// Minion sites
const CARN_DUM = 'le-359' as CardDefinitionId;       // haven (Darkhaven)
const MINAS_MORGUL = 'le-390' as CardDefinitionId;   // haven (Darkhaven)
const BARAD_DUR = 'le-352' as CardDefinitionId;      // dark-hold (not a haven)

describe('Rule 3.25 — Race Mixing Restriction', () => {
  beforeEach(() => resetMint());

  test('Dúnedain/Dwarves/Elves/Hobbits cannot be with Orcs/Trolls unless at haven', () => {
    // At a non-haven: Dúnedain (Aragorn) + Orc (Grishnákh) cannot be in same company.
    const stateNonHaven = buildTwoCompaniesAt(MORIA, [ARAGORN], [GRISHNAKH]);
    const mergesNonHaven = viableActions(stateNonHaven, PLAYER_1, 'merge-companies');
    expect(mergesNonHaven).toHaveLength(0);

    // At a haven: race mixing IS allowed.
    const stateHaven = buildTwoCompaniesAt(CARN_DUM, [ARAGORN], [GRISHNAKH]);
    const mergesHaven = viableActions(stateHaven, PLAYER_1, 'merge-companies');
    expect(mergesHaven.length).toBeGreaterThan(0);

    // Same-race companies can always merge at non-haven.
    const stateSameRace = buildTwoCompaniesAt(MORIA, [ORC_CAPTAIN], [GRISHNAKH]);
    const mergesSameRace = viableActions(stateSameRace, PLAYER_1, 'merge-companies');
    expect(mergesSameRace.length).toBeGreaterThan(0);

    // Elf + Orc also blocked at non-haven.
    const stateElfOrc = buildTwoCompaniesAt(MORIA, [LEGOLAS], [GRISHNAKH]);
    const mergesElfOrc = viableActions(stateElfOrc, PLAYER_1, 'merge-companies');
    expect(mergesElfOrc).toHaveLength(0);

    // Dwarf + Orc blocked at non-haven.
    const stateDwarfOrc = buildTwoCompaniesAt(MORIA, [GIMLI], [GRISHNAKH]);
    const mergesDwarfOrc = viableActions(stateDwarfOrc, PLAYER_1, 'merge-companies');
    expect(mergesDwarfOrc).toHaveLength(0);

    // Hobbit + Orc blocked at non-haven.
    const stateHobbitOrc = buildTwoCompaniesAt(MORIA, [FRODO], [GRISHNAKH]);
    const mergesHobbitOrc = viableActions(stateHobbitOrc, PLAYER_1, 'merge-companies');
    expect(mergesHobbitOrc).toHaveLength(0);

    // Hero-only company can merge with another hero-only company.
    const stateHeroHero = buildTwoCompaniesAt(MORIA, [ARAGORN], [BILBO]);
    const mergesHeroHero = viableActions(stateHeroHero, PLAYER_1, 'merge-companies');
    expect(mergesHeroHero.length).toBeGreaterThan(0);
  });

  test('A Dúnadan cannot join, at a haven, an Orc company that has already planned movement away from it', () => {
    // Reproduces a reported bug (game my8w17q8-9b1rvm): at Dol Guldur (a
    // Darkhaven) a company holding Orc Captain alone planned movement to
    // Mount Gram, then Belegorn (a Dúnadan) was moved into it. The haven
    // exemption let the move through and the company left for a
    // shadow-hold mixing an Orc and a Dúnadan.
    const state = shareSiteInstances(buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [
            { site: MINAS_MORGUL, characters: [ORC_CAPTAIN] },
            { site: MINAS_MORGUL, characters: [BELEGORN, DORELAS] },
          ],
          hand: [],
          siteDeck: [BARAD_DUR],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [ARAGORN] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    }), RESOURCE_PLAYER);
    const orcCompany = state.players[0].companies[0].id;
    const belegornId = state.players[0].companies[1].characters.find(
      id => state.players[0].characters[id]?.definitionId === BELEGORN,
    )!;

    const dunadanMovesInto = (s: GameState) => viableActions(s, PLAYER_1, 'move-to-company')
      .map(ea => ea.action as MoveToCompanyAction)
      .filter(a => a.characterInstanceId === belegornId && a.targetCompanyId === orcCompany);
    const mergesInto = (s: GameState) => viableActions(s, PLAYER_1, 'merge-companies')
      .map(ea => ea.action as MergeCompaniesAction)
      .filter(a => a.targetCompanyId === orcCompany);

    // Control: with no planned movement the haven exemption applies.
    expect(dunadanMovesInto(state)).toHaveLength(1);
    expect(mergesInto(state)).toHaveLength(1);

    const baradDurInst = state.players[0].siteDeck.find(s => s.definitionId === BARAD_DUR)!.instanceId;
    const plan = viableActions(state, PLAYER_1, 'plan-movement')
      .map(ea => ea.action as PlanMovementAction)
      .find(a => a.companyId === orcCompany && a.destinationSite === baradDurInst)!;
    const planned = runActions(state, [plan]);
    expect(planned.players[0].companies[0].destinationSite).not.toBeNull();

    expect(dunadanMovesInto(planned)).toHaveLength(0);
    expect(mergesInto(planned)).toHaveLength(0);
  });

  test('An Orc company that has planned movement cannot join a Dúnadan company at the haven', () => {
    // Follow-up to the report above: after Orc Captain's company planned
    // movement, its own menu still offered joining Belegorn's company, and
    // the merge dropped the planned movement. Neither a move nor a join
    // between the two companies may be offered while the move is planned.
    const state = shareSiteInstances(buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [
            { site: MINAS_MORGUL, characters: [ORC_CAPTAIN] },
            { site: MINAS_MORGUL, characters: [BELEGORN] },
          ],
          hand: [],
          siteDeck: [BARAD_DUR],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [ARAGORN] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    }), RESOURCE_PLAYER);
    const orcCompany = state.players[0].companies[0].id;
    const dunadanCompany = state.players[0].companies[1].id;

    const joinsBetween = (s: GameState) => viableActions(s, PLAYER_1, 'merge-companies')
      .map(ea => ea.action as MergeCompaniesAction)
      .filter(a => (a.sourceCompanyId === orcCompany && a.targetCompanyId === dunadanCompany)
        || (a.sourceCompanyId === dunadanCompany && a.targetCompanyId === orcCompany));

    // Control: with nothing planned both joins are offered at the haven.
    expect(joinsBetween(state)).toHaveLength(2);

    const baradDurInst = state.players[0].siteDeck.find(s => s.definitionId === BARAD_DUR)!.instanceId;
    const plan = viableActions(state, PLAYER_1, 'plan-movement')
      .map(ea => ea.action as PlanMovementAction)
      .find(a => a.companyId === orcCompany && a.destinationSite === baradDurInst)!;
    const planned = runActions(state, [plan]);
    expect(planned.players[0].companies[0].destinationSite).not.toBeNull();

    expect(joinsBetween(planned)).toHaveLength(0);
    expect(viableActions(planned, PLAYER_1, 'move-to-company')).toHaveLength(0);
  });

  test('A company mixing an Orc and a Dúnadan cannot declare movement at all, not even haven to haven', () => {
    // Formed legally at Minas Morgul under the haven exemption, the company
    // is not at a haven while moving (rule 2.IV.5), so it may not declare
    // movement to Barad-dûr (dark-hold) nor to Carn Dûm (Darkhaven).
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: MINAS_MORGUL, characters: [ORC_CAPTAIN, BELEGORN] }],
          hand: [],
          siteDeck: [BARAD_DUR, CARN_DUM],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [ARAGORN] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'plan-movement')).toHaveLength(0);

    // Control: Orc Captain alone at the same site can reach Barad-dûr.
    const stateAlone = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: MINAS_MORGUL, characters: [ORC_CAPTAIN] }],
          hand: [],
          siteDeck: [BARAD_DUR, CARN_DUM],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [ARAGORN] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });
    const baradDurInst = stateAlone.players[0].siteDeck.find(s => s.definitionId === BARAD_DUR)!.instanceId;
    const plansAlone = viableActions(stateAlone, PLAYER_1, 'plan-movement')
      .map(ea => ea.action as PlanMovementAction);
    expect(plansAlone.some(a => a.destinationSite === baradDurInst)).toBe(true);
  });

  test('A Dúnadan cannot be played into an Orc company that has planned movement away from a haven', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: MINAS_MORGUL, characters: [ORC_CAPTAIN] }],
          hand: [BELEGORN],
          siteDeck: [BARAD_DUR],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [ARAGORN] }], hand: [], siteDeck: [RIVENDELL] },
      ],
      recompute: true,
    });
    const havenSite = state.players[0].companies[0].currentSite!.instanceId;
    const playsAt = (s: GameState) => viableActions(s, PLAYER_1, 'play-character')
      .map(ea => ea.action as PlayCharacterAction)
      .filter(a => a.atSite === havenSite);

    // Control: before planning, the haven exemption allows the play.
    expect(playsAt(state).length).toBeGreaterThan(0);

    const plan = viableActions(state, PLAYER_1, 'plan-movement')
      .map(ea => ea.action as PlanMovementAction)[0];
    const planned = runActions(state, [plan]);
    expect(planned.players[0].companies[0].destinationSite).not.toBeNull();

    expect(playsAt(planned)).toHaveLength(0);
  });
});
