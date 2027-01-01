/**
 * @module tw-494.test
 *
 * Card test: Black Arrow (tw-494)
 * Type: hero-resource-item (minor weapon), non-unique, 1 corruption.
 *
 * Card text:
 *   "Warrior only: Tap Black Arrow to give -1 to the prowess and body of
 *    any one attack against bearer's company. When Black Arrow is tapped,
 *    discard it if its bearer is not a Man."
 *
 * Engine Support:
 * | # | Feature                                             | Status      | Notes                                                  |
 * |---|-----------------------------------------------------|-------------|--------------------------------------------------------|
 * | 1 | Warrior-only gate on activation                     | IMPLEMENTED | `when: bearer.skills $includes warrior`                |
 * | 2 | -1 attack prowess (current attack only for multi-attack creatures) | IMPLEMENTED | `combat.strikeProwess += prowessModifier`; `currentAttackOnlyModifiers` reverted at the attack boundary |
 * | 3 | Tap item → -1 creature body (body check)            | IMPLEMENTED | `combat.creatureBody += bodyModifier`                  |
 * | 4 | Man bearer: item taps                               | IMPLEMENTED | `discardIfBearerNot.race` includes `man`               |
 * | 5 | Non-Man bearer (incl. Dúnadan): item is discarded   | IMPLEMENTED | handler moves item to discard pile                     |
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase,
  viableActions, dispatch,
  findCharInstanceId,
  attachItemToChar,
  makeCancelWindowCombat,
  PLAYER_1, PLAYER_2,
  ARAGORN, THEODEN, GIMLI, FRODO,
  ORC_PATROL, ASSASSIN,
  MORIA, LORIEN, RIVENDELL, MINAS_TIRITH, BREE,
  RESOURCE_PLAYER, HAZARD_PLAYER,
  GLAMDRING,
  makeMHState, resolveChain, handCardId, companyIdAt, charIdAt,
} from '../test-helpers.js';
import { Alignment, CardStatus, Race, SiteType } from '../../index.js';
import type { CardDefinitionId, ModifyAttackAction } from '../../index.js';

const BLACK_ARROW = 'tw-494' as CardDefinitionId;

describe('Black Arrow (tw-494)', () => {
  beforeEach(() => resetMint());

  // ─── Positive: warrior Man bearer, full effect ───────────────────────────

  test('modify-attack IS available when a warrior Man bears the arrow', () => {
    let base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Wizard,
          companies: [{ site: MORIA, characters: [THEODEN] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [FRODO] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    base = attachItemToChar(base, RESOURCE_PLAYER, THEODEN, BLACK_ARROW);

    const combatState = makeCancelWindowCombat(base, {
      creatureDefId: ORC_PATROL,
      creatureRace: Race.Orc,
      attackSourceType: 'creature',
      strikesTotal: 2,
      strikeProwess: 6,
    });

    const modifyActions = viableActions(combatState, PLAYER_1, 'modify-attack');
    expect(modifyActions).toHaveLength(1);

    const theodenId = findCharInstanceId(combatState, RESOURCE_PLAYER, THEODEN);
    const act = modifyActions[0].action as ModifyAttackAction;
    expect(act.characterInstanceId).toBe(theodenId);
  });

  test('executing modify-attack on a warrior Man taps the item and lowers prowess and body', () => {
    let base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Wizard,
          companies: [{ site: MORIA, characters: [THEODEN] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [FRODO] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    base = attachItemToChar(base, RESOURCE_PLAYER, THEODEN, BLACK_ARROW);

    const combatState = makeCancelWindowCombat(base, {
      creatureDefId: ORC_PATROL,
      creatureRace: Race.Orc,
      attackSourceType: 'creature',
      strikesTotal: 2,
      strikeProwess: 6,
    });
    // Set creatureBody explicitly to 7 (ORC_PATROL body) for body-modifier test.
    const combatWithBody = {
      ...combatState,
      combat: { ...combatState.combat!, creatureBody: 7 },
    };

    const modifyActions = viableActions(combatWithBody, PLAYER_1, 'modify-attack');
    expect(modifyActions).toHaveLength(1);

    const after = dispatch(combatWithBody, modifyActions[0].action);

    // Combat still active (not canceled, just modified).
    expect(after.combat).not.toBeNull();
    expect(after.combat!.phase).toBe('assign-strikes');

    // Strike prowess 6 → 5, creature body 7 → 6.
    expect(after.combat!.strikeProwess).toBe(5);
    expect(after.combat!.creatureBody).toBe(6);
    // Single-attack creature: the modifier covers the whole combat.
    expect(after.combat!.currentAttackOnlyModifiers).toBeUndefined();

    // Item is tapped, still on Théoden.
    const theodenId = findCharInstanceId(after, RESOURCE_PLAYER, THEODEN);
    const theoden = after.players[RESOURCE_PLAYER].characters[theodenId];
    expect(theoden.items).toHaveLength(1);
    expect(theoden.items[0].definitionId).toBe(BLACK_ARROW);
    expect(theoden.items[0].status).toBe(CardStatus.Tapped);

    // Item NOT in discard pile.
    const discard = after.players[RESOURCE_PLAYER].discardPile;
    expect(discard.find(c => c.definitionId === BLACK_ARROW)).toBeUndefined();
  });

  // ─── Positive: warrior Dúnadan bearer discards item (Dúnadan is NOT a Man) ─

  test('modify-attack on a warrior Dúnadan discards the item (Dúnadan is NOT a Man)', () => {
    let base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Wizard,
          companies: [{ site: MORIA, characters: [ARAGORN] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [FRODO] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    base = attachItemToChar(base, RESOURCE_PLAYER, ARAGORN, BLACK_ARROW);

    const combatState = makeCancelWindowCombat(base, {
      creatureDefId: ORC_PATROL,
      creatureRace: Race.Orc,
      attackSourceType: 'creature',
      strikesTotal: 2,
      strikeProwess: 6,
    });

    const modifyActions = viableActions(combatState, PLAYER_1, 'modify-attack');
    expect(modifyActions).toHaveLength(1);

    const after = dispatch(combatState, modifyActions[0].action);

    // Modifier still applied — card text: "tap to give -1" first, then discard.
    expect(after.combat!.strikeProwess).toBe(5);

    // Item removed from Aragorn, placed in discard pile (Dúnadan is a distinct race from Man).
    const aragornId = findCharInstanceId(after, RESOURCE_PLAYER, ARAGORN);
    const aragorn = after.players[RESOURCE_PLAYER].characters[aragornId];
    expect(aragorn.items).toHaveLength(0);
    expect(after.players[RESOURCE_PLAYER].discardPile.find(c => c.definitionId === BLACK_ARROW)).toBeDefined();
  });

  // ─── Positive: warrior non-Man bearer discards item ──────────────────────

  test('modify-attack on a warrior Dwarf discards the item but still applies the modifier', () => {
    let base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Wizard,
          companies: [{ site: MORIA, characters: [GIMLI] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [FRODO] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    base = attachItemToChar(base, RESOURCE_PLAYER, GIMLI, BLACK_ARROW);

    const combatState = makeCancelWindowCombat(base, {
      creatureDefId: ORC_PATROL,
      creatureRace: Race.Orc,
      attackSourceType: 'creature',
      strikesTotal: 2,
      strikeProwess: 6,
    });
    const combatWithBody = {
      ...combatState,
      combat: { ...combatState.combat!, creatureBody: 7 },
    };

    const modifyActions = viableActions(combatWithBody, PLAYER_1, 'modify-attack');
    expect(modifyActions).toHaveLength(1);

    const after = dispatch(combatWithBody, modifyActions[0].action);

    // Modifier still applied — card text: "tap to give -1" first, then discard.
    expect(after.combat!.strikeProwess).toBe(5);
    expect(after.combat!.creatureBody).toBe(6);

    // Item removed from Gimli, placed in discard pile.
    const gimliId = findCharInstanceId(after, RESOURCE_PLAYER, GIMLI);
    const gimli = after.players[RESOURCE_PLAYER].characters[gimliId];
    expect(gimli.items).toHaveLength(0);

    const discard = after.players[RESOURCE_PLAYER].discardPile;
    expect(discard.find(c => c.definitionId === BLACK_ARROW)).toBeDefined();
  });

  // ─── Negative: non-warrior bearer cannot activate ────────────────────────

  test('modify-attack is NOT available when bearer lacks the warrior skill', () => {
    // Frodo is a hobbit scout — no warrior skill.
    let base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Wizard,
          companies: [{ site: MORIA, characters: [FRODO] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [ARAGORN] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    base = attachItemToChar(base, RESOURCE_PLAYER, FRODO, BLACK_ARROW);

    const combatState = makeCancelWindowCombat(base, {
      creatureDefId: ORC_PATROL,
      creatureRace: Race.Orc,
      attackSourceType: 'creature',
      strikesTotal: 2,
      strikeProwess: 6,
    });

    const modifyActions = viableActions(combatState, PLAYER_1, 'modify-attack');
    expect(modifyActions).toHaveLength(0);
  });

  // ─── Negative: already-tapped item cannot activate ───────────────────────

  test('modify-attack is NOT available when the arrow is already tapped', () => {
    let base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Wizard,
          companies: [{ site: MORIA, characters: [THEODEN] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [FRODO] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    base = attachItemToChar(base, RESOURCE_PLAYER, THEODEN, BLACK_ARROW);

    // Tap the item up front.
    const theodenId = findCharInstanceId(base, RESOURCE_PLAYER, THEODEN);
    const tappedChar = {
      ...base.players[RESOURCE_PLAYER].characters[theodenId],
    };
    tappedChar.items = tappedChar.items.map(it =>
      it.definitionId === BLACK_ARROW ? { ...it, status: CardStatus.Tapped } : it,
    );
    base = {
      ...base,
      players: [
        {
          ...base.players[RESOURCE_PLAYER],
          characters: {
            ...base.players[RESOURCE_PLAYER].characters,
            [theodenId as string]: tappedChar,
          },
        },
        base.players[1],
      ] as unknown as typeof base.players,
    };

    const combatState = makeCancelWindowCombat(base, {
      creatureDefId: ORC_PATROL,
      creatureRace: Race.Orc,
      attackSourceType: 'creature',
      strikesTotal: 2,
      strikeProwess: 6,
    });

    const modifyActions = viableActions(combatState, PLAYER_1, 'modify-attack');
    expect(modifyActions).toHaveLength(0);
  });

  // ─── Two arrows on different characters tap independently ────────────────

  test('two Black Arrows on two warriors produce two independent modify-attack actions', () => {
    let base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Wizard,
          companies: [{ site: MORIA, characters: [THEODEN, ARAGORN] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [FRODO] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    base = attachItemToChar(base, RESOURCE_PLAYER, THEODEN, BLACK_ARROW);
    base = attachItemToChar(base, RESOURCE_PLAYER, ARAGORN, BLACK_ARROW);

    const combatState = makeCancelWindowCombat(base, {
      creatureDefId: ORC_PATROL,
      creatureRace: Race.Orc,
      attackSourceType: 'creature',
      strikesTotal: 2,
      strikeProwess: 6,
    });

    const modifyActions = viableActions(combatState, PLAYER_1, 'modify-attack');
    expect(modifyActions).toHaveLength(2);

    // Applying both yields -2 prowess cumulatively.
    const afterFirst = dispatch(combatState, modifyActions[0].action);
    expect(afterFirst.combat!.strikeProwess).toBe(5);

    const secondActions = viableActions(afterFirst, PLAYER_1, 'modify-attack');
    expect(secondActions).toHaveLength(1);
    const afterSecond = dispatch(afterFirst, secondActions[0].action);
    expect(afterSecond.combat!.strikeProwess).toBe(4);
  });

  // ─── Regression: site automatic attack in a multi-character company ──────

  test('modify-attack IS available during a site automatic-attack even when the bearer is not the strike target', () => {
    // Game moab9vqb-68zlad seq 85: Brand (warrior, Man) bore two Black Arrows
    // in a 4-character company at a Dragon automatic-attack site. The strike
    // was assigned to a different (non-bearer) character, but the modifier
    // applies to "any one attack against bearer's company" — so the action
    // must be offered during the pre-assignment window regardless of which
    // character will take the strike.
    let base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Wizard,
          companies: [{ site: MORIA, characters: [GIMLI, THEODEN] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [FRODO] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    // Black Arrow on Théoden (warrior, Man); Gimli (warrior, Dwarf) will be the strike target.
    base = attachItemToChar(base, RESOURCE_PLAYER, THEODEN, BLACK_ARROW);

    const combatState = makeCancelWindowCombat(base, {
      creatureRace: Race.Dragon,
      attackSourceType: 'automatic-attack',
      strikesTotal: 1,
      strikeProwess: 14,
    });

    const modifyActions = viableActions(combatState, PLAYER_1, 'modify-attack');
    expect(modifyActions).toHaveLength(1);

    const act = modifyActions[0].action as ModifyAttackAction;
    const theodenId = findCharInstanceId(combatState, RESOURCE_PLAYER, THEODEN);
    expect(act.characterInstanceId).toBe(theodenId);
  });

  // ─── Regression: Black Arrow does not occupy the weapon slot ────────────

  test('Black Arrow does not compete for the weapon slot — a real weapon borne alongside it still applies its bonus', () => {
    // Bug report (game msdenbx7-gcyhn5, seq 247): Beorn bore Black Arrow and
    // Orcrist together and Orcrist's prowess bonus never applied. Root cause:
    // Black Arrow was mistakenly tagged with the "weapon" keyword, so rule
    // 9.15/6.1.3's "one weapon in use at a time" made Black Arrow (borne
    // first) occupy the weapon slot instead of Orcrist. Unlike every other
    // weapon in the card data, Black Arrow's card text never says "Weapon." —
    // it should not occupy the slot at all, so a true weapon borne alongside
    // it (regardless of carrying order) applies its bonus normally.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Wizard,
          companies: [{ site: MORIA, characters: [{ defId: THEODEN, items: [BLACK_ARROW, GLAMDRING] }] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: LORIEN, characters: [FRODO] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });

    const theodenId = findCharInstanceId(base, RESOURCE_PLAYER, THEODEN);
    const theoden = base.players[RESOURCE_PLAYER].characters[theodenId];

    // Glamdring: +3 prowess to a maximum of 8. Théoden's printed prowess is 5.
    expect(theoden.effectiveStats.prowess).toBe(8);
    // No declaration was needed to bring Glamdring into use — Black Arrow
    // never held the weapon slot to begin with.
    expect(viableActions(base, PLAYER_1, 'use-item')).toHaveLength(0);
  });
  // ─── Regression: multi-attack creature (Assassin tw-8) ───────────────────

  test('Black Arrow lowers only the first of Assassin\'s three attacks (bug report regression)', () => {
    // Game myb58y49-izjlk2 seq 285: Black Arrow was tapped against Assassin
    // ("Three attacks (of one strike each)") and all three attacks were faced
    // at prowess 10. "Any one attack" covers only the attack being faced; the
    // later attacks keep Assassin's printed prowess 11.
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: BREE, characters: [ARAGORN, { defId: THEODEN, items: [BLACK_ARROW] }, GIMLI] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [] }],
          hand: [ASSASSIN],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    const gameState = {
      ...state,
      phaseState: makeMHState({
        resolvedSitePath: [],
        resolvedSitePathNames: [],
        destinationSiteType: SiteType.BorderHold,
        destinationSiteName: 'Bree',
      }),
    };

    const afterPlay = dispatch(gameState, {
      type: 'play-hazard',
      player: PLAYER_2,
      cardInstanceId: handCardId(gameState, HAZARD_PLAYER),
      targetCompanyId: companyIdAt(gameState, RESOURCE_PLAYER),
      keyedBy: { method: 'site-type' as const, value: 'border-hold' },
    });
    const afterChain = resolveChain(afterPlay);
    expect(afterChain.combat!.strikeProwess).toBe(11);

    const modifyActions = viableActions(afterChain, PLAYER_1, 'modify-attack');
    expect(modifyActions).toHaveLength(1);
    const afterArrow = dispatch(afterChain, modifyActions[0].action);
    expect(afterArrow.combat!.strikeProwess).toBe(10);
    expect(afterArrow.combat!.multiAttackCount).toBe(3);
    expect(afterArrow.combat!.currentAttackOnlyModifiers?.prowess).toBe(-1);

    const afterPass = dispatch(afterArrow, { type: 'pass', player: PLAYER_1 });
    const aragornId = charIdAt(afterPass, RESOURCE_PLAYER, 0, 0);
    const assigned = dispatch(afterPass, { type: 'assign-strike', player: PLAYER_2, characterId: aragornId, tapped: false });
    expect(assigned.combat!.assignmentPhase).toBe('cancel-by-tap');

    const noCancel = dispatch(assigned, { type: 'pass', player: PLAYER_1 });
    expect(noCancel.combat!.phase).toBe('choose-strike-order');
    const firstFaced = dispatch(noCancel, viableActions(noCancel, PLAYER_1, 'choose-strike-order')[0].action);
    expect(firstFaced.combat!.phase).toBe('resolve-strike');
    expect(firstFaced.combat!.strikeProwess).toBe(10);

    // Aragorn (prowess 6) rolls 12 and defeats the strike; Assassin has no body.
    const rolled1 = { ...firstFaced, cheatRollTotal: 12 };
    const resolve1 = viableActions(rolled1, PLAYER_1, 'resolve-strike')
      .find(a => 'tapToFight' in a.action && a.action.tapToFight)!.action;
    const afterFirst = dispatch(rolled1, resolve1);

    expect(afterFirst.combat).not.toBeNull();
    expect(afterFirst.combat!.strikeProwess).toBe(11);
    expect(afterFirst.combat!.currentAttackOnlyModifiers).toBeUndefined();
    const lastEntry = afterFirst.combat!.attackLog![afterFirst.combat!.attackLog!.length - 1];
    expect(lastEntry.kind).toBe('prowess');
    expect((lastEntry as { before: number }).before).toBe(10);
    expect((lastEntry as { after: number }).after).toBe(11);

    // The reopened cancel-by-tap window is passed; the second attack is faced at 11.
    expect(afterFirst.combat!.assignmentPhase).toBe('cancel-by-tap');
    const pass2 = dispatch(afterFirst, { type: 'pass', player: PLAYER_1 });
    const secondFaced = pass2.combat!.phase === 'choose-strike-order'
      ? dispatch(pass2, viableActions(pass2, PLAYER_1, 'choose-strike-order')[0].action)
      : pass2;
    expect(secondFaced.combat!.phase).toBe('resolve-strike');
    expect(secondFaced.combat!.strikeProwess).toBe(11);
  });

  test('Black Arrow\'s -1 survives canceling a later Assassin attack before the first is faced', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: BREE, characters: [ARAGORN, { defId: THEODEN, items: [BLACK_ARROW] }, GIMLI] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [] }],
          hand: [ASSASSIN],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    const gameState = {
      ...state,
      phaseState: makeMHState({
        resolvedSitePath: [],
        resolvedSitePathNames: [],
        destinationSiteType: SiteType.BorderHold,
        destinationSiteName: 'Bree',
      }),
    };

    const afterChain = resolveChain(dispatch(gameState, {
      type: 'play-hazard',
      player: PLAYER_2,
      cardInstanceId: handCardId(gameState, HAZARD_PLAYER),
      targetCompanyId: companyIdAt(gameState, RESOURCE_PLAYER),
      keyedBy: { method: 'site-type' as const, value: 'border-hold' },
    }));
    const afterArrow = dispatch(afterChain, viableActions(afterChain, PLAYER_1, 'modify-attack')[0].action);
    const afterPass = dispatch(afterArrow, { type: 'pass', player: PLAYER_1 });
    const aragornId = charIdAt(afterPass, RESOURCE_PLAYER, 0, 0);
    const gimliId = charIdAt(afterPass, RESOURCE_PLAYER, 0, 2);
    const assigned = dispatch(afterPass, { type: 'assign-strike', player: PLAYER_2, characterId: aragornId, tapped: false });
    expect(assigned.combat!.assignmentPhase).toBe('cancel-by-tap');

    // Gimli taps to cancel one attack before any is faced.
    const canceled = dispatch(assigned, { type: 'cancel-by-tap', player: PLAYER_1, characterId: gimliId });
    expect(canceled.combat!.strikeAssignments).toHaveLength(2);
    expect(canceled.combat!.strikeProwess).toBe(10);

    const toOrder = canceled.combat!.assignmentPhase === 'cancel-by-tap' && canceled.combat!.phase === 'assign-strikes'
      ? dispatch(canceled, { type: 'pass', player: PLAYER_1 })
      : canceled;
    expect(toOrder.combat!.phase).toBe('choose-strike-order');
    const firstFaced = dispatch(toOrder, viableActions(toOrder, PLAYER_1, 'choose-strike-order')[0].action);
    expect(firstFaced.combat!.strikeProwess).toBe(10);

    const rolled = { ...firstFaced, cheatRollTotal: 12 };
    const resolve = viableActions(rolled, PLAYER_1, 'resolve-strike')
      .find(a => 'tapToFight' in a.action && a.action.tapToFight)!.action;
    const afterFirst = dispatch(rolled, resolve);

    // The last remaining attack is faced at Assassin's printed prowess.
    expect(afterFirst.combat).not.toBeNull();
    expect(afterFirst.combat!.strikeProwess).toBe(11);
    expect(afterFirst.combat!.currentAttackOnlyModifiers).toBeUndefined();
  });
});
