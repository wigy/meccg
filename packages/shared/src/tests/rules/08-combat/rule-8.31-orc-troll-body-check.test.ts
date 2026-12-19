/**
 * @module rule-8.31-orc-troll-body-check
 *
 * CoE Rules — Section 8: Combat
 * Rule 8.31: Orc/Troll Body Check Discard
 *
 * Source: docs/coe-rules.txt
 */

/*
 * RULING:
 *
 * If an Orc or Troll character would be both discarded and eliminated as the result of a body check, discard the character instead of eliminating it.
 * Effects that modify a character's body also modify the number on which an Orc or Troll is discarded. An applied maximum to an Orc's or Troll's body also applies to its discard number.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import { Phase, CardDefinitionId, Alignment } from '../../../index.js';
import {
  buildTestState, PLAYER_1, PLAYER_2, resetMint,
  dispatch, viableActions, findCharInstanceId, companyIdAt,
  makeShadowMHState, makeBodyCheckCombat, setCharStatus,
  RESOURCE_PLAYER, CardStatus, LEGOLAS, RIVENDELL, LORIEN,
} from '../../test-helpers.js';

const GORBAG = 'le-11' as CardDefinitionId;  // orc, body=9, discardBodyCheck=[9]
const LAGDUF = 'le-18' as CardDefinitionId;  // minion orc companion (filler)
const BLACK_MACE = 'le-299' as CardDefinitionId; // minion item (weapon)

// Minion sites
const CARN_DUM = 'le-359' as CardDefinitionId;
const MINAS_MORGUL_LE = 'le-390' as CardDefinitionId;

describe('Rule 8.31 — Orc/Troll Body Check Discard', () => {
  beforeEach(() => resetMint());

  test('Orc discarded (not eliminated) when body check roll matches discardBodyCheck value', () => {
    // Gorbag (le-11): orc, body=9, discardBodyCheck=[9].
    // Roll 9 matches discardBodyCheck → goes to discardPile (not outOfPlayPile).
    const state = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: CARN_DUM, characters: [GORBAG] }],
          hand: [],
          siteDeck: [MINAS_MORGUL_LE],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });

    const gorbagId = findCharInstanceId(state, RESOURCE_PLAYER, GORBAG);
    const companyId = companyIdAt(state, RESOURCE_PLAYER);
    const woundedState = setCharStatus(state, RESOURCE_PLAYER, GORBAG, CardStatus.Inverted);
    const readyState = {
      ...woundedState,
      phaseState: makeShadowMHState(),
      combat: makeBodyCheckCombat({ companyId, characterId: gorbagId }),
      cheatRollTotal: 9,
    };

    const [bodyCheckAction] = viableActions(readyState, PLAYER_2, 'body-check-roll');
    const after = dispatch(readyState, bodyCheckAction.action);

    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === gorbagId)).toBe(true);
    expect(after.players[RESOURCE_PLAYER].outOfPlayPile.some(c => c.instanceId === gorbagId)).toBe(false);
  });

  test('no item-salvage when an Orc is discarded on his printed discard number — that body check did not fail', () => {
    // Gorbag (le-11, orc, body 9, discardBodyCheck=[9]) carrying an item is
    // discarded on a body check result of 9. A result of 9 does not exceed
    // his body, so the body check did not *fail* (rule 3.I.1: "If the
    // modified roll is higher than the entity's body, the entity fails the
    // body check") — he is discarded by his own card text, not eliminated.
    // The item-transfer step of rule 3.I.2 (CRF 22 Annotation 22, "When a
    // character fails a body check, his items may be immediately reassigned")
    // therefore does not apply; what applies is CRF 22's general discard rule:
    // "Whenever a character is discarded, all non-follower cards played with
    // that character are also discarded". So the Black Mace is discarded with
    // Gorbag even though his merely tapped (unwounded) companion Lagduf would
    // be an eligible salvage recipient had the check failed.
    //
    // Rule 3.I.3 (discard instead of eliminate) only engages when a character
    // would be *both* discarded and eliminated — i.e. when the check did fail
    // — and only then does the salvage step follow the discard.
    const state = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{
            site: CARN_DUM,
            characters: [
              { defId: GORBAG, items: [BLACK_MACE] },
              LAGDUF,
            ],
          }],
          hand: [],
          siteDeck: [MINAS_MORGUL_LE],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });

    const gorbagId = findCharInstanceId(state, RESOURCE_PLAYER, GORBAG);
    const lagdufId = findCharInstanceId(state, RESOURCE_PLAYER, LAGDUF);
    const maceId = state.players[RESOURCE_PLAYER].characters[gorbagId].items[0].instanceId;
    const companyId = companyIdAt(state, RESOURCE_PLAYER);
    let woundedState = setCharStatus(state, RESOURCE_PLAYER, GORBAG, CardStatus.Inverted);
    woundedState = setCharStatus(woundedState, RESOURCE_PLAYER, LAGDUF, CardStatus.Tapped);
    const readyState = {
      ...woundedState,
      phaseState: makeShadowMHState(),
      combat: makeBodyCheckCombat({ companyId, characterId: gorbagId }),
      cheatRollTotal: 9,
    };

    const [bodyCheckAction] = viableActions(readyState, PLAYER_2, 'body-check-roll');
    const after = dispatch(readyState, bodyCheckAction.action);

    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === gorbagId)).toBe(true);
    // No salvage step is offered: the item goes to the discard pile with its
    // bearer and the unwounded companion receives nothing.
    expect(after.combat?.phase).not.toBe('item-salvage');
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === maceId)).toBe(true);
    expect(after.players[RESOURCE_PLAYER].characters[lagdufId].items).toHaveLength(0);
  });

  test('Orc eliminated when body check roll exceeds body', () => {
    // Gorbag (le-11): orc, body=9. Roll 10 > 9 → eliminated to outOfPlayPile.
    const state = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: CARN_DUM, characters: [GORBAG] }],
          hand: [],
          siteDeck: [MINAS_MORGUL_LE],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });

    const gorbagId = findCharInstanceId(state, RESOURCE_PLAYER, GORBAG);
    const companyId = companyIdAt(state, RESOURCE_PLAYER);
    const woundedState = setCharStatus(state, RESOURCE_PLAYER, GORBAG, CardStatus.Inverted);
    const readyState = {
      ...woundedState,
      phaseState: makeShadowMHState(),
      combat: makeBodyCheckCombat({ companyId, characterId: gorbagId }),
      cheatRollTotal: 10,
    };

    const [bodyCheckAction] = viableActions(readyState, PLAYER_2, 'body-check-roll');
    const after = dispatch(readyState, bodyCheckAction.action);

    expect(after.players[RESOURCE_PLAYER].outOfPlayPile.some(c => c.instanceId === gorbagId)).toBe(true);
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === gorbagId)).toBe(false);
  });

  test('A body-reducing effect shifts the discardBodyCheck threshold down by the same amount', () => {
    // Gorbag (le-11): orc, body=9, discardBodyCheck=[9]. A -1 strike-event body
    // penalty (e.g. Risky Blow) drops effective body to 8, so the discard
    // number must also shift to 8 (not stay fixed at the printed 9).
    const state = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: CARN_DUM, characters: [GORBAG] }],
          hand: [],
          siteDeck: [MINAS_MORGUL_LE],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });

    const gorbagId = findCharInstanceId(state, RESOURCE_PLAYER, GORBAG);
    const companyId = companyIdAt(state, RESOURCE_PLAYER);
    const woundedState = setCharStatus(state, RESOURCE_PLAYER, GORBAG, CardStatus.Inverted);
    const baseCombat = makeBodyCheckCombat({ companyId, characterId: gorbagId });
    const combatWithPenalty = {
      ...baseCombat,
      strikeAssignments: [{ ...baseCombat.strikeAssignments[0], strikeBodyPenalty: -1 }],
    };

    // Roll 8 now matches the shifted discard number (9 - 1) — discarded, not eliminated.
    const atShiftedDiscard = {
      ...woundedState,
      phaseState: makeShadowMHState(),
      combat: combatWithPenalty,
      cheatRollTotal: 8,
    };
    const [discardAction] = viableActions(atShiftedDiscard, PLAYER_2, 'body-check-roll');
    const afterDiscard = dispatch(atShiftedDiscard, discardAction.action);
    expect(afterDiscard.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === gorbagId)).toBe(true);
    expect(afterDiscard.players[RESOURCE_PLAYER].outOfPlayPile.some(c => c.instanceId === gorbagId)).toBe(false);

    // Roll 9 (the old, unshifted printed discard number) now exceeds the
    // reduced body (8) — eliminated, not discarded.
    const atOldPrintedValue = {
      ...woundedState,
      phaseState: makeShadowMHState(),
      combat: combatWithPenalty,
      cheatRollTotal: 9,
    };
    const [eliminateAction] = viableActions(atOldPrintedValue, PLAYER_2, 'body-check-roll');
    const afterEliminate = dispatch(atOldPrintedValue, eliminateAction.action);
    expect(afterEliminate.players[RESOURCE_PLAYER].outOfPlayPile.some(c => c.instanceId === gorbagId)).toBe(true);
    expect(afterEliminate.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === gorbagId)).toBe(false);
  });
});
