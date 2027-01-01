/**
 * @module combat-later-attacks-suffix
 *
 * Pure logic for the strike-assignment banner of a multi-attack creature
 * (Assassin tw-8: "Three attacks (of one strike each)") whose current attack
 * was modified by an in-play "any one attack" item or ally (Black Arrow
 * tw-494). Extracted from `combat-view.ts` so it can be unit-tested without a
 * DOM environment (same pattern as `combat-all-strikes-fail-suffix.ts`).
 *
 * `combat.strikeProwess` shows the current attack's prowess; the engine takes
 * `combat.currentAttackOnlyModifiers` back out when that attack ends. Without
 * a hint the player would think the modifier lowered every attack.
 */

/** The combat fields the hint reads. */
export interface LaterAttacksCombat {
  readonly strikeProwess: number;
  readonly multiAttackCount?: number;
  readonly currentAttackOnlyModifiers?: { readonly prowess: number };
}

/**
 * The "at N prowess" fragment of the strike-assignment banner, with the
 * later-attacks hint when it applies: "at 10 prowess (later attacks: 11
 * prowess)" after Black Arrow against Assassin's first attack.
 */
export function assignProwessText(combat: LaterAttacksCombat): string {
  return `at ${combat.strikeProwess} prowess${laterAttacksProwessHint(combat)}`;
}

/**
 * Returns the " (later attacks: N prowess)" hint to append after the
 * current prowess, or an empty string when the combat has a single attack or
 * no current-attack-only modifier.
 */
export function laterAttacksProwessHint(combat: LaterAttacksCombat): string {
  const mods = combat.currentAttackOnlyModifiers;
  if (!mods || (combat.multiAttackCount ?? 1) <= 1) return '';
  return ` (later attacks: ${combat.strikeProwess - mods.prowess} prowess)`;
}
