/**
 * @module dm-82.test
 *
 * Card test: The Reach of Ulmo (dm-82)
 * Type: hazard-event (permanent), non-unique.
 *
 * Text: "The roll required to move between adjacent Under-deeps sites is
 * increased by 2. In addition, cancels the effects of Great Ship and Ford.
 * May be played when an Under-deeps site is revealed as a new site card
 * (before the roll is made). Discard when any play deck is exhausted or when
 * an Under-deeps site is reached from another Under-deeps site or at the end
 * of the turn after Great Ship or Ford was played. Cannot be duplicated."
 *
 * | # | Rule                                                   | Mechanism                                                                 |
 * |---|--------------------------------------------------------|---------------------------------------------------------------------------|
 * | 1 | Under-deeps movement roll +2                           | `under-deeps-roll-modifier` value -2, scope all-companies (environment)   |
 * | 2 | Cancels the effects of Great Ship and Ford             | `cancel-card-effects` ["Great Ship", "Ford"] (granted action / keying constraint suppressed) |
 * | 3 | Playable on Under-deeps reveal, before the roll        | `play-window` movement-hazard / under-deeps-roll — hazard player's pre-roll window; roll re-evaluated when made |
 * | 4 | Discard when any play deck is exhausted                | `on-event: play-deck-exhausted` self-discard                              |
 * | 5 | Discard when Under-deeps reached from Under-deeps      | `on-event: company-arrives-at-site` self-discard, `origin`/`site` keywords |
 * | 6 | Discard at end of turn after Great Ship/Ford played    | `on-event: end-of-turn` self-discard, `playedThisTurn` condition          |
 * | 7 | Cannot be duplicated                                   | `duplication-limit` scope game                                            |
 *
 * Fixtures: The Drowning-deeps (ba-89) ↔ The Under-vaults (ba-103) are
 * adjacent Under-deeps sites (roll 8); Blue Mountain Dwarf-hold (tw-377) is a
 * surface site adjacent to The Drowning-deeps (roll 13); Mount Gram (tw-415) is
 * the surface site of The Under-vaults.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, makeMHState, addCardInPlay, mint,
  reduce, dispatch, resolveChain, viableActions, viableFor,
  findHandCardId, companyIdAt, findCharInstanceId, makeGreatShipConstraint, isGrantedAction,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  Phase, ARAGORN, GANDALF, LEGOLAS, CAVE_DRAKE, TOM_TUMA,
  LORIEN, MINAS_TIRITH, RIVENDELL, EDHELLOND, BANDIT_LAIR,
} from '../test-helpers.js';
import { MovementType, RegionType, SiteType } from '../../types/common.js';
import { computeLegalActions } from '../../engine/legal-actions/index.js';
import { addConstraint } from '../../engine/pending.js';
import { initiateChain } from '../../engine/chain-reducer.js';
import type { CardDefinitionId, GameState, MovementHazardPhaseState, PlayHazardAction, EndOfTurnPhaseState } from '../../index.js';

const REACH_OF_ULMO = 'dm-82' as CardDefinitionId;
const SECRET_WAYS = 'dm-157' as CardDefinitionId;
const GREAT_SHIP = 'tw-248' as CardDefinitionId;
const FORD = 'tw-242' as CardDefinitionId;
const DROWNING_DEEPS = 'ba-89' as CardDefinitionId;   // Under-deeps; Under-vaults (8), Blue Mountain Dwarf-hold (13)
const UNDER_VAULTS = 'ba-103' as CardDefinitionId;    // Under-deeps; Drowning-deeps (8), Mount Gram (0)
const BLUE_MOUNTAIN_DWARF_HOLD = 'tw-377' as CardDefinitionId; // surface
const MOUNT_GRAM = 'tw-415' as CardDefinitionId;      // surface

function reachInPlay(state: GameState): boolean {
  return state.players.some(p => p.cardsInPlay.some(c => c.definitionId === REACH_OF_ULMO));
}

function inDiscard(state: GameState, idx: 0 | 1): boolean {
  return state.players[idx].discardPile.some(c => c.definitionId === REACH_OF_ULMO);
}

/** Reveal-new-site state: Aragorn's company moves `from` → `to`. */
function revealState(opts: {
  from?: CardDefinitionId;
  to?: CardDefinitionId;
  hazardHand?: CardDefinitionId[];
  reachInPlay?: boolean;
  secretWays?: boolean;
}): GameState {
  let state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: opts.from ?? DROWNING_DEEPS, characters: [ARAGORN], destinationSite: opts.to ?? UNDER_VAULTS }],
        hand: [],
        siteDeck: [],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: opts.hazardHand ?? [], siteDeck: [] },
    ],
  });
  if (opts.reachInPlay) state = addCardInPlay(state, HAZARD_PLAYER, REACH_OF_ULMO);
  if (opts.secretWays) state = addCardInPlay(state, RESOURCE_PLAYER, SECRET_WAYS);
  return { ...state, phaseState: makeMHState({ step: 'reveal-new-site', siteRevealed: false }) };
}

function declareUnderDeeps(state: GameState): GameState {
  return dispatch(state, { type: 'declare-path', player: PLAYER_1, movementType: MovementType.UnderDeeps });
}

function mh(state: GameState): MovementHazardPhaseState {
  return state.phaseState as MovementHazardPhaseState;
}

/** Make the Under-deeps roll with a fixed 2d6 total. */
function rollWith(state: GameState, total: number): GameState {
  return dispatch({ ...state, cheatRollTotal: total }, { type: 'under-deeps-roll', player: PLAYER_1 });
}

describe('The Reach of Ulmo (dm-82)', () => {
  beforeEach(() => resetMint());

  // ─── Rule 1: Under-deeps movement roll increased by 2 ──────────────────────

  test('in play, the roll to move between adjacent Under-deeps sites rises by 2 (8 → 10)', () => {
    const declared = declareUnderDeeps(revealState({ reachInPlay: true }));
    expect(mh(declared).step).toBe('under-deeps-roll');
    expect(mh(declared).underDeepsRollRequired).toBe(10);

    // A 9 now fails — the company stays where it is.
    const failed = rollWith(declared, 9);
    expect(failed.players[0].companies[0].destinationSite).toBeNull();
    // A 10 succeeds — the company keeps its destination.
    const passed = rollWith(declared, 10);
    expect(passed.players[0].companies[0].destinationSite?.definitionId).toBe(UNDER_VAULTS);
  });

  test('negative control: without it the required roll is the printed 8', () => {
    const declared = declareUnderDeeps(revealState({}));
    expect(mh(declared).underDeepsRollRequired).toBe(8);
  });

  test('stacks with Secret Ways (8 - 4 + 2 = 6)', () => {
    const declared = declareUnderDeeps(revealState({ reachInPlay: true, secretWays: true }));
    expect(mh(declared).underDeepsRollRequired).toBe(6);
  });

  // ─── Rule 3: playable when an Under-deeps site is revealed, before the roll ─

  test('pre-roll window: hazard player may play it before the roll; the resource player waits', () => {
    const declared = declareUnderDeeps(revealState({ hazardHand: [REACH_OF_ULMO] }));
    expect(mh(declared).step).toBe('under-deeps-roll');
    expect(mh(declared).underDeepsRollRequired).toBe(8);

    const reachId = findHandCardId(declared, HAZARD_PLAYER, REACH_OF_ULMO);
    const hazardActions = viableFor(declared, PLAYER_2).map(ea => ea.action);
    expect(hazardActions.some(a => a.type === 'play-hazard' && a.cardInstanceId === reachId)).toBe(true);
    expect(hazardActions.some(a => a.type === 'pass')).toBe(true);
    // The roll is not made until the hazard player has acted.
    expect(viableFor(declared, PLAYER_1)).toHaveLength(0);
  });

  test('played before the roll, it enters play, counts against the hazard limit and raises that very roll', () => {
    const declared = declareUnderDeeps(revealState({ hazardHand: [REACH_OF_ULMO] }));
    const reachId = findHandCardId(declared, HAZARD_PLAYER, REACH_OF_ULMO);
    const play = viableActions(declared, PLAYER_2, 'play-hazard')
      .map(ea => ea.action as PlayHazardAction)
      .find(a => a.cardInstanceId === reachId)!;

    const played = resolveChain(dispatch(declared, play));
    expect(played.chain).toBeNull();
    expect(reachInPlay(played)).toBe(true);
    expect(mh(played).step).toBe('under-deeps-roll');
    expect(mh(played).hazardsPlayedThisCompany).toBe(1);

    // Window closed: only the roll remains.
    expect(viableFor(played, PLAYER_2)).toHaveLength(0);
    expect(viableFor(played, PLAYER_1).map(ea => ea.action.type)).toEqual(['under-deeps-roll']);

    // The roll is evaluated with the +2: a 9 (enough for the printed 8) fails.
    const failed = rollWith(played, 9);
    expect(failed.players[0].companies[0].destinationSite).toBeNull();
    const passed = rollWith(played, 10);
    expect(passed.players[0].companies[0].destinationSite?.definitionId).toBe(UNDER_VAULTS);
    // The pre-roll play is charged against the hazard limit once it is set.
    expect(mh(passed).hazardsPlayedThisCompany).toBe(1);
  });

  test('declining the window lets the roll go ahead at the unmodified value', () => {
    const declared = declareUnderDeeps(revealState({ hazardHand: [REACH_OF_ULMO] }));
    const declined = dispatch(declared, { type: 'pass', player: PLAYER_2 });
    expect(mh(declined).underDeepsPreRollWindowClosed).toBe(true);
    expect(viableFor(declined, PLAYER_1).map(ea => ea.action.type)).toEqual(['under-deeps-roll']);
    const passed = rollWith(declined, 8);
    expect(passed.players[0].companies[0].destinationSite?.definitionId).toBe(UNDER_VAULTS);
    expect(passed.players[HAZARD_PLAYER].hand.some(c => c.definitionId === REACH_OF_ULMO)).toBe(true);
  });

  test('no pre-roll window when the revealed new site is a surface site', () => {
    // Drowning-deeps → Blue Mountain Dwarf-hold still needs a roll (13), but the
    // new site is not an Under-deeps site.
    const declared = declareUnderDeeps(revealState({ to: BLUE_MOUNTAIN_DWARF_HOLD, hazardHand: [REACH_OF_ULMO] }));
    expect(mh(declared).step).toBe('under-deeps-roll');
    expect(viableFor(declared, PLAYER_2)).toHaveLength(0);
    expect(viableFor(declared, PLAYER_1).map(ea => ea.action.type)).toEqual(['under-deeps-roll']);
    const result = reduce(declared, { type: 'pass', player: PLAYER_2 });
    expect(result.error).toBeDefined();
  });

  test('also playable as an ordinary hazard during the play-hazards step', () => {
    const state = revealState({ hazardHand: [REACH_OF_ULMO] });
    const atPlayHazards = { ...state, phaseState: makeMHState({ step: 'play-hazards' }) };
    const reachId = findHandCardId(atPlayHazards, HAZARD_PLAYER, REACH_OF_ULMO);
    const plays = viableActions(atPlayHazards, PLAYER_2, 'play-hazard')
      .filter(ea => (ea.action as PlayHazardAction).cardInstanceId === reachId);
    expect(plays.length).toBeGreaterThan(0);
  });

  // ─── Rule 7: cannot be duplicated ──────────────────────────────────────────

  test('cannot be duplicated — not offered in the pre-roll window or the play-hazards step while one is in play', () => {
    const declared = declareUnderDeeps(revealState({ hazardHand: [REACH_OF_ULMO], reachInPlay: true }));
    expect(viableFor(declared, PLAYER_2)).toHaveLength(0);

    const atPlayHazards = { ...declared, phaseState: makeMHState({ step: 'play-hazards' }) };
    const reachId = findHandCardId(atPlayHazards, HAZARD_PLAYER, REACH_OF_ULMO);
    const plays = viableActions(atPlayHazards, PLAYER_2, 'play-hazard')
      .filter(ea => (ea.action as PlayHazardAction).cardInstanceId === reachId);
    expect(plays).toHaveLength(0);
  });

  // ─── Rule 2: cancels the effects of Great Ship and Ford ────────────────────

  test('cancels Great Ship: its tap-to-cancel-hazard action is withdrawn while The Reach of Ulmo is in play', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN, GANDALF] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const withChain = initiateChain(
      {
        ...base,
        phaseState: makeMHState({
          activeCompanyIndex: 0,
          resolvedSitePath: [RegionType.Coastal, RegionType.Coastal, RegionType.Coastal],
          resolvedSitePathNames: ['Anfalas', 'Anfalas', 'Lindon'],
          destinationSiteType: SiteType.Haven,
          destinationSiteName: 'Grey Havens',
        }),
      },
      PLAYER_2,
      { instanceId: mint(), definitionId: CAVE_DRAKE },
      { type: 'creature' },
    );
    const shipped = addConstraint(withChain, makeGreatShipConstraint(mint(), companyId, GREAT_SHIP));
    const isCancel = isGrantedAction('cancel-chain-entry');
    const cancels = (s: GameState) => computeLegalActions(s, PLAYER_1).filter(ea => ea.viable && isCancel(ea.action));

    // Baseline: both characters may tap to cancel.
    expect(cancels(shipped)).toHaveLength(2);

    const reached = addCardInPlay(shipped, HAZARD_PLAYER, REACH_OF_ULMO);
    expect(cancels(reached)).toHaveLength(0);

    // The grant cannot be forced through the reducer either.
    const aragornId = findCharInstanceId(shipped, RESOURCE_PLAYER, ARAGORN);
    const action = cancels(shipped).find(ea => (ea.action as { characterId?: string }).characterId === aragornId)!.action;
    expect(reduce(reached, action).error).toBeDefined();
  });

  test('cancels Ford: Wilderness-keyed creatures may be played against the ranger company again', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: BANDIT_LAIR }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [TOM_TUMA], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const atLair: GameState = {
      ...base,
      phaseState: makeMHState({
        activeCompanyIndex: 0,
        resolvedSitePath: [RegionType.Wilderness, RegionType.Wilderness, RegionType.Shadow],
        resolvedSitePathNames: ['Rhovanion', 'Heart of Mirkwood', 'Brown Lands'],
        destinationSiteType: SiteType.RuinsAndLairs,
        destinationSiteName: 'Bandit Lair',
      }),
    };
    const forded = addConstraint(atLair, {
      source: mint(),
      sourceDefinitionId: FORD,
      scope: { kind: 'turn' as const },
      target: { kind: 'company' as const, companyId },
      kind: { type: 'no-creatures-keyed-to-region-type' as const, regionType: RegionType.Wilderness },
    });
    const tomTumaPlays = (s: GameState) => {
      const id = findHandCardId(s, HAZARD_PLAYER, TOM_TUMA);
      return viableActions(s, PLAYER_2, 'play-hazard').filter(ea => (ea.action as PlayHazardAction).cardInstanceId === id);
    };

    expect(tomTumaPlays(atLair).length).toBeGreaterThan(0);
    expect(tomTumaPlays(forded)).toHaveLength(0);
    expect(tomTumaPlays(addCardInPlay(forded, HAZARD_PLAYER, REACH_OF_ULMO)).length).toBeGreaterThan(0);
  });

  // ─── Rule 5: discard when an Under-deeps site is reached from another ──────

  /** End-of-company M/H state for a company moving `from` → `to`; the hazard pass ends it. */
  function finishingMove(from: CardDefinitionId, to: CardDefinitionId): GameState {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, companies: [{ site: from, characters: [ARAGORN], destinationSite: to }], hand: [], siteDeck: [], playDeck: [] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [], playDeck: [] },
      ],
    });
    return {
      ...addCardInPlay(state, HAZARD_PLAYER, REACH_OF_ULMO),
      phaseState: makeMHState({ activeCompanyIndex: 0, resourcePlayerPassed: true, movementType: MovementType.UnderDeeps }),
    };
  }

  test('discarded when a company reaches an Under-deeps site from another Under-deeps site', () => {
    const after = dispatch(finishingMove(DROWNING_DEEPS, UNDER_VAULTS), { type: 'pass', player: PLAYER_2 });
    expect(after.players[0].companies[0].currentSite?.definitionId).toBe(UNDER_VAULTS);
    expect(reachInPlay(after)).toBe(false);
    expect(inDiscard(after, HAZARD_PLAYER)).toBe(true);
  });

  test('not discarded when the Under-deeps site is reached from a surface site', () => {
    const after = dispatch(finishingMove(MOUNT_GRAM, UNDER_VAULTS), { type: 'pass', player: PLAYER_2 });
    expect(after.players[0].companies[0].currentSite?.definitionId).toBe(UNDER_VAULTS);
    expect(reachInPlay(after)).toBe(true);
  });

  test('not discarded when a surface site is reached from an Under-deeps site', () => {
    const after = dispatch(finishingMove(UNDER_VAULTS, MOUNT_GRAM), { type: 'pass', player: PLAYER_2 });
    expect(after.players[0].companies[0].currentSite?.definitionId).toBe(MOUNT_GRAM);
    expect(reachInPlay(after)).toBe(true);
  });

  // ─── Rule 6: discard at the end of the turn Great Ship or Ford was played ──

  function signalEnd(playedThisTurn: CardDefinitionId[]): GameState {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.EndOfTurn,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const withReach = addCardInPlay(base, HAZARD_PLAYER, REACH_OF_ULMO);
    return {
      ...withReach,
      cardsPlayedThisTurn: { turnNumber: withReach.turnNumber, definitionIds: playedThisTurn },
      phaseState: { phase: Phase.EndOfTurn, step: 'signal-end', discardDone: [true, true], resetHandDone: [true, true] } as EndOfTurnPhaseState,
    };
  }

  test('discarded at the end of a turn in which Great Ship was played', () => {
    const after = dispatch(signalEnd([GREAT_SHIP]), { type: 'pass', player: PLAYER_1 });
    expect(after.activePlayer).toBe(PLAYER_2);
    expect(reachInPlay(after)).toBe(false);
    expect(inDiscard(after, HAZARD_PLAYER)).toBe(true);
  });

  test('discarded at the end of a turn in which Ford was played', () => {
    const after = dispatch(signalEnd([FORD]), { type: 'pass', player: PLAYER_1 });
    expect(reachInPlay(after)).toBe(false);
    expect(inDiscard(after, HAZARD_PLAYER)).toBe(true);
  });

  test('stays in play at the end of a turn in which neither was played', () => {
    const after = dispatch(signalEnd([SECRET_WAYS]), { type: 'pass', player: PLAYER_1 });
    expect(after.activePlayer).toBe(PLAYER_2);
    expect(reachInPlay(after)).toBe(true);
  });

  // ─── Rule 4: discard when any play deck is exhausted ───────────────────────

  test('discarded when a play deck is exhausted', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.EndOfTurn,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH], playDeck: [], discardPile: [CAVE_DRAKE] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const resetHand = addCardInPlay({
      ...base,
      phaseState: {
        ...(base.phaseState as EndOfTurnPhaseState),
        step: 'reset-hand' as const,
        discardDone: [true, true] as [boolean, boolean],
        resetHandDone: [false, true] as [boolean, boolean],
      } as EndOfTurnPhaseState,
    }, HAZARD_PLAYER, REACH_OF_ULMO);

    const exhausting = dispatch(resetHand, { type: 'deck-exhaust', player: PLAYER_1 });
    expect(reachInPlay(exhausting)).toBe(true);
    const exhausted = dispatch(exhausting, { type: 'pass', player: PLAYER_1 });
    expect(reachInPlay(exhausted)).toBe(false);
    // The opponent's deck exhausted, so the card lands in its owner's discard pile.
    expect(inDiscard(exhausted, HAZARD_PLAYER)).toBe(true);
  });
});
