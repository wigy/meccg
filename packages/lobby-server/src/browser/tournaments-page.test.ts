/**
 * @module tournaments-page.test
 *
 * The Tournaments page against a faked `api.js`: the server's error text of a
 * refused registration is displayed, and Start match sends the lobby message
 * with the tournament id. Uses the hand-rolled DOM stub pattern of
 * `my-games-page.test.ts` (no jsdom in this package).
 */

import './test-dom-bootstrap.js'; // must precede the page import (load-time window access)
import { describe, test, expect, beforeEach, vi } from 'vitest';

const { apiGet, apiSend } = vi.hoisted(() => ({ apiGet: vi.fn(), apiSend: vi.fn() }));
vi.mock('./api.js', () => ({ apiGet, apiSend }));

import { openTournamentsPage, setTournamentsPageCallbacks } from './tournaments-page.js';
import { appState } from './app-state.js';

class StubEl {
  dataset: Record<string, string> = {};
  innerHTML = '';
  private listeners: { type: string; cb: (event: unknown) => void }[] = [];
  addEventListener(type: string, cb: (event: unknown) => void): void { this.listeners.push({ type, cb }); }
  dispatch(type: string, event: unknown): void { for (const l of this.listeners) if (l.type === type) l.cb(event); }
  querySelector(selector: string): { value: string } | null {
    return selector === '[data-tournament-deck]' ? { value: 'alice-deck' } : null;
  }
  insertAdjacentHTML(_where: string, html: string): void { this.innerHTML = html + this.innerHTML; }
}

/** A stand-in for a button that a click on rendered markup would target. */
function button(dataset: Record<string, string>): unknown {
  return { target: { closest: () => ({ disabled: false, dataset }) } };
}

let root: StubEl;
const send = vi.fn();

const running = {
  id: 't1', name: 'Cup', status: 'running', rounds: 3, currentRound: 1, maxPlayers: 8, entries: [],
  matches: [{ round: 1, a: 'alice', b: 'bob', winner: null, gameId: null, state: 'pending' }], standings: [],
};

beforeEach(() => {
  root = new StubEl();
  (globalThis as unknown as { document: unknown }).document = { getElementById: () => root };
  (globalThis as unknown as { sessionStorage: unknown }).sessionStorage = { getItem: () => null };
  apiGet.mockReset();
  apiSend.mockReset();
  send.mockReset();
  appState.lobbyPlayerName = 'alice';
  appState.lobbyPlayerIsAdmin = false;
  appState.onlinePlayerNames = ['alice', 'bob'];
  appState.lobbyWs = { send } as unknown as WebSocket;
  setTournamentsPageCallbacks(() => { /* no-op */ });
});

/** Answer the tournament list and the player's decks (none is legal enough to matter here). */
function fakeApi(list: unknown[], detailData?: unknown): void {
  apiGet.mockImplementation((url: string) => Promise.resolve(
    url === '/api/tournaments' ? { ok: true, data: list }
      : url === '/api/my-decks' ? { ok: true, data: { decks: [] } }
        : { ok: true, data: detailData }));
}

const open = { id: 't1', name: 'Cup', status: 'registration', rounds: 0, currentRound: 0, maxPlayers: 8, players: 1, myEntry: null };

describe('tournaments page', () => {
  test('Register opens the picker', async () => {
    fakeApi([open]);
    await openTournamentsPage();
    expect(root.innerHTML).toContain('data-tournament-register="t1"');
    root.dispatch('click', button({ tournamentRegister: 't1' }));
    await vi.waitFor(() => expect(root.innerHTML).toContain('data-tournament-picker-cancel'));
  });

  test('shows the server error text of a refused registration', async () => {
    fakeApi([open]);
    await openTournamentsPage();
    apiSend.mockResolvedValue({ ok: false, error: 'The deck is not legal: too few cards' });
    root.dispatch('click', button({ tournamentConfirm: 't1' }));
    await vi.waitFor(() => expect(root.innerHTML).toContain('The deck is not legal: too few cards'));
    expect(apiSend).toHaveBeenCalledWith('/api/tournaments/t1/register', 'POST', { deckId: 'alice-deck' });
  });

  test('Start match sends the lobby message with the tournament id', async () => {
    fakeApi([open], running);
    await openTournamentsPage();
    root.dispatch('click', button({ tournamentOpen: 't1' }));
    await vi.waitFor(() => expect(root.innerHTML).toContain('data-tournament-start-match="t1"'));
    root.dispatch('click', button({ tournamentStartMatch: 't1' }));
    expect(send).toHaveBeenCalledWith(JSON.stringify({ type: 'start-tournament-match', tournamentId: 't1' }));
  });
});
