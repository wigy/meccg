/**
 * @module starting-site-selection-reopen.test
 *
 * Regression test for bug report 759e52aefc1dfaaa (game mxqe35rf-lhyrb7,
 * seq 29): during starting-site-selection the engine correctly offered the
 * wizard player one `select-starting-site` action per Rivendell copy, but the
 * player "just see[s] the site list and can't choose any or confirm".
 *
 * Cause: `prepareSiteSelection` wired the site deck browser for picking, but
 * closing the browser without choosing (backdrop click / Escape) went through
 * `closeSelectionViewer` → `clearSelectionState`, wiping the selection wiring
 * and the pile highlight. The opponent had already finished selecting, so the
 * server sent no further state that would re-run `prepareSiteSelection`; the
 * re-opened browser showed a plain, unclickable site list and "Continue" is
 * not legal until a site is chosen — the player was stuck.
 *
 * Uses the hand-rolled DOM stub pattern of `arrange-deck-top.test.ts`.
 */

import './test-dom-bootstrap.js'; // must precede the render-piles import (load-time window access)
import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { loadCardPool } from '@meccg/shared';
import type { PlayerView, EvaluatedAction, ViewCard, CardInstanceId, PlayerId } from '@meccg/shared';
import { prepareSiteSelection, closeSelectionViewer } from './render-piles.js';

const pool = loadCardPool();

const RIVENDELL = 'tw-421';
const LORIEN = 'tw-408';

class StubEl {
  tagName: string;
  children: StubEl[] = [];
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  title = '';
  alt = '';
  src = '';
  textContent = '';
  listeners: Record<string, Array<() => void>> = {};
  classList = {
    classes: new Set<string>(),
    add: (...cs: string[]) => { for (const c of cs) this.classList.classes.add(c); },
    remove: (...cs: string[]) => { for (const c of cs) this.classList.classes.delete(c); },
    contains: (c: string) => this.classList.classes.has(c),
  };

  constructor(tagName: string) { this.tagName = tagName; }
  appendChild(child: StubEl): StubEl { this.children.push(child); return child; }
  addEventListener(event: string, handler: () => void): void {
    (this.listeners[event] ??= []).push(handler);
  }
  click(): void { for (const h of this.listeners.click ?? []) h(); }
  querySelectorAll(selector: string): StubEl[] {
    return this.children.filter(c => c.tagName === selector);
  }
  set innerHTML(v: string) { if (v === '') this.children = []; }
  get innerHTML(): string { return ''; }
}

let byId: Record<string, StubEl>;

beforeEach(() => {
  byId = {
    'self-site-pile': new StubEl('div'),
    'self-deck-box': new StubEl('div'),
    'pile-browser-modal': new StubEl('div'),
    'pile-browser-title': new StubEl('div'),
    'pile-browser-grid': new StubEl('div'),
  };
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => new StubEl(tag),
    getElementById: (id: string) => byId[id] ?? null,
    addEventListener: () => { /* no-op: document-level Escape handler */ },
  };
});

afterEach(() => {
  delete (globalThis as unknown as { document?: unknown }).document;
});

const SELF_ID = 'p1' as PlayerId;

const siteCard = (instanceId: string, definitionId: string): ViewCard =>
  ({ instanceId: instanceId as CardInstanceId, definitionId } as unknown as ViewCard);

const siteDeck: ViewCard[] = [
  siteCard('p1-100', LORIEN),
  siteCard('p1-129', RIVENDELL),
  siteCard('p1-130', RIVENDELL),
];

const selectAction = (siteInstanceId: string, viable: boolean): EvaluatedAction => ({
  action: { type: 'select-starting-site', player: SELF_ID, siteInstanceId: siteInstanceId as CardInstanceId },
  viable,
  ...(viable ? {} : { reason: 'not an allowed starting site for this alignment' }),
} as EvaluatedAction);

const view = {
  self: { id: SELF_ID, playDeck: [], siteDeck, sideboard: [], killPile: [], outOfPlayPile: [], discardPile: [], companies: [] },
  opponent: { id: 'p2', playDeck: [], siteDeck: [], sideboard: [], killPile: [], outOfPlayPile: [], discardPile: [], companies: [] },
  legalActions: [
    selectAction('p1-100', false),
    selectAction('p1-129', true),
    selectAction('p1-130', true),
  ],
} as unknown as PlayerView;

describe('starting-site-selection browser (bug 759e52aefc1dfaaa)', () => {
  test('closing the site deck browser without choosing keeps the sites selectable', () => {
    const sent: unknown[] = [];
    prepareSiteSelection(view, pool, action => { sent.push(action); });
    expect(byId['self-site-pile'].classList.contains('site-pile--active')).toBe(true);

    // Open the browser, then dismiss it without picking (backdrop / Escape).
    byId['self-site-pile'].click();
    closeSelectionViewer();

    // No new server state arrives — the pile must still be highlighted and
    // re-opening it must still offer the Rivendell copies.
    expect(byId['self-site-pile'].classList.contains('site-pile--active')).toBe(true);
    byId['self-site-pile'].click();

    const selectable = byId['pile-browser-grid'].children.filter(img => img.classList.contains('site-selectable'));
    expect(selectable.map(img => img.dataset.instanceId).sort()).toEqual(['browser:p1-129', 'browser:p1-130']);

    selectable.find(img => img.dataset.instanceId === 'browser:p1-129')!.click();
    expect(sent).toEqual([
      { type: 'select-starting-site', player: SELF_ID, siteInstanceId: 'p1-129' },
    ]);
  });
});
