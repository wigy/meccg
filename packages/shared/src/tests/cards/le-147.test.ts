/**
 * @module le-147.test
 *
 * Card test: Waiting Shadow (le-147)
 * Type: hazard-event (short, environment, company-targeting)
 * Text:
 *   "Environment. Playable on a company with an untapped Orc, Troll, or Man
 *    character. Tap an Orc, Troll, or Man character in that company
 *    (defender's choice). If Doors of Night is in play, the company need not
 *    contain an Orc, Troll, or Man and any one character in that company is
 *    tapped (defender's choice)."
 *
 * Card shape:
 *   - effects[0]: play-target (company; filter `$or` of Doors of Night in
 *                 play, or `target.untappedRaces` including orc/troll/man)
 *   - effects[1]: company-tap-one-character (filter `$or` of Doors of Night
 *                 in play, or `target.race` in orc/troll/man)
 *
 * Engine support exercised:
 *   - company play-target filter context `target.untappedRaces` + `inPlay`
 *     (movement-hazard.ts)
 *   - company-tap-one-character resolution: enqueues the shared
 *     `tap-one-character` pending resolution for the defending player,
 *     carrying the filter; only eligible characters are offered and the
 *     reducer rejects ineligible picks
 *   - Doors of Night widens both the play gate and the tap pool to any
 *     character; with no eligible character left at resolution the event
 *     is a no-op
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  RESOURCE_PLAYER, HAZARD_PLAYER,
  P1_COMPANY,
  buildTestState, resetMint, makeMHState,
  dispatch, resolveChain, addCardInPlay,
  findHandCardId, findCharInstanceId, setCharStatus,
  expectCharStatus,
} from '../test-helpers.js';
import { computeLegalActions } from '../../engine/legal-actions/index.js';
import { reduce } from '../../engine/reducer.js';
import { Phase, CardStatus, Alignment } from '../../index.js';
import type { GameState, CardDefinitionId, PlayHazardAction, TapCharacterByEffectAction } from '../../index.js';

const WAITING_SHADOW = 'le-147' as CardDefinitionId;
const DOORS_OF_NIGHT = 'tw-28' as CardDefinitionId;
const GORBAG = 'le-11' as CardDefinitionId;      // minion Orc
const OLD_TROLL = 'le-29' as CardDefinitionId;   // minion Troll
const ASTERNAK = 'le-1' as CardDefinitionId;     // minion Man
const ERADAN = 'le-10' as CardDefinitionId;      // minion Dúnadan (not a Man)
const CALENDAL = 'le-4' as CardDefinitionId;     // minion Elf
const MINAS_MORGUL = 'le-390' as CardDefinitionId;
const DOL_GULDUR = 'le-367' as CardDefinitionId;

/** Builds a movement/hazard state with the minion company holding `characters` and the hazard player holding Waiting Shadow. */
const mhState = (characters: CardDefinitionId[]): GameState => ({
  ...buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    players: [
      { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: MINAS_MORGUL, characters }], hand: [], siteDeck: [] },
      { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [] }], hand: [WAITING_SHADOW], siteDeck: [] },
    ],
  }),
  phaseState: makeMHState(),
});

describe('Waiting Shadow (le-147)', () => {
  beforeEach(() => resetMint());

  // ── Play restriction ─────────────────────────────────────────────────────

  test('playable on a company with an untapped Orc, Troll, or Man character', () => {
    for (const ch of [GORBAG, OLD_TROLL, ASTERNAK]) {
      resetMint();
      const s = mhState([ch, CALENDAL]);
      const wsId = findHandCardId(s, HAZARD_PLAYER, WAITING_SHADOW);
      const plays = computeLegalActions(s, PLAYER_2)
        .filter(a => a.viable && a.action.type === 'play-hazard' && a.action.cardInstanceId === wsId)
        .map(a => a.action as PlayHazardAction);
      expect(plays).toHaveLength(1);
      expect(plays[0].targetCompanyId).toBe(P1_COMPANY);
    }
  });

  test('NOT playable on a company without an Orc, Troll, or Man (Elf + Dúnadan)', () => {
    const s = mhState([CALENDAL, ERADAN]);
    const wsId = findHandCardId(s, HAZARD_PLAYER, WAITING_SHADOW);
    expect(computeLegalActions(s, PLAYER_2)
      .filter(a => a.viable && a.action.type === 'play-hazard' && a.action.cardInstanceId === wsId)).toHaveLength(0);
  });

  test('NOT playable when the company\'s only Orc is already tapped', () => {
    let s = mhState([GORBAG, CALENDAL]);
    s = setCharStatus(s, RESOURCE_PLAYER, GORBAG, CardStatus.Tapped);
    const wsId = findHandCardId(s, HAZARD_PLAYER, WAITING_SHADOW);
    expect(computeLegalActions(s, PLAYER_2)
      .filter(a => a.viable && a.action.type === 'play-hazard' && a.action.cardInstanceId === wsId)).toHaveLength(0);
  });

  test('with Doors of Night in play, playable on a company with no Orc, Troll, or Man', () => {
    let s = mhState([CALENDAL, ERADAN]);
    s = addCardInPlay(s, HAZARD_PLAYER, DOORS_OF_NIGHT);
    const wsId = findHandCardId(s, HAZARD_PLAYER, WAITING_SHADOW);
    expect(computeLegalActions(s, PLAYER_2)
      .filter(a => a.viable && a.action.type === 'play-hazard' && a.action.cardInstanceId === wsId)).toHaveLength(1);
  });

  // ── Resolution: tap an Orc, Troll, or Man (defender's choice) ────────────

  test('resolves into a tap-one-character choice for the defender offering only Orc/Troll/Man characters', () => {
    const s0 = mhState([GORBAG, OLD_TROLL, ASTERNAK, CALENDAL, ERADAN]);
    const wsId = findHandCardId(s0, HAZARD_PLAYER, WAITING_SHADOW);
    const s = resolveChain(dispatch(s0, { type: 'play-hazard', player: PLAYER_2, cardInstanceId: wsId, targetCompanyId: P1_COMPANY }));

    expect(s.pendingResolutions).toHaveLength(1);
    expect(s.pendingResolutions[0].kind.type).toBe('tap-one-character');
    expect(s.pendingResolutions[0].actor).toBe(PLAYER_1);

    const offered = computeLegalActions(s, PLAYER_1)
      .filter(a => a.viable && a.action.type === 'tap-character-by-effect')
      .map(a => (a.action as TapCharacterByEffectAction).characterInstanceId);
    expect(offered.sort()).toEqual([
      findCharInstanceId(s, RESOURCE_PLAYER, GORBAG),
      findCharInstanceId(s, RESOURCE_PLAYER, OLD_TROLL),
      findCharInstanceId(s, RESOURCE_PLAYER, ASTERNAK),
    ].sort());
    // The tap is mandatory while an eligible character exists.
    expect(computeLegalActions(s, PLAYER_1).some(a => a.viable && a.action.type === 'pass')).toBe(false);
  });

  test('the defender\'s chosen Troll is tapped; the other characters stay untapped', () => {
    const s0 = mhState([GORBAG, OLD_TROLL, CALENDAL]);
    const wsId = findHandCardId(s0, HAZARD_PLAYER, WAITING_SHADOW);
    const s1 = resolveChain(dispatch(s0, { type: 'play-hazard', player: PLAYER_2, cardInstanceId: wsId, targetCompanyId: P1_COMPANY }));
    const s = dispatch(s1, { type: 'tap-character-by-effect', player: PLAYER_1, characterInstanceId: findCharInstanceId(s1, RESOURCE_PLAYER, OLD_TROLL) });

    expectCharStatus(s, RESOURCE_PLAYER, OLD_TROLL, CardStatus.Tapped);
    expectCharStatus(s, RESOURCE_PLAYER, GORBAG, CardStatus.Untapped);
    expectCharStatus(s, RESOURCE_PLAYER, CALENDAL, CardStatus.Untapped);
    expect(s.pendingResolutions).toHaveLength(0);
    expect(s.players[HAZARD_PLAYER].discardPile.map(c => c.instanceId)).toContain(wsId);
    // The chain goes on after the choice, or neither player could act again.
    expect(s.chain).toBeNull();
    expect(computeLegalActions(s, PLAYER_1).concat(computeLegalActions(s, PLAYER_2)).some(e => e.viable)).toBe(true);
  });

  test('the reducer rejects tapping a non-Orc/Troll/Man character without Doors of Night', () => {
    const s0 = mhState([GORBAG, CALENDAL]);
    const wsId = findHandCardId(s0, HAZARD_PLAYER, WAITING_SHADOW);
    const s1 = resolveChain(dispatch(s0, { type: 'play-hazard', player: PLAYER_2, cardInstanceId: wsId, targetCompanyId: P1_COMPANY }));
    const result = reduce(s1, { type: 'tap-character-by-effect', player: PLAYER_1, characterInstanceId: findCharInstanceId(s1, RESOURCE_PLAYER, CALENDAL) });
    expect(result.error).toBeDefined();
  });

  test('no-op when the only Orc is tapped before Waiting Shadow resolves', () => {
    const s0 = mhState([GORBAG, CALENDAL]);
    const wsId = findHandCardId(s0, HAZARD_PLAYER, WAITING_SHADOW);
    const s1 = dispatch(s0, { type: 'play-hazard', player: PLAYER_2, cardInstanceId: wsId, targetCompanyId: P1_COMPANY });
    // Simulate the Orc becoming tapped in response, before resolution.
    const s = resolveChain(setCharStatus(s1, RESOURCE_PLAYER, GORBAG, CardStatus.Tapped));
    expect(s.pendingResolutions).toHaveLength(0);
    expectCharStatus(s, RESOURCE_PLAYER, CALENDAL, CardStatus.Untapped);
  });

  // ── Doors of Night: any one character is tapped ──────────────────────────

  test('with Doors of Night in play, any untapped character may be chosen, and the chosen Elf is tapped', () => {
    let s0 = mhState([GORBAG, CALENDAL, ERADAN]);
    s0 = addCardInPlay(s0, HAZARD_PLAYER, DOORS_OF_NIGHT);
    const wsId = findHandCardId(s0, HAZARD_PLAYER, WAITING_SHADOW);
    const s1 = resolveChain(dispatch(s0, { type: 'play-hazard', player: PLAYER_2, cardInstanceId: wsId, targetCompanyId: P1_COMPANY }));

    const offered = computeLegalActions(s1, PLAYER_1)
      .filter(a => a.viable && a.action.type === 'tap-character-by-effect')
      .map(a => (a.action as TapCharacterByEffectAction).characterInstanceId);
    expect(offered.sort()).toEqual([
      findCharInstanceId(s1, RESOURCE_PLAYER, GORBAG),
      findCharInstanceId(s1, RESOURCE_PLAYER, CALENDAL),
      findCharInstanceId(s1, RESOURCE_PLAYER, ERADAN),
    ].sort());

    const s = dispatch(s1, { type: 'tap-character-by-effect', player: PLAYER_1, characterInstanceId: findCharInstanceId(s1, RESOURCE_PLAYER, CALENDAL) });
    expectCharStatus(s, RESOURCE_PLAYER, CALENDAL, CardStatus.Tapped);
    expectCharStatus(s, RESOURCE_PLAYER, GORBAG, CardStatus.Untapped);
    expectCharStatus(s, RESOURCE_PLAYER, ERADAN, CardStatus.Untapped);
  });
});
