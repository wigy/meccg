/**
 * @module scenario-controller.test
 *
 * The passive scenario opponent: it passes (phase passes and chain priority),
 * never plays a card, and has nothing to do while the game waits on the human.
 * A whole first turn of the "first-company-move" scenario is driven through the
 * real reducer to reach each situation.
 */

import { describe, test, expect } from 'vitest';
import { buildScenarioState, computeLegalActions, getScenario, reduce } from '@meccg/shared';
import type { GameAction, GameState, PlayerId } from '@meccg/shared';
import { ScenarioController } from './scenario-controller.js';

const HUMAN = 'p1' as PlayerId;
const OPPONENT = 'p2' as PlayerId;
const RHOSGOBEL = 'tw-420';

const PASSIVE = new Set(['pass', 'pass-chain-priority', 'untap', 'draw-cards', 'discard-card', 'select-company']);

describe('ScenarioController', () => {
  const controller = new ScenarioController(HUMAN, OPPONENT);
  const def = getScenario('first-company-move')!;

  /** Apply the human's next sensible action: travel to Rhosgobel, then play the first item, else pass. */
  function humanStep(state: GameState): GameState {
    const viable = computeLegalActions(state, HUMAN).filter(a => a.viable && a.action.type !== 'concede');
    const siteOf = (id: string): string | undefined => state.players[0].siteDeck.find(c => c.instanceId === id)?.definitionId;
    const pick = viable.find(a => a.action.type === 'plan-movement'
        && siteOf((a.action as { destinationSite: string }).destinationSite) === RHOSGOBEL
        && !(a.action as { regress?: boolean }).regress)
      ?? viable.find(a => a.action.type === 'play-hero-resource')
      ?? viable.find(a => !['cancel-movement', 'plan-movement', 'split-company', 'discard-character', 'transfer-item', 'store-item'].includes(a.action.type))
      ?? viable[0];
    const result = reduce(state, pick.action);
    if (result.error) throw new Error(result.error);
    return result.state;
  }

  /** Let the opponent act until it has nothing to do; returns the state and the actions it took. */
  function opponentTurn(state: GameState): { state: GameState; taken: GameAction[] } {
    const taken: GameAction[] = [];
    for (let i = 0; i < 64; i++) {
      const action = controller.opponentAction(state);
      if (!action) break;
      const result = reduce(state, action);
      if (result.error) throw new Error(result.error);
      state = result.state;
      taken.push(action);
    }
    return { state, taken };
  }

  test('returns null when it is the human\'s turn to act', () => {
    const state = buildScenarioState(def);
    expect(state.activePlayer).toBe(HUMAN);
    expect(controller.opponentAction(state)).toBeNull();
  });

  test('returns null once the game is over', () => {
    const state = buildScenarioState(def);
    const over = { ...state, phaseState: { phase: 'game-over', winner: null, finalScores: {}, finishedPlayers: [], winReason: 'last-player' } } as unknown as GameState;
    expect(controller.opponentAction(over)).toBeNull();
  });

  test('only ever takes passes and housekeeping through a whole turn', () => {
    let state = buildScenarioState(def);
    const types = new Set<string>();
    for (let i = 0; i < 200 && state.turnNumber < 2; i++) {
      const opp = opponentTurn(state);
      for (const a of opp.taken) {
        types.add(a.type);
      }
      state = opp.state;
      state = humanStep(state);
    }
    expect(state.turnNumber).toBeGreaterThanOrEqual(2);
    expect(types.size).toBeGreaterThan(0);
    for (const t of types) expect(PASSIVE.has(t)).toBe(true);
    expect(types.has('pass')).toBe(true);
    // The opponent never played a card from its hand.
    expect(state.players[1].hand.length).toBeGreaterThan(0);
  });

  test('yields chain priority when the opponent holds it', () => {
    const state = buildScenarioState(def);
    const withChain = {
      ...state,
      chain: {
        mode: 'declaring', entries: [], priority: OPPONENT, priorityPlayerPassed: false,
        nonPriorityPlayerPassed: false, deferredPassives: [], parentChain: null, restriction: 'normal',
      },
    } as unknown as GameState;
    expect(controller.opponentAction(withChain)?.type).toBe('pass-chain-priority');
    // While the human holds priority the opponent waits.
    const humanPriority = { ...withChain, chain: { ...withChain.chain!, priority: HUMAN } } as GameState;
    expect(controller.opponentAction(humanPriority)).toBeNull();
  });
});
