/**
 * @module replay-god-view.test
 *
 * The replay viewer offers a "Both hands" entry only for finished games, and
 * selecting it fetches frames with `god=1` and seat 0's id.
 */

import './test-dom-bootstrap.js'; // must precede the replay import (load-time window access)
import { describe, test, expect, beforeEach, vi } from 'vitest';

const { apiGet } = vi.hoisted(() => ({ apiGet: vi.fn() }));
vi.mock('./api.js', () => ({ apiGet }));

const { rejoinGame, renderStateMessage, setLoadingCover, setReplayExit } = vi.hoisted(() => ({
  rejoinGame: vi.fn(),
  renderStateMessage: vi.fn(async () => { /* no-op */ }),
  setLoadingCover: vi.fn(),
  setReplayExit: vi.fn(),
}));
vi.mock('./game-connection.js', () => ({ rejoinGame, renderStateMessage, setLoadingCover, setReplayExit }));

import { startReplay, exitReplay } from './replay.js';

class StubClassList {
  private classes = new Set<string>();
  add(...cs: string[]): void { for (const c of cs) this.classes.add(c); }
  remove(...cs: string[]): void { for (const c of cs) this.classes.delete(c); }
  contains(c: string): boolean { return this.classes.has(c); }
}

class StubEl {
  id = '';
  classList = new StubClassList();
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  className = '';
  textContent = '';
  innerHTML = '';
  children: StubEl[] = [];
  appendChild(child: StubEl): StubEl { this.children.push(child); return child; }
  replaceChildren(): void { this.children = []; }
  remove(): void { /* no-op */ }
  addEventListener(): void { /* no-op */ }
  querySelectorEl: Record<string, StubEl> = {};
  querySelector(sel: string): StubEl | null { return this.querySelectorEl[sel] ?? null; }
  querySelectorAll(): StubEl[] { return []; }
}

const seatSelect = new StubEl();
let seatChange: ((e: unknown) => void) | undefined;
seatSelect.addEventListener = ((type: string, fn: (e: unknown) => void) => { if (type === 'change') seatChange = fn; }) as never;

function barEl(): StubEl {
  const bar = new StubEl();
  bar.querySelectorEl = { '.replay-seat': seatSelect };
  return bar;
}

const baseIndex = {
  gameId: 'game-1',
  seats: [{ id: 'p1', name: 'Alice' }, { id: 'p2', name: 'Bob' }],
  frames: [
    { index: 0, seq: 1, ts: null, turn: 1, phase: 'organization', step: null, activePlayer: 'p1', reason: 'new-game', action: null },
  ],
};

let elements: Record<string, StubEl>;
let bars: StubEl[];

function install(): void {
  elements = {};
  bars = [];
  for (const id of ['game', 'log', 'state', 'draft', 'game-log-panel', 'game-log-header', 'game-log-entries']) {
    const el = new StubEl();
    el.id = id;
    elements[id] = el;
  }
  seatChange = undefined;
  (globalThis as unknown as { document: unknown }).document = {
    body: new StubEl(),
    getElementById: (id: string) => elements[id] ?? null,
    createElement: () => { const b = barEl(); bars.push(b); return b; },
    addEventListener: () => { /* no-op */ },
    removeEventListener: () => { /* no-op */ },
  };
}

function mockApi(finished: boolean): void {
  apiGet.mockReset();
  apiGet.mockImplementation((url: string) => url.includes('/frames/')
    ? Promise.resolve({ ok: true, data: { view: { self: { id: 'p1' } } } })
    : Promise.resolve({ ok: true, data: { ...baseIndex, finished } }));
}

beforeEach(() => { install(); });

describe('replay god view', () => {
  test('the "Both hands" option appears only for finished games', async () => {
    mockApi(false);
    await startReplay('game-1', null);
    expect(bars[0].innerHTML).not.toContain('Both hands');
    exitReplay();

    install();
    mockApi(true);
    await startReplay('game-1', null);
    expect(bars[0].innerHTML).toContain('<option value="__god__">Both hands</option>');
    exitReplay();
  });

  test('selecting it requests god=1 frames with seat 0\'s id', async () => {
    mockApi(true);
    await startReplay('game-1', 'Bob');
    expect(apiGet).toHaveBeenLastCalledWith('/api/replay/game-1/frames/0?seat=p2');

    seatChange?.({ target: { value: '__god__' } });
    await vi.waitFor(() => {
      expect(apiGet.mock.calls.map(c => c[0] as string)).toContain('/api/replay/game-1/frames/0?seat=p1&god=1');
    });
    exitReplay();
  });
});
