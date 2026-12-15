/**
 * @module tw-260.test
 *
 * Card test: Horses (tw-260)
 * Type: hero-resource-event (short), 0 MP
 *
 * Text:
 *   "Playable only at the end of the organization phase. Hazard limit for a
 *    company is decreased by two (to a minimum of 2). The prowess of any
 *    hazard creatures played against this company is modified by +2."
 *
 * Effects:
 *   1. play-window: organization, step end-of-org
 *   2. play-target company (any company — no moving requirement)
 *   3. on-event self-enters-play → add-constraint `hazard-limit-modifier`,
 *      scope:turn, target:target-company, value:-2, floor:2
 *   4. on-event self-enters-play → add-constraint `creature-attack-boost`,
 *      scope:turn, target:target-company, prowess:+2, hazardCreaturesOnly
 *
 * Engine Support:
 * | # | Rule (card text)                                     | Status      | Mechanism                                                     |
 * |---|-------------------------------------------------------|-------------|----------------------------------------------------------------|
 * | 1 | Playable only at the end of the organization phase    | IMPLEMENTED | play-window phase:organization step:end-of-org                  |
 * | 2 | Hazard limit for a company is decreased by two        | IMPLEMENTED | hazard-limit-modifier constraint, read by snapshotHazardLimit   |
 * | 3 | (to a minimum of 2)                                   | IMPLEMENTED | `floor: 2` semantics (never raises a limit already at/below 2)  |
 * | 4 | +2 prowess to hazard creatures played against company | IMPLEMENTED | creature-attack-boost with hazardCreaturesOnly; the boost ctx   |
 * |   |                                                       |             | is flagged `hazardCreature` only for played hazard creatures    |
 * | 5 | ...not to automatic-attacks (not "hazard creatures")  | IMPLEMENTED | site auto-attack boost ctx carries no `hazardCreature` flag     |
 *
 * Playable: YES
 * Certified: 2026-12-16
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, dispatch, Phase,
  makeMHState, viableActions,
  companyIdAt, findHandCardId, RESOURCE_PLAYER,
  PLAYER_1, PLAYER_2,
  playCreatureHazardAndResolve,
  buildSitePhaseState, setupAutoAttackStep,
  expectInDiscardPile,
} from '../test-helpers.js';
import {
  Alignment, RegionType, SiteType,
  ARAGORN, LEGOLAS, GIMLI, BEREGOND, BALIN, LORIEN, RIVENDELL, MORIA,
} from '../../index.js';
import type {
  CardDefinitionId, GameState, MovementHazardPhaseState, PlayShortEventAction,
} from '../../index.js';
import { addConstraint } from '../../engine/pending.js';

const HORSES = 'tw-260' as CardDefinitionId;
/** Orc-patrol — 3 strikes at prowess 6, keyed to wilderness. */
const ORC_PATROL = 'tw-074' as CardDefinitionId;
/** Weathertop — hero Ruins & Lairs whose automatic-attack is Wolves 2x6. */
const WEATHERTOP = 'tw-436' as CardDefinitionId;

/** Organization-phase state with Horses in hand and Orc-patrol in the hazard hand. */
const orgState = (characters: readonly CardDefinitionId[], dest?: CardDefinitionId): GameState => {
  return buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Organization,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.Wizard,
        companies: [{ site: RIVENDELL, characters: [...characters], ...(dest ? { destinationSite: dest } : {}) }],
        hand: [HORSES],
        siteDeck: [MORIA],
        playDeck: [],
      },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [LEGOLAS] }],
        hand: [ORC_PATROL],
        siteDeck: [],
        playDeck: [],
      },
    ],
  });
};

/** Horses plays offered to the resource player. */
const horsesPlays = (state: GameState): PlayShortEventAction[] => {
  const cardId = state.players[0].hand.find(c => c.definitionId === HORSES)?.instanceId;
  return viableActions(state, PLAYER_1, 'play-short-event')
    .map(ea => ea.action as PlayShortEventAction)
    .filter(a => a.cardInstanceId === cardId);
};

/** Play Horses on the resource player's first company. */
const playHorses = (state: GameState): GameState => {
  return dispatch(state, {
    type: 'play-short-event',
    player: PLAYER_1,
    cardInstanceId: findHandCardId(state, RESOURCE_PLAYER, HORSES),
    targetCompanyId: companyIdAt(state, RESOURCE_PLAYER),
  });
};

/** Move a state into the company's M/H phase on a wilderness path into Moria. */
const toMH = (state: GameState, step?: 'set-hazard-limit'): GameState => {
  return {
    ...state,
    phaseState: makeMHState({
      ...(step ? { step } : {}),
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    }),
  };
};

/** Hazard limit snapshotted for the company, optionally after Horses was played. */
const hazardLimit = (characters: readonly CardDefinitionId[], withHorses: boolean): number => {
  const org = orgState(characters, MORIA);
  const played = withHorses ? playHorses(org) : org;
  const after = dispatch(toMH(played, 'set-hazard-limit'), { type: 'pass', player: PLAYER_1 });
  return (after.phaseState as MovementHazardPhaseState).hazardLimitAtReveal;
};

/** Orc-patrol played and resolved against the company; returns the combat's strike prowess. */
const orcPatrolProwess = (state: GameState): number => {
  const mh = toMH(state);
  const orcId = mh.players[1].hand.find(c => c.definitionId === ORC_PATROL)!.instanceId;
  const after = playCreatureHazardAndResolve(
    mh, PLAYER_2, orcId, companyIdAt(mh, RESOURCE_PLAYER),
    { method: 'region-type', value: 'wilderness' },
  );
  expect(after.combat).not.toBeNull();
  return after.combat!.strikeProwess;
};

describe('Horses (tw-260)', () => {
  beforeEach(() => resetMint());

  test('playable during the organization phase on a company (moving or not)', () => {
    const moving = orgState([ARAGORN], MORIA);
    const movingPlays = horsesPlays(moving);
    expect(movingPlays).toHaveLength(1);
    expect(movingPlays[0].targetCompanyId).toBe(companyIdAt(moving, RESOURCE_PLAYER));

    const staying = orgState([ARAGORN]);
    expect(horsesPlays(staying)).toHaveLength(1);
  });

  test('not playable outside the organization phase (M/H)', () => {
    const inMH = toMH(orgState([ARAGORN], MORIA));
    expect(horsesPlays(inMH)).toHaveLength(0);
  });

  test('playing it installs the hazard-limit and hazard-creature prowess constraints on the company and discards the card', () => {
    const base = orgState([ARAGORN], MORIA);
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const after = playHorses(base);

    expect(after.activeConstraints).toHaveLength(2);
    for (const c of after.activeConstraints) {
      expect(c.scope.kind).toBe('turn');
      expect(c.target).toEqual({ kind: 'company', companyId });
    }
    expect(after.activeConstraints.map(c => c.kind)).toEqual([
      { type: 'hazard-limit-modifier', value: -2, floor: 2 },
      { type: 'creature-attack-boost', prowess: 2, strikes: 0, hazardCreaturesOnly: true },
    ]);
    expect(after.players[0].hand).toHaveLength(0);
    expectInDiscardPile(after, RESOURCE_PLAYER, HORSES);
  });

  test('hazard limit is decreased by two: a five-character company goes from 5 to 3', () => {
    const five = [ARAGORN, LEGOLAS, GIMLI, BEREGOND, BALIN];
    expect(hazardLimit(five, false)).toBe(5);
    expect(hazardLimit(five, true)).toBe(3);
  });

  test('to a minimum of 2: a three-character company drops only to 2, a lone character stays at 2', () => {
    expect(hazardLimit([ARAGORN, LEGOLAS, GIMLI], false)).toBe(3);
    expect(hazardLimit([ARAGORN, LEGOLAS, GIMLI], true)).toBe(2);
    expect(hazardLimit([ARAGORN], false)).toBe(2);
    expect(hazardLimit([ARAGORN], true)).toBe(2);
  });

  test('a hazard creature played against the company gets +2 prowess (Orc-patrol 6 → 8)', () => {
    const base = orgState([ARAGORN, LEGOLAS], MORIA);
    expect(orcPatrolProwess(base)).toBe(6);
    expect(orcPatrolProwess(playHorses(base))).toBe(8);
  });

  test('site automatic-attacks are not hazard creatures played against the company — no boost', () => {
    const played = playHorses(orgState([ARAGORN], MORIA));
    const boost = played.activeConstraints.find(c => c.kind.type === 'creature-attack-boost')!;

    const base = setupAutoAttackStep(buildSitePhaseState({ site: WEATHERTOP, characters: [ARAGORN, LEGOLAS] }));
    const withHorses = addConstraint(base, {
      source: boost.source,
      sourceDefinitionId: HORSES,
      scope: { kind: 'turn' },
      target: { kind: 'company', companyId: companyIdAt(base, RESOURCE_PLAYER) },
      kind: boost.kind,
    });
    const after = dispatch(withHorses, { type: 'pass', player: PLAYER_1 });
    expect(after.combat).not.toBeNull();
    expect(after.combat!.strikeProwess).toBe(6);
  });
});
