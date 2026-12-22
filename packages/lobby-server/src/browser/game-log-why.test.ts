/**
 * @module game-log-why.test
 *
 * A game-log entry with engine detail lines gets a "Why?" button; one
 * without does not.
 */

import './test-dom-bootstrap.js';
import { describe, test, expect, beforeEach } from 'vitest';
import { showNotification, gameMessageLog } from './render-log.js';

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
  addEventListener(): void { /* no-op */ }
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
});
