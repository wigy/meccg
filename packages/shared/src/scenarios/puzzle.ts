/**
 * @module scenarios/puzzle
 *
 * Goal checking for puzzles: scenarios with a {@link PuzzleSpec}. The check is
 * a pure function of the game state and the number of actions the human has
 * applied, so the game server can run it after every action and tests can
 * replay a recorded solution through the reducer.
 */

import type { GameAction } from '../types/actions.js';
import type { CardDefinitionId } from '../types/common.js';
import type { GameState, CharacterInPlay, PlayerState } from '../types/state.js';
import { Phase, CardStatus } from '../types/index.js';
import { totalMarshallingPoints } from '../state-utils.js';
import { SCENARIO_HUMAN_ID } from './build.js';
import type { PuzzleFailure, PuzzleGoal, PuzzleOutcome, PuzzleSpec } from './types.js';

/**
 * Prefix of the stdout line by which a game server reports a puzzle result to
 * the lobby that launched it: the prefix, then JSON `{scenarioId, outcome, actions}`.
 */
export const PUZZLE_RESULT_PREFIX = 'PUZZLE_RESULT ';

/** The human seat of the state. */
function humanOf(state: GameState): PlayerState {
  return state.players.find(p => p.id === SCENARIO_HUMAN_ID) ?? state.players[0];
}

function charactersOf(human: PlayerState, definitionId: CardDefinitionId): CharacterInPlay[] {
  return Object.values(human.characters).filter(c => c.definitionId === definitionId);
}

function goalMet(state: GameState, goal: PuzzleGoal): boolean {
  const human = humanOf(state);
  switch (goal.type) {
    case 'marshalling-points-at-least':
      return totalMarshallingPoints(human) >= goal.value;
    case 'card-in-play': {
      if (goal.at !== undefined) {
        const holders = human.companies.filter(c => c.currentSite?.definitionId === goal.at).flatMap(c => c.characters);
        const carried = holders.some(id => {
          const ch = human.characters[id];
          return ch !== undefined && (ch.items.some(i => i.definitionId === goal.cardDefinitionId)
            || ch.allies.some(a => a.definitionId === goal.cardDefinitionId));
        });
        return carried || (human.companies.some(c => c.currentSite?.definitionId === goal.at)
          && human.cardsInPlay.some(c => c.definitionId === goal.cardDefinitionId));
      }
      return human.cardsInPlay.some(c => c.definitionId === goal.cardDefinitionId)
        || Object.values(human.characters).some(ch => ch.definitionId === goal.cardDefinitionId
          || ch.items.some(i => i.definitionId === goal.cardDefinitionId)
          || ch.allies.some(a => a.definitionId === goal.cardDefinitionId));
    }
    case 'company-at-site':
      return human.companies.some(c => c.currentSite?.definitionId === goal.site);
    case 'character-survives-combat': {
      const phase = state.phaseState;
      return phase.phase === Phase.Site
        && phase.automaticAttacksResolved >= 1
        && phase.step === 'play-resources'
        && state.combat === null
        && charactersOf(human, goal.character).some(c => c.status !== CardStatus.Inverted);
    }
    case 'character-keeps-item': {
      const phase = state.phaseState.phase;
      if (phase === Phase.Untap || phase === Phase.Setup || phase === Phase.GameOver) return false;
      // The check is declared when the untap phase ends and is over once it is resolved.
      if (state.pendingResolutions.some(r => r.kind.type === 'corruption-check')) return false;
      return charactersOf(human, goal.character).some(c => c.items.some(i => i.definitionId === goal.item));
    }
  }
}

/** The failure condition that holds in the state, or null. */
function failureOf(state: GameState, failures: readonly PuzzleFailure[]): PuzzleFailure | null {
  const human = humanOf(state);
  const nobodyLeft = state.players.length > 0 && Object.keys(human.characters).length === 0;
  for (const f of failures) {
    switch (f.type) {
      case 'character-eliminated':
        if (f.character === undefined ? nobodyLeft : charactersOf(human, f.character).length === 0) return f;
        break;
      case 'item-lost':
        if (!Object.values(human.characters).some(c => c.items.some(i => i.definitionId === f.item))) return f;
        break;
    }
  }
  return null;
}

/**
 * Whether an applied action of the human counts toward the budget. Passing
 * chain priority is a courtesy to the engine, not a decision of the puzzle.
 */
export function countsAsPuzzleAction(action: GameAction): boolean {
  return action.type !== 'pass-chain-priority';
}

/**
 * Where a puzzle stands after `actionCount` human actions led to `state`.
 *
 * The budget comes first: more than `maxPlayerActions` actions is `failed`
 * even when the goal is met, so the budget is exceeded exactly at N+1. Then
 * the failure conditions (`failed`, even when the goal is met in the same
 * step), then the goal (`solved`).
 */
export function evaluatePuzzle(state: GameState, spec: PuzzleSpec, actionCount: number): PuzzleOutcome {
  if (spec.maxPlayerActions !== undefined && actionCount > spec.maxPlayerActions) return 'failed';
  if (failureOf(state, spec.failWhen ?? [])) return 'failed';
  if (goalMet(state, spec.goal)) return 'solved';
  return 'running';
}

/** Short text for a failed puzzle: which limit was hit. */
export function puzzleFailureReason(state: GameState, spec: PuzzleSpec, actionCount: number): string {
  if (spec.maxPlayerActions !== undefined && actionCount > spec.maxPlayerActions) {
    return `more than ${spec.maxPlayerActions} actions used`;
  }
  const f = failureOf(state, spec.failWhen ?? []);
  if (f?.type === 'character-eliminated') return 'a character was lost';
  if (f?.type === 'item-lost') return 'the item was lost';
  return 'the goal was not reached';
}
