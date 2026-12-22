/**
 * @module rules-page.test
 *
 * Tests for the Rules page: results render the rule id and text, an empty
 * result shows "No rules found", and typing searches after the debounce.
 * Uses the hand-rolled DOM stub pattern of `my-games-page.test.ts`.
 */

import './test-dom-bootstrap.js'; // must precede the rules-page import
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';

const { apiGet } = vi.hoisted(() => ({ apiGet: vi.fn() }));
vi.mock('./api.js', () => ({ apiGet }));

import { openRulesPage } from './rules-page.js';

class StubEl {
  value = '';
  innerHTML = '';
  private listeners: { type: string; cb: () => void }[] = [];
  addEventListener(type: string, cb: () => void): void { this.listeners.push({ type, cb }); }
  dispatch(type: string): void { for (const l of this.listeners) if (l.type === type) l.cb(); }
}

let elements: Record<string, StubEl>;

beforeEach(() => {
  vi.useFakeTimers();
  elements = { 'rules-page-search': new StubEl(), 'rules-page-list': new StubEl() };
  (globalThis as unknown as { document: unknown }).document = {
    getElementById: (id: string) => elements[id] ?? null,
  };
  apiGet.mockReset();
});

afterEach(() => { vi.useRealTimers(); });

describe('rules page', () => {
  test('renders id and text of the results for a prefilled query', async () => {
    apiGet.mockResolvedValue({ ok: true, data: { results: [
      { id: '1.3.2', section: '1. Getting Ready to Play', text: 'The total **mind** cannot exceed 36.' },
    ] } });
    await openRulesPage('1.3.2');
    expect(apiGet).toHaveBeenCalledWith('/api/rules?q=1.3.2');
    expect(elements['rules-page-search'].value).toBe('1.3.2');
    const html = elements['rules-page-list'].innerHTML;
    expect(html).toContain('1.3.2');
    expect(html).toContain('<strong>mind</strong>');
    expect(html).toContain('cannot exceed 36');
  });

  test('shows a message when nothing matches', async () => {
    apiGet.mockResolvedValue({ ok: true, data: { results: [] } });
    await openRulesPage('zzzz');
    expect(elements['rules-page-list'].innerHTML).toContain('No rules found');
  });

  test('searches as the user types, after the debounce', async () => {
    apiGet.mockResolvedValue({ ok: true, data: { results: [] } });
    await openRulesPage();
    expect(apiGet).not.toHaveBeenCalled();
    elements['rules-page-search'].value = 'hazard limit';
    elements['rules-page-search'].dispatch('input');
    await vi.advanceTimersByTimeAsync(299);
    expect(apiGet).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(apiGet).toHaveBeenCalledWith('/api/rules?q=hazard%20limit');
  });
});
