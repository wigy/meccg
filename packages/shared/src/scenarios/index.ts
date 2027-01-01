/**
 * @module scenarios
 *
 * Playable scenarios: preset game positions with a goal text. See
 * {@link ScenarioDefinition}, the {@link SCENARIOS} catalog and
 * {@link buildScenarioState}.
 */

export type {
  ScenarioCharacter, ScenarioCompany, ScenarioDefinition, ScenarioDifficulty,
  ScenarioPhase, ScenarioSetup, ScenarioSummary,
  PuzzleSpec, PuzzleGoal, PuzzleFailure, PuzzleOutcome,
} from './types.js';
export { SCENARIOS, getScenario } from './catalog.js';
export { buildScenarioState, validateScenario, SCENARIO_HUMAN_ID, SCENARIO_OPPONENT_ID } from './build.js';
export type { BuildScenarioOptions } from './build.js';
export { buildPosition, parsePosition } from './position.js';
export type { TestPosition, TestSeat, TestPositionSave } from './position.js';
export { buildReportedGame, nameCards, unnameCards } from './reported-state.js';
export { PUZZLE_RESULT_PREFIX, evaluatePuzzle, puzzleFailureReason, countsAsPuzzleAction } from './puzzle.js';
