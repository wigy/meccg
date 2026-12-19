/**
 * @module stats.test
 *
 * What is reported to Umami: one page view per screen actually shown, and the
 * start, length and activity of each game.
 */

import './test-dom-bootstrap.js'; // must precede the stats import (load-time window access)

import { beforeEach, describe, expect, test } from 'vitest';
import { Phase, type PlayerView } from '@meccg/shared';
import { appState } from './app-state.js';
import { trackGameState, trackPage, trackScreen } from './stats.js';

type Sent = { url?: string; referrer?: string; name?: string; data?: Record<string, string | number> };

let sent: Sent[] = [];
let storage: Map<string, string>;

const MIN = 60_000;
const view = (phase: Phase, extra: object = {}) => ({ phaseState: { phase }, ...extra }) as unknown as PlayerView;
const tick = () => new Promise<void>(resolve => { setTimeout(resolve, 0); });
const events = () => sent.filter(s => s.name);
const pings = () => sent.filter(s => s.url === '/game/playing');

beforeEach(() => {
  sent = [];
  storage = new Map();
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, v); },
  };
  window.umami = { track: build => sent.push(build({ url: '/?reset=secret', referrer: 'https://google.com/' })) };
  appState.stats = { page: null, pendingPage: null };
  appState.opponentName = 'AI-MC';
});

describe('page views', () => {
  test('each screen is one view, and only the first keeps the referrer', async () => {
    trackScreen('auth-screen');
    await tick();
    trackScreen('deck-editor-screen');
    await tick();
    trackScreen('deck-editor-screen');
    await tick();
    expect(sent).toEqual([
      { url: '/login', referrer: 'https://google.com/' },
      { url: '/deck-editor', referrer: '' },
    ]);
  });

  test('entering a game does not count the auth screen used to hide the others', async () => {
    trackScreen('auth-screen');
    trackPage('/game');
    await tick();
    expect(sent.map(s => s.url)).toEqual(['/game']);
  });

  test('does nothing without the tracker, and survives one that throws', async () => {
    window.umami = undefined;
    trackPage('/lobby');
    await tick();
    window.umami = { track: () => { throw new Error('broken'); } };
    expect(() => trackGameState('g', view(Phase.Setup), 0)).not.toThrow();
  });
});

describe('games', () => {
  test('reports start, pings every five minutes and the length at the end, once', () => {
    for (let m = 0; m < 90; m++) trackGameState('g', view(m === 0 ? Phase.Setup : Phase.Organization), m * MIN);
    trackGameState('g', view(Phase.GameOver), 90 * MIN);
    trackGameState('g', view(Phase.GameOver), 91 * MIN);
    expect(events()).toMatchObject([
      { name: 'game-start', data: { opponent: 'AI-MC' } },
      { name: 'game-end', data: { opponent: 'AI-MC', minutes: 90 } },
    ]);
    expect(pings()).toHaveLength(18);
  });

  test('a long pause counts as ten minutes', () => {
    trackGameState('g', view(Phase.Setup), 0);
    trackGameState('g', view(Phase.Organization), 600 * MIN);
    trackGameState('g', view(Phase.GameOver), 605 * MIN);
    expect(events()[1].data).toEqual({ opponent: 'AI-MC', minutes: 15 });
  });

  test('a game first seen halfway has no start and no length', () => {
    trackGameState('g', view(Phase.Organization), 0);
    trackGameState('g', view(Phase.GameOver), MIN);
    expect(events()).toMatchObject([{ name: 'game-end', data: { opponent: 'AI-MC' } }]);
    expect(events()[0].data).not.toHaveProperty('minutes');
  });

  test('a finished game that is reopened reports nothing', () => {
    trackGameState('g', view(Phase.GameOver), 0);
    trackGameState('g', view(Phase.GameOver), MIN);
    expect(sent).toEqual([]);
  });

  test('a human opponent is never named', () => {
    appState.opponentName = 'frodo';
    trackGameState('g', view(Phase.Setup), 0);
    trackGameState('t', view(Phase.Setup, { tutorial: {} }), 0);
    expect(events().map(e => e.data)).toEqual([{ opponent: 'human' }, { opponent: 'tutorial' }]);
  });
});
