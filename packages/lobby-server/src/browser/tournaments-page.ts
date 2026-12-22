/**
 * @module tournaments-page
 *
 * The Tournaments page: the list of events with Register / Withdraw, the
 * detail view with standings and matches, the Start match button of the
 * player's own pending match and the admin controls. The server holds the
 * state; the page fetches it on demand (opening, after each action and when
 * a `tournament-round-ready` message arrives) and draws it again.
 */

import { validateDeck } from '@meccg/shared';
import type { DeckList } from '@meccg/shared';
import { appState, cardPool, VIEWING_TOURNAMENTS_KEY, type FullDeck, type ScreenId } from './app-state.js';
import { apiGet, apiSend } from './api.js';
import { escapeHtml } from './html-utils.js';
import {
  renderDeckPicker, renderTournamentDetail, renderTournamentList,
  type TournamentDetails, type TournamentSummary,
} from './tournament-view.js';

// Forward-declared showScreen, set by the lobby module at startup to
// avoid a circular dependency with lobby-screens.ts.
let showScreenFn: ((id: ScreenId) => void) | null = null;

/** Register the showScreen callback. Called once during app init. */
export function setTournamentsPageCallbacks(showScreen: (id: ScreenId) => void): void {
  showScreenFn = showScreen;
}

/** The tournament on show, or null for the list. */
let openId: string | null = null;

function root(): HTMLElement {
  return document.getElementById('tournaments-content')!;
}

function showError(message: string): void {
  root().innerHTML = `<p class="tournament-error" role="alert">${escapeHtml(message)}</p>
    <button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-tournament-back>Back to the list</button>`;
}

/** Draw the list or the open tournament from the server's current state. */
async function refresh(): Promise<void> {
  if (openId) {
    const r = await apiGet<TournamentDetails>(`/api/tournaments/${encodeURIComponent(openId)}`);
    if (!r.ok) { openId = null; showError(r.error ?? 'Failed to load the tournament'); return; }
    root().innerHTML = renderTournamentDetail(r.data, {
      name: appState.lobbyPlayerName ?? '',
      isAdmin: appState.lobbyPlayerIsAdmin,
      online: new Set(appState.onlinePlayerNames),
    });
    return;
  }
  const r = await apiGet<TournamentSummary[]>('/api/tournaments');
  if (!r.ok) { showError(r.error ?? 'Failed to load tournaments'); return; }
  root().innerHTML = renderTournamentList(r.data, appState.lobbyPlayerIsAdmin);
}

/** Show the page and load the tournaments. */
export async function openTournamentsPage(): Promise<void> {
  showScreenFn?.('tournaments-screen');
  installListeners();
  openId = null;
  root().innerHTML = '<p class="lobby-empty">Loading...</p>';
  await refresh();
}

/** A round was paired: draw the page again when it is on show. */
export function onTournamentRoundReady(): void {
  if (sessionStorage.getItem(VIEWING_TOURNAMENTS_KEY)) void refresh();
}

/** The player's legal constructed decks, the ones that can enter a tournament. */
async function legalDecks(): Promise<{ id: string; name: string }[]> {
  const r = await apiGet<{ decks: FullDeck[] }>('/api/my-decks');
  if (!r.ok) return [];
  return r.data.decks.filter(d => !d.sealed
    && validateDeck(d as unknown as DeckList, cardPool).length === 0).map(d => ({ id: d.id, name: d.name }));
}

async function showPicker(tournamentId: string, error?: string): Promise<void> {
  root().innerHTML = renderDeckPicker(tournamentId, await legalDecks(), error);
}

/** Run a mutating request, then draw the page again; an error is shown above the page. */
async function act(url: string, method: 'POST' | 'DELETE', body?: unknown): Promise<void> {
  const r = await apiSend(url, method, body);
  if (!r.ok) {
    await refresh();
    root().insertAdjacentHTML('afterbegin', `<p class="tournament-error" role="alert">${escapeHtml(r.error ?? 'Request failed')}</p>`);
    return;
  }
  await refresh();
}

async function register(tournamentId: string, deckId: string): Promise<void> {
  const r = await apiSend(`/api/tournaments/${encodeURIComponent(tournamentId)}/register`, 'POST', { deckId });
  if (!r.ok) { await showPicker(tournamentId, r.error ?? 'Failed to register'); return; }
  await refresh();
}

async function create(): Promise<void> {
  const name = root().querySelector<HTMLInputElement>('[data-tournament-name]')?.value.trim() ?? '';
  const rounds = Number(root().querySelector<HTMLInputElement>('[data-tournament-rounds]')?.value);
  await act('/api/tournaments', 'POST', { name, ...(rounds > 0 ? { rounds } : {}) });
}

/** Ask the lobby to start the player's pending match. */
function startMatch(tournamentId: string): void {
  appState.lobbyWs?.send(JSON.stringify({ type: 'start-tournament-match', tournamentId }));
}

/** Attach the page's listeners, once: its contents are redrawn, its root is not. */
function installListeners(): void {
  const el = root();
  if (el.dataset.listenersInstalled) return;
  el.dataset.listenersInstalled = 'true';
  el.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!button || button.disabled) return;
    const d = button.dataset;
    const url = (id: string, tail = ''): string => `/api/tournaments/${encodeURIComponent(id)}${tail}`;
    if (d.tournamentOpen) { openId = d.tournamentOpen; void refresh(); }
    else if (d.tournamentBack !== undefined || d.tournamentPickerCancel !== undefined) { openId = null; void refresh(); }
    else if (d.tournamentRegister) void showPicker(d.tournamentRegister);
    else if (d.tournamentConfirm) {
      const select = el.querySelector<HTMLSelectElement>('[data-tournament-deck]');
      if (select?.value) void register(d.tournamentConfirm, select.value);
    }
    else if (d.tournamentWithdraw) void act(url(d.tournamentWithdraw, '/register'), 'DELETE');
    else if (d.tournamentCreate !== undefined) void create();
    else if (d.tournamentStart) void act(url(d.tournamentStart, '/start'), 'POST');
    else if (d.tournamentCancel) void act(url(d.tournamentCancel, '/cancel'), 'POST');
    else if (d.tournamentStartMatch) startMatch(d.tournamentStartMatch);
    else if (d.tournamentSetWinner) {
      void act(url(d.tournamentSetWinner, `/matches/${d.round}/${encodeURIComponent(d.matchPlayer!)}/result`), 'POST',
        { winner: d.winner });
    }
  });
}
