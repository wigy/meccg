/**
 * @module replay-ask-ai.test
 *
 * The replay bar's Ask AI control: disabled in god view and while a request is
 * in flight, posts the current frame and seat, and renders answer, error and
 * timeout results in the shared Ask AI panel.
 */

import './test-dom-bootstrap.js'; // must precede the replay import (load-time window access)
import { describe, test, expect, beforeEach, vi } from 'vitest';

const { apiGet, apiSend } = vi.hoisted(() => ({ apiGet: vi.fn(), apiSend: vi.fn() }));
vi.mock('./api.js', () => ({ apiGet, apiSend }));

const { rejoinGame, renderStateMessage, setLoadingCover, setReplayExit } = vi.hoisted(() => ({
  rejoinGame: vi.fn(),
  renderStateMessage: vi.fn(async () => { /* no-op */ }),
  setLoadingCover: vi.fn(),
  setReplayExit: vi.fn(),
}));
vi.mock('./game-connection.js', () => ({ rejoinGame, renderStateMessage, setLoadingCover, setReplayExit }));

import { startReplay, exitReplay } from './replay.js';

class StubClassList {
  private classes = new Set<string>(['hidden']);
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
  value = '';
  hidden = false;
  disabled = false;
  children: StubEl[] = [];
  listeners: Record<string, (e: unknown) => void> = {};
  appendChild(child: StubEl): StubEl { this.children.push(child); return child; }
  replaceChildren(): void { this.children = []; }
  remove(): void { /* no-op */ }
  addEventListener(type: string, fn: (e: unknown) => void): void { this.listeners[type] = fn; }
  toggleAttribute(name: string, on: boolean): void { if (name === 'disabled') this.disabled = on; }
  querySelectorEl: Record<string, StubEl> = {};
  querySelector(sel: string): StubEl | null { return this.querySelectorEl[sel] ?? null; }
  querySelectorAll(): StubEl[] { return []; }
}

const index = {
  gameId: 'game-1',
  seats: [{ id: 'p1', name: 'Alice' }, { id: 'p2', name: 'Bob' }],
  frames: [0, 1].map(i => ({ index: i, seq: i + 1, ts: null, turn: 1, phase: 'organization', step: null, activePlayer: 'p1', reason: 'new-game', action: null })),
  finished: true,
};

let elements: Record<string, StubEl>;
let askBtn: StubEl;
let agentSel: StubEl;
let spinner: StubEl;
let seatSel: StubEl;

function install(): void {
  elements = {};
  for (const id of ['game', 'log', 'state', 'draft', 'game-log-panel', 'game-log-header', 'game-log-entries',
    'ask-ai-modal', 'ask-ai-heading', 'ask-ai-body', 'ask-ai-followups']) {
    const el = new StubEl();
    el.id = id;
    elements[id] = el;
  }
  askBtn = new StubEl();
  agentSel = new StubEl();
  agentSel.value = 'h2';
  spinner = new StubEl();
  seatSel = new StubEl();
  (globalThis as unknown as { document: unknown }).document = {
    body: new StubEl(),
    getElementById: (id: string) => elements[id] ?? null,
    createElement: () => {
      const bar = new StubEl();
      bar.querySelectorEl = {
        '.replay-ask': askBtn, '.replay-ask-agent': agentSel, '.replay-ask-spinner': spinner, '.replay-seat': seatSel,
      };
      elements['replay-bar'] = bar;
      return bar;
    },
    addEventListener: () => { /* no-op */ },
    removeEventListener: () => { /* no-op */ },
  };
  apiGet.mockReset();
  apiGet.mockImplementation((url: string) => url.includes('/frames/')
    ? Promise.resolve({ ok: true, data: { view: { self: { id: 'p1' } } } })
    : Promise.resolve({ ok: true, data: index }));
  apiSend.mockReset();
}

const panel = (): string => `${elements['ask-ai-heading'].textContent}\n${elements['ask-ai-body'].textContent}`;

beforeEach(() => { install(); });

describe('replay Ask AI', () => {
  test('posts the current frame and seat, shows a spinner and disables the button while in flight', async () => {
    let resolve!: (v: unknown) => void;
    apiSend.mockReturnValue(new Promise(r => { resolve = r; }));
    await startReplay('game-1', null);
    expect(askBtn.disabled).toBe(false);

    askBtn.listeners.click({});
    expect(apiSend).toHaveBeenCalledWith('/api/replay/game-1/frames/0/ask-ai', 'POST', { seat: 'p1', agent: 'h2' });
    expect(askBtn.disabled).toBe(true);
    expect(spinner.hidden).toBe(false);
    expect(panel()).toContain('Asking h2');

    resolve({ ok: true, data: { status: 'ok', agent: 'h2', lines: ['pick: Move'], elapsedMs: 1400 } });
    await vi.waitFor(() => expect(panel()).toContain('pick: Move'));
    expect(panel()).toContain('Alice');
    expect(panel()).toContain('1.4s');
    expect(askBtn.disabled).toBe(false);
    expect(spinner.hidden).toBe(true);
    exitReplay();
  });

  test('is disabled in god view', async () => {
    await startReplay('game-1', null);
    expect(askBtn.disabled).toBe(false);
    seatSel.listeners.change({ target: { value: '__god__' } });
    await vi.waitFor(() => expect(askBtn.disabled).toBe(true));
    exitReplay();
  });

  test('renders an error and a timeout', async () => {
    await startReplay('game-1', null);
    apiSend.mockResolvedValueOnce({ ok: false, error: 'Ask AI is only available for finished games' });
    askBtn.listeners.click({});
    await vi.waitFor(() => expect(panel()).toContain('could not answer'));
    expect(panel()).toContain('only available for finished games');

    apiSend.mockResolvedValueOnce({ ok: false, error: 'The AI ran out of time' });
    askBtn.listeners.click({});
    await vi.waitFor(() => expect(panel()).toContain('ran out of time'));
    exitReplay();
  });

  test('exiting closes the panel and drops a late answer', async () => {
    let resolve!: (v: unknown) => void;
    apiSend.mockReturnValue(new Promise(r => { resolve = r; }));
    await startReplay('game-1', null);
    askBtn.listeners.click({});
    expect(elements['ask-ai-modal'].classList.contains('hidden')).toBe(false);
    exitReplay();
    expect(elements['ask-ai-modal'].classList.contains('hidden')).toBe(true);
    resolve({ ok: true, data: { status: 'ok', agent: 'h2', lines: ['late'], elapsedMs: 1 } });
    await Promise.resolve();
    expect(panel()).not.toContain('late');
  });
});
