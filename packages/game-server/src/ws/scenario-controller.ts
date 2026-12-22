/**
 * @module scenario-controller
 *
 * Server-side driver of the passive opponent in a scenario game
 * (`--scenario <id>`, see `@meccg/shared` scenarios).
 *
 * Follows the Mentor pattern of {@link TutorialController}: the opponent seat
 * never has a WebSocket connection, the {@link GameSession} asks this
 * controller for its next action after every applied action. The opponent
 * only passes — it yields chain priority and takes the first legal pass of
 * each phase — and never plays a card, so a scenario is deterministic given
 * the human's moves.
 */

import type { GameAction, GameState, PlayerId, PuzzleSpec } from '@meccg/shared';
import { Phase, computeLegalActions, countsAsPuzzleAction, evaluatePuzzle, puzzleFailureReason } from '@meccg/shared';

/** The end of a puzzle, produced once by {@link ScenarioController.checkPuzzle}. */
export interface PuzzleEnd {
  readonly outcome: 'solved' | 'failed';
  /** Human actions applied. */
  readonly actions: number;
  /** Why it failed, for a failed puzzle. */
  readonly reason?: string;
}

/**
 * Action types the passive opponent is willing to take, in order of
 * preference: yielding chain priority and passing, then the mandatory
 * steps that have no pass (untapping at its own turn, the
 * hazard draw during the human's movement, and the forced combat steps of an automatic attack: body-check and shield-discard rolls and assigning strikes the defender left unassigned). Nothing here plays a card.
 */
const PASSIVE_ACTION_TYPES = ['pass-chain-priority', 'pass', 'untap', 'draw-cards', 'discard-card', 'select-company', 'body-check-roll', 'shield-discard-roll', 'assign-strike'] as const;

export class ScenarioController {
  private actionCount = 0;
  private ended = false;
  private end: PuzzleEnd | null = null;

  constructor(
    readonly humanId: PlayerId,
    readonly opponentId: PlayerId,
    /** Present when the scenario is a puzzle: its goal is checked after every action. */
    readonly puzzle?: PuzzleSpec,
  ) {}

  /** Human actions applied so far (chain-priority passes excluded). */
  get humanActions(): number {
    return this.actionCount;
  }

  /** True once the puzzle has ended: the human may not act any more. */
  get puzzleOver(): boolean {
    return this.ended;
  }

  /** The result of an ended puzzle, kept so it can be re-sent when the human rejoins. */
  get result(): PuzzleEnd | null {
    return this.end;
  }

  /** Count an applied human action. Call before {@link checkPuzzle}. */
  noteHumanAction(action: GameAction): void {
    if (this.puzzle && !this.ended && countsAsPuzzleAction(action)) this.actionCount++;
  }

  /**
   * Evaluate the puzzle on the current state. Returns the result the first
   * time the puzzle is solved or failed, and null while it runs, after it has
   * ended, and in a scenario that is no puzzle.
   */
  checkPuzzle(state: GameState): PuzzleEnd | null {
    if (!this.puzzle || this.ended) return null;
    const outcome = evaluatePuzzle(state, this.puzzle, this.actionCount);
    if (outcome === 'running') return null;
    this.ended = true;
    this.end = outcome === 'solved'
      ? { outcome, actions: this.actionCount }
      : { outcome, actions: this.actionCount, reason: puzzleFailureReason(state, this.puzzle, this.actionCount) };
    return this.end;
  }

  /**
   * The opponent's next action: the first legal chain-priority pass, else
   * the first legal pass or end-of-phase action, else a mandatory untap or draw. Null when the opponent has
   * nothing to do — notably while the game waits on the human.
   */
  opponentAction(state: GameState): GameAction | null {
    if (state.phaseState.phase === Phase.GameOver || this.ended) return null;
    const viable = computeLegalActions(state, this.opponentId).filter(a => a.viable);
    for (const type of PASSIVE_ACTION_TYPES) {
      const match = viable.find(a => a.action.type === type);
      if (match) return match.action;
    }
    return null;
  }
}
