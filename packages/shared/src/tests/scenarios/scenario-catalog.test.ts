/**
 * @module scenario-catalog.test
 *
 * Every built-in scenario is valid data, builds a state without throwing,
 * offers the human a legal action, and rebuilds to an identical state.
 */

import { describe, test, expect } from 'vitest';
import {
  SCENARIOS, getScenario, buildScenarioState, validateScenario, computeLegalActions,
  SCENARIO_HUMAN_ID, SCENARIO_OPPONENT_ID,
} from '../../index.js';
import type { ScenarioDefinition } from '../../index.js';

describe('scenario catalog', () => {
  test('lists the starter scenarios with unique kebab-case ids', () => {
    expect(SCENARIOS.map(s => s.id)).toEqual(['first-company-move', 'survive-the-strike', 'corruption-check', 'reach-the-pass']);
    expect(new Set(SCENARIOS.map(s => s.id)).size).toBe(SCENARIOS.length);
    for (const s of SCENARIOS) expect(s.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  test('getScenario finds known ids and rejects unknown ones', () => {
    expect(getScenario('survive-the-strike')?.title).toBeTruthy();
    expect(getScenario('nope')).toBeUndefined();
  });

  describe.each(SCENARIOS.map(s => [s.id, s] as const))('%s', (_id, def) => {
    test('has a title, description and goal', () => {
      expect(def.title.trim()).not.toBe('');
      expect(def.description.trim()).not.toBe('');
      expect(def.goal.trim()).not.toBe('');
    });

    test('passes data validation', () => {
      expect(validateScenario(def)).toEqual([]);
    });

    test('builds a state in which the human is to act', () => {
      const state = buildScenarioState(def);
      expect(state.activePlayer).toBe(SCENARIO_HUMAN_ID);
      expect(state.players[1].id).toBe(SCENARIO_OPPONENT_ID);
      const viable = computeLegalActions(state, SCENARIO_HUMAN_ID).filter(a => a.viable);
      expect(viable.length).toBeGreaterThan(0);
    });

    test('rebuilding yields an identical state', () => {
      expect(buildScenarioState(def)).toEqual(buildScenarioState(def));
    });

    test('every card instance id carries its owner prefix', () => {
      const state = buildScenarioState(def);
      for (const player of state.players) {
        for (const card of [...player.hand, ...player.playDeck, ...player.siteDeck]) {
          expect((card.instanceId as string).startsWith(`${player.id as string}-`)).toBe(true);
        }
      }
    });
  });

  test('the first scenario starts with two cards in hand', () => {
    const state = buildScenarioState(SCENARIOS[0]);
    expect(state.players[0].hand).toHaveLength(2);
  });

  test('an unknown card id is rejected by validation and by the builder', () => {
    const bad: ScenarioDefinition = {
      ...SCENARIOS[0],
      setup: { ...SCENARIOS[0].setup, hand: ['zz-999' as never] },
    };
    expect(validateScenario(bad).length).toBeGreaterThan(0);
    expect(() => buildScenarioState(bad)).toThrow(/Invalid scenario/);
  });
});
