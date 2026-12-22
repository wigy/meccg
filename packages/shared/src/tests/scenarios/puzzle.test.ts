/**
 * @module puzzle.test
 *
 * `evaluatePuzzle` on hand-edited scenario states: each goal type is solved,
 * running and failed in the right states, and the budget runs out exactly
 * after `maxPlayerActions` actions.
 */

import { describe, test, expect } from 'vitest';
import {
  buildScenarioState, evaluatePuzzle, puzzleFailureReason, countsAsPuzzleAction, getScenario, SCENARIO_HUMAN_ID,
  ARAGORN, LEGOLAS, RIVENDELL, MORIA, BARROW_DOWNS, DAGGER_OF_WESTERNESSE, SCROLL_OF_ISILDUR, Phase,
} from '../../index.js';
import type { GameState, PuzzleSpec, GameAction } from '../../index.js';

const base = (): GameState => buildScenarioState(getScenario('survive-the-strike')!);

/** The state with the human's player state patched. */
function withHuman(state: GameState, patch: (p: GameState['players'][0]) => GameState['players'][0]): GameState {
  return { ...state, players: [patch(state.players[0]), state.players[1]] };
}

/** The state with the character of this definition removed from play. */
function without(state: GameState, def: string): GameState {
  return withHuman(state, p => ({
    ...p,
    characters: Object.fromEntries(Object.entries(p.characters).filter(([, c]) => c.definitionId !== def)) as typeof p.characters,
  }));
}

describe('evaluatePuzzle', () => {
  test('marshalling-points-at-least', () => {
    const state = base();
    const total = state.players[0].marshallingPoints;
    const have = total.character + total.item + total.faction + total.ally + total.kill + total.misc;
    expect(have).toBeGreaterThan(0);
    expect(evaluatePuzzle(state, { goal: { type: 'marshalling-points-at-least', value: have } }, 0)).toBe('solved');
    expect(evaluatePuzzle(state, { goal: { type: 'marshalling-points-at-least', value: have + 1 } }, 0)).toBe('running');
  });

  test('company-at-site', () => {
    const state = base();
    expect(evaluatePuzzle(state, { goal: { type: 'company-at-site', site: RIVENDELL } }, 0)).toBe('solved');
    expect(evaluatePuzzle(state, { goal: { type: 'company-at-site', site: BARROW_DOWNS } }, 0)).toBe('running');
  });

  test('card-in-play finds an item a character carries, optionally at a site', () => {
    const state = base();
    expect(evaluatePuzzle(state, { goal: { type: 'card-in-play', cardDefinitionId: DAGGER_OF_WESTERNESSE } }, 0)).toBe('solved');
    expect(evaluatePuzzle(state, { goal: { type: 'card-in-play', cardDefinitionId: DAGGER_OF_WESTERNESSE, at: RIVENDELL } }, 0)).toBe('solved');
    expect(evaluatePuzzle(state, { goal: { type: 'card-in-play', cardDefinitionId: DAGGER_OF_WESTERNESSE, at: MORIA } }, 0)).toBe('running');
    expect(evaluatePuzzle(state, { goal: { type: 'card-in-play', cardDefinitionId: SCROLL_OF_ISILDUR } }, 0)).toBe('running');
  });

  describe('character-survives-combat', () => {
    const spec: PuzzleSpec = {
      goal: { type: 'character-survives-combat', character: ARAGORN },
      failWhen: [{ type: 'character-eliminated', character: ARAGORN }],
    };
    const atSite = (state: GameState, attacks: number): GameState => ({
      ...state,
      phaseState: {
        phase: Phase.Site, step: 'play-resources', activeCompanyIndex: 0, handledCompanyIds: [], automaticAttacksResolved: attacks,
      } as unknown as GameState['phaseState'],
    });

    test('is running before the attacks and solved after them', () => {
      expect(evaluatePuzzle(base(), spec, 0)).toBe('running');
      expect(evaluatePuzzle(atSite(base(), 0), spec, 4)).toBe('running');
      expect(evaluatePuzzle(atSite(base(), 1), spec, 4)).toBe('solved');
    });

    test('fails when another character is lost although the goal holds', () => {
      const both: PuzzleSpec = {
        goal: spec.goal,
        failWhen: [{ type: 'character-eliminated', character: ARAGORN }, { type: 'character-eliminated', character: LEGOLAS }],
      };
      expect(evaluatePuzzle(atSite(base(), 1), both, 4)).toBe('solved');
      expect(evaluatePuzzle(without(atSite(base(), 1), LEGOLAS), both, 4)).toBe('failed');
    });

    test('fails when the character is lost', () => {
      expect(evaluatePuzzle(without(atSite(base(), 1), ARAGORN), spec, 4)).toBe('failed');
      expect(puzzleFailureReason(without(base(), ARAGORN), spec, 4)).toBe('a character was lost');
    });
  });

  describe('character-keeps-item', () => {
    const spec: PuzzleSpec = {
      goal: { type: 'character-keeps-item', character: ARAGORN, item: SCROLL_OF_ISILDUR },
      failWhen: [{ type: 'item-lost', item: SCROLL_OF_ISILDUR }],
    };
    const scenario = (): GameState => buildScenarioState(getScenario('corruption-check')!);
    const inOrganization = (state: GameState): GameState => ({
      ...state,
      phaseState: { phase: Phase.Organization, characterPlayedThisTurn: false, sideboardFetchedThisTurn: 0, sideboardFetchDestination: null } as GameState['phaseState'],
    });

    test('is running while the untap phase lasts and while the check is pending', () => {
      expect(evaluatePuzzle(scenario(), spec, 0)).toBe('running');
      const pending = inOrganization({
        ...scenario(),
        pendingResolutions: [{ kind: { type: 'corruption-check' } }] as unknown as GameState['pendingResolutions'],
      });
      expect(evaluatePuzzle(pending, spec, 1)).toBe('running');
    });

    test('is solved once the check is over and the item is kept', () => {
      expect(evaluatePuzzle(inOrganization(scenario()), spec, 2)).toBe('solved');
    });

    test('fails when the item is gone', () => {
      const lost = withHuman(inOrganization(scenario()), p => ({
        ...p,
        characters: Object.fromEntries(Object.entries(p.characters).map(([id, c]) => [id, { ...c, items: [] }])) as typeof p.characters,
      }));
      expect(evaluatePuzzle(lost, spec, 2)).toBe('failed');
      expect(puzzleFailureReason(lost, spec, 2)).toBe('the item was lost');
    });
  });

  test('a failure without a character fails only when nobody is left', () => {
    const spec: PuzzleSpec = { goal: { type: 'company-at-site', site: MORIA }, failWhen: [{ type: 'character-eliminated' }] };
    expect(evaluatePuzzle(without(base(), ARAGORN), spec, 1)).toBe('running');
    expect(evaluatePuzzle(without(without(base(), ARAGORN), LEGOLAS), spec, 1)).toBe('failed');
  });

  describe('budget', () => {
    const spec: PuzzleSpec = { goal: { type: 'company-at-site', site: RIVENDELL }, maxPlayerActions: 5 };
    const open: PuzzleSpec = { goal: { type: 'company-at-site', site: MORIA }, maxPlayerActions: 5 };

    test('running at N actions, failed at N+1 when the goal is not met', () => {
      expect(evaluatePuzzle(base(), open, 5)).toBe('running');
      expect(evaluatePuzzle(base(), open, 6)).toBe('failed');
      expect(puzzleFailureReason(base(), open, 6)).toBe('more than 5 actions used');
    });

    test('a goal met on the N-th action is solved, on the N+1-th it is failed', () => {
      expect(evaluatePuzzle(base(), spec, 5)).toBe('solved');
      expect(evaluatePuzzle(base(), spec, 6)).toBe('failed');
    });

    test('no budget never runs out', () => {
      expect(evaluatePuzzle(base(), { goal: open.goal }, 1000)).toBe('running');
    });
  });

  test('chain-priority passes do not count toward the budget', () => {
    expect(countsAsPuzzleAction({ type: 'pass-chain-priority', player: SCENARIO_HUMAN_ID } as GameAction)).toBe(false);
    expect(countsAsPuzzleAction({ type: 'pass', player: SCENARIO_HUMAN_ID } as GameAction)).toBe(true);
  });
});
