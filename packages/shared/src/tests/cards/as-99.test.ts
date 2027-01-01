/**
 * @module as-99.test
 *
 * Card test: Sack Over the Head (as-99)
 * Type: minion-resource-event (permanent), alignment ringwraith. Non-unique.
 *
 * Card text:
 *   "Playable on a Troll minion whose company is attacking a hero company with
 *    at least one Dwarf or Hobbit. For each successful strike against a Dwarf
 *    or Hobbit, the character is not wounded, but rather placed 'off to the
 *    side' with this card. Discard if no characters are placed with this card.
 *    Target Troll cannot move to a Darkhaven [{DH}]. At the start of your turn,
 *    make a roll for each character placed with this card. If the result is
 *    greater than 8, the character is eliminated. If target Troll is wounded
 *    or removed from active play, discard this card and the surviving Dwarves
 *    and Hobbits form a company at the Troll's current site or new site."
 *
 * CRF: "Affects any Hobbit or Dwarf wounded by the attack, not just those
 * wounded by the Troll. Its effect is not considered to be taking prisoners."
 *
 * Effects:
 *   1. cvcc-capture-off-to-side — targetRace troll, victimRaces dwarf/hobbit,
 *      defenderAlignments wizard (hero), eliminateRollAbove 8.
 *   2. bearer-site-movement-restriction — siteTypes haven (Darkhaven).
 *
 * | # | Rule                                                               | Status | Mechanism                                         |
 * |---|--------------------------------------------------------------------|--------|---------------------------------------------------|
 * | 1 | Playable on a Troll whose company attacks a hero co. w/ Dwarf/Hobbit | OK   | cvccCapturePlayActions (combat legal actions)    |
 * | 2 | Successful strike vs Dwarf/Hobbit: not wounded, placed off to side | OK     | resolveStrikeCvCC 'captured' + sweepCvccCapture   |
 * | 3 | ...from any attacker of the attack (CRF)                            | OK     | capture keyed on the combat, not the striker      |
 * | 4 | Discard if no characters are placed with this card                 | OK     | sweepCvccCapture after the attack                 |
 * | 5 | Target Troll cannot move to a Darkhaven                            | OK     | bearer-site-movement-restriction                  |
 * | 6 | Start of turn: roll per captive, > 8 eliminates                    | OK     | enqueueCvccCaptureEscapeRolls + dice-check        |
 * | 7 | Troll wounded / removed: discard, captives form a company at site | OK     | sweepCvccCapture release (last-known site)        |
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, buildDeclaredCvccState, resetMint, Phase, CardStatus,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  dispatch, viableActions, findCharInstanceId, setCharStatus, pushCardInPlay,
} from '../test-helpers.js';
import { reduce, Alignment } from '../../index.js';
import type { CardDefinitionId, CardInstanceId, GameState } from '../../index.js';
import type { PlanMovementAction } from '../../types/actions-organization.js';

const SACK = 'as-99' as CardDefinitionId;
const TUMA = 'as-5' as CardDefinitionId;        // minion Troll, prowess 6
const PERCHEN = 'as-4' as CardDefinitionId;     // minion Man, prowess 3
const BILBO = 'tw-131' as CardDefinitionId;     // hero Hobbit, prowess 1
const GIMLI = 'tw-159' as CardDefinitionId;     // hero Dwarf, prowess 5
const DENETHOR = 'tw-140' as CardDefinitionId;  // hero Man, prowess 3
const DAGGER = 'tw-206' as CardDefinitionId;    // minor item
const MORIA_MINION = 'le-392' as CardDefinitionId;
const MORIA_HERO = 'tw-413' as CardDefinitionId;
const DOL_GULDUR = 'le-367' as CardDefinitionId; // minion Darkhaven nearest Moria

describe('Sack Over the Head (as-99)', () => {
  beforeEach(() => resetMint());

  // ─── Rule 1: play window ───────────────────────────────────────────────────

  test('offered during the CvCC only on the attacking Troll', () => {
    const s = buildDeclaredCvccState({
      p1Alignment: Alignment.Ringwraith, p2Alignment: Alignment.Wizard,
      p1Site: MORIA_MINION, p2Site: MORIA_HERO,
      p1Characters: [TUMA, PERCHEN], p2Characters: [GIMLI, DENETHOR], p1Hand: [SACK],
    });
    const plays = viableActions(s, PLAYER_1, 'play-permanent-event');
    expect(plays).toHaveLength(1);
    expect((plays[0].action as { targetCharacterId?: CardInstanceId }).targetCharacterId)
      .toBe(findCharInstanceId(s, RESOURCE_PLAYER, TUMA));
    expect(viableActions(s, PLAYER_2, 'play-permanent-event')).toHaveLength(0);
  });

  test('not offered when the hero company has no Dwarf or Hobbit', () => {
    const s = buildDeclaredCvccState({
      p1Alignment: Alignment.Ringwraith, p2Alignment: Alignment.Wizard,
      p1Site: MORIA_MINION, p2Site: MORIA_HERO,
      p1Characters: [TUMA], p2Characters: [DENETHOR], p1Hand: [SACK],
    });
    expect(viableActions(s, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('not offered when the attacking company has no Troll', () => {
    const s = buildDeclaredCvccState({
      p1Alignment: Alignment.Ringwraith, p2Alignment: Alignment.Wizard,
      p1Site: MORIA_MINION, p2Site: MORIA_HERO,
      p1Characters: [PERCHEN], p2Characters: [GIMLI], p1Hand: [SACK],
    });
    expect(viableActions(s, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('not offered outside combat (organization phase)', () => {
    const s = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: MORIA_MINION, characters: [TUMA] }], hand: [SACK], siteDeck: [] },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MORIA_HERO, characters: [GIMLI] }], hand: [], siteDeck: [] },
      ],
    });
    expect(viableActions(s, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  // ─── Rules 2–4: capture vs wound ───────────────────────────────────────────

  test('a non-victim struck successfully is wounded normally; with no captive the card is discarded after the attack', () => {
    let s = buildDeclaredCvccState({
      p1Alignment: Alignment.Ringwraith, p2Alignment: Alignment.Wizard,
      p1Site: MORIA_MINION, p2Site: MORIA_HERO,
      p1Characters: [TUMA], p2Characters: [DENETHOR, GIMLI], p1Hand: [SACK],
    });
    const tumaId = findCharInstanceId(s, RESOURCE_PLAYER, TUMA);
    const denethorId = findCharInstanceId(s, HAZARD_PLAYER, DENETHOR);
    const sackId = s.players[RESOURCE_PLAYER].hand[0].instanceId;
    s = dispatch(s, viableActions(s, PLAYER_1, 'play-permanent-event')[0].action);
    expect(s.players[RESOURCE_PLAYER].cardsInPlay.find(c => c.instanceId === sackId)?.attachedTo).toBe(tumaId);

    // The defender assigns the Troll's strike to Denethor.
    const assign = viableActions(s, PLAYER_2, 'assign-strike')
      .find(ea => (ea.action as { characterId: CardInstanceId }).characterId === denethorId)!;
    s = dispatch(s, assign.action);
    while (s.combat?.phase === 'assign-strikes') {
      const who = viableActions(s, PLAYER_2, 'pass').length > 0 ? PLAYER_2 : PLAYER_1;
      s = dispatch(s, { type: 'pass', player: who });
    }
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
    s = { ...s, cheatRollTotal: 12 }; // Troll 12+6 beats any Denethor roll (≤ 12+3)
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });

    expect(s.combat?.phase).toBe('body-check');
    expect(s.players[HAZARD_PLAYER].characters[denethorId].status).toBe(CardStatus.Inverted);

    const roll = viableActions(s, PLAYER_1, 'body-check-roll')[0];
    s = dispatch({ ...s, cheatRollTotal: 2 }, roll.action);
    expect(s.combat).toBeNull();
    expect(s.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === sackId)).toBe(false);
    expect(s.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === sackId)).toBe(true);
  });

  describe('after capturing a Hobbit (struck by a non-Troll attacker)', () => {
    let captured: GameState;
    let sackId: CardInstanceId;
    let bilboId: CardInstanceId;
    let daggerId: CardInstanceId;
    let tumaId: CardInstanceId;

    beforeEach(() => {
      let s = buildDeclaredCvccState({
        p1Alignment: Alignment.Ringwraith, p2Alignment: Alignment.Wizard,
        p1Site: MORIA_MINION, p2Site: MORIA_HERO,
        p1Characters: [PERCHEN, TUMA], p2Characters: [{ defId: BILBO, items: [DAGGER] }], p1Hand: [SACK],
      });
      tumaId = findCharInstanceId(s, RESOURCE_PLAYER, TUMA);
      const perchenId = findCharInstanceId(s, RESOURCE_PLAYER, PERCHEN);
      bilboId = findCharInstanceId(s, HAZARD_PLAYER, BILBO);
      daggerId = s.players[HAZARD_PLAYER].characters[bilboId].items[0].instanceId;
      sackId = s.players[RESOURCE_PLAYER].hand[0].instanceId;

      s = dispatch(s, viableActions(s, PLAYER_1, 'play-permanent-event')[0].action);
      s = dispatch(s, { type: 'pass', player: PLAYER_2 });
      const assign = viableActions(s, PLAYER_1, 'assign-strike')
        .find(ea => (ea.action as { attackingCharacterId: unknown }).attackingCharacterId === perchenId)!;
      s = dispatch(s, assign.action);
      s = dispatch(s, { type: 'pass', player: PLAYER_1 }); // Tûma stays an unallocated excess attacker
      s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
      s = { ...s, cheatRollTotal: 12 }; // Perchen 12+3 beats any Bilbo roll (≤ 12+1)
      captured = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });
    });

    test('the Hobbit is not wounded but placed off to the side with the card, with his item', () => {
      expect(captured.combat).toBeNull();
      expect(captured.players[HAZARD_PLAYER].characters[bilboId]).toBeUndefined();
      expect(captured.players[HAZARD_PLAYER].companies.some(c => c.characters.includes(bilboId))).toBe(false);
      expect(captured.players[HAZARD_PLAYER].outOfPlayPile.some(c => c.instanceId === bilboId)).toBe(false);
      expect(captured.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === bilboId)).toBe(false);

      const host = captured.players[RESOURCE_PLAYER].cardsInPlay.find(c => c.instanceId === sackId)!;
      expect(host.attachedTo).toBe(tumaId);
      expect(host.setAside).toEqual([bilboId, daggerId]);
      const bilboAside = captured.players[RESOURCE_PLAYER].cardsInPlay.find(c => c.instanceId === bilboId);
      expect(bilboAside?.setAsideHost).toBe(sackId);
    });

    test('Target Troll cannot move to a Darkhaven', () => {
      const s = buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Organization,
        players: [
          { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: MORIA_MINION, characters: [TUMA] }], hand: [], siteDeck: [DOL_GULDUR] },
          { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MORIA_HERO, characters: [GIMLI] }], hand: [], siteDeck: [] },
        ],
      });
      const dolGuldur = s.players[RESOURCE_PLAYER].siteDeck[0].instanceId;
      expect(viableActions(s, PLAYER_1, 'plan-movement').some(ea => (ea.action as PlanMovementAction).destinationSite === dolGuldur)).toBe(true);

      const troll = findCharInstanceId(s, RESOURCE_PLAYER, TUMA);
      const withSack = pushCardInPlay(s, RESOURCE_PLAYER, {
        instanceId: sackId, definitionId: SACK, status: CardStatus.Untapped, attachedTo: troll,
      });
      expect(viableActions(withSack, PLAYER_1, 'plan-movement').some(ea => (ea.action as PlanMovementAction).destinationSite === dolGuldur)).toBe(false);
      const result = reduce(withSack, {
        type: 'plan-movement', player: PLAYER_1, companyId: withSack.players[RESOURCE_PLAYER].companies[0].id, destinationSite: dolGuldur,
      });
      expect(result.error).toBeDefined();
    });

    test('at the start of the controller\'s turn a roll greater than 8 eliminates the captive', () => {
      const endOfOppTurn: GameState = {
        ...captured,
        activePlayer: PLAYER_2,
        phaseState: { phase: Phase.EndOfTurn, step: 'signal-end', discardDone: [true, true], resetHandDone: [true, true] } as GameState['phaseState'],
      };
      const untap = dispatch(endOfOppTurn, { type: 'pass', player: PLAYER_2 });
      expect(untap.phaseState.phase).toBe(Phase.Untap);
      expect(untap.activePlayer).toBe(PLAYER_1);
      const kind = untap.pendingResolutions[0]?.kind;
      expect(kind?.type).toBe('dice-check');
      if (kind?.type !== 'dice-check') throw new Error('expected dice-check');
      expect(kind.threshold).toBe(8);
      expect(kind.comparison).toBe('gt');
      expect(kind.targetInstanceId).toBe(bilboId);

      const roll = viableActions(untap, PLAYER_1, 'resolve-dice-check')[0];
      const after = dispatch({ ...untap, cheatRollTotal: 9 }, roll.action);
      expect(after.players[HAZARD_PLAYER].outOfPlayPile.some(c => c.instanceId === bilboId)).toBe(true);
      expect(after.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === daggerId)).toBe(true);
      expect(after.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === bilboId)).toBe(false);
      // No characters remain with the card → discarded.
      expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === sackId)).toBe(true);
    });

    test('a roll of 8 or less leaves the captive off to the side', () => {
      const endOfOppTurn: GameState = {
        ...captured,
        activePlayer: PLAYER_2,
        phaseState: { phase: Phase.EndOfTurn, step: 'signal-end', discardDone: [true, true], resetHandDone: [true, true] } as GameState['phaseState'],
      };
      const untap = dispatch(endOfOppTurn, { type: 'pass', player: PLAYER_2 });
      const roll = viableActions(untap, PLAYER_1, 'resolve-dice-check')[0];
      const after = dispatch({ ...untap, cheatRollTotal: 8 }, roll.action);
      expect(after.players[RESOURCE_PLAYER].cardsInPlay.find(c => c.instanceId === bilboId)?.setAsideHost).toBe(sackId);
      expect(after.players[HAZARD_PLAYER].outOfPlayPile.some(c => c.instanceId === bilboId)).toBe(false);
    });

    test('if the Troll is wounded the card is discarded and the captive forms a company at the Troll\'s site', () => {
      const wounded = setCharStatus(captured, RESOURCE_PLAYER, TUMA, CardStatus.Inverted);
      const after = dispatch(wounded, { type: 'pass', player: PLAYER_1 });

      expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === sackId)).toBe(true);
      expect(after.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.setAsideHost === sackId)).toBe(false);
      const bilbo = after.players[HAZARD_PLAYER].characters[bilboId];
      expect(bilbo).toBeDefined();
      expect(bilbo.items.map(i => i.instanceId)).toEqual([daggerId]);
      const company = after.players[HAZARD_PLAYER].companies.find(c => c.characters.includes(bilboId));
      expect(company?.currentSite?.definitionId).toBe(MORIA_MINION);
    });

    test('if the Troll is removed from play the captive forms a company at the Troll\'s last site', () => {
      const p = captured.players[RESOURCE_PLAYER];
      const troll = p.characters[tumaId];
      const rest = { ...p.characters };
      delete rest[tumaId];
      const removed: GameState = {
        ...captured,
        players: [{
          ...p,
          characters: rest,
          companies: p.companies.map(c => ({ ...c, characters: c.characters.filter(id => id !== tumaId) })),
          discardPile: [...p.discardPile, { instanceId: troll.instanceId, definitionId: troll.definitionId }],
        }, captured.players[1]],
      };
      const after = dispatch(removed, { type: 'pass', player: PLAYER_1 });

      expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === sackId)).toBe(true);
      const company = after.players[HAZARD_PLAYER].companies.find(c => c.characters.includes(bilboId));
      expect(company?.currentSite?.definitionId).toBe(MORIA_MINION);
      expect(after.players[HAZARD_PLAYER].characters[bilboId].items.map(i => i.instanceId)).toEqual([daggerId]);
    });
  });
});
