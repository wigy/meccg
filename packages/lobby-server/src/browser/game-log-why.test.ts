/**
 * @module game-log-why.test
 *
 * A game-log entry with engine detail lines gets a "Why?" button; one
 * without does not.
 */

import './test-dom-bootstrap.js';
import { describe, test, expect, beforeEach } from 'vitest';
import { vi } from 'vitest';
import { renderLog } from './render-log.js';
import { groupEngineLog, openWhyPopup } from './why-popup.js';

vi.mock('./why-popup.js', async (orig) => ({
  ...(await orig<typeof import('./why-popup.js')>()),
  openWhyPopup: vi.fn(),
}));

class StubEl {
  id = '';
  className = '';
  textContent = '';
  title = '';
  innerHTML = '';
  classList = { add() { /* no-op */ }, remove() { /* no-op */ }, contains: () => false };
  onclick: unknown = null;
  children: StubEl[] = [];
  appendChild(c: StubEl): StubEl { this.children.push(c); return c; }
  replaceChildren(): void { this.children = []; }
  scrollTop = 0;
  scrollHeight = 0;
  handlers: Record<string, (e: unknown) => void> = {};
  addEventListener(t: string, h: (e: unknown) => void): void { this.handlers[t] = h; }
}

let log: StubEl;

beforeEach(() => {
  log = new StubEl();
  const byId: Record<string, StubEl> = { log };
  (globalThis as unknown as { document: unknown }).document = {
    getElementById: (id: string) => byId[id] ?? null,
    createElement: () => new StubEl(),
    addEventListener() { /* no-op */ },
  };
  vi.clearAllMocks();
});

describe('game log Why? button', () => {
  test('entry with details gets a button', () => {
    renderLog('Hazard limit reached', undefined, { details: ['limit 4, played 4'] });
    expect(log.children[0].children.map(c => c.className)).toContain('game-log-why');
  });

  test('entry without details has no button', () => {
    renderLog('Plain line');
    expect(log.children[0].children).toHaveLength(0);
  });

  test('clicking the button opens the popup with the detail lines', () => {
    renderLog('Hazard limit reached', undefined, { details: ['limit 4, played 4'] });
    const btn = log.children[0].children[0];
    btn.handlers.click({ stopPropagation() { /* no-op */ } });
    expect(openWhyPopup).toHaveBeenCalledWith({ title: 'Hazard limit reached', reason: '', details: ['limit 4, played 4'] });
  });
});

describe('groupEngineLog', () => {
  test('groups indented lines under their heading', () => {
    const g = groupEngineLog(['[legal-actions] Phase', '[legal-actions]   why (rule 10.16)', '[legal-actions] Other']);
    expect(g).toEqual([{ heading: 'Phase', details: ['why (rule 10.16)'] }, { heading: 'Other', details: [] }]);
  });
});

describe('player game log panel Why? button', () => {
  test('notification with details gets a button, without does not', async () => {
    const entries = new StubEl();
    const panel = new StubEl();
    const header = new StubEl();
    const byId: Record<string, StubEl> = { log, 'game-log-panel': panel, 'game-log-header': header, 'game-log-entries': entries };
    (globalThis as unknown as { document: unknown }).document = {
      getElementById: (id: string) => byId[id] ?? null,
      createElement: () => new StubEl(),
      addEventListener() { /* no-op */ },
    };
    const { showNotification, clearGameMessageLog } = await import('./render-log.js');
    clearGameMessageLog();
    showNotification('Plain');
    showNotification('Heading', { details: ['why (rule 10.16)'] });
    expect(entries.children).toHaveLength(2);
    expect(entries.children[0].children).toHaveLength(0);
    const btn = entries.children[1].children[0];
    expect(btn.className).toBe('game-log-why');
    btn.handlers.click({ stopPropagation() { /* no-op */ } });
    expect(openWhyPopup).toHaveBeenCalledWith({ title: 'Heading', reason: '', details: ['why (rule 10.16)'] });
  });
});
