/**
 * @module puzzle-solutions.test
 *
 * Every starter puzzle has a recorded list of human actions that solves it
 * through the real reducer within its budget; a wrong list leaves it running
 * and a blunder fails it. The passive opponent is played the way the game
 * server's ScenarioController plays it.
 */

import { describe, test, expect } from 'vitest';
import {
  SCENARIOS, getScenario, buildScenarioState, computeLegalActions, reduce, evaluatePuzzle, countsAsPuzzleAction,
  SCENARIO_HUMAN_ID, SCENARIO_OPPONENT_ID, Phase,
} from '../../index.js';
import type { GameAction, GameState, PuzzleOutcome } from '../../index.js';

const PASSIVE = ['pass-chain-priority', 'pass', 'untap', 'draw-cards', 'discard-card', 'select-company', 'body-check-roll', 'shield-discard-roll', 'assign-strike'];

function opponentRun(state: GameState): GameState {
  for (let i = 0; i < 64 && state.phaseState.phase !== Phase.GameOver; i++) {
    const viable = computeLegalActions(state, SCENARIO_OPPONENT_ID).filter(a => a.viable);
    const next = PASSIVE.map(t => viable.find(a => a.action.type === t)).find(Boolean);
    if (!next) break;
    const result = reduce(state, next.action);
    if (result.error) break;
    state = result.state;
  }
  return state;
}

/** Apply human actions one by one; the outcome after the last one. Stops at the first non-running outcome. */
function play(id: string, actions: readonly GameAction[]): { outcome: PuzzleOutcome; count: number } {
  const def = getScenario(id)!;
  let state = opponentRun(buildScenarioState(def));
  let count = 0;
  let outcome: PuzzleOutcome = 'running';
  for (const action of actions) {
    const result = reduce(state, action);
    if (result.error) throw new Error(`${action.type}: ${result.error}`);
    if (countsAsPuzzleAction(action)) count++;
    state = result.state;
    outcome = evaluatePuzzle(state, def.puzzle!, count);
    if (outcome === 'running') {
      state = opponentRun(state);
      outcome = evaluatePuzzle(state, def.puzzle!, count);
    }
    if (outcome !== 'running') break;
  }
  return { outcome, count };
}

const P = SCENARIO_HUMAN_ID;
const A = (a: Record<string, unknown>): GameAction => ({ ...a, player: P }) as unknown as GameAction;
const COMPANY = 'company-p1-0';

const TRAVEL = (site: string): GameAction[] => [
  A({ type: 'plan-movement', companyId: COMPANY, destinationSite: site }),
  A({ type: 'pass' }), A({ type: 'pass' }),
  A({ type: 'select-company', companyId: COMPANY }),
  A({ type: 'declare-path', movementType: 'starter' }),
  A({ type: 'draw-cards', count: 1 }),
  A({ type: 'pass' }),
];

const SOLUTIONS: Record<string, GameAction[]> = {
  'reach-the-pass': TRAVEL('p1-24'),
  'survive-the-strike': [
    ...TRAVEL('p1-25'),
    A({ type: 'select-company', companyId: COMPANY }),
    A({ type: 'enter-site', companyId: COMPANY }),
    A({ type: 'pass' }),
    A({ type: 'assign-strike', characterId: 'p1-1', tapped: false }),
    A({ type: 'resolve-strike', tapToFight: true, need: 2 }),
    A({ type: 'pass' }),
  ],
  'corruption-check': [
    A({ type: 'untap' }),
    A({ type: 'support-corruption-check', supportingCharacterId: 'p1-3', targetCharacterId: 'p1-1' }),
    A({ type: 'corruption-check', characterId: 'p1-1', corruptionPoints: 5, corruptionModifier: 1, possessions: ['p1-2', 'p2-0'], need: 5 }),
  ],
};

const PUZZLES = SCENARIOS.filter(s => s.puzzle);

describe('starter puzzles', () => {
  test('the starter puzzles are the three converted and added scenarios', () => {
    expect(PUZZLES.map(s => s.id).sort()).toEqual(['corruption-check', 'reach-the-pass', 'survive-the-strike']);
    for (const p of PUZZLES) expect(p.puzzle!.maxPlayerActions).toBeGreaterThan(0);
  });

  describe.each(PUZZLES.map(s => [s.id] as const))('%s', (id) => {
    test('is running at the start', () => {
      const def = getScenario(id)!;
      expect(evaluatePuzzle(opponentRun(buildScenarioState(def)), def.puzzle!, 0)).toBe('running');
    });

    test('the recorded solution solves it within the budget', () => {
      const { outcome, count } = play(id, SOLUTIONS[id]);
      expect(outcome).toBe('solved');
      expect(count).toBeLessThanOrEqual(getScenario(id)!.puzzle!.maxPlayerActions!);
    });

    test('a list that stops short ends running', () => {
      expect(play(id, SOLUTIONS[id].slice(0, 1)).outcome).toBe('running');
    });
  });

  test('wasting actions fails a movement puzzle once the budget is exceeded', () => {
    const budget = getScenario('reach-the-pass')!.puzzle!.maxPlayerActions!;
    const wasted: GameAction[] = [];
    for (let i = 0; i <= budget; i++) {
      wasted.push(i % 2 === 0
        ? A({ type: 'plan-movement', companyId: COMPANY, destinationSite: 'p1-25' })
        : A({ type: 'cancel-movement', companyId: COMPANY, regress: true }));
    }
    expect(play('reach-the-pass', wasted.slice(0, budget)).outcome).toBe('running');
    expect(play('reach-the-pass', wasted)).toEqual({ outcome: 'failed', count: budget + 1 });
  });

  test('survive-the-strike fails when the budget is wasted before the strike', () => {
    const budget = getScenario('survive-the-strike')!.puzzle!.maxPlayerActions!;
    const wasted: GameAction[] = [];
    for (let i = 0; i <= budget; i++) {
      wasted.push(i % 2 === 0
        ? A({ type: 'plan-movement', companyId: COMPANY, destinationSite: 'p1-25' })
        : A({ type: 'cancel-movement', companyId: COMPANY, regress: true }));
    }
    expect(play('survive-the-strike', wasted)).toEqual({ outcome: 'failed', count: budget + 1 });
  });

  test('the corruption check fails without the support of Legolas', () => {
    const unsupported = [SOLUTIONS['corruption-check'][0], A({
      type: 'corruption-check', characterId: 'p1-1', corruptionPoints: 5, corruptionModifier: 0, possessions: ['p1-2', 'p2-0'], need: 6,
    })];
    expect(play('corruption-check', unsupported).outcome).toBe('failed');
  });
});
