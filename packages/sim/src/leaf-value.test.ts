/**
 * @module leaf-value.test
 *
 * Value truncation (item C3 of specs/2026-12-01-ai-player-improvement-plan.md):
 * the value-to-TSD mapping, the rollout's leaf hook, the `value=`/`lambda=`
 * MC spec keys, and the calibration scoring.
 */

import { describe, test, expect } from 'vitest';
import * as path from 'path';
import { loadCardPool } from '@meccg/shared';
import { valueToTsd, createLeafValue } from './search/leaf-value.js';
import { rollout, WIN_TSD } from './search/rollout.js';
import { determinizeNull } from './search/determinize-null.js';
import { winProbability } from './ai/h2/core/winprob.js';
import type { WinProbModel } from './ai/h2/core/winprob.js';
import { calibrate, scoreLeaf } from './value-calibration.js';
import { resolveAgent } from './cli/common.js';
import { createHeuristicAgent } from './agents/heuristic-agent.js';
import { playGame } from './runner.js';
import { loadDeck } from './decks.js';
import { createRandomStream } from './random-stream.js';
import { isDeterminizableView } from './search/determinize.js';
import type { Agent, AgentContext, AgentDecision } from './types.js';
import type { PlayerId } from '@meccg/shared';

const FIXTURE = path.join(__dirname, '..', 'test-fixtures', 'apprentice-prior-mini-weights.json');
const MODEL = { tsd: 0.2, tsdTurn: 0.3, turnScale: 20 } as WinProbModel;
const DECKS: [ReturnType<typeof loadDeck>, ReturnType<typeof loadDeck>] =
  [loadDeck('challenge-deck-a'), loadDeck('challenge-deck-b')];

describe('valueToTsd', () => {
  test('inverts W(tsd, turn) and keeps the sign', () => {
    expect(valueToTsd(MODEL, 0, 5)).toBeCloseTo(0, 9);
    for (const value of [-0.8, -0.3, 0.1, 0.6]) {
      const tsd = valueToTsd(MODEL, value, 7);
      expect(Math.sign(tsd)).toBe(Math.sign(value));
      expect(winProbability(MODEL, tsd, 7)).toBeCloseTo((1 + value) / 2, 6);
    }
  });

  test('clamps to a decided game', () => {
    expect(valueToTsd(MODEL, 1, 1)).toBe(WIN_TSD);
    expect(valueToTsd(MODEL, -1, 1)).toBe(-WIN_TSD);
  });
});

describe('calibration scoring', () => {
  test('a coin flip scores ln 2 and ¼; a sure predictor scores near 0', () => {
    const coin = calibrate([0.5, 0.5], [1, 0]);
    expect(coin.logLoss).toBeCloseTo(Math.log(2), 9);
    expect(coin.brier).toBeCloseTo(0.25, 9);
    expect(coin.sign).toBe(0.5);
    const sure = calibrate([1, 0], [1, 0]);
    expect(sure.logLoss).toBeLessThan(0.01);
    expect(sure.sign).toBe(1);
  });

  test('a leaf at λ = 0 is W of its score; a finished game ignores λ', () => {
    expect(scoreLeaf(MODEL, { tsd: 3, turn: 4, value: 0.9 }, 0)).toBeCloseTo(winProbability(MODEL, 3, 4), 9);
    expect(scoreLeaf(MODEL, { tsd: 3, turn: 4, value: 0.9 }, 1)).toBeCloseTo(0.95, 6);
    const over = { tsd: WIN_TSD, turn: 4, value: null };
    expect(scoreLeaf(MODEL, over, 0)).toBe(scoreLeaf(MODEL, over, 1));
  });
});

describe('leaf scoring in playouts', () => {
  test('λ = 0 builds no scorer, and a playout that stops short is scored by the hook', () => {
    const cardPool = loadCardPool();
    expect(createLeafValue({ weightsPath: FIXTURE, lambda: 0 }, cardPool)).toBeUndefined();
    const leaf = createLeafValue({ weightsPath: FIXTURE, lambda: 1 }, cardPool)!;

    let checked = 0;
    const probe: Agent = {
      name: 'probe',
      chooseAction(context: AgentContext): AgentDecision {
        const view = context.view;
        if (checked < 3 && isDeterminizableView(view) && context.legalActions.length > 1) {
          const searcher: PlayerId = view.self.id;
          const playerIds: [PlayerId, PlayerId] = view.selfIndex === 0 ? [searcher, view.opponent.id] : [view.opponent.id, searcher];
          const world = determinizeNull({ view, seed: 7, cardPool });
          const base = { playerIds, searcher, unknownInstances: world.unknownInstances, horizonTurns: 1, maxDecisions: 120 };
          const plain = rollout(world.state, { ...base, random: createRandomStream(3) });
          const hooked = rollout(world.state, { ...base, random: createRandomStream(3), leaf: () => 123 });
          const blended = rollout(world.state, { ...base, random: createRandomStream(3), leaf });
          expect(hooked.decisions).toBe(plain.decisions);
          if (plain.end === 'game-over') {
            expect(hooked.tsd).toBe(plain.tsd);
          } else {
            expect(hooked.tsd).toBe(123);
            expect(Math.abs(blended.tsd)).toBeLessThanOrEqual(WIN_TSD);
          }
          checked++;
        }
        return h1.chooseAction(context);
      },
    };
    const h1 = createHeuristicAgent();
    playGame({ agents: [probe, createHeuristicAgent()], decks: DECKS, seed: 515, maxDecisions: 150, cardPool });
    expect(checked).toBeGreaterThan(0);
  }, 300_000);
});

describe('mc value= and lambda=', () => {
  test('a weights path with slashes parses anywhere before rank=', () => {
    expect(() => resolveAgent(`mc:rollouts=2/value=${FIXTURE}/lambda=0.25/candidates=3/turns=1`)).not.toThrow();
    expect(() => resolveAgent(`mc:rollouts=2/lambda=0.5/value=${FIXTURE}/rank=heuristic`)).not.toThrow();
    expect(() => resolveAgent(`mc:value=${FIXTURE}`)).not.toThrow();
    expect(() => resolveAgent('mc:rollouts=2/lambda=0.5')).toThrow(/needs value=/);
    expect(() => resolveAgent(`mc:value=${FIXTURE}/lambda=2`)).toThrow(/lambda expects/);
    expect(() => resolveAgent('mc:value=weights')).toThrow(/ending in .json/);
  });

  test('a search with the value head plays a decision', () => {
    const mc = resolveAgent(`mc:rollouts=1/candidates=2/turns=1/value=${FIXTURE}/lambda=0.5`);
    let searched = 0;
    const probe: Agent = {
      name: 'probe',
      chooseAction(context: AgentContext): AgentDecision {
        const decision = mc.chooseAction(context);
        if (decision.search) searched++;
        return decision;
      },
    };
    playGame({ agents: [probe, createHeuristicAgent()], decks: DECKS, seed: 515, maxDecisions: 60 });
    expect(searched).toBeGreaterThan(0);
  }, 300_000);
});
