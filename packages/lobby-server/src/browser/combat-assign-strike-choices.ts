/**
 * @module combat-assign-strike-choices
 *
 * Click-target resolution for `assign-strike` actions on a defending
 * character in the visual combat view. A character can be offered more than
 * one assign-strike variant at once — most notably the plain assignment and
 * the `allStrikes` variant granted by Horn of Defiance (td-183: "If its bearer
 * is the first to face a strike, that character may choose to face all
 * strikes of an attack"). Picking just the first matching action silently
 * hides the other variants.
 *
 * Regression for bug report "Horn of defiance" (game mwuddq0a-5zih58,
 * seq 1188–1192): the engine offered both `assign-strike` and
 * `assign-strike` with `allStrikes: true` for the Horn's bearer, but
 * combat-view.ts dispatched the first one on click, so the player could never
 * choose to face all strikes.
 */

import type { AssignStrikeAction } from '@meccg/shared';

/** A labeled assign-strike choice for a defending character. */
export interface AssignStrikeChoice {
  /** Menu label shown to the player. */
  readonly label: string;
  /** Action dispatched when the choice is picked. */
  readonly action: AssignStrikeAction;
}

/** Menu label for a single assign-strike variant. */
function assignStrikeLabel(action: AssignStrikeAction): string {
  const tapTag = action.tapped ? ' (tapped)' : '';
  if (action.allStrikes) return `Face all strikes${tapTag}`;
  if (action.excess) return `Assign excess strike (-1 prowess)${tapTag}`;
  if (action.extraSequence) return `Assign additional strike${tapTag}`;
  return `Assign strike${tapTag}`;
}

/**
 * All assign-strike choices for the character `characterId`, in the order
 * the engine offered them. Clicking the character dispatches the action
 * directly when there is exactly one choice and opens a menu otherwise.
 */
export function assignStrikeChoices(
  actions: readonly AssignStrikeAction[],
  characterId: string,
): readonly AssignStrikeChoice[] {
  return actions
    .filter(a => (a.characterId as string) === characterId)
    .map(action => ({ label: assignStrikeLabel(action), action }));
}
