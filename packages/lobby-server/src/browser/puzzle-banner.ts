/**
 * @module puzzle-banner
 *
 * The in-game banner of a puzzle: the action budget ("Actions: 3 / 5") while
 * the puzzle runs, and the result ("Solved in N actions" or "Failed: reason")
 * with **Retry** and **Back to puzzles** buttons once the game server has
 * sent its `puzzle-result`. The server refuses further moves after a result;
 * the banner is how the player gets out.
 */

import { escapeHtml } from './html-utils.js';

/** What the banner shows. */
type PuzzleBannerState =
  | { kind: 'running'; scenarioId: string; actions: number; maxActions?: number }
  | { kind: 'solved'; scenarioId: string; actions: number }
  | { kind: 'failed'; scenarioId: string; actions: number; reason: string };

let state: PuzzleBannerState | null = null;
let retryFn: ((scenarioId: string) => void) | null = null;
let backFn: (() => void) | null = null;

/** Register the Retry and Back to puzzles handlers (set by game-connection, which owns leaving a game). */
export function setPuzzleBannerCallbacks(retry: (scenarioId: string) => void, back: () => void): void {
  retryFn = retry;
  backFn = back;
}

/** The game server's progress message: show the running count. Ignored once a result is shown. */
export function setPuzzleProgress(msg: { scenarioId: string; actions: number; maxActions?: number }): void {
  if (state && state.kind !== 'running') return;
  state = { kind: 'running', scenarioId: msg.scenarioId, actions: msg.actions, maxActions: msg.maxActions };
  renderPuzzleBanner();
}

/** The game server's puzzle result: show it with the Retry and Back buttons. */
export function setPuzzleResult(msg: { scenarioId: string; outcome: 'solved' | 'failed'; actions: number; reason?: string }): void {
  state = msg.outcome === 'solved'
    ? { kind: 'solved', scenarioId: msg.scenarioId, actions: msg.actions }
    : { kind: 'failed', scenarioId: msg.scenarioId, actions: msg.actions, reason: msg.reason ?? 'the goal was not reached' };
  renderPuzzleBanner();
}

/** Forget the puzzle and hide the banner (the game was left). */
export function clearPuzzleBanner(): void {
  state = null;
  renderPuzzleBanner();
}

function plural(n: number): string {
  return `${n} action${n === 1 ? '' : 's'}`;
}

/** Draw the banner from the current state; hidden when there is no puzzle. */
export function renderPuzzleBanner(): void {
  const el = document.getElementById('puzzle-banner');
  if (!el) return;
  if (!state) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  const s = state;
  let html: string;
  if (s.kind === 'running') {
    html = `<span class="puzzle-banner-actions">Actions: ${s.actions}${s.maxActions !== undefined ? ` / ${s.maxActions}` : ''}</span>`;
  } else {
    const text = s.kind === 'solved' ? `Solved in ${plural(s.actions)}` : `Failed: ${s.reason}`;
    html = `<strong class="puzzle-banner-result puzzle-banner-${s.kind}">${escapeHtml(text)}</strong>`
      + ' <button class="puzzle-retry-btn">Retry</button>'
      + ' <button class="puzzle-back-btn">Back to puzzles</button>';
  }
  el.innerHTML = html;
  el.classList.remove('hidden');
  const scenarioId = s.scenarioId;
  el.querySelector('.puzzle-retry-btn')?.addEventListener('click', () => retryFn?.(scenarioId));
  el.querySelector('.puzzle-back-btn')?.addEventListener('click', () => backFn?.());
}
