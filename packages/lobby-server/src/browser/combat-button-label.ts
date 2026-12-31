/**
 * @module combat-button-label
 *
 * Pure label logic for the combat action buttons rendered in the visual combat
 * view. Extracted from `combat-view.ts` so it can be unit-tested without a DOM
 * environment.
 */
import type { GameAction } from '@meccg/shared';

/**
 * Combat action types that get rendered as buttons (not handled by card clicks).
 *
 * `store-creature-in-item` (Elven Rope ba-34, `creature-storage-offer` phase)
 * has no card or character click handler, so without a button the engine's
 * storage offer was legal yet unreachable — the defender could only Pass
 * (game mv74l794-dn391b, seq 1605 and 1611).
 *
 * `haven-join-attack` (Alatar tw-117, assign-strikes `cancel-window`) names a
 * character sitting at a Haven in a *different* company from the attacked
 * one, so the combat view has no character click target for it — the offer
 * was legal yet unreachable and the defender could only Pass
 * (game mwkct44x-yl1o5d, seq 769).
 *
 * `apply-attacker-attack-option` (Ungoliant's Progeny ba-27: "+1 prowess and
 * detainment" on a Spider attack) is sourced from the hazard player's
 * bearer-less permanent-event, which is hidden behind the combat arena — the
 * engine offered it in the attacker's resolve-strike Step 1 window, but the
 * only clickable control was Pass (game mxh3ox3i-jw32pt, seq 183).
 */
const BUTTON_ACTION_TYPES = new Set(['resolve-strike', 'body-check-roll', 'agent-strike-roll', 'allocate-cvcc-excess', 'store-creature-in-item', 'haven-join-attack', 'apply-attacker-attack-option']);

/**
 * Whether a combat action belongs in the generic bottom-right button stack
 * rather than a card/character click target.
 *
 * `cancel-attack` normally dispatches from a hand-card click (see
 * `render-hand.ts`), but the `free-later-cancel` mode (Fifteen Birds in Five
 * Firtrees dm-129, Darkness Wielded ba-55) has no card in hand to click — its
 * `cardInstanceId` names the already-discarded card that granted the free
 * cancellation, kept only for logging — and no scout/character to target
 * either. Without a button, the grant was legal per the engine but had no
 * click target anywhere in the UI (game mtukrmxa-asilf1, seq 880).
 */
export function isCombatActionButton(action: GameAction): boolean {
  if (action.type === 'cancel-attack') return action.mode === 'free-later-cancel';
  return BUTTON_ACTION_TYPES.has(action.type);
}

/**
 * Short label for a combat action button in the visual view.
 *
 * Resolve-strike labels depend on the character's tap status, which is conveyed
 * by `hasStayUntappedOption` — whether the engine offered the -3 "stay untapped"
 * choice. That option is only ever available to an untapped character
 * (CoE 3.iv.3), so its presence/absence tells us the character's status:
 *
 * - `tapToFight: false` → "Untapped": applies -3 to keep the character untapped
 *   after the strike (CoE 3.iv.3).
 * - `tapToFight: true` with the stay-untapped option present → "Tapping": the
 *   untapped character taps to face the strike at full prowess.
 * - `tapToFight: true` with no stay-untapped option → "Not tapping": the
 *   character is already tapped or wounded and cannot tap (CoE 3.iv.6), so it
 *   faces the strike without tapping.
 *
 * `play-strike-event` reroll-mode cards (e.g. Swift Strokes, Lucky Strike)
 * carry the same independent `tapToFight` choice (CoE 3.iv.3) — the card's
 * own text says nothing about tapping — so they share this labeling.
 * Non-reroll strike-modifier modes (cancel/dodge/default) never set
 * `tapToFight` and fall through to the generic `action.type` label below.
 */
export function combatButtonLabel(action: GameAction, hasStayUntappedOption: boolean): string {
  if (action.type === 'resolve-strike' || (action.type === 'play-strike-event' && action.tapToFight !== undefined)) {
    if (!action.tapToFight) return 'Untapped';
    return hasStayUntappedOption ? 'Tapping' : 'Not tapping';
  }
  if (action.type === 'agent-strike-roll') return 'Roll for Agent';
  if (action.type === 'body-check-roll') return 'Body Check';
  if (action.type === 'allocate-cvcc-excess') return 'Assign −1';
  if (action.type === 'cancel-attack' && action.mode === 'free-later-cancel') return 'Cancel Attack (Free)';
  if (action.type === 'store-creature-in-item') return 'Store Creature';
  if (action.type === 'haven-join-attack') return 'Join Attack';
  if (action.type === 'apply-attacker-attack-option') return '+1 Prowess & Detainment';
  if (action.type === 'pass') return 'Pass';
  return action.type;
}

/**
 * Label for the button of a tap-to-cancel `cancel-attack` whose host card sits
 * in a company other than the attacked one (Adûnaphel the Ringwraith le-50,
 * game my8smvnx-u9sd4f, seq 350). Names the card so the player sees which one
 * taps, e.g. "Cancel Attack (tap Adûnaphel the Ringwraith)".
 */
export function otherCompanyCancelAttackLabel(cardName: string): string {
  return `Cancel Attack (tap ${cardName})`;
}
