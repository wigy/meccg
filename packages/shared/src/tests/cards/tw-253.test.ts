/**
 * @module tw-253.test
 *
 * Card test: Halfling Strength (tw-253)
 * Type: hero-resource-event (short)
 * Effects: play-target character (filter: hobbit) + three play-option DSL effects
 *
 * "Hobbit only. The Hobbit may untap or he may move from wounded status
 *  to well and untapped during his organization phase or he may receive
 *  a +4 modification to one corruption check."
 *
 * The untap / heal options are normal organization-phase plays gated on
 * the hobbit's status. The `corruption-check-boost` option is a reactive
 * play available only while a corruption-check resolution is pending for
 * the targeted hobbit (per CoE "cannot play cards without effect" —
 * without a check to modify, the boost would have no effect).
 *
 * Engine Support:
 * | # | Feature                                  | Status      | Notes                                   |
 * |---|------------------------------------------|-------------|-----------------------------------------|
 * | 1 | Target = hobbit (DSL filter)             | IMPLEMENTED | play-target filter target.race hobbit   |
 * | 2 | Option: untap tapped hobbit              | IMPLEMENTED | play-option apply:set-character-status  |
 * | 3 | Option: heal wounded hobbit              | IMPLEMENTED | play-option apply:set-character-status  |
 * | 4 | Option: +4 corruption check boost        | IMPLEMENTED | play-option apply:add-constraint        |
 * | 5 | Boost only while facing a corruption cc  | IMPLEMENTED | when pending.corruptionCheckTargetsMe   |
 * | 6 | Boost scanned from hand during cc window | IMPLEMENTED | corruptionCheckActions hand scan        |
 * | 7 | Boost applied constraint hits the roll   | IMPLEMENTED | constraint feeds totalModifier          |
 * | 8 | Boost constraint consumed after roll     | IMPLEMENTED | constraint cleared in pending-reducers  |
 * | 9 | Not playable without hobbits             | IMPLEMENTED | no eligible targets → not-playable      |
 * |10 | Not playable on non-hobbits              | IMPLEMENTED | DSL filter excludes non-hobbits         |
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase, reduce, makeMHState,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS, BILBO, FRODO, HALFLING_STRENGTH, GLAMDRING,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
  CardStatus,
  handCardId, charIdAt, dispatch, resolveChain,
  expectCharStatus, expectInDiscardPile, RESOURCE_PLAYER,
  attachHazardToChar, HAZARD_PLAYER,
} from '../test-helpers.js';
import { recomputeDerived } from '../../engine/recompute-derived.js';
import type {
  CardDefinitionId,
  CardInstanceId,
  PlayShortEventAction,
  FreeCouncilPhaseState,
} from '../../index.js';
import { computeLegalActions } from '../../engine/legal-actions/index.js';
import { addConstraint, enqueueResolution } from '../../engine/pending.js';

const DRAGON_SICKNESS = 'td-18' as CardDefinitionId;
const LURE_OF_THE_SENSES = 'tw-60' as CardDefinitionId; // +2 CP corruption card
const LURE_OF_NATURE = 'tw-58' as CardDefinitionId;     // +2 CP corruption card
const LURE_OF_EXPEDIENCE = 'tw-57' as CardDefinitionId; // +2 CP corruption card

describe('Halfling Strength (tw-253)', () => {
  beforeEach(() => resetMint());


  test('organization phase: tapped hobbit offers only the untap option', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [{ defId: BILBO, status: CardStatus.Tapped }] }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const actions = computeLegalActions(base, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction);

    expect(actions.map(a => a.optionId)).toEqual(['untap']);
  });

  test('organization phase: wounded hobbit offers only the heal option', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [{ defId: BILBO, status: CardStatus.Inverted }] }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const actions = computeLegalActions(base, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction);

    expect(actions.map(a => a.optionId)).toEqual(['heal']);
  });

  test('organization phase: healthy untapped hobbit offers no play options (card not playable)', () => {
    // No pending corruption check → boost has no effect. Hobbit is
    // untapped and well → neither untap nor heal has an effect.
    // Per CoE "cannot play cards without effect", the entire card is
    // not playable here.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [BILBO] }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const playActions = computeLegalActions(base, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event');
    expect(playActions).toHaveLength(0);

    const hsInstanceId = handCardId(base, RESOURCE_PLAYER);
    const notPlayable = computeLegalActions(base, PLAYER_1)
      .filter(ea => !ea.viable && ea.action.type === 'not-playable'
        && (ea.action as { cardInstanceId: CardInstanceId }).cardInstanceId === hsInstanceId);
    expect(notPlayable.length).toBeGreaterThan(0);
  });

  test('not playable when player has no hobbits', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [ARAGORN] }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const playActions = computeLegalActions(base, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event');
    expect(playActions).toHaveLength(0);

    const notPlayable = computeLegalActions(base, PLAYER_1)
      .filter(ea => !ea.viable && ea.action.type === 'not-playable'
        && (ea.action as { cardInstanceId: CardInstanceId }).cardInstanceId === handCardId(base, RESOURCE_PLAYER));
    expect(notPlayable.length).toBeGreaterThan(0);
  });

  test('organization phase: only hobbits in a state that needs untap or heal are offered', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{
            site: RIVENDELL,
            characters: [
              // Bilbo untapped + well: no option applies → no action
              BILBO,
              // Frodo tapped: only untap option applies
              { defId: FRODO, status: CardStatus.Tapped },
            ],
          }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const frodoId = charIdAt(base, RESOURCE_PLAYER, 0, 1);
    const actions = computeLegalActions(base, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction);

    expect(actions).toHaveLength(1);
    expect(actions[0].targetCharacterId).toBe(frodoId);
    expect(actions[0].optionId).toBe('untap');
  });

  test('playing untap mode untaps the hobbit and discards the card', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [{ defId: BILBO, status: CardStatus.Tapped }] }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const bilboId = charIdAt(base, RESOURCE_PLAYER);
    const hsInstance = handCardId(base, RESOURCE_PLAYER);

    const state = resolveChain(dispatch(base, {
      type: 'play-short-event',
      player: PLAYER_1,
      cardInstanceId: hsInstance,
      targetCharacterId: bilboId,
      optionId: 'untap',
    }));

    expectCharStatus(state, RESOURCE_PLAYER, BILBO, CardStatus.Untapped);
    expect(state.players[0].hand).toHaveLength(0);
    expectInDiscardPile(state, RESOURCE_PLAYER, hsInstance);
  });

  test('playing heal mode heals wounded hobbit to untapped and discards the card', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [{ defId: BILBO, status: CardStatus.Inverted }] }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const bilboId = charIdAt(base, RESOURCE_PLAYER);
    const hsInstance = handCardId(base, RESOURCE_PLAYER);

    const state = resolveChain(dispatch(base, {
      type: 'play-short-event',
      player: PLAYER_1,
      cardInstanceId: hsInstance,
      targetCharacterId: bilboId,
      optionId: 'heal',
    }));

    expectCharStatus(state, RESOURCE_PLAYER, BILBO, CardStatus.Untapped);
    expect(state.players[0].hand).toHaveLength(0);
    expectInDiscardPile(state, RESOURCE_PLAYER, hsInstance);
  });

  test('site phase: heal option NOT offered even for a wounded hobbit (organization phase only)', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Site,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [{ defId: BILBO, status: CardStatus.Inverted }] }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const healActions = computeLegalActions(base, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction)
      .filter(a => a.optionId === 'heal');
    expect(healActions).toHaveLength(0);
  });

  test('corruption-check-boost is offered only while the targeted hobbit faces a pending corruption check', () => {
    // Halfling Strength in hand; Bilbo untapped and well. Without a
    // pending corruption check the card offers nothing.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [BILBO] }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const bilboId = charIdAt(base, RESOURCE_PLAYER);
    const hsInstance = handCardId(base, RESOURCE_PLAYER);

    // No pending check → no play-short-event action.
    const noneActions = computeLegalActions(base, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event');
    expect(noneActions).toHaveLength(0);

    // Enqueue a pending corruption check on Bilbo. Now the reactive
    // boost play should appear alongside the mandatory roll.
    const withCheck = enqueueResolution(base, {
      source: null,
      actor: PLAYER_1,
      scope: { kind: 'phase', phase: Phase.Organization },
      kind: {
        type: 'corruption-check',
        characterId: bilboId,
        modifier: 0,
        reason: 'test',
        possessions: [],
        transferredItemId: null,
      },
    });

    const reactiveActions = computeLegalActions(withCheck, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction);
    expect(reactiveActions).toHaveLength(1);
    expect(reactiveActions[0].cardInstanceId).toBe(hsInstance);
    expect(reactiveActions[0].targetCharacterId).toBe(bilboId);
    expect(reactiveActions[0].optionId).toBe('corruption-check-boost');
  });

  test('playing corruption-check-boost during a pending check applies the constraint and keeps the check queued', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [BILBO] }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const bilboId = charIdAt(base, RESOURCE_PLAYER);
    const hsInstance = handCardId(base, RESOURCE_PLAYER);

    const withCheck = enqueueResolution(base, {
      source: null,
      actor: PLAYER_1,
      scope: { kind: 'phase', phase: Phase.Organization },
      kind: {
        type: 'corruption-check',
        characterId: bilboId,
        modifier: 0,
        reason: 'test',
        possessions: [],
        transferredItemId: null,
      },
    });

    const state = dispatch(withCheck, {
      type: 'play-short-event',
      player: PLAYER_1,
      cardInstanceId: hsInstance,
      targetCharacterId: bilboId,
      optionId: 'corruption-check-boost',
    });

    // Constraint added.
    expect(state.activeConstraints).toHaveLength(1);
    const constraint = state.activeConstraints[0];
    expect(constraint.kind.type).toBe('check-modifier');
    if (constraint.kind.type === 'check-modifier') {
      expect(constraint.kind.check).toBe('corruption');
      expect(constraint.kind.value).toBe(4);
    }
    // Pending corruption check is still queued.
    expect(state.pendingResolutions).toHaveLength(1);
    expect(state.pendingResolutions[0].kind.type).toBe('corruption-check');
    // Card consumed from hand.
    expect(state.players[0].hand).toHaveLength(0);
    expectInDiscardPile(state, RESOURCE_PLAYER, hsInstance);

    // The next legal corruption-check action now carries the boosted
    // modifier (Bilbo's base +4 plus the freshly-added +4 constraint).
    const nextCheckActions = computeLegalActions(state, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'corruption-check');
    expect(nextCheckActions).toHaveLength(1);
    const checkAction = nextCheckActions[0].action as { corruptionModifier: number };
    expect(checkAction.corruptionModifier).toBe(4 + 4);
  });

  test('corruption-check-boost adds +4 to corruption check modifier', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [BILBO] }],
          hand: [],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const bilboId = charIdAt(base, RESOURCE_PLAYER);

    const boosted = addConstraint(base, {
      source: 'hs-1' as CardInstanceId,
      sourceDefinitionId: HALFLING_STRENGTH,
      scope: { kind: 'until-cleared' },
      target: { kind: 'character', characterId: bilboId },
      kind: { type: 'check-modifier', check: 'corruption', value: 4 },
    });

    const withCheck = enqueueResolution(boosted, {
      source: null,
      actor: PLAYER_1,
      scope: { kind: 'phase', phase: Phase.Organization },
      kind: {
        type: 'corruption-check',
        characterId: bilboId,
        modifier: 0,
        reason: 'test',
        possessions: [],
        transferredItemId: null,
      },
    });

    const checkActions = computeLegalActions(withCheck, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'corruption-check');
    expect(checkActions).toHaveLength(1);
    const checkAction = checkActions[0].action as { corruptionModifier: number };
    // Bilbo has corruptionModifier: 4, plus +4 from constraint = 8
    expect(checkAction.corruptionModifier).toBe(4 + 4);
  });

  test('corruption-check-boost constraint is consumed after corruption check resolves', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [BILBO] }],
          hand: [],
          siteDeck: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const bilboId = charIdAt(base, RESOURCE_PLAYER);

    const boosted = addConstraint(base, {
      source: 'hs-1' as CardInstanceId,
      sourceDefinitionId: HALFLING_STRENGTH,
      scope: { kind: 'until-cleared' },
      target: { kind: 'character', characterId: bilboId },
      kind: { type: 'check-modifier', check: 'corruption', value: 4 },
    });

    const withCheck = enqueueResolution(boosted, {
      source: null,
      actor: PLAYER_1,
      scope: { kind: 'phase', phase: Phase.Organization },
      kind: {
        type: 'corruption-check',
        characterId: bilboId,
        modifier: 0,
        reason: 'test',
        possessions: [],
        transferredItemId: null,
      },
    });

    // Force a high roll so the check passes
    const stateWithCheat = { ...withCheck, cheatRollTotal: 12 };

    const checkActions = computeLegalActions(stateWithCheat, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'corruption-check');
    expect(checkActions).toHaveLength(1);

    const state = dispatch(stateWithCheat, checkActions[0].action);
    expect(state.activeConstraints.filter(c => c.kind.type === 'check-modifier')).toHaveLength(0);
  });

  test('corruption-check-boost is offered while a hazard forcing the check still sits unresolved on the chain (CoE 9.3.2 / CRF22 Annotation 1-2)', () => {
    // Regression: Dragon-sickness (td-18) declares "Character makes a
    // corruption check modified by -1" as its play-target `cost` — the check
    // is only converted into an actual pending-resolution once the hazard's
    // chain entry resolves (chain-reducer.ts resolveEntry). But CoE 9.3.2
    // and CRF22 Annotation 1-2 say a dice-rolling action may be targeted by
    // other actions declared in the SAME chain of effects that declared it,
    // before it resolves. A player holding Halfling Strength must therefore
    // be offered its `corruption-check-boost` option for the hobbit targeted
    // by Dragon-sickness while that hazard is still undeclared-but-unresolved
    // on the chain, not only after it resolves into a real pending check.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [{ defId: BILBO, items: [GLAMDRING] }] }],
          hand: [HALFLING_STRENGTH],
          siteDeck: [MORIA],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [DRAGON_SICKNESS],
          siteDeck: [MINAS_TIRITH],
        },
      ],
    });
    const mhGameState = { ...base, phaseState: makeMHState() };
    const bilboId = charIdAt(mhGameState, RESOURCE_PLAYER);
    const hsInstance = handCardId(mhGameState, RESOURCE_PLAYER);
    const dsCard = mhGameState.players[1].hand[0];

    const viablePlays = computeLegalActions(mhGameState, PLAYER_2)
      .filter(ea => ea.viable && ea.action.type === 'play-hazard'
        && ea.action.cardInstanceId === dsCard.instanceId);
    expect(viablePlays.length).toBe(1);

    const playResult = reduce(mhGameState, viablePlays[0].action);
    expect(playResult.error).toBeUndefined();

    // The chain entry for Dragon-sickness has not resolved yet — there is
    // no `corruption-check` pending resolution in state.pendingResolutions.
    expect(playResult.state.chain).not.toBeNull();
    expect(playResult.state.pendingResolutions.filter(r => r.kind.type === 'corruption-check')).toHaveLength(0);

    const boostActions = computeLegalActions(playResult.state, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction)
      .filter(a => a.cardInstanceId === hsInstance && a.optionId === 'corruption-check-boost');

    expect(boostActions).toHaveLength(1);
    expect(boostActions[0].targetCharacterId).toBe(bilboId);
  });

  test('Free Council: corruption-check-boost is offered during the phase\'s own pending check window (CoE 10.3.i)', () => {
    // Regression: the Free Council endgame corruption-check window tracks its
    // own `pendingCheck` in phaseState instead of the generic pending-resolution
    // queue, so reactive short-event scans (which only consulted the queue)
    // never offered Halfling Strength's boost here even though CoE 10.3.i
    // explicitly grants "actions that would reduce a character's corruption
    // point total" during these end-of-game checks.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.FreeCouncil,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [BILBO] }], hand: [HALFLING_STRENGTH], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const bilboId = charIdAt(base, RESOURCE_PLAYER);
    const hsInstance = handCardId(base, RESOURCE_PLAYER);

    const fcState: FreeCouncilPhaseState = {
      phase: Phase.FreeCouncil,
      tiebreaker: false,
      step: 'corruption-checks',
      currentPlayer: PLAYER_1,
      checkedCharacters: [],
      firstPlayerDone: false,
      pendingCheck: {
        characterId: bilboId,
        corruptionPoints: 0,
        corruptionModifier: 0,
        possessions: [],
        need: 1,
        explanation: 'test',
        supportCount: 0,
      },
    };
    const state = { ...base, phaseState: fcState };

    const boostActions = computeLegalActions(state, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-short-event')
      .map(ea => ea.action as PlayShortEventAction)
      .filter(a => a.optionId === 'corruption-check-boost');

    expect(boostActions).toHaveLength(1);
    expect(boostActions[0].cardInstanceId).toBe(hsInstance);
    expect(boostActions[0].targetCharacterId).toBe(bilboId);
  });

  test('Free Council: declaring a check with no eligible supporter still opens the window for a reactive resource play (regression)', () => {
    // Regression: handleDeclareCorruptionCheck used to resolve the check
    // immediately whenever no company mate could tap for +1 support, closing
    // the window before a lone hobbit's Halfling Strength could ever be played.
    // Bilbo carries three Lures (CP 6 vs his +4 check modifier) so his check
    // can actually fail — a check that cannot fail resolves immediately with
    // no window at all.
    const built = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.FreeCouncil,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [BILBO] }], hand: [HALFLING_STRENGTH], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    let base = attachHazardToChar(built, RESOURCE_PLAYER, BILBO, LURE_OF_THE_SENSES, HAZARD_PLAYER);
    base = attachHazardToChar(base, RESOURCE_PLAYER, BILBO, LURE_OF_EXPEDIENCE, HAZARD_PLAYER);
    base = recomputeDerived(attachHazardToChar(base, RESOURCE_PLAYER, BILBO, LURE_OF_NATURE, HAZARD_PLAYER));
    const bilboId = charIdAt(base, RESOURCE_PLAYER);

    const fcState: FreeCouncilPhaseState = {
      phase: Phase.FreeCouncil,
      tiebreaker: false,
      step: 'corruption-checks',
      currentPlayer: PLAYER_1,
      checkedCharacters: [],
      firstPlayerDone: false,
      pendingCheck: null,
    };
    const state = { ...base, phaseState: fcState };

    const declareAction = computeLegalActions(state, PLAYER_1)
      .find(ea => ea.viable && ea.action.type === 'corruption-check');
    expect(declareAction).toBeDefined();

    const afterDeclare = dispatch(state, declareAction!.action);
    const afterFc = afterDeclare.phaseState as FreeCouncilPhaseState;
    expect(afterFc.pendingCheck).not.toBeNull();
    expect(afterFc.pendingCheck?.characterId).toBe(bilboId);
  });
});
