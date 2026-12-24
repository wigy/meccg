/**
 * @module tw-359.test
 *
 * Card test: White Mountains (tw-359)
 * Type: hero-resource-event (short). 0 MP. Non-unique.
 *
 * Text:
 *   "Playable at the end of the organization phase on a company containing a
 *    ranger. If the company uses region cards for its site path, tap the
 *    ranger to move as if the following pairs of regions were adjacent:
 *    Old Pûkel-land and Anfalas, Rohan and Lamedon, Rohan and Anfalas,
 *    Anórien and Lamedon. Alternatively, if the site moved to is in one of the
 *    regions listed above, the hazard limit is reduced by two (to a minimum
 *    of 2). Cannot be duplicated on a given company."
 *
 * Effects:
 *   1. play-window: organization, step end-of-org
 *   2. play-target company, DSL filter { company.skills: { $includes: "ranger" } }
 *   3. on-event self-enters-play → add-constraint `region-shortcut`, scope:turn,
 *      target:target-company, pairs:[[Old Pûkel-land,Anfalas],[Rohan,Lamedon],
 *      [Rohan,Anfalas],[Anórien,Lamedon]], requiredSkill:ranger,
 *      hazardLimitReduction:{value:-2,floor:2} — no attack (unlike Ash
 *      Mountains tw-194 / Mountains of Shadow tw-287, this card prints none).
 *   4. duplication-limit scope:company, max:1
 *
 * Pure reuse of the `region-shortcut` constraint introduced by Ash Mountains
 * (tw-194); its `attack` is optional, so using the shortcut only taps the
 * ranger and the movement/hazard phase proceeds straight to set-hazard-limit.
 *
 * Engine Support:
 * | # | Rule (card text)                                              | Status      | Mechanism                                                     |
 * |---|----------------------------------------------------------------|-------------|-----------------------------------------------------------------|
 * | 1 | Playable at the end of the organization phase                  | IMPLEMENTED | play-window phase:organization step:end-of-org                  |
 * | 2 | on a company containing a ranger                                | IMPLEMENTED | play-target company filter { company.skills: $includes ranger } |
 * | 3 | tap the ranger to move as if the pairs were adjacent            | IMPLEMENTED | region-shortcut constraint + withVirtualAdjacency + tap         |
 * | 4 | alternatively, hazard limit -2 (min 2) if site moved to matches | IMPLEMENTED | snapshotHazardLimit region-shortcut named-region block           |
 * | 5 | Cannot be duplicated on a given company                        | IMPLEMENTED | duplication-limit scope:company                                  |
 *
 * Playable: YES
 * Certified: 2026-12-25
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, mint, dispatch, Phase,
  makeMHState, viableActionsForHandCard, viableRegionPaths, playShortEventOnCompany,
  companyIdAt, findHandCardId, findCharInstanceId, RESOURCE_PLAYER,
  PLAYER_1, PLAYER_2,
} from '../test-helpers.js';
import {
  Alignment, RegionType, Skill, CardStatus, ARAGORN, LEGOLAS, GIMLI, FRODO, LORIEN,
  EDORAS, MINAS_TIRITH,
} from '../../index.js';
import type {
  CardDefinitionId, GameState, MovementHazardPhaseState, PlayShortEventAction,
} from '../../index.js';
import { addConstraint, sweepExpired } from '../../engine/pending.js';
import { snapshotHazardLimit } from '../../engine/mh-steps.js';

const WHITE_MOUNTAINS = 'tw-359' as CardDefinitionId;

// Hero sites (tw-sites.json). EDORAS is region Rohan, MINAS_TIRITH is Anórien.
const WOSE_PASSAGE_HOLD = 'tw-439' as CardDefinitionId; // region: Old Pûkel-land
const LOND_GALEN = 'tw-407' as CardDefinitionId;        // region: Anfalas
const VALE_OF_ERECH = 'tw-434' as CardDefinitionId;     // region: Lamedon

// Region card definition IDs (tw-regions.json).
const OLD_PUKEL_LAND = 'tw-480' as CardDefinitionId;
const ANFALAS = 'tw-443' as CardDefinitionId;
const ROHAN = 'tw-483' as CardDefinitionId;
const LAMEDON = 'tw-472' as CardDefinitionId;
const ANORIEN = 'tw-445' as CardDefinitionId;
const OLD_PUKEL_GAP = 'tw-479' as CardDefinitionId;

/** The constraint kind White Mountains installs on its target company. */
const SHORTCUT_KIND = {
  type: 'region-shortcut' as const,
  pairs: [['Old Pûkel-land', 'Anfalas'], ['Rohan', 'Lamedon'], ['Rohan', 'Anfalas'], ['Anórien', 'Lamedon']] as [string, string][],
  requiredSkill: Skill.Ranger,
  hazardLimitReduction: { value: -2, floor: 2 },
};

/** Organization-phase P1 player fixture: one company at Edoras, card in hand. */
const ORG_P1 = (characters: CardDefinitionId[]) => ({
  id: PLAYER_1,
  alignment: Alignment.Wizard,
  companies: [{ site: EDORAS, characters }],
  hand: [WHITE_MOUNTAINS],
  siteDeck: [],
  playDeck: [],
});
const P2 = { id: PLAYER_2, companies: [{ site: LORIEN, characters: [] }], hand: [], siteDeck: [], playDeck: [] };

/** M/H reveal-new-site state for a company moving `from` → `to`, optionally with a tapped ranger. */
const MH_STATE = (from: CardDefinitionId, to: CardDefinitionId, rangerStatus: CardStatus = CardStatus.Untapped): GameState => {
  const built = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: from, characters: [{ defId: ARAGORN, status: rangerStatus }], destinationSite: to }], hand: [], siteDeck: [] },
      P2,
    ],
  });
  return { ...built, phaseState: makeMHState({ step: 'reveal-new-site', activeCompanyIndex: 0 }) };
};

/** Bind the White Mountains constraint to player 1's first company. */
const WITH_SHORTCUT = (state: GameState): GameState => addConstraint(state, {
  source: mint(), sourceDefinitionId: WHITE_MOUNTAINS, scope: { kind: 'turn' },
  target: { kind: 'company', companyId: companyIdAt(state, RESOURCE_PLAYER) }, kind: SHORTCUT_KIND,
});

describe('White Mountains (tw-359)', () => {
  beforeEach(() => resetMint());

  // ─── Rule 1 & 2: end-of-org, company containing a ranger ──────────────────

  test('playable at the end of the organization phase on a company containing a ranger', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [ORG_P1([ARAGORN]), P2] });
    const plays = viableActionsForHandCard(base, PLAYER_1, 'play-short-event', RESOURCE_PLAYER, WHITE_MOUNTAINS)
      .map(ea => ea.action as PlayShortEventAction);
    expect(plays).toHaveLength(1);
    expect(plays[0].targetCompanyId).toBe(companyIdAt(base, RESOURCE_PLAYER));
  });

  test('not playable on a company with no ranger', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [ORG_P1([LEGOLAS]), P2] });
    expect(viableActionsForHandCard(base, PLAYER_1, 'play-short-event', RESOURCE_PLAYER, WHITE_MOUNTAINS)).toHaveLength(0);
  });

  test('not playable outside the organization phase (M/H phase)', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [ORG_P1([ARAGORN]), P2] });
    const inMH: GameState = { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
    expect(viableActionsForHandCard(inMH, PLAYER_1, 'play-short-event', RESOURCE_PLAYER, WHITE_MOUNTAINS)).toHaveLength(0);
  });

  // ─── Rule 3: playing installs the region-shortcut constraint ──────────────

  test('playing it installs the region-shortcut constraint with the printed pairs and no attack', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [ORG_P1([ARAGORN]), P2] });
    const cardId = findHandCardId(base, RESOURCE_PLAYER, WHITE_MOUNTAINS);
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const next = playShortEventOnCompany(base, WHITE_MOUNTAINS, companyId);

    expect(next.activeConstraints).toHaveLength(1);
    const constraint = next.activeConstraints[0];
    expect(constraint.kind).toEqual(SHORTCUT_KIND);
    expect(constraint.scope.kind).toBe('turn');
    expect(constraint.target).toEqual({ kind: 'company', companyId });
    expect(next.players[0].discardPile.some(c => c.instanceId === cardId)).toBe(true);

    expect(sweepExpired(next, { kind: 'turn-end' }).activeConstraints).toHaveLength(0);
  });

  // ─── Rule 5: cannot be duplicated on a given company ──────────────────────

  test('cannot be duplicated on a company already bearing it; another company may still receive it', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          ...ORG_P1([ARAGORN]),
          companies: [
            { site: EDORAS, characters: [ARAGORN] },
            { site: LORIEN, characters: [{ defId: ARAGORN, status: CardStatus.Untapped }] },
          ],
        },
        P2,
      ],
    });
    const [companyA, companyB] = state.players[0].companies;
    const constrained = addConstraint(state, {
      source: mint(),
      sourceDefinitionId: WHITE_MOUNTAINS,
      scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyA.id },
      kind: SHORTCUT_KIND,
    });

    const plays = viableActionsForHandCard(constrained, PLAYER_1, 'play-short-event', RESOURCE_PLAYER, WHITE_MOUNTAINS)
      .map(ea => ea.action as PlayShortEventAction);
    expect(plays).toHaveLength(1);
    expect(plays[0].targetCompanyId).toBe(companyB.id);
  });

  // ─── Rule 3: virtual adjacency widens declare-path region enumeration ─────

  test.each([
    ['Old Pûkel-land → Anfalas', WOSE_PASSAGE_HOLD, LOND_GALEN, [OLD_PUKEL_LAND, ANFALAS]],
    ['Rohan → Lamedon', EDORAS, VALE_OF_ERECH, [ROHAN, LAMEDON]],
    ['Rohan → Anfalas', EDORAS, LOND_GALEN, [ROHAN, ANFALAS]],
    ['Anórien → Lamedon', MINAS_TIRITH, VALE_OF_ERECH, [ANORIEN, LAMEDON]],
  ])('%s: the direct shortcut path is only offered with the constraint', (_label, from, to, path) => {
    const state = MH_STATE(from, to);
    expect(viableRegionPaths(state, PLAYER_1)).not.toContainEqual(path);
    expect(viableRegionPaths(WITH_SHORTCUT(state), PLAYER_1)).toContainEqual(path);
  });

  test('the shortcut path is NOT offered once the ranger is already tapped', () => {
    const state = WITH_SHORTCUT(MH_STATE(EDORAS, VALE_OF_ERECH, CardStatus.Tapped));
    expect(viableRegionPaths(state, PLAYER_1)).not.toContainEqual([ROHAN, LAMEDON]);
  });

  // ─── Rule 3: using the shortcut taps the ranger (no attack) ───────────────

  test('declaring the shortcut path taps the ranger, consumes the constraint, and faces no attack', () => {
    const constrained = WITH_SHORTCUT(MH_STATE(EDORAS, VALE_OF_ERECH));
    const rangerInstanceId = findCharInstanceId(constrained, RESOURCE_PLAYER, ARAGORN);

    const next = dispatch(constrained, {
      type: 'declare-path', player: PLAYER_1, movementType: 'region' as never, regionPath: [ROHAN, LAMEDON],
    });

    expect(next.players[0].characters[rangerInstanceId].status).toBe(CardStatus.Tapped);
    expect(next.activeConstraints).toHaveLength(0);
    expect(next.combat).toBeNull();
    expect((next.phaseState as MovementHazardPhaseState).step).not.toBe('region-shortcut-attack');
    expect((next.phaseState as MovementHazardPhaseState).step).not.toBe('reveal-new-site');
  });

  test('declaring a normal path leaves the ranger untapped and the constraint intact', () => {
    const constrained = WITH_SHORTCUT(MH_STATE(WOSE_PASSAGE_HOLD, LOND_GALEN));
    const rangerInstanceId = findCharInstanceId(constrained, RESOURCE_PLAYER, ARAGORN);
    const next = dispatch(constrained, {
      type: 'declare-path', player: PLAYER_1, movementType: 'region' as never, regionPath: [OLD_PUKEL_LAND, OLD_PUKEL_GAP, ANFALAS],
    });
    expect(next.combat).toBeNull();
    expect(next.players[0].characters[rangerInstanceId].status).toBe(CardStatus.Untapped);
    expect(next.activeConstraints).toHaveLength(1);
  });

  // ─── Rule 4: "alternatively" hazard-limit reduction ────────────────────────

  test('hazard limit is reduced by 2 (floor 2) only when the site moved to is in a listed region', () => {
    // Company of 4 → base hazard limit 4; a 2-character company → base 2 (floor).
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, companies: [{ site: EDORAS, characters: [ARAGORN, LEGOLAS, GIMLI, FRODO], destinationSite: LORIEN }], hand: [], siteDeck: [] },
        P2,
      ],
    });
    const constrained = WITH_SHORTCUT(state);
    const company = constrained.players[0].companies[0];

    for (const region of ['Old Pûkel-land', 'Anfalas', 'Rohan', 'Lamedon', 'Anórien']) {
      expect(snapshotHazardLimit(constrained, company,
        ['Gap of Isen', region], [RegionType.Border, RegionType.Wilderness]).limit).toBe(2);
    }
    // Belfalas is not listed → unchanged 4.
    expect(snapshotHazardLimit(constrained, company,
      ['Lamedon', 'Belfalas'], [RegionType.Border, RegionType.Free]).limit).toBe(4);
  });
});
