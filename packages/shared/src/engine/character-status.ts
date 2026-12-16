/**
 * @module character-status
 *
 * The single status-change primitive behind every `set-character-status`
 * apply (grant-actions, short events, permanent events, play-options and
 * dice-check branches). Each caller only resolves which character(s) the
 * effect targets; the tap/untap/heal/wound rules live here so they cannot
 * drift between the paths.
 */

import type { GameState } from '../types/state.js';
import type { CardInstanceId, CardStatusName } from '../types/common.js';
import { CardStatus, cardStatusFromName } from '../types/common.js';
import type { Condition } from '../types/effects.js';
import { isCharacterCard } from '../types/cards.js';
import { matchesCondition } from '../effects/condition-matcher.js';
import { logDetail } from './legal-actions/log.js';
import { applyCompanyMemberWoundedConstraints, characterHasCannotUntapConstraint, defById, extendHealingToCompany, updateCharacter, updatePlayer } from './reducer-utils.js';
import { hasSkipNextUntap, interceptSkipNextUntap } from './skip-next-untap.js';

/**
 * Whether an untap of this character would be stopped by a lock: a
 * `bearer-cannot-untap` / `bearer-never-untaps` lock
 * ({@link characterHasCannotUntapConstraint}) or a one-shot
 * `skip-next-untap` constraint ({@link hasSkipNextUntap}). Exactly the locks
 * {@link applyCharacterStatusChange} honours, so legal-action emitters can
 * withhold untap targets the apply would leave tapped.
 */
export function isUntapLocked(state: GameState, charId: CardInstanceId): boolean {
  return characterHasCannotUntapConstraint(state, charId) || hasSkipNextUntap(state, charId);
}

/** Options for {@link applyCharacterStatusChange}. */
export interface CharacterStatusChangeOptions {
  /** Log prefix naming the effect's source (card name, grant-action id). */
  readonly label: string;
  /**
   * Whether the change may heal a wounded character (wounded → the requested
   * well status). Off by default: "untapping effects are not healing
   * effects" (CRF), so a plain untap or tap leaves a wounded character alone.
   */
  readonly heal?: boolean;
  /**
   * Optional DSL guard evaluated against `{ target: { status, race } }`
   * (e.g. Herb-lore dm-136's "if untapped, tap Radagast").
   */
  readonly when?: Condition;
}

/**
 * Set a character's status, wherever it is in play, following the shared
 * status rules:
 *
 * - **wound** (`inverted`) always applies; a character that was not already
 *   wounded "becomes wounded", so the company's `company-member-wounded`
 *   triggers fire ({@link applyCompanyMemberWoundedConstraints}, Something
 *   Has Slipped le-139);
 * - **tap** only taps an untapped character;
 * - **untap** only untaps a tapped character. A `bearer-cannot-untap` /
 *   `bearer-never-untaps` lock ({@link characterHasCannotUntapConstraint})
 *   blocks it, and a one-shot `skip-next-untap` constraint
 *   ({@link interceptSkipNextUntap}, Fireworks dm-130) keeps the character
 *   tapped and discards its source card instead;
 * - **heal** (only with `opts.heal`): a wounded character becomes the
 *   requested well status — tapped instead of untapped when either lock above
 *   applies — and the heal extends to the company via
 *   {@link extendHealingToCompany} (Ioreth td-93, Rhosgobel tw-420).
 *
 * A missing character or a failed `when` guard is a logged no-op.
 */
export function applyCharacterStatusChange(
  state: GameState,
  charId: CardInstanceId,
  status: CardStatusName | CardStatus,
  opts: CharacterStatusChangeOptions,
): GameState {
  const ownerIndex = state.players.findIndex(p => (charId as string) in p.characters);
  if (ownerIndex < 0) {
    logDetail(`${opts.label}: ${charId as string} not in play — no effect`);
    return state;
  }
  const char = state.players[ownerIndex].characters[charId];
  if (opts.when) {
    const def = defById(state, char.definitionId);
    const race = def && isCharacterCard(def) ? def.race : '';
    if (!matchesCondition(opts.when, { target: { status: char.status, race } })) {
      logDetail(`${opts.label}: when-condition not met on ${charId as string} (status ${char.status}) — no effect`);
      return state;
    }
  }
  const requested = cardStatusFromName(status as CardStatusName);
  const set = (s: GameState, to: CardStatus): GameState =>
    updatePlayer(s, ownerIndex, p => updateCharacter(p, charId as string, c => ({ ...c, status: to })));

  if (requested === CardStatus.Inverted) {
    logDetail(`${opts.label}: ${charId as string} → wounded`);
    const wounded = set(state, requested);
    if (char.status === CardStatus.Inverted) return wounded;
    return applyCompanyMemberWoundedConstraints(wounded, ownerIndex, charId);
  }
  if (char.status === CardStatus.Inverted) {
    if (!opts.heal) {
      logDetail(`${opts.label}: ${charId as string} is wounded — ${requested} is not healing, no effect`);
      return state;
    }
    let to = requested;
    let current = state;
    if (to === CardStatus.Untapped && characterHasCannotUntapConstraint(current, charId)) {
      logDetail(`${opts.label}: ${charId as string} is locked by bearer-cannot-untap — healed to tapped`);
      to = CardStatus.Tapped;
    } else if (to === CardStatus.Untapped) {
      const skip = interceptSkipNextUntap(current, charId);
      current = skip.state;
      if (skip.intercepted) to = CardStatus.Tapped;
    }
    logDetail(`${opts.label}: healing ${charId as string} (wounded → ${to})`);
    return extendHealingToCompany(set(current, to), ownerIndex, charId, to);
  }
  if (char.status === requested) {
    logDetail(`${opts.label}: ${charId as string} is already ${requested} — no effect`);
    return state;
  }
  if (requested === CardStatus.Tapped) {
    logDetail(`${opts.label}: ${charId as string} → tapped`);
    return set(state, requested);
  }
  if (characterHasCannotUntapConstraint(state, charId)) {
    logDetail(`${opts.label}: ${charId as string} is locked by bearer-cannot-untap — untap has no effect`);
    return state;
  }
  const skip = interceptSkipNextUntap(state, charId);
  if (skip.intercepted) {
    logDetail(`${opts.label}: ${charId as string} has skip-next-untap — stays tapped instead`);
    return skip.state;
  }
  logDetail(`${opts.label}: ${charId as string} → untapped`);
  return set(state, requested);
}
