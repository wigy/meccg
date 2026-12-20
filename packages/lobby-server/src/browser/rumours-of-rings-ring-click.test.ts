/**
 * @module rumours-of-rings-ring-click.test
 *
 * Regression test for bug report c944214e6f438d4e (game mxw58ah7-txh9rz, seq
 * 540, turn 10 organization): "Still cant play my dwarven ring?". Test of
 * Form tested Precious Gold Ring with a roll of 9, queuing a Rule 9.21
 * `ring-play-offer` that allowed a Dwarven ring. The engine offered
 * `play-ring-after-test` with `source: 'set-aside'` for Dwarven Ring of
 * Durin's Tribe (tw-216) kept off to the side with Rumours of Rings (ba-31) —
 * confirmed in the logged legalActions — but the cached ring lives in
 * `cardsInPlay`, not in hand, and `renderInPlayCardImage` never looked for
 * that action, so the ring had no click affordance and could not be played.
 */

import './test-dom-bootstrap.js'; // must precede the company-block import (load-time window access)
import { describe, test, expect, beforeEach, vi } from 'vitest';
import { loadCardPool, CardStatus } from '@meccg/shared';
import type {
  PlayerView,
  CardDefinitionId,
  CardInstanceId,
  PlayerId,
  GameAction,
  EvaluatedAction,
} from '@meccg/shared';
import { renderCardsInPlayRow } from './company-block.js';
import { findSetAsideRingPlayActions } from './set-aside-item-play.js';

const pool = loadCardPool();

const RUMOURS_OF_RINGS = 'ba-31' as CardDefinitionId;
const DWARVEN_RING_OF_DURINS_TRIBE = 'tw-216' as CardDefinitionId;
const PLAYER = 'p1' as PlayerId;
const RUMOURS_INST = 'p1-25' as CardInstanceId;
const RING_INST = 'p1-173' as CardInstanceId;

// --- Minimal DOM stub ---------------------------------------------------------

class StubEl {
  tagName: string;
  children: StubEl[] = [];
  className = '';
  alt = '';
  src = '';
  textContent = '';
  dataset: Record<string, string> = {};
  style: Record<string, unknown> & { setProperty: () => void } = { setProperty: () => { /* no-op */ } };
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  classList = {
    classes: new Set<string>(),
    add: (...cs: string[]) => { for (const c of cs) this.classList.classes.add(c); },
    contains: (c: string) => this.classList.classes.has(c),
  };
  constructor(tagName: string) { this.tagName = tagName; }
  appendChild(child: StubEl): StubEl { this.children.push(child); return child; }
  addEventListener(type: string, handler: (e: unknown) => void): void {
    (this.listeners[type] ??= []).push(handler);
  }
  click(): void {
    for (const h of this.listeners.click ?? []) h({ stopPropagation: () => { /* no-op */ }, currentTarget: this, target: this });
  }
  getBoundingClientRect(): { top: number; left: number; right: number; bottom: number; width: number; height: number } {
    return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  get childElementCount(): number { return this.children.length; }
  set innerHTML(v: string) { if (v === '') this.children = []; }
  get innerHTML(): string { return ''; }
  /** Depth-first collect self + every descendant. */
  all(): StubEl[] { return [this, ...this.children.flatMap(c => c.all())]; }
}

beforeEach(() => {
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => new StubEl(tag),
    getElementById: () => null,
    querySelector: () => null,
    body: new StubEl('body'),
    addEventListener: () => { /* no-op */ },
  };
  (globalThis as unknown as { window: unknown }).window = { innerWidth: 1024, innerHeight: 768 };
});

// --- View fixtures ------------------------------------------------------------

const playCachedRing = {
  type: 'play-ring-after-test',
  player: PLAYER,
  ringInstanceId: RING_INST,
  source: 'set-aside',
} as GameAction;

const passAction = { type: 'pass', player: PLAYER } as GameAction;

const view = {
  self: {
    id: 'p1',
    companies: [],
    characters: {},
    cardsInPlay: [
      { instanceId: RUMOURS_INST, definitionId: RUMOURS_OF_RINGS, status: CardStatus.Untapped, setAside: [RING_INST] },
      { instanceId: RING_INST, definitionId: DWARVEN_RING_OF_DURINS_TRIBE, status: CardStatus.Untapped, setAsideHost: RUMOURS_INST, setAsideNoMp: true },
    ],
  },
  opponent: { id: 'p2', companies: [], characters: {}, cardsInPlay: [] },
  activePlayer: 'p1',
  phaseState: { phase: 'organization' },
  legalActions: [passAction, playCachedRing].map((action): EvaluatedAction => ({ action, viable: true })),
} as unknown as PlayerView;

const findImg = (container: StubEl, id: CardInstanceId): StubEl | undefined =>
  container.all().find(e => e.tagName === 'img' && e.dataset.instanceId === (id as string));

describe('Rumours of Rings (ba-31) cached ring play after a gold-ring test', () => {
  test('findSetAsideRingPlayActions only returns set-aside ring plays of that card', () => {
    const fromHand = { ...playCachedRing, ringInstanceId: 'p1-8', source: undefined } as GameAction;
    expect(findSetAsideRingPlayActions([passAction, playCachedRing, fromHand], RING_INST)).toEqual([playCachedRing]);
    expect(findSetAsideRingPlayActions([passAction, playCachedRing, fromHand], 'p1-8' as CardInstanceId)).toEqual([]);
  });

  test('clicking the cached Dwarven Ring plays it', () => {
    const onAction = vi.fn();
    const container = new StubEl('div');
    renderCardsInPlayRow(container as unknown as HTMLElement, view, pool, onAction);

    const img = findImg(container, RING_INST);
    expect(img).toBeDefined();
    expect(img!.classList.contains('company-card--movable')).toBe(true);
    img!.click();
    expect(onAction).toHaveBeenCalledWith(playCachedRing);
  });

  test('the Rumours of Rings host itself gets no ring-play affordance', () => {
    const container = new StubEl('div');
    renderCardsInPlayRow(container as unknown as HTMLElement, view, pool, vi.fn());
    const host = findImg(container, RUMOURS_INST);
    expect(host).toBeDefined();
    expect(host!.classList.contains('company-card--movable')).toBe(false);
  });
});
