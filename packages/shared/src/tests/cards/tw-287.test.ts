/**
 * @module tw-287.test
 *
 * Card test: Mountains of Shadow (tw-287)
 * Type: hero-resource-event (short). 0 MP. Non-unique.
 *
 * Text:
 *   "Playable at the end of the organization phase on a company containing a
 *    ranger. If the company uses region cards for its site path, tap the
 *    ranger to move as if the following pairs of regions were adjacent:
 *    Ithilien and Gorgoroth, Ithilien and Nurn, Harondor and Nurn. The company
 *    faces an attack at the beginning of its movement/hazard phase: Orcs —
 *    4 strikes with 9 prowess. Alternatively, if the site moved to is in one
 *    of the regions listed above, the hazard limit is reduced by 2 (to a
 *    minimum of 2). Cannot be duplicated on a given company."
 *
 * Effects:
 *   1. play-window: organization, step end-of-org
 *   2. play-target company, DSL filter { company.skills: { $includes: "ranger" } }
 *   3. on-event self-enters-play → add-constraint `region-shortcut`, scope:turn,
 *      target:target-company, pairs:[[Ithilien,Gorgoroth],[Ithilien,Nurn],[Harondor,Nurn]],
 *      requiredSkill:ranger, attack:{race:orc,strikes:4,prowess:9},
 *      hazardLimitReduction:{value:-2,floor:2}
 *   4. duplication-limit scope:company, max:1
 *
 * Pure reuse of the `region-shortcut` constraint introduced by Ash Mountains
 * (tw-194) — identical shape, different region pairs and a 9-prowess attack.
 * No new engine code.
 *
 * Engine Support:
 * | # | Rule (card text)                                              | Status      | Mechanism                                                     |
 * |---|----------------------------------------------------------------|-------------|-----------------------------------------------------------------|
 * | 1 | Playable at the end of the organization phase                  | IMPLEMENTED | play-window phase:organization step:end-of-org                  |
 * | 2 | on a company containing a ranger                                | IMPLEMENTED | play-target company filter { company.skills: $includes ranger } |
 * | 3 | tap the ranger to move as if the pairs were adjacent            | IMPLEMENTED | region-shortcut constraint + withVirtualAdjacency + tap         |
 * | 4 | company faces an attack (Orcs 4 strikes / 9 prowess)            | IMPLEMENTED | region-shortcut-attack combat, injected before set-hazard-limit  |
 * | 5 | alternatively, hazard limit -2 (min 2) if site moved to matches | IMPLEMENTED | snapshotHazardLimit region-shortcut named-region block           |
 * | 6 | Cannot be duplicated on a given company                        | IMPLEMENTED | duplication-limit scope:company                                  |
 *
 * Playable: YES
 * Certified: 2026-12-17
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, mint, dispatch, reduce, Phase,
  makeMHState, viableActionsForHandCard, viableRegionPaths, playShortEventOnCompany,
  companyIdAt, findHandCardId, findCharInstanceId, RESOURCE_PLAYER,
  PLAYER_1, PLAYER_2,
} from '../test-helpers.js';
import {
  Alignment, RegionType, Race, Skill, CardStatus, ARAGORN, LEGOLAS, GIMLI, FRODO, MOUNT_DOOM, LORIEN,
} from '../../index.js';
import type {
  CardDefinitionId, GameState, MovementHazardPhaseState, PlayShortEventAction,
} from '../../index.js';
import { addConstraint, sweepExpired } from '../../engine/pending.js';
import { snapshotHazardLimit } from '../../engine/mh-steps.js';

const MOUNTAINS_OF_SHADOW = 'tw-287' as CardDefinitionId;

// Hero sites (tw-sites.json). MOUNT_DOOM (tw-414) is region: Gorgoroth.
const HENNETH_ANNUN = 'tw-400' as CardDefinitionId;   // region: Ithilien
const SOUTHRON_OASIS = 'tw-426' as CardDefinitionId;  // region: Harondor

// Region card definition IDs (tw-regions.json).
const ITHILIEN = 'tw-470' as CardDefinitionId;
const GORGOROTH = 'tw-460' as CardDefinitionId;
const NURN = 'tw-478' as CardDefinitionId;
const HARONDOR = 'tw-463' as CardDefinitionId;
const IMLAD_MORGUL = 'tw-468' as CardDefinitionId;

/** The constraint kind Mountains of Shadow installs on its target company. */
const SHORTCUT_KIND = {
  type: 'region-shortcut' as const,
  pairs: [['Ithilien', 'Gorgoroth'], ['Ithilien', 'Nurn'], ['Harondor', 'Nurn']] as [string, string][],
  requiredSkill: Skill.Ranger,
  attack: { race: Race.Orc, strikes: 4, prowess: 9 },
  hazardLimitReduction: { value: -2, floor: 2 },
};

/** Organization-phase P1 player fixture: one company at Henneth Annûn, card in hand. */
const ORG_P1 = (characters: CardDefinitionId[]) => ({
  id: PLAYER_1,
  alignment: Alignment.Wizard,
  companies: [{ site: HENNETH_ANNUN, characters }],
  hand: [MOUNTAINS_OF_SHADOW],
  siteDeck: [],
  playDeck: [],
});
const P2 = { id: PLAYER_2, companies: [{ site: LORIEN, characters: [] }], hand: [], siteDeck: [], playDeck: [] };

describe('Mountains of Shadow (tw-287)', () => {
  beforeEach(() => resetMint());

  // ─── Rule 1 & 2: end-of-org, company containing a ranger ──────────────────

  test('playable at the end of the organization phase on a company containing a ranger', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [ORG_P1([ARAGORN]), P2] });
    const plays = viableActionsForHandCard(base, PLAYER_1, 'play-short-event', RESOURCE_PLAYER, MOUNTAINS_OF_SHADOW)
      .map(ea => ea.action as PlayShortEventAction);
    expect(plays).toHaveLength(1);
    expect(plays[0].targetCompanyId).toBe(companyIdAt(base, RESOURCE_PLAYER));
  });

  test('not playable on a company with no ranger', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [ORG_P1([LEGOLAS]), P2] });
    expect(viableActionsForHandCard(base, PLAYER_1, 'play-short-event', RESOURCE_PLAYER, MOUNTAINS_OF_SHADOW)).toHaveLength(0);
  });

  test('not playable outside the organization phase (M/H phase)', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [ORG_P1([ARAGORN]), P2] });
    const inMH: GameState = { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
    expect(viableActionsForHandCard(inMH, PLAYER_1, 'play-short-event', RESOURCE_PLAYER, MOUNTAINS_OF_SHADOW)).toHaveLength(0);
  });

  // ─── Rule 3: playing installs the region-shortcut constraint ──────────────

  test('playing it installs the region-shortcut constraint with the printed pairs and Orc attack', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [ORG_P1([ARAGORN]), P2] });
    const cardId = findHandCardId(base, RESOURCE_PLAYER, MOUNTAINS_OF_SHADOW);
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const next = playShortEventOnCompany(base, MOUNTAINS_OF_SHADOW, companyId);

    expect(next.activeConstraints).toHaveLength(1);
    const constraint = next.activeConstraints[0];
    expect(constraint.kind).toEqual(SHORTCUT_KIND);
    expect(constraint.scope.kind).toBe('turn');
    expect(constraint.target).toEqual({ kind: 'company', companyId });
    expect(next.players[0].discardPile.some(c => c.instanceId === cardId)).toBe(true);

    // Scope: turn — clears at end of turn.
    expect(sweepExpired(next, { kind: 'turn-end' }).activeConstraints).toHaveLength(0);
  });

  // ─── Rule 6: cannot be duplicated on a given company ──────────────────────

  test('cannot be duplicated on a company already bearing it; another company may still receive it', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          ...ORG_P1([ARAGORN]),
          companies: [
            { site: HENNETH_ANNUN, characters: [ARAGORN] },
            { site: LORIEN, characters: [{ defId: ARAGORN, status: CardStatus.Untapped }] },
          ],
        },
        P2,
      ],
    });
    const [companyA, companyB] = state.players[0].companies;
    const constrained = addConstraint(state, {
      source: mint(),
      sourceDefinitionId: MOUNTAINS_OF_SHADOW,
      scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyA.id },
      kind: SHORTCUT_KIND,
    });

    const plays = viableActionsForHandCard(constrained, PLAYER_1, 'play-short-event', RESOURCE_PLAYER, MOUNTAINS_OF_SHADOW)
      .map(ea => ea.action as PlayShortEventAction);
    expect(plays).toHaveLength(1);
    expect(plays[0].targetCompanyId).toBe(companyB.id);
  });

  // ─── Rule 3: virtual adjacency widens declare-path region enumeration ─────

  test('Ithilien → Gorgoroth: the direct shortcut path is only offered with the constraint', () => {
    const built = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: HENNETH_ANNUN, characters: [ARAGORN], destinationSite: MOUNT_DOOM }], hand: [], siteDeck: [] },
        P2,
      ],
    });
    const state: GameState = { ...built, phaseState: makeMHState({ step: 'reveal-new-site', activeCompanyIndex: 0 }) };
    const without = viableRegionPaths(state, PLAYER_1);
    expect(without).not.toContainEqual([ITHILIEN, GORGOROTH]);
    expect(without).toContainEqual([ITHILIEN, IMLAD_MORGUL, GORGOROTH]);

    const constrained = addConstraint(state, {
      source: mint(), sourceDefinitionId: MOUNTAINS_OF_SHADOW, scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyIdAt(state, RESOURCE_PLAYER) }, kind: SHORTCUT_KIND,
    });
    expect(viableRegionPaths(constrained, PLAYER_1)).toContainEqual([ITHILIEN, GORGOROTH]);
  });

  test('Harondor–Nurn and Ithilien–Nurn are also granted as adjacencies', () => {
    const built = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: SOUTHRON_OASIS, characters: [ARAGORN], destinationSite: MOUNT_DOOM }], hand: [], siteDeck: [] },
        P2,
      ],
    });
    const state: GameState = { ...built, phaseState: makeMHState({ step: 'reveal-new-site', activeCompanyIndex: 0 }) };
    const without = viableRegionPaths(state, PLAYER_1);
    expect(without).not.toContainEqual([HARONDOR, NURN, GORGOROTH]);
    expect(without).not.toContainEqual([HARONDOR, ITHILIEN, NURN, GORGOROTH]);

    const constrained = addConstraint(state, {
      source: mint(), sourceDefinitionId: MOUNTAINS_OF_SHADOW, scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyIdAt(state, RESOURCE_PLAYER) }, kind: SHORTCUT_KIND,
    });
    const withIt = viableRegionPaths(constrained, PLAYER_1);
    expect(withIt).toContainEqual([HARONDOR, NURN, GORGOROTH]);
    expect(withIt).toContainEqual([HARONDOR, ITHILIEN, NURN, GORGOROTH]);
  });

  test('the shortcut path is NOT offered once the ranger is already tapped', () => {
    const built = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: HENNETH_ANNUN, characters: [{ defId: ARAGORN, status: CardStatus.Tapped }], destinationSite: MOUNT_DOOM }], hand: [], siteDeck: [] },
        P2,
      ],
    });
    const state: GameState = { ...built, phaseState: makeMHState({ step: 'reveal-new-site', activeCompanyIndex: 0 }) };
    const constrained = addConstraint(state, {
      source: mint(), sourceDefinitionId: MOUNTAINS_OF_SHADOW, scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyIdAt(state, RESOURCE_PLAYER) }, kind: SHORTCUT_KIND,
    });
    expect(viableRegionPaths(constrained, PLAYER_1)).not.toContainEqual([ITHILIEN, GORGOROTH]);
  });

  // ─── Rule 3 & 4: using the shortcut taps the ranger and injects the attack ─

  test('declaring the shortcut path taps the ranger and the company faces Orcs — 4 strikes, 9 prowess', () => {
    const built = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: HENNETH_ANNUN, characters: [ARAGORN], destinationSite: MOUNT_DOOM }], hand: [], siteDeck: [] },
        P2,
      ],
    });
    const state: GameState = { ...built, phaseState: makeMHState({ step: 'reveal-new-site', activeCompanyIndex: 0 }) };
    const constrained = addConstraint(state, {
      source: mint(), sourceDefinitionId: MOUNTAINS_OF_SHADOW, scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyIdAt(state, RESOURCE_PLAYER) }, kind: SHORTCUT_KIND,
    });
    const rangerInstanceId = findCharInstanceId(constrained, RESOURCE_PLAYER, ARAGORN);

    const next = dispatch(constrained, {
      type: 'declare-path', player: PLAYER_1, movementType: 'region' as never, regionPath: [ITHILIEN, GORGOROTH],
    });

    expect(next.players[0].characters[rangerInstanceId].status).toBe(CardStatus.Tapped);
    expect(next.activeConstraints).toHaveLength(0);
    expect(next.combat).not.toBeNull();
    expect(next.combat!.strikesTotal).toBe(4);
    expect(next.combat!.strikeProwess).toBe(9);
    expect(next.combat!.creatureRace).toBe(Race.Orc);
    expect(next.combat!.attackSource.type).toBe('region-shortcut-attack');
    expect((next.phaseState as MovementHazardPhaseState).step).toBe('region-shortcut-attack');

    const after = reduce({ ...next, combat: null }, { type: 'pass', player: PLAYER_1 });
    expect(after.error).toBeUndefined();
    expect((after.state.phaseState as MovementHazardPhaseState).step).not.toBe('region-shortcut-attack');
  });

  test('declaring a normal path leaves the constraint intact and injects no attack', () => {
    const built = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: HENNETH_ANNUN, characters: [ARAGORN], destinationSite: MOUNT_DOOM }], hand: [], siteDeck: [] },
        P2,
      ],
    });
    const state: GameState = { ...built, phaseState: makeMHState({ step: 'reveal-new-site', activeCompanyIndex: 0 }) };
    const constrained = addConstraint(state, {
      source: mint(), sourceDefinitionId: MOUNTAINS_OF_SHADOW, scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyIdAt(state, RESOURCE_PLAYER) }, kind: SHORTCUT_KIND,
    });
    const next = dispatch(constrained, {
      type: 'declare-path', player: PLAYER_1, movementType: 'region' as never, regionPath: [ITHILIEN, IMLAD_MORGUL, GORGOROTH],
    });
    expect(next.combat).toBeNull();
    expect(next.activeConstraints).toHaveLength(1);
  });

  // ─── Rule 5: "alternatively" hazard-limit reduction ────────────────────────

  test('hazard limit is reduced by 2 (floor 2) only when the site moved to is in a listed region', () => {
    // Company of 4 → base hazard limit 4. Destination Lórien carries no
    // site-rule; the resolved region names are passed explicitly.
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, companies: [{ site: HENNETH_ANNUN, characters: [ARAGORN, LEGOLAS, GIMLI, FRODO], destinationSite: LORIEN }], hand: [], siteDeck: [] },
        P2,
      ],
    });
    const constrained = addConstraint(state, {
      source: mint(), sourceDefinitionId: MOUNTAINS_OF_SHADOW, scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyIdAt(state, RESOURCE_PLAYER) }, kind: SHORTCUT_KIND,
    });
    const company = constrained.players[0].companies[0];

    // Gorgoroth (listed) → 4 - 2 = 2.
    expect(snapshotHazardLimit(constrained, company,
      ['Ithilien', 'Imlad Morgul', 'Gorgoroth'], [RegionType.Wilderness, RegionType.Shadow, RegionType.Dark]).limit).toBe(2);
    // Harondor (listed) → 2.
    expect(snapshotHazardLimit(constrained, company,
      ['Ithilien', 'Harondor'], [RegionType.Wilderness, RegionType.Wilderness]).limit).toBe(2);
    // Dagorlad (not listed by this card) → unchanged 4.
    expect(snapshotHazardLimit(constrained, company,
      ['Ithilien', 'Dagorlad'], [RegionType.Wilderness, RegionType.Shadow]).limit).toBe(4);
  });
});
