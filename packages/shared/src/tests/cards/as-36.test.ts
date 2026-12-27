/**
 * @module as-36.test
 *
 * Card test: Ride Against the Enemy (as-36)
 * Type: hazard-event (short)
 *
 * "Playable on a company moving through a Wilderness [{w}] if you have a
 *  character in your hand. Reveal the character. A single-strike hazard
 *  creature attack is made on the company with the attributes of the revealed
 *  character, except the prowess is increased by 7. Other cards have no effect
 *  on this attack. The attack is detainment if the revealed character and the
 *  company are both minion or both hero. If defeated, place the character in
 *  your opponent's marshalling point pile— he receives the character's
 *  marshalling points as kill points. Otherwise, discard the character."
 *
 * Effects:
 * - `play-condition` `site-path` (`sitePath.wildernessCount > 0`) — the
 *   company must be moving through a Wilderness.
 * - `reveal-character-attack` (`prowessBonus: 7`) — one play per character
 *   card in hand; the character is revealed, and on resolution it attacks
 *   (`engine/reveal-character-attack.ts`): 1 strike, its prowess + 7, its body
 *   and race, uncancelable and insulated from other cards
 *   (`CombatState.otherCardsNoEffect`). Detainment iff same side. Defeated →
 *   defender's kill pile (kill MP); otherwise it stays discarded.
 *
 * Fixtures: PLAYER_1's Aragorn II (tw-120, 6/9) moves Rivendell → Moria
 * through a Wilderness. PLAYER_2 (hazard) holds Gimli (tw-159, hero dwarf
 * 5/8, 2 MP) and/or Gorbag (le-11, minion orc 6/9, 2 MP).
 *
 * Playable: YES — every sentence is implemented and asserted below.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  resetMint, runAhuntSequence, buildRevealCharacterAttackState as mkState, hazardPlaysOfCard, playRevealingCharacter,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER, GIMLI, CONCEALMENT,
  viableActions, resolveChain, findHandCardId, assertEveryInstanceReachable,
} from '../test-helpers.js';
import { RegionType } from '../../index.js';
import type { CardDefinitionId, GameState } from '../../index.js';

const RIDE_AGAINST_THE_ENEMY = 'as-36' as CardDefinitionId;
const GORBAG = 'le-11' as CardDefinitionId;

describe('Ride Against the Enemy (as-36)', () => {
  beforeEach(() => resetMint());

  // ─── Playable on a company moving through a Wilderness, with a character in hand ──

  test('offered once per character card in hand (each revealing that character)', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GIMLI, GORBAG] });
    expect(hazardPlaysOfCard(state, RIDE_AGAINST_THE_ENEMY).map(a => a.revealedCharacterInstanceId).sort()).toEqual([
      findHandCardId(state, HAZARD_PLAYER, GIMLI),
      findHandCardId(state, HAZARD_PLAYER, GORBAG),
    ].sort());
  });

  test('NOT playable without a character in hand', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY] });
    expect(hazardPlaysOfCard(state, RIDE_AGAINST_THE_ENEMY)).toHaveLength(0);
  });

  test('NOT playable when the company\'s path has no Wilderness', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GIMLI], path: [RegionType.Free, RegionType.Border] });
    expect(hazardPlaysOfCard(state, RIDE_AGAINST_THE_ENEMY)).toHaveLength(0);
  });

  test('NOT playable on a company that is not moving', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GIMLI], moving: false, path: [] });
    expect(hazardPlaysOfCard(state, RIDE_AGAINST_THE_ENEMY)).toHaveLength(0);
  });

  // ─── Reveal the character ─────────────────────────────────────────────────

  test('the play reveals the character and counts against the hazard limit; the character stays in hand while on the chain', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GIMLI] });
    const gimliId = findHandCardId(state, HAZARD_PLAYER, GIMLI);
    const played = playRevealingCharacter(state, RIDE_AGAINST_THE_ENEMY, GIMLI);
    expect(played.chain).not.toBeNull();
    expect(played.revealedInstances[gimliId]).toBe(GIMLI);
    expect(played.players[HAZARD_PLAYER].hand.map(c => c.instanceId)).toEqual([gimliId]);
    expect((played.phaseState as { hazardsPlayedThisCompany: number }).hazardsPlayedThisCompany).toBe(1);
  });

  // ─── The attack: attributes of the revealed character, prowess +7 ─────────

  test('on resolution the company faces 1 strike with the character\'s prowess + 7, body and race', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GORBAG] });
    const gorbagId = findHandCardId(state, HAZARD_PLAYER, GORBAG);
    const eventId = findHandCardId(state, HAZARD_PLAYER, RIDE_AGAINST_THE_ENEMY);
    const started = resolveChain(playRevealingCharacter(state, RIDE_AGAINST_THE_ENEMY, GORBAG));
    const combat = started.combat!;
    expect(combat).not.toBeNull();
    expect(combat.attackSource).toEqual({ type: 'reveal-character-attack', eventInstanceId: eventId, characterInstanceId: gorbagId });
    expect(combat.attackingPlayerId).toBe(PLAYER_2);
    expect(combat.defendingPlayerId).toBe(PLAYER_1);
    expect(combat.strikesTotal).toBe(1);
    expect(combat.strikeProwess).toBe(13);
    expect(combat.creatureBody).toBe(9);
    expect(combat.creatureRace).toBe('orc');
    // The character left hand for the discard pile when the attack was made.
    expect(started.players[HAZARD_PLAYER].hand).toHaveLength(0);
    expect(started.players[HAZARD_PLAYER].discardPile.map(c => c.instanceId)).toEqual(expect.arrayContaining([gorbagId, eventId]));
    assertEveryInstanceReachable(started);
  });

  // ─── Other cards have no effect on this attack ────────────────────────────

  test('other cards have no effect: Concealment cannot cancel the attack (it could cancel an ordinary one)', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GORBAG], moverHand: [CONCEALMENT] });
    const started = resolveChain(playRevealingCharacter(state, RIDE_AGAINST_THE_ENEMY, GORBAG));
    expect(started.combat?.uncancelable).toBe(true);
    expect(started.combat?.otherCardsNoEffect).toBe(true);
    expect(viableActions(started, PLAYER_1, 'cancel-attack')).toHaveLength(0);

    // Control: the same attack without the insulation is cancelable by Concealment.
    const ordinary: GameState = { ...started, combat: { ...started.combat!, uncancelable: false, otherCardsNoEffect: false } };
    expect(viableActions(ordinary, PLAYER_1, 'cancel-attack').length).toBeGreaterThan(0);
  });

  // ─── Detainment iff both minion or both hero ──────────────────────────────

  test('hero character vs hero company → detainment', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GIMLI] });
    expect(resolveChain(playRevealingCharacter(state, RIDE_AGAINST_THE_ENEMY, GIMLI)).combat!.detainment).toBe(true);
  });

  test('minion character vs hero company → normal attack', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GORBAG] });
    expect(resolveChain(playRevealingCharacter(state, RIDE_AGAINST_THE_ENEMY, GORBAG)).combat!.detainment).toBe(false);
  });

  test('minion character vs minion company → detainment; hero character vs minion company → normal', () => {
    const minionVsMinion = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GORBAG], moverMinion: true });
    expect(resolveChain(playRevealingCharacter(minionVsMinion, RIDE_AGAINST_THE_ENEMY, GORBAG)).combat!.detainment).toBe(true);
    resetMint();
    const heroVsMinion = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GIMLI], moverMinion: true });
    expect(resolveChain(playRevealingCharacter(heroVsMinion, RIDE_AGAINST_THE_ENEMY, GIMLI)).combat!.detainment).toBe(false);
  });

  // ─── If defeated: opponent's MP pile, kill points ─────────────────────────

  test('if defeated, the character goes to the opponent\'s marshalling point pile and scores its MP as kill points', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GORBAG] });
    const gorbagId = findHandCardId(state, HAZARD_PLAYER, GORBAG);
    const started = resolveChain(playRevealingCharacter(state, RIDE_AGAINST_THE_ENEMY, GORBAG));
    expect(started.players[RESOURCE_PLAYER].marshallingPoints.kill).toBe(0);
    // Roll 12 + Aragorn 6 = 18 > 13: strike defeated; body check 12 > 9: Gorbag defeated.
    const { end } = runAhuntSequence(started, 12);
    expect(end.combat).toBeNull();
    expect(end.players[RESOURCE_PLAYER].killPile.map(c => c.instanceId)).toContain(gorbagId);
    expect(end.players[HAZARD_PLAYER].discardPile.map(c => c.instanceId)).not.toContain(gorbagId);
    expect(end.players[RESOURCE_PLAYER].marshallingPoints.kill).toBe(2);
    assertEveryInstanceReachable(end);
  });

  // ─── Otherwise, discard the character ─────────────────────────────────────

  test('if not defeated, the character is discarded', () => {
    const state = mkState({ hand: [RIDE_AGAINST_THE_ENEMY, GORBAG] });
    const gorbagId = findHandCardId(state, HAZARD_PLAYER, GORBAG);
    const started = resolveChain(playRevealingCharacter(state, RIDE_AGAINST_THE_ENEMY, GORBAG));
    // Roll 2 + 6 = 8 < 13: the strike succeeds.
    const { end } = runAhuntSequence(started, 2);
    expect(end.combat).toBeNull();
    expect(end.players[HAZARD_PLAYER].discardPile.map(c => c.instanceId)).toContain(gorbagId);
    expect(end.players[RESOURCE_PLAYER].killPile.map(c => c.instanceId)).not.toContain(gorbagId);
    expect(end.players[RESOURCE_PLAYER].marshallingPoints.kill).toBe(0);
    assertEveryInstanceReachable(end);
  });
});
