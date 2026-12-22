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

import type { GameAction, GameState, PlayerId } from '@meccg/shared';
import { Phase, computeLegalActions } from '@meccg/shared';

/**
 * Action types the passive opponent is willing to take, in order of
 * preference: yielding chain priority and passing, then the mandatory
 * steps that have no pass (untapping at its own turn, the
 * hazard draw during the human's movement, and the forced combat steps of an automatic attack: body-check and shield-discard rolls and assigning strikes the defender left unassigned). Nothing here plays a card.
 */
const PASSIVE_ACTION_TYPES = ['pass-chain-priority', 'pass', 'untap', 'draw-cards', 'discard-card', 'select-company', 'body-check-roll', 'shield-discard-roll', 'assign-strike'] as const;

export class ScenarioController {
  constructor(
    readonly humanId: PlayerId,
    readonly opponentId: PlayerId,
  ) {}

  /**
   * The opponent's next action: the first legal chain-priority pass, else
   * the first legal pass or end-of-phase action, else a mandatory untap or draw. Null when the opponent has
   * nothing to do — notably while the game waits on the human.
   */
  opponentAction(state: GameState): GameAction | null {
    if (state.phaseState.phase === Phase.GameOver) return null;
    const viable = computeLegalActions(state, this.opponentId).filter(a => a.viable);
    for (const type of PASSIVE_ACTION_TYPES) {
      const match = viable.find(a => a.action.type === type);
      if (match) return match.action;
    }
    return null;
  }
}
