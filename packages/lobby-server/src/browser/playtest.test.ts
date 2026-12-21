/**
 * @module playtest.test
 *
 * "Playtest vs AI" from the deck editor: the deck becomes the current deck,
 * the lobby is shown, then the registered launcher starts the game.
 */

import './test-dom-bootstrap.js';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';

const calls: string[] = [];
const alerts: string[] = [];

vi.mock('./deck-browser.js', () => ({
  selectDeck: vi.fn((id: string) => { calls.push(`select:${id}`); return Promise.resolve(); }),
}));
vi.mock('./dialog.js', () => ({
  showAlert: vi.fn((msg: string) => { alerts.push(msg); return Promise.resolve(); }),
}));

beforeEach(() => {
  calls.length = 0;
  alerts.length = 0;
  vi.resetModules();
  delete (globalThis as unknown as { window?: { __meccg?: unknown } }).window?.__meccg;
  (globalThis as unknown as { document: unknown }).document = {
    getElementById: (id: string) => id === 'nav-lobby' ? { click: () => calls.push('nav-lobby') } : null,
  };
});

afterEach(() => {
  delete (globalThis as unknown as { document?: unknown }).document;
});

describe('playtestDeck', () => {
  test('selects the deck, shows the lobby, then calls the launcher once, in that order', async () => {
    const { playtestDeck } = await import('./playtest.js');
    window.__meccg!.playtestLauncher = () => { calls.push('launch'); };
    await playtestDeck('d1');
    expect(calls).toEqual(['select:d1', 'nav-lobby', 'launch']);
  });

  test('without a launcher it alerts and does not throw', async () => {
    const { playtestDeck } = await import('./playtest.js');
    await expect(playtestDeck('d1')).resolves.toBeUndefined();
    expect(alerts).toHaveLength(1);
    expect(calls).toEqual([]);
  });
});
