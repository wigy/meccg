/**
 * @module dm-84.test
 *
 * Card test: Reluctant Final Parting (dm-84)
 * Type: hazard-event (permanent), non-unique.
 *
 * "Discard any ally if its current site is an Under-deeps site or if its
 *  current site's nearest Haven/Darkhaven [{H}] is not the same as the
 *  nearest Haven/Darkhaven [{H}] for the site at which the ally can be
 *  played. Determine nearest Haven using site cards of the same alignment
 *  (minion/hero) as the ally. Discard this card when any play deck is
 *  exhausted. Cannot be duplicated. This card has no effect on The Balrog
 *  ally and cannot be played if your opponent is a Balrog player."
 *
 * | # | Rule                                              | Encoding                                              |
 * |---|---------------------------------------------------|-------------------------------------------------------|
 * | 1 | Discard ally at an Under-deeps site               | discard-allies-away-from-home (postReduce sweep)      |
 * | 2 | Discard ally whose site's nearest Haven differs   | discard-allies-away-from-home (home Havens of every   |
 * |   | from its playable site's nearest Haven            |   site the ally is playable at; Haven = own nearest)  |
 * | 3 | Nearest Haven judged on same-alignment site cards | same-named hero/minion site card of ally's alignment  |
 * | 4 | Discard when any play deck is exhausted           | on-event play-deck-exhausted self-discard             |
 * | 5 | Cannot be duplicated                              | duplication-limit scope game max 1                    |
 * | 6 | No effect on The Balrog ally                      | exemptAllyNames ["The Balrog"]                        |
 * | 7 | Not playable if opponent is a Balrog player       | play-restriction unplayable-when (MEBA)               |
 *
 * Playable: YES
 *
 * Fixtures (nearest Havens from the card data):
 *   Goldberry tw-245 (hero ally, Old Forest → Rivendell)
 *   Gollum tw-246 (hero ally, Goblin-gate → Rivendell, Moria → Lórien)
 *   Stinker le-154 (minion ally, minion Goblin-gate → Carn Dûm, minion Moria → Dol Guldur)
 *   The Balrog as-71 (minion ally, The Under-gates)
 *   Hero sites: Bree → Rivendell, Edoras → Lórien, The Under-gates dm-38 (Under-deeps)
 *   Minion sites: Old Forest as-156 → Carn Dûm, Lórien as-155 → Dol Guldur,
 *     Bree le-356 → Carn Dûm, Edoras le-372 → Minas Morgul, The Under-gates as-165
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  ARAGORN, LEGOLAS,
  RIVENDELL, LORIEN, BREE, EDORAS, MINAS_TIRITH, MORIA,
  addCardInPlay, attachAllyToChar, dispatch, viableActions, resolveChain,
  makeMHState, findHandCardId, allyDefIdsOf, discardPileDefIdsOf,
  SAPLING_OF_THE_WHITE_TREE,
} from '../test-helpers.js';
import { Alignment } from '../../index.js';
import type { CardDefinitionId, EndOfTurnPhaseState, GameState, PlayHazardAction } from '../../index.js';

const RELUCTANT_FINAL_PARTING = 'dm-84' as CardDefinitionId;
const GOLDBERRY = 'tw-245' as CardDefinitionId;
const GOLLUM = 'tw-246' as CardDefinitionId;
const STINKER = 'le-154' as CardDefinitionId;
const THE_BALROG_ALLY = 'as-71' as CardDefinitionId;
const GORBAG = 'le-11' as CardDefinitionId;
const DOL_GULDUR = 'le-367' as CardDefinitionId;
const UNDER_GATES_HERO = 'dm-38' as CardDefinitionId;
const UNDER_GATES_MINION = 'as-165' as CardDefinitionId;
const OLD_FOREST_MINION = 'as-156' as CardDefinitionId;
const LORIEN_MINION = 'as-155' as CardDefinitionId;
const BREE_MINION = 'le-356' as CardDefinitionId;
const EDORAS_MINION = 'le-372' as CardDefinitionId;

const GRISHNAKH = 'le-12' as CardDefinitionId;
const GULLA = 'le-13' as CardDefinitionId;

describe('Reluctant Final Parting (dm-84)', () => {
  beforeEach(() => resetMint());

  // ─── Entering play: the sweep fires immediately ───────────────────────────

  test('played as a hazard, it discards an ally whose site has a different nearest Haven', () => {
    // Goldberry (home: Old Forest → Rivendell) is with Aragorn at Edoras (→ Lórien).
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: EDORAS, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [RELUCTANT_FINAL_PARTING], siteDeck: [MORIA] },
      ],
    });
    const state: GameState = { ...attachAllyToChar(base, RESOURCE_PLAYER, ARAGORN, GOLDBERRY), phaseState: makeMHState() };
    const cardId = findHandCardId(state, HAZARD_PLAYER, RELUCTANT_FINAL_PARTING);
    const play = viableActions(state, PLAYER_2, 'play-hazard')
      .map(ea => ea.action as PlayHazardAction)
      .find(a => a.cardInstanceId === cardId)!;
    expect(play).toBeDefined();

    const after = resolveChain(dispatch(state, play));
    expect(after.players[HAZARD_PLAYER].cardsInPlay.some(c => c.definitionId === RELUCTANT_FINAL_PARTING)).toBe(true);
    expect(allyDefIdsOf(after, RESOURCE_PLAYER)).not.toContain(GOLDBERRY);
    expect(discardPileDefIdsOf(after, RESOURCE_PLAYER)).toContain(GOLDBERRY);
  });

  test('an ally at a site sharing its home Haven stays in play', () => {
    // Goldberry at Bree (→ Rivendell), same as Old Forest (→ Rivendell).
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: BREE, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [RELUCTANT_FINAL_PARTING], siteDeck: [MORIA] },
      ],
    });
    const state: GameState = { ...attachAllyToChar(base, RESOURCE_PLAYER, ARAGORN, GOLDBERRY), phaseState: makeMHState() };
    const cardId = findHandCardId(state, HAZARD_PLAYER, RELUCTANT_FINAL_PARTING);
    const play = viableActions(state, PLAYER_2, 'play-hazard')
      .map(ea => ea.action as PlayHazardAction)
      .find(a => a.cardInstanceId === cardId)!;

    const after = resolveChain(dispatch(state, play));
    expect(after.players[HAZARD_PLAYER].cardsInPlay.some(c => c.definitionId === RELUCTANT_FINAL_PARTING)).toBe(true);
    expect(allyDefIdsOf(after, RESOURCE_PLAYER)).toContain(GOLDBERRY);
  });

  // ─── Continuous sweep while in play ───────────────────────────────────────

  test('a Haven is its own nearest Haven: Goldberry stays at Rivendell, leaves at Lórien', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }, { site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: DOL_GULDUR, characters: [GORBAG] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const withAllies = attachAllyToChar(attachAllyToChar(base, RESOURCE_PLAYER, ARAGORN, GOLDBERRY), RESOURCE_PLAYER, LEGOLAS, GOLDBERRY);
    const state = addCardInPlay(withAllies, HAZARD_PLAYER, RELUCTANT_FINAL_PARTING);

    const after = dispatch(state, { type: 'pass', player: PLAYER_1 });
    expect(allyDefIdsOf(after, RESOURCE_PLAYER)).toEqual([GOLDBERRY]);
    const aragorn = Object.values(after.players[RESOURCE_PLAYER].characters).find(c => c.definitionId === ARAGORN)!;
    expect(aragorn.allies.map(a => a.definitionId)).toEqual([GOLDBERRY]);
    expect(discardPileDefIdsOf(after, RESOURCE_PLAYER).filter(id => id === GOLDBERRY)).toHaveLength(1);
  });

  test('an ally playable at several sites keeps every one of their nearest Havens as home', () => {
    // Gollum: Goblin-gate (→ Rivendell) and Moria (→ Lórien). Edoras (→ Lórien)
    // and Bree (→ Rivendell) both keep him.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: EDORAS, characters: [ARAGORN] }, { site: BREE, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: DOL_GULDUR, characters: [GORBAG] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const withAllies = attachAllyToChar(attachAllyToChar(base, RESOURCE_PLAYER, ARAGORN, GOLLUM), RESOURCE_PLAYER, LEGOLAS, GOLLUM);
    const state = addCardInPlay(withAllies, HAZARD_PLAYER, RELUCTANT_FINAL_PARTING);

    const after = dispatch(state, { type: 'pass', player: PLAYER_1 });
    expect(allyDefIdsOf(after, RESOURCE_PLAYER)).toEqual([GOLLUM, GOLLUM]);
  });

  test('an ally at an Under-deeps site is discarded', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: UNDER_GATES_HERO, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: DOL_GULDUR, characters: [GORBAG] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const state = addCardInPlay(attachAllyToChar(base, RESOURCE_PLAYER, ARAGORN, GOLLUM), HAZARD_PLAYER, RELUCTANT_FINAL_PARTING);

    const after = dispatch(state, { type: 'pass', player: PLAYER_1 });
    expect(allyDefIdsOf(after, RESOURCE_PLAYER)).toEqual([]);
    expect(discardPileDefIdsOf(after, RESOURCE_PLAYER)).toContain(GOLLUM);
  });

  test('nothing is discarded while the card is not in play', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: UNDER_GATES_HERO, characters: [ARAGORN] }, { site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: DOL_GULDUR, characters: [GORBAG] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const state = attachAllyToChar(attachAllyToChar(base, RESOURCE_PLAYER, ARAGORN, GOLLUM), RESOURCE_PLAYER, LEGOLAS, GOLDBERRY);

    const after = dispatch(state, { type: 'pass', player: PLAYER_1 });
    expect([...allyDefIdsOf(after, RESOURCE_PLAYER)].sort()).toEqual([GOLDBERRY, GOLLUM].sort());
  });

  // ─── Same-alignment site cards ────────────────────────────────────────────

  test('a hero ally at a minion site is judged on the hero copy of that site', () => {
    // Minion Old Forest's nearest Darkhaven is Carn Dûm, but the hero Old
    // Forest (→ Rivendell) is Goldberry's own playable site: she stays.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: OLD_FOREST_MINION, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: DOL_GULDUR, characters: [GORBAG] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const state = addCardInPlay(attachAllyToChar(base, RESOURCE_PLAYER, ARAGORN, GOLDBERRY), HAZARD_PLAYER, RELUCTANT_FINAL_PARTING);

    const after = dispatch(state, { type: 'pass', player: PLAYER_1 });
    expect(allyDefIdsOf(after, RESOURCE_PLAYER)).toEqual([GOLDBERRY]);
  });

  test('a minion ally uses minion site cards — and the effect reaches the hazard player\'s allies too', () => {
    // Stinker's home Darkhavens are Carn Dûm (minion Goblin-gate) and Dol Guldur
    // (minion Moria). Minion Lórien (→ Dol Guldur) and minion Bree (→ Carn Dûm)
    // keep him; minion Edoras (→ Minas Morgul) does not.
    const base = buildTestState({
      activePlayer: PLAYER_2,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        {
          id: PLAYER_2,
          companies: [
            { site: LORIEN_MINION, characters: [GORBAG] },
            { site: BREE_MINION, characters: [GRISHNAKH] },
            { site: EDORAS_MINION, characters: [GULLA] },
          ],
          hand: [],
          siteDeck: [MORIA],
        },
      ],
    });
    let withAllies = attachAllyToChar(base, HAZARD_PLAYER, GORBAG, STINKER);
    withAllies = attachAllyToChar(withAllies, HAZARD_PLAYER, GRISHNAKH, STINKER);
    withAllies = attachAllyToChar(withAllies, HAZARD_PLAYER, GULLA, STINKER);
    // The card is played by the opponent (player 1 here) on player 2's turn.
    const state = addCardInPlay(withAllies, RESOURCE_PLAYER, RELUCTANT_FINAL_PARTING);

    const after = dispatch(state, { type: 'pass', player: PLAYER_2 });
    expect(allyDefIdsOf(after, HAZARD_PLAYER)).toEqual([STINKER, STINKER]);
    expect(discardPileDefIdsOf(after, HAZARD_PLAYER).filter(id => id === STINKER)).toHaveLength(1);
    const gulla = Object.values(after.players[HAZARD_PLAYER].characters).find(c => c.definitionId === GULLA)!;
    expect(gulla.allies).toHaveLength(0);
  });

  // ─── The Balrog ally is exempt ────────────────────────────────────────────

  test('has no effect on The Balrog ally, even at an Under-deeps site', () => {
    const base = buildTestState({
      activePlayer: PLAYER_2,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: UNDER_GATES_MINION, characters: [GORBAG] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const withAllies = attachAllyToChar(attachAllyToChar(base, HAZARD_PLAYER, GORBAG, THE_BALROG_ALLY), HAZARD_PLAYER, GORBAG, STINKER);
    const state = addCardInPlay(withAllies, RESOURCE_PLAYER, RELUCTANT_FINAL_PARTING);

    const after = dispatch(state, { type: 'pass', player: PLAYER_2 });
    expect(allyDefIdsOf(after, HAZARD_PLAYER)).toEqual([THE_BALROG_ALLY]);
    expect(discardPileDefIdsOf(after, HAZARD_PLAYER)).toContain(STINKER);
  });

  // ─── Discard when any play deck is exhausted ──────────────────────────────

  test('discarded when a play deck exhaustion completes', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.EndOfTurn,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA], playDeck: [], discardPile: [SAPLING_OF_THE_WHITE_TREE] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const resetHand: GameState = {
      ...base,
      phaseState: { ...(base.phaseState as EndOfTurnPhaseState), step: 'reset-hand' as const, discardDone: [true, true] as [boolean, boolean], resetHandDone: [false, true] as [boolean, boolean] } as EndOfTurnPhaseState,
    };
    const state = addCardInPlay(resetHand, HAZARD_PLAYER, RELUCTANT_FINAL_PARTING);

    const exhausting = dispatch(state, { type: 'deck-exhaust', player: PLAYER_1 });
    expect(exhausting.players[HAZARD_PLAYER].cardsInPlay.some(c => c.definitionId === RELUCTANT_FINAL_PARTING)).toBe(true);
    const after = dispatch(exhausting, { type: 'pass', player: PLAYER_1 });
    expect(after.players[HAZARD_PLAYER].cardsInPlay.some(c => c.definitionId === RELUCTANT_FINAL_PARTING)).toBe(false);
    expect(discardPileDefIdsOf(after, HAZARD_PLAYER)).toContain(RELUCTANT_FINAL_PARTING);
  });

  // ─── Cannot be duplicated / not against a Balrog player ───────────────────

  test('cannot be duplicated: not playable while a copy is in play', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: BREE, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [RELUCTANT_FINAL_PARTING], siteDeck: [MORIA] },
      ],
    });
    const state: GameState = { ...addCardInPlay(base, HAZARD_PLAYER, RELUCTANT_FINAL_PARTING), phaseState: makeMHState() };
    const cardId = findHandCardId(state, HAZARD_PLAYER, RELUCTANT_FINAL_PARTING);
    const plays = viableActions(state, PLAYER_2, 'play-hazard')
      .filter(ea => (ea.action as PlayHazardAction).cardInstanceId === cardId);
    expect(plays).toHaveLength(0);
  });

  test('cannot be played if the opponent is a Balrog player', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Balrog, companies: [{ site: DOL_GULDUR, characters: [GORBAG] }], hand: [], siteDeck: [] },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [RELUCTANT_FINAL_PARTING], siteDeck: [] },
      ],
    });
    const state: GameState = { ...base, phaseState: makeMHState() };
    const cardId = findHandCardId(state, HAZARD_PLAYER, RELUCTANT_FINAL_PARTING);
    const plays = viableActions(state, PLAYER_2, 'play-hazard')
      .filter(ea => (ea.action as PlayHazardAction).cardInstanceId === cardId);
    expect(plays).toHaveLength(0);
  });
});
