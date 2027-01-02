/**
 * @module tw-248.test
 *
 * Card test: Great Ship (tw-248)
 * Type: hero-resource-event (short)
 * Effects: 3 (play-window end-of-org, play-target company with tap cost,
 *             on-event self-enters-play → add-constraint cancel-hazard-by-tap)
 *
 * "Tap a character in target company during the organization phase to play
 *  Great Ship on that company. Until the end of the turn, if the company's
 *  current site path contains a Coastal Sea region and no consecutive
 *  non-Coastal Seas regions, any character in the company may tap to cancel
 *  a hazard that targets the company or an entity associated with it."
 *
 * Engine Support:
 * | # | Feature                                    | Status      | Notes                                   |
 * |---|--------------------------------------------|-------------|-----------------------------------------|
 * | 1 | Play window = end of organization          | IMPLEMENTED | play-window phase:organization step:end-of-org |
 * | 2 | Target = company, cost = tap character      | IMPLEMENTED | play-target company with tap cost        |
 * | 3 | Adds cancel-hazard-by-tap constraint        | IMPLEMENTED | on-event self-enters-play apply          |
 * | 4 | Constraint enables cancel during M/H chain  | IMPLEMENTED | cancel-hazard-by-tap actions in M/H      |
 * | 5 | Coastal path condition enforced              | IMPLEMENTED | isCoastalPath in movement-hazard.ts      |
 * | 6 | Cancel negates chain entry + taps character  | IMPLEMENTED | handleCancelHazardByTap reducer          |
 * | 7 | Constraint clears at turn-end               | IMPLEMENTED | sweepExpired turn-end                    |
 *
 * Certified: 2026-04-14
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS, GANDALF, CAVE_DRAKE,
  RIVENDELL, BREE, LORIEN, MORIA, MINAS_TIRITH, EDHELLOND,
  mint, pool,
  makeMHState,
  handCardId, charIdAt, companyIdAt, dispatch, RESOURCE_PLAYER,
  makeGreatShipConstraint, isGrantedAction, findCharInstanceId,
  expectCharStatus, setCharStatus, expectInDiscardPile, resolveChain,
} from '../test-helpers.js';
import type {
  ActivateGrantedAction,
  CardDefinitionId,
  PlayShortEventAction,
  SiteCard,
} from '../../index.js';

const GREAT_SHIP = 'tw-248' as CardDefinitionId;
const HIMRING = 'tw-401' as CardDefinitionId;
const DESPAIR_OF_THE_HEART = 'tw-27' as CardDefinitionId;
import { RegionType, SiteType, CardStatus } from '../../index.js';
import { computeLegalActions } from '../../engine/legal-actions/index.js';
import { addConstraint, sweepExpired } from '../../engine/pending.js';
import { initiateChain, pushChainEntry } from '../../engine/chain-reducer.js';

const isCancelChainEntry = isGrantedAction('cancel-chain-entry');

describe('Great Ship (tw-248)', () => {
  beforeEach(() => resetMint());


  test('Great Ship is playable during organization when there is an untapped character', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [GREAT_SHIP], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const greatShipInstance = handCardId(base, RESOURCE_PLAYER);

    const playActions = computeLegalActions(base, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction);
    const gsActions = playActions.filter(a => a.cardInstanceId === greatShipInstance);
    expect(gsActions.length).toBeGreaterThan(0);
    expect(gsActions[0].targetScoutInstanceId).toBeDefined();
  });

  test('playing Great Ship taps the chosen character and adds cancel-hazard-by-tap constraint', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [GREAT_SHIP], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const greatShipInstance = handCardId(base, RESOURCE_PLAYER);
    const aragornInstance = charIdAt(base, RESOURCE_PLAYER);
    const companyId = companyIdAt(base, RESOURCE_PLAYER);

    const nextState = dispatch(base, {
      type: 'play-short-event',
      player: PLAYER_1,
      cardInstanceId: greatShipInstance,
      targetScoutInstanceId: aragornInstance,
    });

    expectCharStatus(nextState, RESOURCE_PLAYER, ARAGORN, CardStatus.Tapped);
    expect(nextState.activeConstraints).toHaveLength(1);
    const constraint = nextState.activeConstraints[0];
    expect(constraint.kind.type).toBe('granted-action');
    if (constraint.kind.type === 'granted-action') {
      expect(constraint.kind.action).toBe('cancel-chain-entry');
      expect(constraint.kind.phase).toBe(Phase.MovementHazard);
      expect(constraint.kind.apply.type).toBe('cancel-chain-entry');
    }
    expect(constraint.scope.kind).toBe('turn');
    expect(constraint.target).toEqual({ kind: 'company', companyId });
  });

  test('playing Great Ship does not lock the organization phase into an end-of-org sub-step', () => {
    // Per CoE 2.II.7, an "end of the organization phase" play does not end
    // the phase or foreclose further organization actions (e.g. declaring
    // movement). The phase stays in normal play-actions until the player
    // passes. Rivendell's company can reach Bree via starter movement, and
    // that movement must remain available after Great Ship is played.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [GREAT_SHIP], siteDeck: [BREE, MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const greatShipInstance = handCardId(base, RESOURCE_PLAYER);
    const aragornInstance = charIdAt(base, RESOURCE_PLAYER);

    const afterPlay = dispatch(base, {
      type: 'play-short-event',
      player: PLAYER_1,
      cardInstanceId: greatShipInstance,
      targetScoutInstanceId: aragornInstance,
    });
    expect(afterPlay.phaseState.phase).toBe(Phase.Organization);
    expect((afterPlay.phaseState as { step?: string }).step).not.toBe('end-of-org');

    // Movement remains declarable after the end-of-org play.
    const movements = computeLegalActions(afterPlay, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'plan-movement');
    expect(movements.length).toBeGreaterThan(0);
  });

  test('Great Ship is not playable when all characters are tapped', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [GREAT_SHIP], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const tappedState = setCharStatus(base, RESOURCE_PLAYER, ARAGORN, CardStatus.Tapped);

    const playActions = computeLegalActions(tappedState, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event');
    expect(playActions.length).toBe(0);
  });

  test('cancel-hazard-by-tap actions appear during M/H when chain has a hazard and path is coastal', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN, GANDALF] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [CAVE_DRAKE], siteDeck: [RIVENDELL] },
      ],
    });

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const aragornInstance = findCharInstanceId(base, RESOURCE_PLAYER, ARAGORN);
    const gandalfInstance = findCharInstanceId(base, RESOURCE_PLAYER, GANDALF);

    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Coastal, RegionType.Coastal, RegionType.Coastal],
      resolvedSitePathNames: ['Anfalas', 'Anfalas', 'Lindon'],
      destinationSiteType: SiteType.Haven,
      destinationSiteName: 'Grey Havens',
    });

    const caveDrakeCard = { instanceId: mint(), definitionId: CAVE_DRAKE };
    const withChain = initiateChain(
      { ...base, phaseState: mhState },
      PLAYER_2,
      caveDrakeCard,
      { type: 'creature' },
    );

    const constrained = addConstraint(withChain, makeGreatShipConstraint(mint(), companyId, GREAT_SHIP));

    const actions = computeLegalActions(constrained, PLAYER_1)
      .filter(ea => ea.viable && isCancelChainEntry(ea.action));
    expect(actions.length).toBe(2);

    const cancelActions = actions.map(ea => ea.action as Extract<import('../../index.js').ActivateGrantedAction, { actionId: string }>);
    const charIds = cancelActions.map(a => a.characterId);
    expect(charIds).toContain(aragornInstance);
    expect(charIds).toContain(gandalfInstance);
    expect(cancelActions.every(a => a.actionId === 'cancel-chain-entry')).toBe(true);
  });

  test('cancel-hazard-by-tap is NOT available when path has no coastal region', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [CAVE_DRAKE], siteDeck: [RIVENDELL] },
      ],
    });

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness, RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir', 'Hollin'],
      destinationSiteType: SiteType.ShadowHold,
      destinationSiteName: 'Moria',
    });

    const caveDrakeCard = { instanceId: mint(), definitionId: CAVE_DRAKE };
    const withChain = initiateChain(
      { ...base, phaseState: mhState },
      PLAYER_2,
      caveDrakeCard,
      { type: 'creature' },
    );

    const constrained = addConstraint(withChain, makeGreatShipConstraint(mint(), companyId, GREAT_SHIP));

    const actions = computeLegalActions(constrained, PLAYER_1)
      .filter(ea => ea.viable && isCancelChainEntry(ea.action));
    expect(actions.length).toBe(0);
  });

  test('cancel-hazard-by-tap is NOT available when path has consecutive non-coastal regions', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [CAVE_DRAKE], siteDeck: [RIVENDELL] },
      ],
    });

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Coastal, RegionType.Wilderness, RegionType.Free, RegionType.Coastal],
      resolvedSitePathNames: ['Anfalas', 'Enedhwaith', 'Cardolan', 'Lindon'],
      destinationSiteType: SiteType.Haven,
      destinationSiteName: 'Grey Havens',
    });

    const caveDrakeCard = { instanceId: mint(), definitionId: CAVE_DRAKE };
    const withChain = initiateChain(
      { ...base, phaseState: mhState },
      PLAYER_2,
      caveDrakeCard,
      { type: 'creature' },
    );

    const constrained = addConstraint(withChain, makeGreatShipConstraint(mint(), companyId, GREAT_SHIP));

    const actions = computeLegalActions(constrained, PLAYER_1)
      .filter(ea => ea.viable && isCancelChainEntry(ea.action));
    expect(actions.length).toBe(0);
  });

  test('cancel-hazard-by-tap IS available with isolated non-coastal region in coastal path', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [CAVE_DRAKE], siteDeck: [RIVENDELL] },
      ],
    });

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Coastal, RegionType.Free, RegionType.Coastal, RegionType.Coastal],
      resolvedSitePathNames: ['Anfalas', 'Cardolan', 'Lindon', 'Lindon'],
      destinationSiteType: SiteType.Haven,
      destinationSiteName: 'Grey Havens',
    });

    const caveDrakeCard = { instanceId: mint(), definitionId: CAVE_DRAKE };
    const withChain = initiateChain(
      { ...base, phaseState: mhState },
      PLAYER_2,
      caveDrakeCard,
      { type: 'creature' },
    );

    const constrained = addConstraint(withChain, makeGreatShipConstraint(mint(), companyId, GREAT_SHIP));

    const actions = computeLegalActions(constrained, PLAYER_1)
      .filter(ea => ea.viable && isCancelChainEntry(ea.action));
    expect(actions.length).toBe(1);
  });

  test('cancel is available on starter movement to Himring (site path Lindon/Elven Shores) against Despair of the Heart', () => {
    // REGRESSION (game mxy49zzw-fvsk28): Himring's printed site path was
    // imported as ["free", "coastal-sea"], so the `$includes: "coastal"`
    // condition never matched and no cancel was offered.
    const himring = pool[HIMRING as string] as SiteCard;
    expect(himring.sitePath).toEqual([RegionType.Free, RegionType.Coastal]);

    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN, LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [GANDALF] }], hand: [DESPAIR_OF_THE_HEART], siteDeck: [RIVENDELL] },
      ],
    });

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const legolasInstance = findCharInstanceId(base, RESOURCE_PLAYER, LEGOLAS);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [...himring.sitePath],
      resolvedSitePathNames: ['Lindon', 'Elven Shores'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Himring',
    });

    const withChain = initiateChain(
      { ...base, phaseState: mhState },
      PLAYER_2,
      { instanceId: mint(), definitionId: DESPAIR_OF_THE_HEART },
      { type: 'permanent-event', targetCharacterId: legolasInstance },
    );

    const constrained = addConstraint(withChain, makeGreatShipConstraint(mint(), companyId, GREAT_SHIP));

    const actions = computeLegalActions(constrained, PLAYER_1)
      .filter(ea => ea.viable && isCancelChainEntry(ea.action));
    expect(actions.length).toBe(2);
  });

  test('cancel-hazard-by-tap is NOT available for an untargeted hazard long-event (Wake of War)', () => {
    // Regression (game mxy49zzw-fvsk28): Wake of War (tw-108) is a hazard
    // long-event with no play-target — it does not target the company or an
    // entity associated with it, so Great Ship cannot cancel it.
    const WAKE_OF_WAR = 'tw-108' as CardDefinitionId;
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN, GANDALF] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [WAKE_OF_WAR], siteDeck: [RIVENDELL] },
      ],
    });

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Coastal, RegionType.Coastal],
      resolvedSitePathNames: ['Anfalas', 'Lindon'],
    });

    const withChain = initiateChain(
      { ...base, phaseState: mhState },
      PLAYER_2,
      { instanceId: mint(), definitionId: WAKE_OF_WAR },
      { type: 'long-event' },
    );
    const constrained = addConstraint(withChain, makeGreatShipConstraint(mint(), companyId, GREAT_SHIP));

    const actions = computeLegalActions(constrained, PLAYER_1)
      .filter(ea => ea.viable && isCancelChainEntry(ea.action));
    expect(actions.length).toBe(0);
  });

  test('cancel-hazard-by-tap IS available against Tidings of Bold Spies declared on the company', () => {
    // Regression: Tidings of Bold Spies (le-143) is "Playable on a company",
    // so the company is its target (CRF 22, Targets) and Great Ship can
    // cancel it. Without its `play-target: company` no cancel was offered.
    const TIDINGS_OF_BOLD_SPIES = 'le-143' as CardDefinitionId;
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN, GANDALF], destinationSite: MORIA }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const aragornInstance = findCharInstanceId(base, RESOURCE_PLAYER, ARAGORN);
    const gandalfInstance = findCharInstanceId(base, RESOURCE_PLAYER, GANDALF);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Coastal, RegionType.Free, RegionType.Coastal],
      resolvedSitePathNames: ['Anfalas', 'Cardolan', 'Lindon'],
      destinationSiteType: SiteType.ShadowHold,
      destinationSiteName: 'Moria',
    });

    const withChain = initiateChain(
      { ...base, phaseState: mhState },
      PLAYER_2,
      { instanceId: mint(), definitionId: TIDINGS_OF_BOLD_SPIES },
      { type: 'short-event', targetCompanyId: companyId },
    );
    const constrained = addConstraint(withChain, makeGreatShipConstraint(mint(), companyId, GREAT_SHIP));

    const actions = computeLegalActions(constrained, PLAYER_1)
      .filter(ea => ea.viable && isCancelChainEntry(ea.action));
    const charIds = actions.map(ea => (ea.action as ActivateGrantedAction).characterId);
    expect(charIds).toHaveLength(2);
    expect(charIds).toContain(aragornInstance);
    expect(charIds).toContain(gandalfInstance);
  });

  test('canceling Tidings of Bold Spies (declared after a canceled creature) negates it, taps the character and creates no combat', () => {
    const TIDINGS_OF_BOLD_SPIES = 'le-143' as CardDefinitionId;
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN, GANDALF], destinationSite: MORIA }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const aragornInstance = findCharInstanceId(base, RESOURCE_PLAYER, ARAGORN);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Coastal, RegionType.Coastal],
      resolvedSitePathNames: ['Anfalas', 'Lindon'],
      destinationSiteType: SiteType.ShadowHold,
      destinationSiteName: 'Moria',
    });

    // A creature already canceled by Great Ship, then Tidings declared on top.
    const withCreature = initiateChain(
      { ...base, phaseState: mhState },
      PLAYER_2,
      { instanceId: mint(), definitionId: CAVE_DRAKE },
      { type: 'creature' },
    );
    const creatureCanceled = {
      ...withCreature,
      chain: {
        ...withCreature.chain!,
        entries: withCreature.chain!.entries.map(e => ({ ...e, negated: true })),
      },
    };
    const withTidings = pushChainEntry(
      creatureCanceled,
      PLAYER_2,
      { instanceId: mint(), definitionId: TIDINGS_OF_BOLD_SPIES },
      { type: 'short-event', targetCompanyId: companyId },
    );
    const sourceId = mint();
    const constrained = addConstraint(withTidings, makeGreatShipConstraint(sourceId, companyId, GREAT_SHIP));

    const offered = computeLegalActions(constrained, PLAYER_1)
      .filter(ea => ea.viable && isCancelChainEntry(ea.action));
    expect(offered).toHaveLength(2);

    const result = dispatch(constrained, {
      type: 'activate-granted-action',
      player: PLAYER_1,
      characterId: aragornInstance,
      sourceCardId: sourceId,
      sourceCardDefinitionId: GREAT_SHIP,
      actionId: 'cancel-chain-entry',
      rollThreshold: 0,
    });

    expectCharStatus(result, RESOURCE_PLAYER, ARAGORN, CardStatus.Tapped);
    const tidingsEntry = result.chain!.entries.find(e => e.card?.definitionId === TIDINGS_OF_BOLD_SPIES);
    expect(tidingsEntry?.negated).toBe(true);

    const resolved = resolveChain(result);
    expect(resolved.chain).toBeNull();
    expect(resolved.combat).toBeNull();
  });

  test('cancel-hazard-by-tap is NOT available when no chain exists', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Coastal, RegionType.Coastal],
      resolvedSitePathNames: ['Anfalas', 'Lindon'],
    });

    const constrained = addConstraint({ ...base, phaseState: mhState }, makeGreatShipConstraint(mint(), companyId, GREAT_SHIP));

    const actions = computeLegalActions(constrained, PLAYER_1)
      .filter(ea => ea.viable && isCancelChainEntry(ea.action));
    expect(actions.length).toBe(0);
  });

  test('dispatching cancel-chain-entry negates chain entry and taps character', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [CAVE_DRAKE], siteDeck: [RIVENDELL] },
      ],
    });

    const aragornInstance = charIdAt(base, RESOURCE_PLAYER);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Coastal, RegionType.Coastal],
      resolvedSitePathNames: ['Anfalas', 'Lindon'],
    });

    const caveDrakeCard = { instanceId: mint(), definitionId: CAVE_DRAKE };
    const withChain = initiateChain(
      { ...base, phaseState: mhState },
      PLAYER_2,
      caveDrakeCard,
      { type: 'creature' },
    );

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const sourceId = mint();
    const constrained = addConstraint(withChain, makeGreatShipConstraint(sourceId, companyId, GREAT_SHIP));

    const result = dispatch(constrained, {
      type: 'activate-granted-action',
      player: PLAYER_1,
      characterId: aragornInstance,
      sourceCardId: sourceId,
      sourceCardDefinitionId: GREAT_SHIP,
      actionId: 'cancel-chain-entry',
      rollThreshold: 0,
    });

    expectCharStatus(result, RESOURCE_PLAYER, ARAGORN, CardStatus.Tapped);
    expect(result.chain!.entries[0].negated).toBe(true);
  });

  test('constraint clears at turn-end via sweepExpired', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });

    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const constrained = addConstraint(base, makeGreatShipConstraint(mint(), companyId, GREAT_SHIP));
    expect(constrained.activeConstraints).toHaveLength(1);

    const swept = sweepExpired(constrained, { kind: 'turn-end' });
    expect(swept.activeConstraints).toHaveLength(0);
  });

  test('Great Ship is discarded after being played (short event)', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [GREAT_SHIP], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const greatShipInstance = handCardId(base, RESOURCE_PLAYER);
    const aragornInstance = charIdAt(base, RESOURCE_PLAYER);

    const nextState = dispatch(base, {
      type: 'play-short-event',
      player: PLAYER_1,
      cardInstanceId: greatShipInstance,
      targetScoutInstanceId: aragornInstance,
    });

    expect(nextState.players[RESOURCE_PLAYER].hand.length).toBe(0);
    expectInDiscardPile(nextState, RESOURCE_PLAYER, greatShipInstance);
  });
});
