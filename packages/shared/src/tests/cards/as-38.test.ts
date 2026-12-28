/**
 * @module as-38.test
 *
 * Card test: Slip Treacherously (as-38)
 * Type: hazard-event (short)
 *
 * "Tap all untapped items in play. Items effects not requiring tapping apply
 *  normally."
 *
 * Card shape:
 *   - effects[0]: tap-items-in-play (no filter, no target)
 *
 * Engine support exercised:
 *   - untargeted hazard short event playable in the M/H phase
 *   - tap-items-in-play resolution: every untapped item borne by any character
 *     of either player becomes tapped; tapped / inverted items are unchanged
 *   - passive item effects (stat modifiers) do not depend on item status
 *   - tap-cost item abilities require an untapped item
 *   - tapped items untap normally in their controller's untap phase
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  RESOURCE_PLAYER, HAZARD_PLAYER,
  P1_COMPANY,
  buildTestState, resetMint, makeMHState,
  dispatch,
  findHandCardId, findCharInstanceId, slipTreacherouslyState, slipActions, playSlip, itemStatusOf, setItemStatus,
  expectCharStatus, getCharacter, recomputeDerived, grantedActionsFor,
} from '../test-helpers.js';
import { Phase, CardStatus, Alignment } from '../../index.js';
import type { GameState, CardDefinitionId } from '../../index.js';

const SLIP_TREACHEROUSLY = 'as-38' as CardDefinitionId;
const ORC_CAPTAIN = 'le-31' as CardDefinitionId;       // minion warrior, prowess 5
const LUITPRAND = 'le-23' as CardDefinitionId;         // minion scout
const ANCIENT_BLACK_AXE = 'as-122' as CardDefinitionId; // prowess +3; tap-self granted action
const GLAMDRING = 'tw-244' as CardDefinitionId;
const DAGGER = 'tw-206' as CardDefinitionId;
const UNDER_GATES = 'as-165' as CardDefinitionId;      // minion shadow-hold, under-deeps
const DOL_GULDUR = 'le-367' as CardDefinitionId;       // minion site

describe('Slip Treacherously (as-38)', () => {
  beforeEach(() => resetMint());

  test('playable in M/H against the moving company', () => {
    const actions = slipActions(slipTreacherouslyState());
    expect(actions.length).toBeGreaterThan(0);
    expect(actions[0].targetCompanyId).toBe(P1_COMPANY);
  });

  test('taps all untapped items in play, on both sides, and is discarded', () => {
    const s0 = slipTreacherouslyState();
    const cardId = findHandCardId(s0, HAZARD_PLAYER, SLIP_TREACHEROUSLY);
    const s = playSlip(s0);

    expect(itemStatusOf(s, RESOURCE_PLAYER, ORC_CAPTAIN, ANCIENT_BLACK_AXE)).toBe(CardStatus.Tapped);
    expect(itemStatusOf(s, RESOURCE_PLAYER, LUITPRAND, GLAMDRING)).toBe(CardStatus.Tapped);
    expect(itemStatusOf(s, HAZARD_PLAYER, ORC_CAPTAIN, DAGGER)).toBe(CardStatus.Tapped);

    expectCharStatus(s, RESOURCE_PLAYER, ORC_CAPTAIN, CardStatus.Untapped);
    expectCharStatus(s, RESOURCE_PLAYER, LUITPRAND, CardStatus.Untapped);
    expectCharStatus(s, HAZARD_PLAYER, ORC_CAPTAIN, CardStatus.Untapped);

    expect(s.players[HAZARD_PLAYER].discardPile.map(c => c.instanceId)).toContain(cardId);
  });

  test('already tapped or inverted items keep their status', () => {
    let s0 = slipTreacherouslyState();
    s0 = setItemStatus(s0, RESOURCE_PLAYER, LUITPRAND, GLAMDRING, CardStatus.Inverted);
    s0 = setItemStatus(s0, HAZARD_PLAYER, ORC_CAPTAIN, DAGGER, CardStatus.Tapped);
    const s = playSlip(s0);

    expect(itemStatusOf(s, RESOURCE_PLAYER, LUITPRAND, GLAMDRING)).toBe(CardStatus.Inverted);
    expect(itemStatusOf(s, HAZARD_PLAYER, ORC_CAPTAIN, DAGGER)).toBe(CardStatus.Tapped);
    expect(itemStatusOf(s, RESOURCE_PLAYER, ORC_CAPTAIN, ANCIENT_BLACK_AXE)).toBe(CardStatus.Tapped);
  });

  test('passive item effects still apply once the item is tapped', () => {
    const s0 = recomputeDerived(slipTreacherouslyState());
    const before = getCharacter(s0, RESOURCE_PLAYER, ORC_CAPTAIN).effectiveStats.prowess;
    const s = playSlip(s0);
    expect(itemStatusOf(s, RESOURCE_PLAYER, ORC_CAPTAIN, ANCIENT_BLACK_AXE)).toBe(CardStatus.Tapped);
    expect(getCharacter(s, RESOURCE_PLAYER, ORC_CAPTAIN).effectiveStats.prowess).toBe(before);
    expect(before).toBeGreaterThan(5); // the Axe's +3 is counted
  });

  test('tap-requiring item abilities are no longer offered', () => {
    const s0 = slipTreacherouslyState();
    const orcId = findCharInstanceId(s0, RESOURCE_PLAYER, ORC_CAPTAIN);
    expect(grantedActionsFor(s0, orcId, 'auto-pass-corruption-check', PLAYER_1)).not.toHaveLength(0);
    const s = playSlip(s0);
    expect(grantedActionsFor(s, orcId, 'auto-pass-corruption-check', PLAYER_1)).toHaveLength(0);
  });

  test('tapped items untap in their controller\'s untap phase', () => {
    const s = playSlip(slipTreacherouslyState());
    const untapState: GameState = {
      ...s,
      activePlayer: PLAYER_1,
      phaseState: {
        phase: Phase.Untap, untapped: false, hazardSideboardDestination: null,
        hazardSideboardFetched: 0, hazardSideboardAccessed: false,
        resourcePlayerPassed: false, hazardPlayerPassed: false,
      } as GameState['phaseState'],
    };
    const after = dispatch(untapState, { type: 'untap', player: PLAYER_1 });
    expect(itemStatusOf(after, RESOURCE_PLAYER, ORC_CAPTAIN, ANCIENT_BLACK_AXE)).toBe(CardStatus.Untapped);
    expect(itemStatusOf(after, RESOURCE_PLAYER, LUITPRAND, GLAMDRING)).toBe(CardStatus.Untapped);
  });

  test('no items in play: no-op and the card is still discarded', () => {
    const s0 = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: UNDER_GATES, characters: [ORC_CAPTAIN] }], hand: [], siteDeck: [] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [LUITPRAND] }], hand: [SLIP_TREACHEROUSLY], siteDeck: [] },
      ],
    });
    const start: GameState = { ...s0, phaseState: makeMHState() };
    const cardId = findHandCardId(start, HAZARD_PLAYER, SLIP_TREACHEROUSLY);
    const s = playSlip(start);
    expect(getCharacter(s, RESOURCE_PLAYER, ORC_CAPTAIN).items).toHaveLength(0);
    expect(s.players[HAZARD_PLAYER].discardPile.map(c => c.instanceId)).toContain(cardId);
  });
});
