/**
 * @module dice-roll-log
 *
 * Formats `dice-roll` effect messages for the two text logs: the verbose debug
 * log (`renderLog`) and the per-game message panel (`showNotification`).
 *
 * Kept separate from the connection handler so the wording of a roll line is a
 * pure function of the effect — the handler only decides *when* the line is
 * emitted (see {@link module:effect-log-buffer}).
 */

import type { DiceRollEffect } from '@meccg/shared';
import { describeRollBreakdown, stripCardMarkers } from '@meccg/shared';
import type { NotificationOptions } from './render-log.js';

/** A roll line destined for the per-game message panel. */
export interface RollNotification {
  /** Message text (the player prefix comes from `opts`). */
  readonly message: string;
  /** Colouring/prefix options for {@link showNotification}. */
  readonly opts: NotificationOptions;
}

/** One-line summary of a roll for the verbose debug log. */
export function diceRollLogLine(effect: DiceRollEffect): string {
  const { playerName, die1, die2, label, total, alternateRoll } = effect;
  const totalStr = total !== undefined ? ` (total ${total})` : '';
  const altStr = alternateRoll
    ? ` (other roll ${alternateRoll.die1} + ${alternateRoll.die2} = ${alternateRoll.die1 + alternateRoll.die2}, discarded)`
    : '';
  const caption = diceRollCaption(effect);
  const breakdownStr = caption ? ` — ${caption}` : '';
  return `${label}: ${playerName} rolled ${die1} + ${die2} = ${die1 + die2}${totalStr}${altStr}${breakdownStr}`;
}

/**
 * Plain-text explanation of a strike roll or body check — every prowess,
 * body and roll modifier that applied, the total and the outcome — or
 * `undefined` for rolls that carry no breakdown. Shown under the landed dice
 * and in both players' message panels.
 */
export function diceRollCaption(effect: DiceRollEffect): string | undefined {
  const text = describeRollBreakdown(effect);
  return text ? stripCardMarkers(text) : undefined;
}

/**
 * Whether a `dice-roll` effect is the discarded half of a two-roll strike
 * recorded by older servers, which emitted it as its own effect labelled
 * `"… (discarded): <character>"` right before the kept roll. Such a roll
 * belongs in the logs but must not animate — the kept roll's animation
 * would immediately replace it.
 */
export function isLegacyDiscardedRoll(effect: DiceRollEffect): boolean {
  return /\(discarded\):/.test(effect.label);
}

/**
 * Longest name/label allowed before {@link truncateName} clips it with an
 * ellipsis. Keeps a `dice-roll` line inside `#game-log-panel`'s clipped
 * `32rem` width so the roll numbers at the start of the line stay visible.
 */
const MAX_NAME_LENGTH = 24;

/**
 * Clips `name` to {@link MAX_NAME_LENGTH}, replacing the tail with `…` when it
 * is too long. Used only for the message-panel notification — the verbose
 * debug log is not width-constrained and keeps full names.
 */
function truncateName(name: string): string {
  return name.length > MAX_NAME_LENGTH ? `${name.slice(0, MAX_NAME_LENGTH - 1)}…` : name;
}

/**
 * Roll line for the per-game message panel, or null when the roll needs no
 * entry there.
 *
 * A strike roll or body check carrying a breakdown is logged with its full
 * arithmetic for both players (see {@link diceRollCaption}).
 *
 * A CvCC strike carries a prowess total, so it is formatted as
 * `prowess+d1+d2=total` for both players — the matching result line arrives
 * later with the state. A plain 2d6 roll (corruption check, resistance check,
 * influence attempt, …) is logged as `d1 + d2 = sum (label)` for both players,
 * including the roller, so every roll stays in the panel's history. A two-roll
 * strike (one carrying `alternateRoll`) gets no line here: the engine sends
 * both players a text notification quoting both rolls and the outcome.
 *
 * @param selfName - Name of the player using this client.
 * @param opponentName - Display name for the opponent, when known.
 */
export function diceRollNotification(
  effect: DiceRollEffect,
  selfName: string,
  opponentName: string | null,
): RollNotification | null {
  const { playerName, die1, die2, label, total } = effect;
  if (effect.alternateRoll) return null;
  // Strike rolls and body checks carry a breakdown: log the full arithmetic
  // for both players, including the roller, so each modifier is visible.
  const caption = diceRollCaption(effect);
  if (caption) {
    const message = `rolled ${die1} + ${die2} — ${caption}`;
    return playerName === selfName
      ? { message, opts: { self: selfName } }
      : { message, opts: { opponent: opponentName ?? playerName } };
  }
  if (total !== undefined) {
    const prowess = total - die1 - die2;
    const charName = truncateName(label.startsWith('CvCC Strike: ') ? label.slice('CvCC Strike: '.length) : label);
    const message = `rolled ${prowess}+${die1}+${die2}=${total} for ${charName} in CvCC`;
    return playerName === selfName
      ? { message, opts: { self: selfName } }
      : { message, opts: { opponent: opponentName ?? playerName } };
  }
  // Plain 2d6 rolls are logged for the roller too: the dice animation fades
  // and leaves nothing to scroll back to, and with the dice view off the
  // panel is the only place the roll shows up.
  const message = `rolled ${die1} + ${die2} = ${die1 + die2} (${truncateName(label)})`;
  return playerName === selfName
    ? { message, opts: { self: selfName } }
    : { message, opts: { opponent: opponentName ?? playerName } };
}

/**
 * Header line opening a roll in the per-game message panel —
 * `── <label> ──` — or null for the discarded half of an old-format
 * two-roll strike, which belongs to the kept roll that follows it.
 */
export function diceRollHeader(effect: DiceRollEffect): string | null {
  if (isLegacyDiscardedRoll(effect)) return null;
  return `── ${stripCardMarkers(effect.label)} ──`;
}

/** Colour of a roll's result line: from the side of the subject in the header. */
export type RollResultTone = 'success' | 'failure' | 'neutral';

/** The short, coloured last line of a roll in the message panel. */
export interface RollResultLine {
  /** Result text, e.g. `✔ SUCCESS — strike defeated`. */
  readonly text: string;
  /** Colour of the line. */
  readonly tone: RollResultTone;
}

/**
 * Result line of a roll, or null when the roll carries no outcome.
 *
 * A strike roll or body check is read from its `breakdown.outcome`, which
 * comes first. Otherwise a corruption check or influence attempt is read from
 * the engine's `result`: `✔ SUCCESS — <text>` or
 * `✘ FAILURE — <text>`.
 *
 * The tone always describes the character or creature named in the header,
 * not the player who rolled: a defeated strike is a success, a survived body
 * check is passed — the same colours for both players.
 */
export function diceRollResult(effect: DiceRollEffect): RollResultLine | null {
  const fromBreakdown = breakdownResult(effect);
  if (fromBreakdown) return fromBreakdown;
  const result = effect.result;
  if (!result) return null;
  const text = stripCardMarkers(result.text);
  return result.success
    ? { text: `✔ SUCCESS — ${text}`, tone: 'success' }
    : { text: `✘ FAILURE — ${text}`, tone: 'failure' };
}

/** Result line read from a strike roll's or body check's `breakdown.outcome`. */
function breakdownResult(effect: DiceRollEffect): RollResultLine | null {
  const outcome = effect.breakdown?.outcome;
  if (!outcome) return null;
  const isBodyCheck = effect.label.startsWith('Body check');
  if (isBodyCheck) {
    switch (outcome) {
      case 'eliminated': return { text: '✘ Body check FAILED — eliminated', tone: 'failure' };
      case 'wounded':
      case 'failed': return { text: '✔ Body check PASSED — survives', tone: 'success' };
      default: return null;
    }
  }
  switch (outcome) {
    case 'success': return { text: '✔ SUCCESS — strike defeated', tone: 'success' };
    case 'tie': return { text: 'TIE — strike ineffectual', tone: 'neutral' };
    case 'wounded': return { text: '✘ FAILURE — strike succeeds', tone: 'failure' };
    case 'eliminated': return { text: '✘ FAILURE — eliminated', tone: 'failure' };
    default: return null;
  }
}

/** One entry of a roll in the per-game message panel. */
export interface RollLogEntry {
  /** Message text (any player prefix comes from `opts`). */
  readonly message: string;
  /** Options for {@link showNotification}. */
  readonly opts: NotificationOptions;
}

/**
 * All message-panel entries of one roll, in order: the header
 * ({@link diceRollHeader}), the roll line ({@link diceRollNotification}) and
 * the result line ({@link diceRollResult}), each when present.
 *
 * A two-roll strike (`alternateRoll`) gets the header only: the engine's text
 * notification that follows quotes both rolls and the outcome.
 *
 * @param selfName - Name of the player using this client.
 * @param opponentName - Display name for the opponent, when known.
 */
export function diceRollLogEntries(
  effect: DiceRollEffect,
  selfName: string,
  opponentName: string | null,
): RollLogEntry[] {
  const entries: RollLogEntry[] = [];
  const header = diceRollHeader(effect);
  if (header) entries.push({ message: header, opts: { tone: 'roll-header' } });
  const notification = diceRollNotification(effect, selfName, opponentName);
  if (notification) entries.push(notification);
  const result = effect.alternateRoll ? null : diceRollResult(effect);
  if (result) entries.push({ message: result.text, opts: { tone: `roll-${result.tone}` } });
  return entries;
}
