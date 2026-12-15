/**
 * @module as-25.test
 *
 * Card test: Come at Need (as-25)
 * Type: hazard-event (permanent)
 *
 * "Playable if you have an ally able to be attacked in your hand. When this
 *  card is played, place one ally from your hand "off to the side" with it
 *  (the ally gives no marshalling points). The ally must be able to be
 *  attacked. If an opponent's company moves to a site where the ally is
 *  playable, it faces a single-strike attack (with no type) with the
 *  attributes of the ally, except the prowess is increased by 7. The attack is
 *  detainment if the ally and the company are both minion or both hero; and
 *  this card is discarded afterwards. If defeated, discard this card and place
 *  the ally in your opponent's marshalling point pile—he receives the ally's
 *  marshalling points as kill points. You may return the ally to your hand and
 *  discard this card during your organization phase."
 *
 * Effects:
 * - `play-set-aside-from-hand` (filter: any ally, `requireAttackable`,
 *   `noMp`) — one play action per attackable hand ally; the ally is placed off
 *   to the side with the card when it resolves.
 * - `held-ally-attack` (`prowessBonus: 7`) — order-effects attack of the held
 *   ally against a company moving to a site where it is playable
 *   (`engine/held-ally.ts`).
 * - `grant-action` `return-held-ally` (discard self → `return-set-aside-to-hand`)
 *   offered during its owner's organization phase.
 *
 * Fixtures: Gollum (tw-246, hero ally, 2/9, 2 MP, playable at Goblin-gate or
 * Moria), Stinker (le-154, minion ally, 2/9, 2 MP, same sites), Goldberry
 * (tw-245, "May not be attacked"). Aragorn's company moves Rivendell → Moria.
 *
 * Playable: YES — every sentence is implemented and asserted below.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  resetMint, buildHeldAllyState, buildMovingHazardPlayState, runAhuntSequence,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  LORIEN, GOLLUM,
  viableActions, dispatch, resolveChain, findHandCardId, assertEveryInstanceReachable,
} from '../test-helpers.js';
import type { CardDefinitionId, GameState, PlayHazardAction } from '../../index.js';

const COME_AT_NEED = 'as-25' as CardDefinitionId;
const STINKER = 'le-154' as CardDefinitionId;
const GOLDBERRY = 'tw-245' as CardDefinitionId;

describe('Come at Need (as-25)', () => {
  beforeEach(() => resetMint());

  // ─── Play: requires an attackable ally in hand ────────────────────────────

  test('offered once per attackable ally in hand — an ally that may not be attacked is excluded', () => {
    const state = buildMovingHazardPlayState([COME_AT_NEED, GOLLUM, STINKER, GOLDBERRY]);
    const cardId = findHandCardId(state, HAZARD_PLAYER, COME_AT_NEED);
    const plays = viableActions(state, PLAYER_2, 'play-hazard')
      .map(a => a.action as PlayHazardAction)
      .filter(a => a.cardInstanceId === cardId);
    expect(plays.map(a => a.setAsideHandCardInstanceId).sort()).toEqual([
      findHandCardId(state, HAZARD_PLAYER, GOLLUM),
      findHandCardId(state, HAZARD_PLAYER, STINKER),
    ].sort());
  });

  test('NOT playable without an attackable ally in hand', () => {
    const state = buildMovingHazardPlayState([COME_AT_NEED, GOLDBERRY]);
    const cardId = findHandCardId(state, HAZARD_PLAYER, COME_AT_NEED);
    const plays = viableActions(state, PLAYER_2, 'play-hazard')
      .filter(a => (a.action as PlayHazardAction).cardInstanceId === cardId);
    expect(plays).toHaveLength(0);
  });

  test('on resolution the chosen ally goes off to the side with it and gives no marshalling points', () => {
    const state = buildMovingHazardPlayState([COME_AT_NEED, GOLLUM]);
    const cardId = findHandCardId(state, HAZARD_PLAYER, COME_AT_NEED);
    const gollumId = findHandCardId(state, HAZARD_PLAYER, GOLLUM);
    const play = viableActions(state, PLAYER_2, 'play-hazard')
      .find(a => (a.action as PlayHazardAction).cardInstanceId === cardId)!;
    const after = resolveChain(dispatch(state, play.action));

    const hazard = after.players[HAZARD_PLAYER];
    expect(hazard.hand).toHaveLength(0);
    const host = hazard.cardsInPlay.find(c => c.instanceId === cardId);
    expect(host?.setAside).toEqual([gollumId]);
    const ally = hazard.cardsInPlay.find(c => c.instanceId === gollumId);
    expect(ally?.setAsideHost).toBe(cardId);
    expect(hazard.marshallingPoints.ally).toBe(0);
    assertEveryInstanceReachable(after);
  });

  // ─── Attack when an opponent's company moves to a site where the ally is playable ──

  test('a company moving to a site where the ally is playable faces 1 strike, no type, ally prowess + 7, ally body', () => {
    const { state, hostId, allyId } = buildHeldAllyState({ hostDefId: COME_AT_NEED, allyDefId: GOLLUM });
    const next = dispatch(state, viableActions(state, PLAYER_1, 'pass')[0].action);
    const combat = next.combat!;
    expect(combat).not.toBeNull();
    expect(combat.attackSource).toEqual({ type: 'held-ally-attack', hostInstanceId: hostId, allyInstanceId: allyId });
    expect(combat.strikesTotal).toBe(1);
    expect(combat.strikeProwess).toBe(9);
    expect(combat.creatureBody).toBe(9);
    expect(combat.creatureRace).toBeUndefined();
  });

  test('no attack when the company moves to a site where the ally is not playable', () => {
    const { state } = buildHeldAllyState({ hostDefId: COME_AT_NEED, allyDefId: GOLLUM, destination: LORIEN });
    const next = dispatch(state, viableActions(state, PLAYER_1, 'pass')[0].action);
    expect(next.combat).toBeNull();
  });

  // ─── Detainment iff ally and company on the same side ─────────────────────

  test('detainment: hero ally vs hero company; normal: minion ally vs hero company', () => {
    const hero = buildHeldAllyState({ hostDefId: COME_AT_NEED, allyDefId: GOLLUM }).state;
    expect(dispatch(hero, viableActions(hero, PLAYER_1, 'pass')[0].action).combat!.detainment).toBe(true);
    resetMint();
    const minion = buildHeldAllyState({ hostDefId: COME_AT_NEED, allyDefId: STINKER }).state;
    expect(dispatch(minion, viableActions(minion, PLAYER_1, 'pass')[0].action).combat!.detainment).toBe(false);
  });

  test('after a detainment attack that is not defeated, the card is discarded (with its ally)', () => {
    const { state, hostId, allyId } = buildHeldAllyState({ hostDefId: COME_AT_NEED, allyDefId: GOLLUM });
    const started = dispatch(state, viableActions(state, PLAYER_1, 'pass')[0].action);
    // Roll 2 + Aragorn 6 = 8 < 9: strike succeeds (detainment taps).
    const { end } = runAhuntSequence(started, 2);
    expect(end.combat).toBeNull();
    const hazard = end.players[HAZARD_PLAYER];
    expect(hazard.cardsInPlay.some(c => c.instanceId === hostId || c.instanceId === allyId)).toBe(false);
    expect(hazard.discardPile.map(c => c.instanceId)).toEqual(expect.arrayContaining([hostId, allyId]));
    assertEveryInstanceReachable(end);
  });

  test('after a normal attack that is not defeated, the card and ally stay in play', () => {
    const { state, hostId, allyId } = buildHeldAllyState({ hostDefId: COME_AT_NEED, allyDefId: STINKER });
    const started = dispatch(state, viableActions(state, PLAYER_1, 'pass')[0].action);
    const { end } = runAhuntSequence(started, 2);
    expect(end.combat).toBeNull();
    const hazard = end.players[HAZARD_PLAYER];
    expect(hazard.cardsInPlay.find(c => c.instanceId === hostId)).toBeDefined();
    expect(hazard.cardsInPlay.find(c => c.instanceId === allyId)?.setAsideHost).toBe(hostId);
    assertEveryInstanceReachable(end);
  });

  // ─── Defeated: discard this card, ally to opponent's MP pile as kill points ──

  test('if defeated, the card is discarded and the ally goes to the opponent\'s MP pile as kill points', () => {
    const { state, hostId, allyId } = buildHeldAllyState({ hostDefId: COME_AT_NEED, allyDefId: STINKER });
    const started = dispatch(state, viableActions(state, PLAYER_1, 'pass')[0].action);
    expect(started.players[RESOURCE_PLAYER].marshallingPoints.kill).toBe(0);
    // Roll 12 + 6 = 18 > 9: strike defeated; body check 12 > 9: ally defeated.
    const { end } = runAhuntSequence(started, 12);
    expect(end.combat).toBeNull();
    expect(end.players[HAZARD_PLAYER].discardPile.map(c => c.instanceId)).toContain(hostId);
    expect(end.players[HAZARD_PLAYER].cardsInPlay.some(c => c.instanceId === allyId)).toBe(false);
    expect(end.players[RESOURCE_PLAYER].killPile.map(c => c.instanceId)).toContain(allyId);
    expect(end.players[RESOURCE_PLAYER].marshallingPoints.kill).toBe(2);
    assertEveryInstanceReachable(end);
  });

  // ─── Organization phase: return the ally to hand and discard this card ───

  test('during its owner\'s organization phase the ally may be returned to hand and the card discarded', () => {
    const { state, hostId, allyId } = buildHeldAllyState({ hostDefId: COME_AT_NEED, allyDefId: GOLLUM, phase: 'organization' });
    const grants = viableActions(state, PLAYER_2, 'activate-granted-action');
    const ret = grants.find(a => (a.action as { sourceCardId?: string }).sourceCardId === hostId);
    expect(ret).toBeDefined();
    const after = dispatch(state, ret!.action);
    const hazard = after.players[HAZARD_PLAYER];
    expect(hazard.hand.map(c => c.instanceId)).toContain(allyId);
    expect(hazard.discardPile.map(c => c.instanceId)).toContain(hostId);
    expect(hazard.discardPile.map(c => c.instanceId)).not.toContain(allyId);
    expect(hazard.cardsInPlay.some(c => c.instanceId === hostId || c.instanceId === allyId)).toBe(false);
    assertEveryInstanceReachable(after);
  });

  test('the return option is not offered to the opponent', () => {
    const { state, hostId } = buildHeldAllyState({ hostDefId: COME_AT_NEED, allyDefId: GOLLUM, phase: 'organization' });
    const swapped: GameState = { ...state, activePlayer: PLAYER_1 };
    const grants = viableActions(swapped, PLAYER_1, 'activate-granted-action');
    expect(grants.some(a => (a.action as { sourceCardId?: string }).sourceCardId === hostId)).toBe(false);
  });
});
