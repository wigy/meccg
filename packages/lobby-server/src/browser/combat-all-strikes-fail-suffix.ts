/**
 * @module combat-all-strikes-fail-suffix
 *
 * Pure logic for flagging, in the combat situation banner, an attack whose
 * strikes are all sure to fail. Extracted from `combat-view.ts` so it can be
 * unit-tested without a DOM environment (same pattern as
 * `combat-detainment-suffix.ts` and `combat-isolated-suffix.ts`).
 *
 * Several cards set `combat.forcedStrikeDefeat`: True Fána (tw-354) after a
 * successful roll, Sacrifice of Form (tw-321), Liquid Fire (wh-52) and the
 * Arrows Shorn of Ebony (td-99) cascade. The strikes must still be assigned
 * and each fails when it resolves, so without a marker the banner reads like
 * an ordinary strike assignment and the player thinks the card did nothing.
 */

/**
 * Appends an "(All strikes fail)" marker to the situation-banner text when
 * every strike of the current attack is forced to fail
 * (`combat.forcedStrikeDefeat`). The marker names no card, because the flag
 * does not record which card set it.
 */
export function withAllStrikesFailSuffix(phaseText: string, forcedStrikeDefeat: boolean): string {
  return forcedStrikeDefeat ? `${phaseText} (All strikes fail)` : phaseText;
}
