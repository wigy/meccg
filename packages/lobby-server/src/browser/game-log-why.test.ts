/**
 * @module game-log-why.test
 *
 * A game-log entry with engine detail lines gets a "Why?" button; one
 * without does not.
 */

import './test-dom-bootstrap.js';
import { describe, test, expect, beforeEach } from 'vitest';
import { vi } from 'vitest';
import { showNotification, gameMessageLog } from './render-log.js';
import { groupEngineLog } from './why-popup.js';
import * as popup from './why-popup.js';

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
  handlers: Record<string, (e: unknown) => void> = {};
  addEventListener(t: string, h: (e: unknown) => void): void { this.handlers[t] = h; }
}

let entries: StubEl;

beforeEach(() => {
  const panel = new StubEl();
  const header = new StubEl();
  entries = new StubEl();
  const byId: Record<string, StubEl> = { 'game-log-panel': panel, 'game-log-header': header, 'game-log-entries': entries };
  (globalThis as unknown as { document: unknown }).document = {
    getElementById: (id: string) => byId[id] ?? null,
    createElement: () => new StubEl(),
    addEventListener() { /* no-op */ },
  };
  gameMessageLog.messages = [];
  gameMessageLog.nextId = 1;
  gameMessageLog.anchor = null;
});

describe('game log Why? button', () => {
  test('entry with details gets a button', () => {
    showNotification('Hazard limit reached', { details: ['limit 4, played 4'], heading: 'Hazard limit' });
    expect(entries.children[0].children.map(c => c.className)).toContain('game-log-why');
  });

  test('entry without details has no button', () => {
    showNotification('Plain line');
    expect(entries.children[0].children).toHaveLength(0);
  });

  test('clicking the button opens the popup with the detail lines', () => {
    const spy = vi.spyOn(popup, 'openWhyPopup').mockImplementation(() => { /* stub */ });
    showNotification('Hazard limit reached', { details: ['limit 4, played 4'], heading: 'Hazard limit' });
    const btn = entries.children[0].children[0];
    btn.handlers.click({ stopPropagation() { /* no-op */ } });
    expect(spy).toHaveBeenCalledWith({ title: 'Hazard limit', reason: '', details: ['limit 4, played 4'] });
    spy.mockRestore();
  });
});

describe('groupEngineLog', () => {
  test('groups indented lines under their heading', () => {
    const g = groupEngineLog(['[legal-actions] Phase', '[legal-actions]   why (rule 10.16)', '[legal-actions] Other']);
    expect(g).toEqual([{ heading: 'Phase', details: ['why (rule 10.16)'] }, { heading: 'Other', details: [] }]);
  });
});
