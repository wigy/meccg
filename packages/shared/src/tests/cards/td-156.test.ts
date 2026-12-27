/**
 * @module td-156.test
 *
 * Card test: The Riddle Game (td-156)
 * Type: hero-resource-event (short), alignment wizard.
 *
 * Text: "Riddling attempt. Playable during site phase on a character at the
 *   same site as one of opponent's companies. Tap the character. Opponent
 *   chooses a character from his company to play the riddle game. Each
 *   player makes a riddling roll modified by +2 if his character is a sage
 *   and by +1 if a Hobbit (re-roll ties). The player with the highest result
 *   wins. He then names two cards and the other player reveals his hand. If
 *   any of the named cards are revealed, they are immediately discarded."
 *
 * Effects:
 * | # | Effect Type | Status | Notes                                               |
 * |---|-------------|--------|------------------------------------------------------|
 * | 1 | riddle-game | OK     | sageBonus 2, hobbitBonus 1, namedCards 2 — pending   |
 * |   |             |        | `riddle-game` (choose → roll → name)                 |
 *
 * | # | Rule                                                         | Status |
 * |---|--------------------------------------------------------------|--------|
 * | 1 | Site phase only                                              | OK     |
 * | 2 | On an untapped character at a site shared with an opponent co. | OK     |
 * | 3 | Tap the character                                            | OK     |
 * | 4 | Opponent chooses one of his characters at that site          | OK     |
 * | 5 | Each riddler rolls; +2 sage, +1 Hobbit (own character only)  | OK     |
 * | 6 | Riddling check-modifiers apply (Wit td-168, Foolish Words)   | OK     |
 * | 7 | Ties re-roll                                                 | OK     |
 * | 8 | Highest result wins — either player can win                  | OK     |
 * | 9 | Winner names two (distinct) cards                            | OK     |
 * |10 | Loser reveals hand; named cards revealed are discarded       | OK     |
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  Phase,
  resetMint,
  dispatch,
  findHandCardId, charIdAt,
  attachHazardToChar, setCharStatus,
  buildRiddleGameState, viableActionsOfType, riddleGamePlays, playRiddleGame,
  riddleGamePending, riddleGameRoll, riddleGameName, startRiddleGameToRolls,
  GANDALF, ARAGORN, FRODO, BILBO, LEGOLAS,
  MORIA, MINAS_TIRITH,
  CAVE_DRAKE, ORC_WARBAND, BARROW_WIGHT, FOOLISH_WORDS, GLAMDRING,
} from '../test-helpers.js';
import { computeLegalActions, CardStatus } from '../../index.js';
import type { CardDefinitionId, CardInstanceId } from '../../index.js';

const RIDDLE_GAME = 'td-156' as CardDefinitionId;
const WIT = 'td-168' as CardDefinitionId;

describe('The Riddle Game (td-156)', () => {
  beforeEach(() => resetMint());

  // ── Playability ─────────────────────────────────────────────────────────

  test('playable in the site phase on each untapped character at a site shared with an opponent company', () => {
    const state = buildRiddleGameState({ p1Chars: [GANDALF, ARAGORN], p2Chars: [FRODO] });
    const plays = riddleGamePlays(state);
    expect(plays.map(a => (a as { targetCharacterId: CardInstanceId }).targetCharacterId).sort())
      .toEqual([charIdAt(state, RESOURCE_PLAYER, 0, 0), charIdAt(state, RESOURCE_PLAYER, 0, 1)].sort());
  });

  test('not playable when no opponent company is at the same site', () => {
    const state = buildRiddleGameState({ p1Chars: [GANDALF], p2Chars: [FRODO], p2Site: MINAS_TIRITH });
    expect(riddleGamePlays(state)).toHaveLength(0);
    const card = findHandCardId(state, RESOURCE_PLAYER, RIDDLE_GAME);
    expect(computeLegalActions(state, PLAYER_1).some(ea => ea.action.type === 'not-playable'
      && (ea.action as { cardInstanceId: CardInstanceId }).cardInstanceId === card)).toBe(true);
  });

  test('not playable on a tapped character', () => {
    const state = setCharStatus(buildRiddleGameState({ p1Chars: [GANDALF, ARAGORN], p2Chars: [FRODO] }), RESOURCE_PLAYER, GANDALF, CardStatus.Tapped);
    const targets = riddleGamePlays(state).map(a => (a as { targetCharacterId: CardInstanceId }).targetCharacterId);
    expect(targets).toEqual([charIdAt(state, RESOURCE_PLAYER, 0, 1)]);
  });

  test('not playable outside the site phase (organization)', () => {
    const state = buildRiddleGameState({ p1Chars: [GANDALF], p2Chars: [FRODO], phase: Phase.Organization });
    expect(riddleGamePlays(state)).toHaveLength(0);
  });

  // ── Play: tap + opponent's choice ─────────────────────────────────────────

  test('playing taps the character, discards the card, and the opponent chooses among his characters at that site only', () => {
    const state = buildRiddleGameState({
      p1Chars: [GANDALF], p2Chars: [FRODO, LEGOLAS],
      p2OtherSite: { site: MORIA, chars: [ARAGORN] },
    });
    const gandalfId = charIdAt(state, RESOURCE_PLAYER);
    const card = findHandCardId(state, RESOURCE_PLAYER, RIDDLE_GAME);
    const after = playRiddleGame(state, gandalfId);

    expect(after.players[RESOURCE_PLAYER].characters[gandalfId].status).toBe('tapped');
    expect(after.players[RESOURCE_PLAYER].hand.some(c => c.instanceId === card)).toBe(false);
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === card)).toBe(true);

    const kind = riddleGamePending(after)!;
    expect(kind.stage).toBe('choose');
    expect(kind.actor).toBe(PLAYER_2);

    // Player 1 waits; player 2 picks Frodo or Legolas (not Aragorn at Moria).
    expect(computeLegalActions(after, PLAYER_1).filter(ea => ea.viable)).toHaveLength(0);
    const choices = viableActionsOfType(after, PLAYER_2, 'riddle-game-choose')
      .map(a => (a as { characterInstanceId: CardInstanceId }).characterInstanceId).sort();
    expect(choices).toEqual([charIdAt(after, HAZARD_PLAYER, 0, 0), charIdAt(after, HAZARD_PLAYER, 0, 1)].sort());
  });

  // ── Rolls ────────────────────────────────────────────────────────────────

  test('roll bonuses: +2 for a sage riddler, +1 for a Hobbit riddler, only for the riddler himself', () => {
    // Gandalf (sage) riddles with Frodo (Hobbit) in his company — Frodo adds nothing.
    // Opponent's Bilbo is a sage AND a Hobbit → +3.
    const state = buildRiddleGameState({ p1Chars: [GANDALF, FRODO], p2Chars: [BILBO] });
    const s = startRiddleGameToRolls(state);
    expect(riddleGamePending(s)!.actor).toBe(PLAYER_1);
    const [p1Roll] = viableActionsOfType(s, PLAYER_1, 'riddle-game-roll');
    expect((p1Roll as { bonus: number }).bonus).toBe(2);

    const s2 = riddleGameRoll(s, PLAYER_1, 7);
    expect(riddleGamePending(s2)!.challengerTotal).toBe(9);
    expect(riddleGamePending(s2)!.actor).toBe(PLAYER_2);
    const [p2Roll] = viableActionsOfType(s2, PLAYER_2, 'riddle-game-roll');
    expect((p2Roll as { bonus: number }).bonus).toBe(3);
  });

  test('a riddler who is neither sage nor Hobbit rolls unmodified', () => {
    const state = buildRiddleGameState({ p1Chars: [ARAGORN], p2Chars: [LEGOLAS] });
    const s = startRiddleGameToRolls(state);
    expect((viableActionsOfType(s, PLAYER_1, 'riddle-game-roll')[0] as { bonus: number }).bonus).toBe(0);
  });

  test('Foolish Words on the riddler modifies his riddling roll by -4', () => {
    const base = buildRiddleGameState({ p1Chars: [GANDALF], p2Chars: [FRODO] });
    const state = attachHazardToChar(base, RESOURCE_PLAYER, GANDALF, FOOLISH_WORDS, HAZARD_PLAYER);
    const s = startRiddleGameToRolls(state);
    expect((viableActionsOfType(s, PLAYER_1, 'riddle-game-roll')[0] as { bonus: number }).bonus).toBe(2 - 4);
  });

  test('Wit may be played on the riddler while his riddling roll is called for (+3, consumed by the roll)', () => {
    const state = buildRiddleGameState({ p1Chars: [ARAGORN], p2Chars: [LEGOLAS], p1Hand: [RIDDLE_GAME, WIT] });
    const s = startRiddleGameToRolls(state);
    const aragornId = charIdAt(s, RESOURCE_PLAYER);
    const witCard = findHandCardId(s, RESOURCE_PLAYER, WIT);
    const witPlay = viableActionsOfType(s, PLAYER_1, 'play-short-event')
      .find(a => (a as { cardInstanceId: CardInstanceId }).cardInstanceId === witCard);
    expect(witPlay).toBeDefined();
    expect((witPlay as { targetCharacterId: CardInstanceId }).targetCharacterId).toBe(aragornId);

    const boosted = dispatch(s, witPlay!);
    expect((viableActionsOfType(boosted, PLAYER_1, 'riddle-game-roll')[0] as { bonus: number }).bonus).toBe(3);
    const rolled = riddleGameRoll(boosted, PLAYER_1, 6);
    expect(riddleGamePending(rolled)!.challengerTotal).toBe(9);
    expect(rolled.activeConstraints.some(c => c.kind.type === 'check-modifier' && c.kind.check === 'riddling')).toBe(false);
  });

  test('the opponent may play Wit on his own riddler during the card player\'s site phase', () => {
    const state = buildRiddleGameState({ p1Chars: [ARAGORN], p2Chars: [LEGOLAS], p2Hand: [WIT] });
    let s = startRiddleGameToRolls(state);
    s = riddleGameRoll(s, PLAYER_1, 7);
    const legolasId = charIdAt(s, HAZARD_PLAYER);
    const witCard = findHandCardId(s, HAZARD_PLAYER, WIT);
    const witPlay = viableActionsOfType(s, PLAYER_2, 'play-short-event')
      .find(a => (a as { cardInstanceId: CardInstanceId }).cardInstanceId === witCard);
    expect(witPlay).toBeDefined();
    expect((witPlay as { targetCharacterId: CardInstanceId }).targetCharacterId).toBe(legolasId);

    const boosted = dispatch(s, witPlay!);
    expect(boosted.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === witCard)).toBe(true);
    expect((viableActionsOfType(boosted, PLAYER_2, 'riddle-game-roll')[0] as { bonus: number }).bonus).toBe(3);
    // 5 + 3 = 8 beats the challenger's 7.
    const rolled = riddleGameRoll(boosted, PLAYER_2, 5);
    expect(riddleGamePending(rolled)!.winnerPlayerId).toBe(PLAYER_2);
  });

  test('ties are re-rolled: both players roll again', () => {
    const state = buildRiddleGameState({ p1Chars: [ARAGORN], p2Chars: [LEGOLAS] });
    let s = startRiddleGameToRolls(state);
    s = riddleGameRoll(s, PLAYER_1, 8);
    s = riddleGameRoll(s, PLAYER_2, 8);
    const kind = riddleGamePending(s)!;
    expect(kind.stage).toBe('roll');
    expect(kind.challengerTotal).toBeUndefined();
    expect(kind.actor).toBe(PLAYER_1);
    s = riddleGameRoll(s, PLAYER_1, 9);
    s = riddleGameRoll(s, PLAYER_2, 4);
    expect(riddleGamePending(s)!.stage).toBe('name');
    expect(riddleGamePending(s)!.winnerPlayerId).toBe(PLAYER_1);
  });

  // ── Naming, reveal, discard ────────────────────────────────────────────────

  test('challenger wins: names two cards; opponent reveals his hand and every named card revealed is discarded', () => {
    const state = buildRiddleGameState({
      p1Chars: [GANDALF], p2Chars: [FRODO],
      p2Hand: [CAVE_DRAKE, ORC_WARBAND, BARROW_WIGHT, CAVE_DRAKE],
    });
    let s = startRiddleGameToRolls(state);
    s = riddleGameRoll(s, PLAYER_1, 8); // 8 + 2 (sage) = 10
    s = riddleGameRoll(s, PLAYER_2, 8); // 8 + 1 (Hobbit) = 9
    const kind = riddleGamePending(s)!;
    expect(kind.stage).toBe('name');
    expect(kind.actor).toBe(PLAYER_1);
    expect(viableActionsOfType(s, PLAYER_2, 'riddling-guess')).toHaveLength(0);

    const drake = s.cardPool[CAVE_DRAKE].name;
    const warband = s.cardPool[ORC_WARBAND].name;
    s = riddleGameName(s, PLAYER_1, drake);
    // Second name: must be a different card.
    const second = viableActionsOfType(s, PLAYER_1, 'riddling-guess').map(a => (a as { guessedCardName: string }).guessedCardName);
    expect(second).not.toContain(drake);
    expect(second).toContain(warband);
    const handBefore = s.players[HAZARD_PLAYER].hand;
    s = riddleGameName(s, PLAYER_1, warband);

    expect(s.pendingResolutions).toHaveLength(0);
    expect(s.chain).toBeNull();
    // Whole hand revealed.
    for (const c of handBefore) expect(s.revealedInstances[c.instanceId]).toBe(c.definitionId);
    // Both Cave-drakes and the Orc-warband are discarded; Barrow-wight stays.
    expect(s.players[HAZARD_PLAYER].hand.map(c => c.definitionId)).toEqual([BARROW_WIGHT]);
    expect(s.players[HAZARD_PLAYER].discardPile.map(c => c.definitionId).sort())
      .toEqual([CAVE_DRAKE, CAVE_DRAKE, ORC_WARBAND].sort());
  });

  test('opponent wins: he names the cards and the card player reveals and loses the named ones', () => {
    const state = buildRiddleGameState({
      p1Chars: [ARAGORN], p2Chars: [BILBO],
      p1Hand: [RIDDLE_GAME, GLAMDRING, CAVE_DRAKE],
    });
    let s = startRiddleGameToRolls(state);
    s = riddleGameRoll(s, PLAYER_1, 9); // 9
    s = riddleGameRoll(s, PLAYER_2, 7); // 7 + 3 = 10
    expect(riddleGamePending(s)!.winnerPlayerId).toBe(PLAYER_2);
    expect(riddleGamePending(s)!.actor).toBe(PLAYER_2);
    s = riddleGameName(s, PLAYER_2, s.cardPool[GLAMDRING].name);
    s = riddleGameName(s, PLAYER_2, s.cardPool[ORC_WARBAND].name); // not in hand — nothing to discard for it
    expect(s.players[RESOURCE_PLAYER].hand.map(c => c.definitionId)).toEqual([CAVE_DRAKE]);
    expect(s.players[RESOURCE_PLAYER].discardPile.some(c => c.definitionId === GLAMDRING)).toBe(true);
    // The opponent's hand is untouched.
    expect(s.players[HAZARD_PLAYER].discardPile.some(c => c.definitionId === GLAMDRING)).toBe(false);
  });

  test('no named card in the loser\'s hand: hand revealed, nothing discarded', () => {
    const state = buildRiddleGameState({ p1Chars: [GANDALF], p2Chars: [LEGOLAS], p2Hand: [BARROW_WIGHT] });
    let s = startRiddleGameToRolls(state);
    s = riddleGameRoll(s, PLAYER_1, 10);
    s = riddleGameRoll(s, PLAYER_2, 5);
    s = riddleGameName(s, PLAYER_1, s.cardPool[CAVE_DRAKE].name);
    s = riddleGameName(s, PLAYER_1, s.cardPool[ORC_WARBAND].name);
    expect(s.players[HAZARD_PLAYER].hand.map(c => c.definitionId)).toEqual([BARROW_WIGHT]);
    expect(s.revealedInstances[s.players[HAZARD_PLAYER].hand[0].instanceId]).toBe(BARROW_WIGHT);
    expect(s.pendingResolutions).toHaveLength(0);
  });
});
