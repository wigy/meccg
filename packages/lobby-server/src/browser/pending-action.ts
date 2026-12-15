/**
 * @module pending-action
 *
 * Client-side undo window for game actions.
 *
 * When the player picks a move, the action is not sent to the server right
 * away. It is held for a short grace window (`UNDO_WINDOW_MS`) while a toast
 * with a countdown and an **Undo** button is shown. Undo drops the action,
 * so the server never sees it: nothing is revealed, the opponent sees
 * nothing, and no engine or server rule is involved. When the window ends
 * the action is sent through the normal send path.
 *
 * Each decision point gets **one** undo: after an undo, the next pick is sent
 * immediately. The allowance resets when a new state arrives from the server
 * ({@link resetUndoAllowance}).
 *
 * The module holds its own state and takes the real send function as a
 * parameter, so it can be tested without a WebSocket or the render pipeline.
 */

import type { EvaluatedAction, GameAction } from '@meccg/shared';
import { canonicalActionKey, stripCardMarkers } from '@meccg/shared';

/** localStorage key for the undo-window setting. Missing value means on. */
export const UNDO_WINDOW_KEY = 'meccg-undo-window';

/** Length of the undo window in milliseconds. */
export const UNDO_WINDOW_MS = 2000;

/** DOM id of the floating undo toast. */
export const UNDO_TOAST_ID = 'undo-toast';

/**
 * Action types that are always sent immediately. `concede` is already
 * behind a confirmation dialog and `finished` only acknowledges the result
 * of a game that is over.
 */
const EXEMPT_ACTION_TYPES: ReadonlySet<string> = new Set(['concede', 'finished']);

/** An action waiting for its undo window to end. */
interface PendingEntry {
  readonly action: GameAction;
  readonly send: (action: GameAction) => void;
  readonly onCancel: (() => void) | undefined;
  readonly timer: ReturnType<typeof setTimeout>;
  readonly deadline: number;
  readonly windowMs: number;
}

/** The action currently held in the window, if any. */
let pending: PendingEntry | null = null;

/** True once the player has used their undo for the current decision. */
let undoUsedForDecision = false;

/** Whether the undo window is enabled in Settings (default: on). */
export function isUndoWindowEnabled(): boolean {
  try {
    return localStorage.getItem(UNDO_WINDOW_KEY) !== 'false';
  } catch {
    return false;
  }
}

/** Whether the given action is always sent without an undo window. */
export function isExemptAction(action: GameAction): boolean {
  return EXEMPT_ACTION_TYPES.has(action.type);
}

/** Options for {@link queueAction}. */
export interface QueueOptions {
  /** Window length; defaults to {@link UNDO_WINDOW_MS}. */
  readonly windowMs?: number;
  /** Human-readable description shown in the toast; card markers are removed. */
  readonly description?: string;
  /** Called after an undo so the caller can re-render the decision. */
  readonly onCancel?: () => void;
}

/**
 * Send `action` through `send`, either now or after the undo window.
 *
 * The action is sent immediately when the window is disabled, the action is
 * exempt, or the undo for this decision has already been used. Otherwise it
 * is held and the toast is shown.
 *
 * @returns `'queued'` if the action is now pending, `'sent'` if it was sent.
 */
export function queueAction(
  action: GameAction,
  send: (action: GameAction) => void,
  options: QueueOptions = {},
): 'queued' | 'sent' {
  if (pending) dropPending();
  if (!isUndoWindowEnabled() || isExemptAction(action) || undoUsedForDecision) {
    send(action);
    return 'sent';
  }
  const windowMs = options.windowMs ?? UNDO_WINDOW_MS;
  const timer = setTimeout(() => flushPending(), windowMs);
  pending = {
    action, send, onCancel: options.onCancel, timer,
    deadline: Date.now() + windowMs, windowMs,
  };
  showUndoToast(options.description ?? action.type, windowMs);
  return 'queued';
}

/** Whether an action is currently waiting in the undo window. */
export function hasPending(): boolean {
  return pending !== null;
}

/** The pending action, or `null`. */
export function getPendingAction(): GameAction | null {
  return pending?.action ?? null;
}

/** Milliseconds left in the current window (0 if nothing is pending). */
export function pendingRemainingMs(): number {
  return pending ? Math.max(0, pending.deadline - Date.now()) : 0;
}

/**
 * Undo the pending action. The action is never sent, the undo for this
 * decision is consumed, and the caller's `onCancel` re-renders the board.
 *
 * @returns `true` if there was a pending action to undo.
 */
export function cancelPending(): boolean {
  if (!pending) return false;
  const { onCancel } = pending;
  clearTimeout(pending.timer);
  pending = null;
  undoUsedForDecision = true;
  hideUndoToast();
  onCancel?.();
  return true;
}

/** Send the pending action now, ending the window early. */
export function flushPending(): void {
  if (!pending) return;
  const { action, send } = pending;
  clearTimeout(pending.timer);
  pending = null;
  hideUndoToast();
  send(action);
}

/**
 * Discard the pending action without sending it and without using up the
 * undo (socket closed, game left, action no longer legal).
 */
export function dropPending(): void {
  if (!pending) return;
  clearTimeout(pending.timer);
  pending = null;
  hideUndoToast();
}

/** A new decision point has arrived: the player may undo once again. */
export function resetUndoAllowance(): void {
  undoUsedForDecision = false;
}

/** Whether the undo for the current decision has been used. */
export function isUndoUsed(): boolean {
  return undoUsedForDecision;
}

/**
 * Check the pending action against a fresh set of legal actions. If it is no
 * longer offered (as a viable action) it is dropped.
 *
 * @returns `true` if a pending action was dropped.
 */
export function reconcilePending(legalActions: readonly EvaluatedAction[]): boolean {
  if (!pending) return false;
  const key = canonicalActionKey(pending.action);
  const stillLegal = legalActions.some(ea => ea.viable && canonicalActionKey(ea.action) === key);
  if (stillLegal) return false;
  dropPending();
  return true;
}

/** Show (or replace) the floating undo toast with a shrinking countdown bar. */
function showUndoToast(description: string, windowMs: number): void {
  if (typeof document === 'undefined') return;
  hideUndoToast();
  const toast = document.createElement('div');
  toast.id = UNDO_TOAST_ID;
  toast.className = 'undo-toast';

  const text = document.createElement('span');
  text.className = 'undo-toast-text';
  text.textContent = stripCardMarkers(description);
  toast.appendChild(text);

  const countdown = document.createElement('span');
  countdown.className = 'undo-toast-countdown';
  countdown.textContent = `${(windowMs / 1000).toFixed(1)}s`;
  toast.appendChild(countdown);

  const undoBtn = document.createElement('button');
  undoBtn.className = 'undo-toast-undo';
  undoBtn.textContent = 'Undo';
  undoBtn.title = 'Take this move back (Ctrl+Z)';
  undoBtn.addEventListener('click', (e) => { e.stopPropagation(); cancelPending(); });
  toast.appendChild(undoBtn);

  const sendBtn = document.createElement('button');
  sendBtn.className = 'undo-toast-send';
  sendBtn.textContent = 'Send now';
  sendBtn.addEventListener('click', (e) => { e.stopPropagation(); flushPending(); });
  toast.appendChild(sendBtn);

  const bar = document.createElement('div');
  bar.className = 'undo-toast-bar';
  bar.style.transitionDuration = `${windowMs}ms`;
  toast.appendChild(bar);

  document.body.appendChild(toast);
  document.body.classList.add('action-pending');

  // Shrink the bar on the next frame so the CSS transition runs.
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => { bar.style.width = '0%'; });
  }
  const tick = (): void => {
    if (!pending || !toast.isConnected) return;
    countdown.textContent = `${(pendingRemainingMs() / 1000).toFixed(1)}s`;
    setTimeout(tick, 100);
  };
  setTimeout(tick, 100);
}

/** Remove the undo toast, if shown. */
function hideUndoToast(): void {
  if (typeof document === 'undefined') return;
  document.getElementById(UNDO_TOAST_ID)?.remove();
  document.body.classList.remove('action-pending');
}
