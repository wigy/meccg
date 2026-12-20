/**
 * @module combat-dodge-strike-action
 *
 * Resolves the `dodge-strike` action (Great-shield of Rohan tw-250) that
 * applies to a given in-play item, keyed by the item's own instance ID — the
 * same key the engine uses on {@link DodgeStrikeAction.cardInstanceId}.
 *
 * Regression for bug report "Great Shield of Rohan not highlighted to tap"
 * (game mxv0nlzs-9l16k8, seq 633): Glorfindel II faced the Isle of the Ulond
 * Dragon strike and the engine offered `dodge-strike` for his Great-shield of
 * Rohan, but `renderCombatCharacterColumn` in combat-view.ts had no branch
 * wiring a click handler for it — the shield was neither highlighted nor
 * clickable, leaving only the Tapping/Untapped buttons.
 */

import type { DodgeStrikeAction } from '@meccg/shared';

/** Finds the `dodge-strike` action, if any, whose item is `itemInstanceId`. */
export function resolveDodgeStrikeAction(
  actions: readonly DodgeStrikeAction[],
  itemInstanceId: string,
): DodgeStrikeAction | undefined {
  return actions.find(a => (a.cardInstanceId as string) === itemInstanceId);
}
