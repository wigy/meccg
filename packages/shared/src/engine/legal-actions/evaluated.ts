/**
 * @module legal-actions/evaluated
 *
 * Shared helpers for working with {@link EvaluatedAction} values produced by
 * the legal-actions subsystem.
 *
 * Setup steps and phase handlers that perform no viability evaluation produce
 * plain {@link GameAction}s. Those are wrapped here as unconditionally viable
 * {@link EvaluatedAction}s, so the wrapping logic lives in one place rather
 * than being re-declared in every handler.
 */

import type { GameAction, EvaluatedAction, PlayerId } from '../../index.js';

/**
 * Wraps a single GameAction as an unconditionally viable EvaluatedAction.
 * The parameter is typed as the {@link GameAction} union (not a generic) so
 * object literals passed in still get discriminant narrowing and excess
 * property checks.
 */
export function viableAction(action: GameAction): EvaluatedAction {
  return { action, viable: true };
}

/** Builds the viable `pass` action for the given player. */
export function passAction(player: PlayerId): EvaluatedAction {
  return viableAction({ type: 'pass', player });
}

/** Wraps plain GameActions as unconditionally viable EvaluatedActions. */
export function asViable(actions: GameAction[]): EvaluatedAction[] {
  return actions.map(viableAction);
}
