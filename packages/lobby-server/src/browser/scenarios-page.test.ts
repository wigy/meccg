/**
 * @module scenarios-page.test
 *
 * Tests for the Scenarios page: the list renders a card per scenario with its
 * title, difficulty, description and goal; Play sends `play-scenario` over the
 * lobby socket; and the in-game goal banner follows the scenario state.
 * Uses the hand-rolled DOM stub pattern of `rules-page.test.ts`.
 */

import './test-dom-bootstrap.js'; // must precede the scenarios-page import
import { describe, test, expect, beforeEach, vi } from 'vitest';

const { apiGet } = vi.hoisted(() => ({ apiGet: vi.fn() }));
vi.mock('./api.js', () => ({ apiGet }));

import { appState } from './app-state.js';
import { openScenariosPage, renderScenarioBanner } from './scenarios-page.js';

/** A stub Play button: records its click listener and carries the scenario id. */
class StubButton {
  private listeners: (() => void)[] = [];
  constructor(readonly dataset: { scenarioId: string }) {}
  addEventListener(_type: string, cb: () => void): void { this.listeners.push(cb); }
  click(): void { for (const cb of this.listeners) cb(); }
}

class StubList {
  buttons: StubButton[] = [];
  private html = '';
  get innerHTML(): string { return this.html; }
  set innerHTML(value: string) {
    this.html = value;
    this.buttons = [...value.matchAll(/class="scenario-play-btn" data-scenario-id="([^"]*)"/g)]
      .map(m => new StubButton({ scenarioId: m[1] }));
  }
  querySelectorAll(): StubButton[] { return this.buttons; }
}

class StubBanner {
  innerHTML = '';
  textContent = '';
  hiddenClass = true;
  classList = {
    add: (c: string): void => { if (c === 'hidden') this.hiddenClass = true; },
    remove: (c: string): void => { if (c === 'hidden') this.hiddenClass = false; },
  };
}

const SCENARIOS = [
  { id: 'first-company-move', title: 'Your first move', description: 'A company rests.', goal: 'Move & play an item', difficulty: 'easy' },
  { id: 'survive-the-strike', title: 'Survive the strike', description: 'A wight lurks.', goal: 'Win the combat', difficulty: 'medium' },
  { id: 'corruption-check', title: 'The weight of temptation', description: 'Corrupted.', goal: 'Pass the check', difficulty: 'hard' },
];

let list: StubList;
let banner: StubBanner;
const sent: string[] = [];

beforeEach(() => {
  list = new StubList();
  banner = new StubBanner();
  sent.length = 0;
  (globalThis as unknown as { document: unknown }).document = {
    getElementById: (id: string) => ({ 'scenarios-page-list': list, 'scenario-banner': banner } as Record<string, unknown>)[id] ?? null,
  };
  (appState as { lobbyWs: unknown }).lobbyWs = { send: (data: string) => { sent.push(data); } };
  appState.scenario = null;
  apiGet.mockReset();
});

describe('scenarios page', () => {
  test('lists every scenario with title, difficulty, description and goal', async () => {
    apiGet.mockResolvedValue({ ok: true, data: { scenarios: SCENARIOS } });
    await openScenariosPage();
    expect(apiGet).toHaveBeenCalledWith('/api/scenarios');
    expect(list.buttons).toHaveLength(3);
    expect(list.innerHTML).toContain('Survive the strike');
    expect(list.innerHTML).toContain('hard');
    expect(list.innerHTML).toContain('A wight lurks.');
    expect(list.innerHTML).toContain('Win the combat');
  });

  test('escapes scenario text', async () => {
    apiGet.mockResolvedValue({ ok: true, data: { scenarios: [{ ...SCENARIOS[0], title: '<b>x</b>' }] } });
    await openScenariosPage();
    expect(list.innerHTML).not.toContain('<b>x</b>');
    expect(list.innerHTML).toContain('&lt;b&gt;');
  });

  test('Play sends play-scenario with the scenario id', async () => {
    apiGet.mockResolvedValue({ ok: true, data: { scenarios: SCENARIOS } });
    await openScenariosPage();
    list.buttons[1].click();
    expect(sent.map(s => JSON.parse(s) as unknown)).toEqual([{ type: 'play-scenario', scenarioId: 'survive-the-strike' }]);
  });

  test('shows the error when the list cannot be loaded', async () => {
    apiGet.mockResolvedValue({ ok: false, error: 'boom' });
    await openScenariosPage();
    expect(list.innerHTML).toContain('boom');
    expect(list.buttons).toHaveLength(0);
  });
});

describe('puzzles group', () => {
  const PUZZLES = [
    { ...SCENARIOS[1], puzzle: true, maxActions: 14, solved: true, bestActions: 13, attempts: 3 },
    { ...SCENARIOS[2], puzzle: true, maxActions: 3, solved: false, bestActions: 0, attempts: 1 },
  ];

  test('lists puzzles in their own group after the plain scenarios, with goal, mark and attempts', async () => {
    apiGet.mockResolvedValue({ ok: true, data: { scenarios: [{ ...SCENARIOS[0], puzzle: false }, ...PUZZLES] } });
    await openScenariosPage();
    expect(list.buttons).toHaveLength(3);
    const html = list.innerHTML;
    expect(html.indexOf('Puzzles')).toBeGreaterThan(html.indexOf('Your first move'));
    expect(html.indexOf('Puzzles')).toBeLessThan(html.indexOf('Survive the strike'));
    expect(html).toContain('Solved in 13 actions');
    expect(html).toContain('Attempts: 3');
    expect(html).toContain('Attempts: 1');
    expect(html).toContain('at most 14 actions');
    // Only the solved puzzle carries the mark.
    expect(html.match(/Solved in/g)).toHaveLength(1);
  });

  test('has no Puzzles group when there are no puzzles', async () => {
    apiGet.mockResolvedValue({ ok: true, data: { scenarios: SCENARIOS } });
    await openScenariosPage();
    expect(list.innerHTML).not.toContain('Puzzles');
  });
});

describe('scenario goal banner', () => {
  test('shows the goal during a scenario game and hides otherwise', () => {
    appState.scenario = { id: 'corruption-check', title: 'The weight of temptation', goal: 'Pass the check' };
    renderScenarioBanner();
    expect(banner.hiddenClass).toBe(false);
    expect(banner.innerHTML).toContain('Pass the check');

    appState.scenario = null;
    renderScenarioBanner();
    expect(banner.hiddenClass).toBe(true);
  });
});
