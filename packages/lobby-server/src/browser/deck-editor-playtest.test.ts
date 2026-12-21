/**
 * @module deck-editor-playtest.test
 *
 * The deck editor title row offers a "Playtest vs AI" button for personal
 * decks (not the sealed deck). Clicking it saves the deck, then starts the
 * playtest; a failed save aborts.
 */

import './test-dom-bootstrap.js';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';

const PLAYTEST_TITLE = 'Start a game against the Heuristic-AI with this deck';

class StubEl {
  tagName: string;
  children: StubEl[] = [];
  className = '';
  textContent = '';
  value = '';
  title = '';
  checked = false;
  open = false;
  hidden = false;
  dataset: Record<string, string> = {};
  style: Record<string, unknown> = {};
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  classList = { add: () => undefined, remove: () => undefined, toggle: () => undefined, contains: () => false };
  constructor(tagName: string) { this.tagName = tagName; }
  appendChild(c: StubEl): StubEl { this.children.push(c); return c; }
  append(...cs: StubEl[]): void { this.children.push(...cs); }
  addEventListener(t: string, cb: (e: unknown) => void): void { (this.listeners[t] ??= []).push(cb); }
  removeEventListener(): void { /* no-op */ }
  dispatch(t: string): void { for (const cb of this.listeners[t] ?? []) cb({}); }
  setAttribute(): void { /* no-op */ }
  focus(): void { /* no-op */ }
  select(): void { /* no-op */ }
  click(): void { /* no-op */ }
  remove(): void { /* no-op */ }
  querySelector(): null { return null; }
  querySelectorAll(): StubEl[] { return []; }
  set innerHTML(v: string) { if (v === '') this.children = []; }
  get innerHTML(): string { return ''; }
  all(): StubEl[] { return [this, ...this.children.flatMap(c => c.all())]; }
}

const playtestDeck = vi.fn((_id: string) => Promise.resolve());
let saveOk = true;
const apiSend = vi.fn(() => Promise.resolve(saveOk ? { ok: true, data: undefined } : { ok: false, error: 'nope' }));
const showAlert = vi.fn(() => Promise.resolve());

vi.mock('./playtest.js', () => ({ playtestDeck }));
vi.mock('./api.js', () => ({
  apiSend,
  apiGet: vi.fn((url: string) => Promise.resolve(((): unknown => {
    if (url === '/api/sealed') {
      return { ok: true, data: { products: [], expiresAt: new Date(Date.now() + 1e8).toISOString(), mode: 'league', deck: {
        id: 'sealed', name: 'Sealed', pool: [], deck: { characters: [], resources: [], hazards: [] }, sites: [], sideboard: [],
      } } };
    }
    return { ok: true, data: { decks: [{
      id: 'd1', name: 'My deck', pool: [], deck: { characters: [], resources: [], hazards: [] }, sites: [],
      sideboard: [], sealed: false,
    }] } };
  })())),
}));
vi.mock('./card-requests.js', () => ({
  loadOpenCardRequests: vi.fn(() => Promise.resolve()),
  requestCertification: vi.fn(),
}));
vi.mock('./dialog.js', () => ({ showAlert, showConfirm: vi.fn(), openModal: vi.fn() }));

let els: Map<string, StubEl>;

beforeEach(() => {
  els = new Map();
  saveOk = true;
  vi.clearAllMocks();
  (globalThis as unknown as Record<string, unknown>).sessionStorage = { setItem: () => undefined, getItem: () => null, removeItem: () => undefined };
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => new StubEl(tag),
    getElementById: (id: string) => {
      if (!els.has(id)) els.set(id, new StubEl('div'));
      return els.get(id);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    body: new StubEl('body'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
});

afterEach(() => {
  delete (globalThis as unknown as { document?: unknown }).document;
});

const flush = () => new Promise(r => setTimeout(r, 0));
const playtestButton = () => els.get('deck-editor-title')!.all().find(e => e.title === PLAYTEST_TITLE);

describe('deck editor Playtest button', () => {
  test('is shown for a personal deck and playtests it after saving', async () => {
    const { openDeckEditor } = await import('./deck-editor.js');
    await openDeckEditor('d1');
    const btn = playtestButton();
    expect(btn).toBeDefined();
    expect(btn!.textContent).toBe('Playtest vs AI');
    btn!.dispatch('click');
    await flush();
    expect(apiSend).toHaveBeenCalled();
    expect(playtestDeck).toHaveBeenCalledWith('d1');
  });

  test('is not shown when editing the sealed deck', async () => {
    const { openDeckEditor } = await import('./deck-editor.js');
    const { SEALED_EDITOR_ID } = await import('./app-state.js');
    await openDeckEditor(SEALED_EDITOR_ID);
    expect(els.get('deck-editor-title')!.all().some(e => e.textContent === 'Rename')).toBe(false);
    expect(playtestButton()).toBeUndefined();
    expect(els.get('deck-editor-title')!.children.length).toBeGreaterThan(0);
  });

  test('a failed save aborts the playtest', async () => {
    const { openDeckEditor } = await import('./deck-editor.js');
    await openDeckEditor('d1');
    saveOk = false;
    playtestButton()!.dispatch('click');
    await flush();
    expect(showAlert).toHaveBeenCalled();
    expect(playtestDeck).not.toHaveBeenCalled();
  });
});
