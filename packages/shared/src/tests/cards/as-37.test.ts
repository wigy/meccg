/**
 * @module as-37.test
 *
 * Card test: Short Legs Are Slow (as-37)
 * Type: hazard-event (permanent)
 *
 * Card text:
 *   "This card affects companies with at least as many Hobbits as non-Hobbit
 *    characters. The number of region cards affected companies can play is
 *    reduced by one (normally from four to three). Affected companies cannot
 *    use starter movement if region movement is being used in the game.
 *    Cannot be duplicated. Discard when any play deck is exhausted."
 *
 * Effects:
 *   1. region-movement-limit reduce:1 min:0 noStarterMovement:true, gated on
 *      `company.hobbits >= company.nonHobbits` (company-scoped context built by
 *      `buildRegionLimitCompanyContext`) — max region distance 4 → 3 and no
 *      starter movement for an affected company. Region movement is always in
 *      use in this implementation, so the starter ban is unconditional.
 *   2. duplication-limit scope:game max:1 — cannot be duplicated
 *   3. on-event: play-deck-exhausted → discard-self
 *
 * | # | Effect                                       | Status | Notes                                         |
 * |---|----------------------------------------------|--------|-----------------------------------------------|
 * | 1 | region-movement-limit (company-gated)        | OK     | org plan-movement, M/H select-company/declare |
 * | 2 | duplication-limit (game, max 1)              | OK     | movement-hazard.ts duplication check          |
 * | 3 | on-event: play-deck-exhausted, discard-self  | OK     | completeDeckExhaust                           |
 *
 * Geography (region distances from Rivendell): Moria = 3, Isengard = 4.
 * Rivendell → Ettenmoors is a hero starter adjacency (also region-reachable).
 *
 * Playable: YES
 * CERTIFIED
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  ARAGORN, LEGOLAS, GIMLI,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH, ISENGARD,
  buildTestState, resetMint,
  addCardInPlay,
  dispatch,
  expectInDiscardPile,
  SAPLING_OF_THE_WHITE_TREE,
  Phase,
  makeMHState,
  viableActions,
} from '../test-helpers.js';
import { computeLegalActions } from '../../index.js';
import { FRODO, BILBO } from '../../card-ids.js';
import { MovementType } from '../../types/common.js';
import { resolveInstanceId } from '../../types/state.js';
import type { CardInPlay, CardInstanceId, CardDefinitionId, EndOfTurnPhaseState, MovementHazardPhaseState, GameState } from '../../index.js';
import { CardStatus } from '../../index.js';

const SHORT_LEGS = 'as-37' as CardDefinitionId;
const ETTENMOORS = 'tw-395' as CardDefinitionId;

const shortLegsInPlay: CardInPlay = {
  instanceId: 'sls-1' as CardInstanceId,
  definitionId: SHORT_LEGS,
  status: CardStatus.Untapped,
};

/** Org phase: P1's company (given characters) at Rivendell, may plan to Moria (3) or Isengard (4). */
const orgState = (characters: CardDefinitionId[]): GameState => buildTestState({
  activePlayer: PLAYER_1,
  phase: Phase.Organization,
  players: [
    { id: PLAYER_1, companies: [{ site: RIVENDELL, characters }], hand: [], siteDeck: [MORIA, ISENGARD] },
    { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
  ],
});

const reachOf = (state: GameState): string[] => computeLegalActions(state, PLAYER_1)
  .filter(ea => ea.viable && ea.action.type === 'plan-movement')
  .map(ea => resolveInstanceId(state, (ea.action as { destinationSite: CardInstanceId }).destinationSite) as string);

/** M/H reveal-new-site for a company (given characters) moving Rivendell → Ettenmoors. */
const declarePathState = (characters: CardDefinitionId[]): GameState => ({
  ...buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      { id: PLAYER_1, companies: [{ site: RIVENDELL, characters, destinationSite: ETTENMOORS }], hand: [], siteDeck: [] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
    ],
  }),
  phaseState: makeMHState({ step: 'reveal-new-site', siteRevealed: false, activeCompanyIndex: 0 }),
});

const pathOptions = (state: GameState, movementType: MovementType) => computeLegalActions(state, PLAYER_1)
  .filter(a => a.viable && a.action.type === 'declare-path'
    && (a.action as { movementType?: MovementType }).movementType === movementType);

describe('Short Legs Are Slow (as-37)', () => {
  beforeEach(() => resetMint());

  // ---- Rule 1+2: affected companies — region cards reduced by one ----

  test('without the card, a Hobbit company may plan a 4-region move', () => {
    const reach = reachOf(orgState([FRODO]));
    expect(reach).toContain(MORIA as string);
    expect(reach).toContain(ISENGARD as string);
  });

  test('an all-Hobbit company is limited to three regions', () => {
    const state = addCardInPlay(orgState([FRODO, BILBO]), HAZARD_PLAYER, SHORT_LEGS);
    const reach = reachOf(state);
    expect(reach).toContain(MORIA as string);        // 3 regions — still allowed
    expect(reach).not.toContain(ISENGARD as string); // 4 regions — now too far
  });

  test('equal numbers of Hobbits and non-Hobbits ("at least as many") is affected', () => {
    const state = addCardInPlay(orgState([FRODO, ARAGORN]), HAZARD_PLAYER, SHORT_LEGS);
    const reach = reachOf(state);
    expect(reach).toContain(MORIA as string);
    expect(reach).not.toContain(ISENGARD as string);
  });

  test('a company with more non-Hobbits than Hobbits is not affected', () => {
    const state = addCardInPlay(orgState([FRODO, ARAGORN, GIMLI]), HAZARD_PLAYER, SHORT_LEGS);
    expect(reachOf(state)).toContain(ISENGARD as string);
  });

  test('a company with no Hobbits is not affected', () => {
    const state = addCardInPlay(orgState([ARAGORN]), HAZARD_PLAYER, SHORT_LEGS);
    expect(reachOf(state)).toContain(ISENGARD as string);
  });

  test('M/H select-company sets the reduced max region distance only for an affected company', () => {
    const mh = (characters: CardDefinitionId[]): GameState => {
      const base = addCardInPlay(buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.MovementHazard,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters }], hand: [], siteDeck: [MORIA] },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
        ],
      }), HAZARD_PLAYER, SHORT_LEGS);
      return { ...base, phaseState: makeMHState({ step: 'select-company', maxRegionDistance: 4 }) };
    };
    const affected = mh([FRODO]);
    const afterAffected = dispatch(affected, { type: 'select-company', player: PLAYER_1, companyId: affected.players[RESOURCE_PLAYER].companies[0].id });
    expect((afterAffected.phaseState as MovementHazardPhaseState).maxRegionDistance).toBe(3);

    const unaffected = mh([ARAGORN]);
    const afterUnaffected = dispatch(unaffected, { type: 'select-company', player: PLAYER_1, companyId: unaffected.players[RESOURCE_PLAYER].companies[0].id });
    expect((afterUnaffected.phaseState as MovementHazardPhaseState).maxRegionDistance).toBe(4);
  });

  // ---- Rule 3: affected companies cannot use starter movement ----

  test('affected company: starter path suppressed, region path still offered', () => {
    const base = declarePathState([FRODO]);
    expect(pathOptions(base, MovementType.Starter).length).toBeGreaterThanOrEqual(1);

    const withCard = addCardInPlay(base, HAZARD_PLAYER, SHORT_LEGS);
    expect(pathOptions(withCard, MovementType.Starter)).toHaveLength(0);
    expect(pathOptions(withCard, MovementType.Region).length).toBeGreaterThanOrEqual(1);
  });

  test('unaffected company keeps starter movement', () => {
    const withCard = addCardInPlay(declarePathState([FRODO, ARAGORN, GIMLI]), HAZARD_PLAYER, SHORT_LEGS);
    expect(pathOptions(withCard, MovementType.Starter).length).toBeGreaterThanOrEqual(1);
  });

  // ---- Rule 4: cannot be duplicated ----

  test('cannot be duplicated — not playable while a copy is already in play', () => {
    const playState = (cardsInPlay: CardInPlay[]): GameState => {
      const state = buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.MovementHazard,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [FRODO] }], hand: [], siteDeck: [MORIA] },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [SHORT_LEGS], siteDeck: [MINAS_TIRITH], cardsInPlay },
        ],
      });
      return { ...state, phaseState: makeMHState({ hazardsPlayedThisCompany: 0, hazardLimitAtReveal: 4 }) };
    };
    expect(viableActions(playState([]), PLAYER_2, 'play-hazard').length).toBeGreaterThan(0);
    expect(viableActions(playState([shortLegsInPlay]), PLAYER_2, 'play-hazard')).toHaveLength(0);
  });

  // ---- Rule 5: discard when any play deck is exhausted ----

  test('discards when a play deck is exhausted', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.EndOfTurn,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: RIVENDELL, characters: [FRODO] }],
          hand: [],
          siteDeck: [MORIA],
          playDeck: [],
          discardPile: [SAPLING_OF_THE_WHITE_TREE],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const resetHandState = {
      ...base,
      phaseState: {
        ...(base.phaseState as EndOfTurnPhaseState),
        step: 'reset-hand' as const,
        discardDone: [true, true] as [boolean, boolean],
        resetHandDone: [false, true] as [boolean, boolean],
      } as EndOfTurnPhaseState,
    };
    const withEvent = addCardInPlay(resetHandState, HAZARD_PLAYER, SHORT_LEGS);

    const afterExhaust = dispatch(withEvent, { type: 'deck-exhaust', player: PLAYER_1 });
    expect(afterExhaust.players[HAZARD_PLAYER].cardsInPlay.some(c => c.definitionId === SHORT_LEGS)).toBe(true);

    const afterPass = dispatch(afterExhaust, { type: 'pass', player: PLAYER_1 });
    expectInDiscardPile(afterPass, HAZARD_PLAYER, SHORT_LEGS);
    expect(afterPass.players[HAZARD_PLAYER].cardsInPlay.some(c => c.definitionId === SHORT_LEGS)).toBe(false);
  });
});
