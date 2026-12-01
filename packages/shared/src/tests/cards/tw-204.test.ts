/**
 * @module tw-204.test
 *
 * Card test: Concealment (tw-204)
 * Type: hero-resource-event (short)
 * Effects: 1 (cancel-attack: tap a scout to cancel one attack)
 *
 * "Scout only. Tap scout to cancel one attack against his company."
 *
 * Engine Support:
 * | # | Feature                                   | Status      | Notes                               |
 * |---|-------------------------------------------|-------------|-------------------------------------|
 * | 1 | cancel-attack during assign-strikes       | IMPLEMENTED | combat legal actions + reducer       |
 * | 2 | Requires untapped scout in company        | IMPLEMENTED | legal action filter                  |
 * | 3 | Taps scout as cost                        | IMPLEMENTED | reducer taps character               |
 * | 4 | Discards Concealment from hand            | IMPLEMENTED | reducer moves card to discard        |
 * | 5 | Cancels combat (nullifies state.combat)   | IMPLEMENTED | reducer sets combat to null          |
 * | 6 | Creature moves to attacker's discard      | IMPLEMENTED | reducer handles creature cleanup     |
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS, GIMLI, BILBO, GOLLUM,
  ORC_PATROL, CONCEALMENT, ASSASSIN, GATES_OF_MORNING,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
  pool, viableActions,
  makeMHState,
  playCreatureHazardAndResolve,
  CardStatus,
  handCardId, companyIdAt, dispatch, expectCharStatus, expectInDiscardPile,
  resolveChain, RESOURCE_PLAYER, HAZARD_PLAYER,
  buildSitePhaseState, setupAutoAttackStep, attachAllyToChar, findCharInstanceId, addCardInPlay,
} from '../test-helpers.js';
import type { CancelAttackAction, CardDefinitionId } from '../../index.js';
import { RegionType, SiteType, describeAction } from '../../index.js';
import { computeLegalActions } from '../../index.js';
import { resolveInstanceId } from '../../types/state.js';

const MORE_ALERT_THAN_MOST = 'dm-150' as CardDefinitionId;

describe('Concealment (tw-204)', () => {
  beforeEach(() => resetMint());


  test('cancel-attack action is available when defending company has untapped scout and Concealment in hand', () => {
    // Aragorn has the scout skill and is untapped.
    // Set up M/H phase with a creature attack against P1's company.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [CONCEALMENT], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ORC_PATROL], siteDeck: [RIVENDELL] },
      ],
    });

    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    });
    const stateAtMH = { ...base, phaseState: mhState };

    // P2 plays Orc-patrol creature against P1's company
    const orcPatrolId = handCardId(stateAtMH, HAZARD_PLAYER);
    const targetCompanyId = companyIdAt(stateAtMH, RESOURCE_PLAYER);
    const combatState = playCreatureHazardAndResolve(
      stateAtMH, PLAYER_2, orcPatrolId, targetCompanyId,
      { method: 'region-type', value: 'wilderness' },
    );

    // Combat should be active
    expect(combatState.combat).toBeDefined();
    expect(combatState.combat!.phase).toBe('assign-strikes');

    // P1 (defending player) should have a cancel-attack action
    const cancelActions = viableActions(combatState, PLAYER_1, 'cancel-attack');
    expect(cancelActions.length).toBe(1);
    const cancelAction = cancelActions[0].action as CancelAttackAction;
    expect(cancelAction.cardInstanceId).toBe(handCardId(combatState, RESOURCE_PLAYER));
  });

  test('executing cancel-attack taps scout, discards card, and cancels combat via chain', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [CONCEALMENT], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ORC_PATROL], siteDeck: [RIVENDELL] },
      ],
    });

    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    });
    const stateAtMH = { ...base, phaseState: mhState };

    const orcPatrolId = handCardId(stateAtMH, HAZARD_PLAYER);
    const targetCompanyId = companyIdAt(stateAtMH, RESOURCE_PLAYER);
    const combatState = playCreatureHazardAndResolve(
      stateAtMH, PLAYER_2, orcPatrolId, targetCompanyId,
      { method: 'region-type', value: 'wilderness' },
    );

    // Execute cancel-attack — initiates a chain rather than immediately canceling
    const cancelActions = viableActions(combatState, PLAYER_1, 'cancel-attack');
    expect(cancelActions.length).toBe(1);
    const declared = dispatch(combatState, cancelActions[0].action);

    // Chain should be active (opponent has priority to respond); combat still active
    expect(declared.chain).not.toBeNull();
    expect(declared.combat).not.toBeNull();

    // Aragorn should already be tapped (cost paid at declaration)
    expectCharStatus(declared, RESOURCE_PLAYER, ARAGORN, CardStatus.Tapped);

    // Concealment should already be in the discard pile (short-events go to
    // discard at play time; the chain holds only a reference).
    expect(declared.players[0].hand).toHaveLength(0);
    expectInDiscardPile(declared, RESOURCE_PLAYER, CONCEALMENT);

    // Resolve the chain by passing priority twice
    const after = resolveChain(declared);

    // Combat should now be canceled
    expect(after.combat).toBeNull();
    expect(after.chain).toBeNull();

    // Creature should be in attacker's (P2) discard pile
    expectInDiscardPile(after, HAZARD_PLAYER, ORC_PATROL);
    expect(after.players[1].cardsInPlay.find(c => c.definitionId === ORC_PATROL)).toBeUndefined();
  });

  test('cancel-attack is NOT available when there is no scout in the company', () => {
    // Gimli has warrior/diplomat — no scout skill.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [GIMLI] }], hand: [CONCEALMENT], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ORC_PATROL], siteDeck: [RIVENDELL] },
      ],
    });

    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    });
    const stateAtMH = { ...base, phaseState: mhState };

    const orcPatrolId = handCardId(stateAtMH, HAZARD_PLAYER);
    const targetCompanyId = companyIdAt(stateAtMH, RESOURCE_PLAYER);
    const combatState = playCreatureHazardAndResolve(
      stateAtMH, PLAYER_2, orcPatrolId, targetCompanyId,
      { method: 'region-type', value: 'wilderness' },
    );

    expect(combatState.combat).toBeDefined();
    const cancelActions = viableActions(combatState, PLAYER_1, 'cancel-attack');
    expect(cancelActions).toHaveLength(0);
  });

  test('cancel-attack is NOT available when the scout is tapped', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: MORIA, characters: [{ defId: ARAGORN, status: CardStatus.Tapped }] }],
          hand: [CONCEALMENT],
          siteDeck: [MINAS_TIRITH],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ORC_PATROL], siteDeck: [RIVENDELL] },
      ],
    });

    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    });
    const stateAtMH = { ...base, phaseState: mhState };

    const orcPatrolId = handCardId(stateAtMH, HAZARD_PLAYER);
    const targetCompanyId = companyIdAt(stateAtMH, RESOURCE_PLAYER);
    const combatState = playCreatureHazardAndResolve(
      stateAtMH, PLAYER_2, orcPatrolId, targetCompanyId,
      { method: 'region-type', value: 'wilderness' },
    );

    expect(combatState.combat).toBeDefined();
    const cancelActions = viableActions(combatState, PLAYER_1, 'cancel-attack');
    expect(cancelActions).toHaveLength(0);
  });

  test('Concealment is NOT playable during the long-event phase (no attack)', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.LongEvent,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [CONCEALMENT], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });

    const actions = computeLegalActions(state, PLAYER_1);
    const shortEventActions = actions.filter(a => a.action.type === 'play-short-event');
    expect(shortEventActions).toHaveLength(0);

    // Concealment should be marked not-playable
    const notPlayable = actions.filter(a => a.action.type === 'not-playable');
    expect(notPlayable.length).toBeGreaterThan(0);
  });

  test('cancel-attack action description names card and scout for opponent notification', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [CONCEALMENT], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ORC_PATROL], siteDeck: [RIVENDELL] },
      ],
    });

    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    });
    const stateAtMH = { ...base, phaseState: mhState };

    const orcPatrolId = handCardId(stateAtMH, HAZARD_PLAYER);
    const targetCompanyId = companyIdAt(stateAtMH, RESOURCE_PLAYER);
    const combatState = playCreatureHazardAndResolve(
      stateAtMH, PLAYER_2, orcPatrolId, targetCompanyId,
      { method: 'region-type', value: 'wilderness' },
    );

    const cancelActions = viableActions(combatState, PLAYER_1, 'cancel-attack');
    expect(cancelActions.length).toBe(1);

    // describeAction should mention both the card name and the scout name
    // so the opponent notification is informative (bug: cards just disappeared)
    const instLookup = (id: string) => resolveInstanceId(combatState, id as never);
    const desc = describeAction(cancelActions[0].action, pool, instLookup);
    expect(desc).toContain('Cancel attack');
    expect(desc).toContain('Concealment');
    expect(desc).toContain('Aragorn');
  });

  test('multiple scouts in company generate one cancel-attack action per scout', () => {
    // Aragorn (scout) and Bilbo (scout) are both untapped — two distinct cancel-attack actions expected.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN, BILBO] }], hand: [CONCEALMENT], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ORC_PATROL], siteDeck: [RIVENDELL] },
      ],
    });

    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    });
    const stateAtMH = { ...base, phaseState: mhState };

    const orcPatrolId = handCardId(stateAtMH, HAZARD_PLAYER);
    const targetCompanyId = companyIdAt(stateAtMH, RESOURCE_PLAYER);
    const combatState = playCreatureHazardAndResolve(
      stateAtMH, PLAYER_2, orcPatrolId, targetCompanyId,
      { method: 'region-type', value: 'wilderness' },
    );

    expect(combatState.combat).toBeDefined();
    const cancelActions = viableActions(combatState, PLAYER_1, 'cancel-attack');
    expect(cancelActions).toHaveLength(2);

    const scoutIds = cancelActions.map(a => (a.action as CancelAttackAction).scoutInstanceId);
    expect(new Set(scoutIds).size).toBe(2);
  });

  test('cancel-attack is NOT available to the attacking player', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [CONCEALMENT], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ORC_PATROL], siteDeck: [RIVENDELL] },
      ],
    });

    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    });
    const stateAtMH = { ...base, phaseState: mhState };

    const orcPatrolId = handCardId(stateAtMH, HAZARD_PLAYER);
    const targetCompanyId = companyIdAt(stateAtMH, RESOURCE_PLAYER);
    const combatState = playCreatureHazardAndResolve(
      stateAtMH, PLAYER_2, orcPatrolId, targetCompanyId,
      { method: 'region-type', value: 'wilderness' },
    );

    expect(combatState.combat).toBeDefined();
    // P2 is the attacker — should have no cancel-attack actions
    const cancelActions = viableActions(combatState, PLAYER_2, 'cancel-attack');
    expect(cancelActions).toHaveLength(0);
  });

  // Regression: bug report — cancel-attack must go via a chain of effects so
  // that the opponent has a window to respond (e.g. with a hazard that
  // cancels the cancellation). Previously Concealment immediately nulled
  // out state.combat, bypassing the chain entirely.
  test('cancel-attack declaration initiates a chain and gives opponent priority to respond', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [CONCEALMENT], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ORC_PATROL], siteDeck: [RIVENDELL] },
      ],
    });

    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    });
    const stateAtMH = { ...base, phaseState: mhState };

    const orcPatrolId = handCardId(stateAtMH, HAZARD_PLAYER);
    const targetCompanyId = companyIdAt(stateAtMH, RESOURCE_PLAYER);
    const combatState = playCreatureHazardAndResolve(
      stateAtMH, PLAYER_2, orcPatrolId, targetCompanyId,
      { method: 'region-type', value: 'wilderness' },
    );

    const cancelActions = viableActions(combatState, PLAYER_1, 'cancel-attack');
    const declared = dispatch(combatState, cancelActions[0].action);

    // A chain is now active with the Concealment entry.
    expect(declared.chain).not.toBeNull();
    expect(declared.chain!.entries).toHaveLength(1);
    expect(declared.chain!.entries[0].card?.definitionId).toBe(CONCEALMENT);
    expect(declared.chain!.entries[0].declaredBy).toBe(PLAYER_1);

    // Combat is still active while the chain is declaring — the opponent
    // must be given a chance to respond before combat is cancelled.
    expect(declared.combat).not.toBeNull();

    // The opponent (attacker, P2) has chain priority, not the declarer.
    expect(declared.chain!.priority).toBe(PLAYER_2);
  });

  test('single scout in company generates one cancel-attack action with scoutInstanceId set', () => {
    // Regression: with exactly one eligible scout, the engine must still emit scoutInstanceId
    // so the UI knows which character to highlight before the player commits the action.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN, GIMLI] }], hand: [CONCEALMENT], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ORC_PATROL], siteDeck: [RIVENDELL] },
      ],
    });

    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    });
    const stateAtMH = { ...base, phaseState: mhState };

    const orcPatrolId = handCardId(stateAtMH, HAZARD_PLAYER);
    const targetCompanyId = companyIdAt(stateAtMH, RESOURCE_PLAYER);
    const combatState = playCreatureHazardAndResolve(
      stateAtMH, PLAYER_2, orcPatrolId, targetCompanyId,
      { method: 'region-type', value: 'wilderness' },
    );

    expect(combatState.combat).toBeDefined();
    const cancelActions = viableActions(combatState, PLAYER_1, 'cancel-attack');
    // Only Aragorn is a scout; Gimli is not — exactly one cancel-attack action expected
    expect(cancelActions).toHaveLength(1);
    const action = cancelActions[0].action as CancelAttackAction;
    // scoutInstanceId must be set so the UI can highlight the scout before dispatch
    expect(action.scoutInstanceId).toBeDefined();
  });

  test('cancel-attack with scoutInstanceId offered during site-phase automatic attack', () => {
    // Regression: scouts must be highlighted when Concealment is played against a
    // site automatic attack, not only against M/H creature attacks.
    const state = buildSitePhaseState({
      site: MORIA,
      characters: [ARAGORN, BILBO],
      hand: [CONCEALMENT],
    });

    const readyState = setupAutoAttackStep(state);
    const afterPass = dispatch(readyState, { type: 'pass', player: PLAYER_1 });

    expect(afterPass.combat).toBeDefined();
    const cancelActions = viableActions(afterPass, PLAYER_1, 'cancel-attack');
    // Both Aragorn and Bilbo are scouts — two actions expected, each with scoutInstanceId
    expect(cancelActions).toHaveLength(2);
    const scoutIds = cancelActions.map(a => (a.action as CancelAttackAction).scoutInstanceId);
    expect(scoutIds.every(id => id !== undefined)).toBe(true);
    expect(new Set(scoutIds).size).toBe(2);
  });

  // Regression: bug report — Gollum (a scout ally, tw-246) attached to a
  // non-scout character (Gimli) should still let his bearer's company play
  // Concealment, per CoE rule 2.V.2.2 ("Allies are ... treated as characters
  // for the purposes of ... 'skill only' cards or effects"). Previously the
  // cancel-attack legal-action scan only checked `company.characters` for
  // the required skill, ignoring allies entirely.
  test('cancel-attack is available via a scout ally (Gollum) even when no character in the company is a scout', () => {
    const state = buildSitePhaseState({
      site: MORIA,
      characters: [GIMLI],
      hand: [CONCEALMENT],
    });
    const withGollum = attachAllyToChar(state, RESOURCE_PLAYER, GIMLI, GOLLUM);

    const readyState = setupAutoAttackStep(withGollum);
    const afterPass = dispatch(readyState, { type: 'pass', player: PLAYER_1 });

    expect(afterPass.combat).toBeDefined();
    const cancelActions = viableActions(afterPass, PLAYER_1, 'cancel-attack');
    expect(cancelActions).toHaveLength(1);
    const action = cancelActions[0].action as CancelAttackAction;
    expect(action.scoutInstanceId).toBeDefined();

    // Executing the action should tap Gollum (not Gimli, who lacks scout).
    const declared = dispatch(afterPass, action);
    const gimliId = findCharInstanceId(declared, RESOURCE_PLAYER, GIMLI);
    const gimliData = declared.players[0].characters[gimliId];
    expect(gimliData.status).toBe(CardStatus.Untapped);
    expect(gimliData.allies[0]?.status).toBe(CardStatus.Tapped);
  });
  test('against Assassin under More Alert than Most, cancels only one of its three attacks', () => {
    // Bug report mwp23igb-21edou: with More Alert than Most and Gates of
    // Morning in play, Concealment canceled all three Assassin attacks. The
    // "-2 strikes, minimum 1" applies per attack (each stays at 1 strike),
    // and Concealment cancels only "one attack against his company".
    const built = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN, GIMLI] }], hand: [CONCEALMENT], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ASSASSIN], siteDeck: [RIVENDELL] },
      ],
    });
    const base = addCardInPlay(addCardInPlay(built, HAZARD_PLAYER, MORE_ALERT_THAN_MOST), HAZARD_PLAYER, GATES_OF_MORNING);
    const mhState = makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: [RegionType.Wilderness],
      resolvedSitePathNames: ['Hithaeglir'],
      destinationSiteType: SiteType.FreeHold,
      destinationSiteName: 'Minas Tirith',
    });
    const stateAtMH = { ...base, phaseState: mhState };

    const assassinId = handCardId(stateAtMH, HAZARD_PLAYER);
    const targetCompanyId = companyIdAt(stateAtMH, RESOURCE_PLAYER);
    const combatState = playCreatureHazardAndResolve(
      stateAtMH, PLAYER_2, assassinId, targetCompanyId,
      { method: 'site-type', value: 'free-hold' },
    );
    expect(combatState.combat).not.toBeNull();
    expect(combatState.combat!.multiAttackCount).toBe(3);
    expect(combatState.combat!.strikesTotal).toBe(3);

    const cancelActions = viableActions(combatState, PLAYER_1, 'cancel-attack');
    expect(cancelActions.length).toBe(1);
    const after = resolveChain(dispatch(combatState, cancelActions[0].action));

    // Only one attack canceled — two Assassin attacks remain.
    expect(after.combat).not.toBeNull();
    expect(after.combat!.multiAttackCount).toBe(2);
    expect(after.combat!.strikesTotal).toBe(2);
    expect(after.players[1].discardPile.find(c => c.definitionId === ASSASSIN)).toBeUndefined();
  });
});
