/**
 * @module why-popup.test
 *
 * The Why? popup: escaped reason text, one rule link per unique rule id,
 * link click opens the Rules page, and Escape closes it. Uses a hand-rolled
 * DOM stub (the package runs vitest in the node environment).
 */

import './test-dom-bootstrap.js';
import { describe, test, expect, beforeEach, vi } from 'vitest';

const openRulesPage = vi.fn();
vi.mock('./rules-page.js', () => ({ openRulesPage: (q?: string): void => { openRulesPage(q); } }));

import { openWhyPopup, attachWhy } from './why-popup.js';

type Listener = (e: unknown) => void;

class StubEl {
  className = '';
  innerHTML = '';
  dataset: Record<string, string> = {};
  removed = false;
  listeners: Record<string, Listener[]> = {};
  addEventListener(t: string, l: Listener): void { (this.listeners[t] ??= []).push(l); }
  remove(): void { this.removed = true; }
  closest(): StubEl | null { return null; }
}

let overlay: StubEl;
let docListeners: Record<string, Listener[]>;

beforeEach(() => {
  openRulesPage.mockClear();
  docListeners = {};
  overlay = new StubEl();
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => overlay,
    addEventListener: (t: string, l: Listener) => { (docListeners[t] ??= []).push(l); },
    removeEventListener: (t: string, l: Listener) => { docListeners[t] = (docListeners[t] ?? []).filter(x => x !== l); },
    body: { appendChild: () => { /* no-op */ } },
  };
});

describe('openWhyPopup', () => {
  test('escapes the reason', () => {
    openWhyPopup({ title: 'T', reason: 'bad <b>bold</b>' });
    expect(overlay.innerHTML).toContain('&lt;b&gt;bold&lt;/b&gt;');
    expect(overlay.innerHTML).not.toContain('<b>');
  });

  test('one link per unique rule id, from reason and details', () => {
    openWhyPopup({ title: 'T', reason: 'rule 10.16 and rule 10.16', details: ['see CoE 8.36'] });
    expect(overlay.innerHTML.match(/class="why-popup-rule"/g)).toHaveLength(2);
    expect(overlay.innerHTML).toContain('Rule 10.16');
    expect(overlay.innerHTML).toContain('Rule 8.36');
  });

  test('no links when no rule is cited', () => {
    openWhyPopup({ title: 'T', reason: 'Tutorial: not yet' });
    expect(overlay.innerHTML).not.toContain('why-popup-rule');
  });

  test('clicking a link opens the rules page and closes the popup', () => {
    openWhyPopup({ title: 'T', reason: 'rule 10.16' });
    const link = new StubEl();
    link.dataset.rule = '10.16';
    overlay.listeners.click[0]({ target: { closest: () => link }, preventDefault: () => { /* no-op */ } });
    expect(openRulesPage).toHaveBeenCalledWith('10.16');
    expect(overlay.removed).toBe(true);
  });

  test('Escape closes the popup', () => {
    openWhyPopup({ title: 'T', reason: 'x' });
    docListeners.keydown[0]({ key: 'Escape' });
    expect(overlay.removed).toBe(true);
    expect(docListeners.keydown).toHaveLength(0);
  });
});

describe('attachWhy', () => {
  test('hover shows the escaped reason and a Why? link; clicking it opens the popup', () => {
    const created: StubEl[] = [];
    (document as unknown as { createElement: () => StubEl }).createElement = () => {
      const e = new StubEl();
      created.push(e);
      return e;
    };
    const el = new StubEl();
    attachWhy(el as unknown as HTMLElement, 'Card', 'blocked <i>x</i> by rule 10.16');
    el.listeners.mouseenter[0]({});
    const tip = created[0];
    expect(tip.className).toBe('why-tooltip');
    expect(tip.innerHTML).toContain('&lt;i&gt;x&lt;/i&gt;');
    expect(tip.innerHTML).toContain('Why?');
    tip.listeners.click[0]({ preventDefault: () => { /* no-op */ }, stopPropagation: () => { /* no-op */ } });
    const popup = created[1];
    expect(popup.innerHTML).toContain('Rule 10.16');
    expect(tip.removed).toBe(true);
  });
});
