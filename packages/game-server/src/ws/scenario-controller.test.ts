/**
 * @module scenario-controller.test
 *
 * The passive scenario opponent: it passes (phase passes and chain priority),
 * never plays a card, and has nothing to do while the game waits on the human.
 * A whole first turn of the "first-company-move" scenario is driven through the
 * real reducer to reach each situation.
 */

import { describe, test, expect } from 'vitest';
import { BARROW_DOWNS, RIVENDELL, buildScenarioState, computeLegalActions, getScenario, reduce } from '@meccg/shared';
import type { GameAction, GameState, PlayerId } from '@meccg/shared';
import { ScenarioController } from './scenario-controller.js';

const HUMAN = 'p1' as PlayerId;
const OPPONENT = 'p2' as PlayerId;
const RHOSGOBEL = 'tw-420';

const PASSIVE = new Set(['pass', 'pass-chain-priority', 'untap', 'draw-cards', 'discard-card', 'select-company', 'body-check-roll', 'shield-discard-roll', 'assign-strike']);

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
  test('survive-the-strike: the opponent resolves the automatic attack without freezing the game', () => {
    const strike = getScenario('survive-the-strike')!;
    let state = buildScenarioState(strike);
    const BARROW = BARROW_DOWNS as string;
    const siteOf = (id: string): string | undefined => state.players[0].siteDeck.find(c => c.instanceId === id)?.definitionId;
    const oppTypes = new Set<string>();
    let sawCombat = false;
    let combatDone = false;
    for (let i = 0; i < 300 && !combatDone; i++) {
      const opp = opponentTurn(state);
      opp.taken.forEach(a => oppTypes.add(a.type));
      state = opp.state;
      if (state.combat) sawCombat = true;
      else if (sawCombat) combatDone = true;
      if (combatDone) break;
      const viable = computeLegalActions(state, HUMAN).filter(a => a.viable && a.action.type !== 'concede');
      // The game must never wait on the opponent: the human always has a move.
      expect(viable.length).toBeGreaterThan(0);
      const pick = viable.find(a => a.action.type === 'plan-movement'
          && siteOf((a.action as { destinationSite: string }).destinationSite) === BARROW
          && !(a.action as { regress?: boolean }).regress)
        ?? viable.find(a => a.action.type === 'enter-site')
        ?? viable.find(a => a.action.type === 'pass')
        ?? viable[0];
      const result = reduce(state, pick.action);
      if (result.error) throw new Error(result.error);
      state = result.state;
    }
    expect(sawCombat).toBe(true);
    expect(combatDone).toBe(true);
    for (const t of oppTypes) expect(PASSIVE.has(t)).toBe(true);
  });
});

describe('ScenarioController puzzle', () => {
  const def = getScenario('reach-the-pass')!;
  const spec = def.puzzle!;
  const controller = (): ScenarioController => new ScenarioController(HUMAN, OPPONENT, spec);
  const passAction = { type: 'pass', player: HUMAN } as GameAction;

  test('a scenario without a puzzle never ends', () => {
    const plain = new ScenarioController(HUMAN, OPPONENT);
    plain.noteHumanAction(passAction);
    expect(plain.humanActions).toBe(0);
    expect(plain.checkPuzzle(buildScenarioState(getScenario('first-company-move')!))).toBeNull();
    expect(plain.puzzleOver).toBe(false);
  });

  test('counts human actions but not chain-priority passes', () => {
    const c = controller();
    c.noteHumanAction(passAction);
    c.noteHumanAction({ type: 'pass-chain-priority', player: HUMAN } as GameAction);
    expect(c.humanActions).toBe(1);
  });

  test('is running while the goal is open', () => {
    const c = controller();
    expect(c.checkPuzzle(buildScenarioState(def))).toBeNull();
    expect(c.puzzleOver).toBe(false);
  });

  test('produces one result when the budget is exceeded and then stops the opponent', () => {
    const c = controller();
    const state = buildScenarioState(def);
    for (let i = 0; i < spec.maxPlayerActions!; i++) c.noteHumanAction(passAction);
    expect(c.checkPuzzle(state)).toBeNull();
    c.noteHumanAction(passAction);
    expect(c.checkPuzzle(state)).toEqual({
      outcome: 'failed', actions: spec.maxPlayerActions! + 1, reason: `more than ${spec.maxPlayerActions!} actions used`,
    });
    expect(c.puzzleOver).toBe(true);
    // Once only, and no further actions are counted or taken.
    expect(c.checkPuzzle(state)).toBeNull();
    c.noteHumanAction(passAction);
    expect(c.humanActions).toBe(spec.maxPlayerActions! + 1);
    expect(c.opponentAction(state)).toBeNull();
  });

  test('produces a solved result once', () => {
    const solved = { ...spec, goal: { type: 'company-at-site', site: RIVENDELL } } as typeof spec;
    const solving = new ScenarioController(HUMAN, OPPONENT, solved);
    solving.noteHumanAction(passAction);
    expect(solving.checkPuzzle(buildScenarioState(def))).toEqual({ outcome: 'solved', actions: 1 });
    expect(solving.checkPuzzle(buildScenarioState(def))).toBeNull();
  });

  test('keeps the result for a rejoining human', () => {
    const c = controller();
    expect(c.result).toBeNull();
    for (let i = 0; i <= spec.maxPlayerActions!; i++) c.noteHumanAction(passAction);
    const end = c.checkPuzzle(buildScenarioState(def));
    expect(c.result).toEqual(end);
  });
});
