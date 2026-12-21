/**
 * @module opponent-company-forced-discard.test
 *
 * Regression test for bug report 2299b575396cfd97 (game mxwp24rk-yz5df8, seq
 * 1206): the hazard player tapped Indûr Dawndeath (tw-46, played as a
 * permanent-event) targeting a wounded Óin bearing Wormsbane, and "the game
 * seemed to freeze". Per CRF 22 the *hazard* player chooses the item, so the
 * engine enqueued a `discard-one-company-item` resolution with the hazard
 * player as actor and correctly offered them a `discard-item-from-company`
 * action for Wormsbane — but the browser only wired those actions into the
 * viewer's own companies (`owner === 'self'`). The item sat on the
 * opponent's company with no click handler, so the hazard player had no way
 * to resolve the discard and the game deadlocked.
 *
 * Uses the same hand-rolled DOM stub as company-views-visible-filter.test.ts
 * (the package runs vitest in the default node environment, with no jsdom).
 */

import './test-dom-bootstrap.js'; // must precede the company-views import (load-time window access)
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { loadCardPool, CardStatus } from '@meccg/shared';
import type {
  PlayerView,
  Company,
  CharacterInPlay,
  CardDefinitionId,
  CardInstanceId,
  CompanyId,
  PlayerId,
  DiscardItemFromCompanyAction,
} from '@meccg/shared';

const { showConfirm } = vi.hoisted(() => ({ showConfirm: vi.fn() }));
vi.mock('./dialog.js', () => ({ showConfirm }));

import { renderAllCompaniesView, renderSingleView } from './company-views.js';
import {
  setLastOnAction,
  setLastView,
  setLastCardPool,
  setCachedInstanceLookup,
  setFocusedCompanyId,
} from './company-view-state.js';

const pool = loadCardPool();

const OIN = 'tw-172' as CardDefinitionId;
const WORMSBANE = 'td-172' as CardDefinitionId;
const OIN_INST = 'p2-102' as CardInstanceId;
const WORMSBANE_INST = 'p2-32' as CardInstanceId;
const OPP_COMPANY_ID = 'company-p2-0' as CompanyId;

class StubEl {
  tagName: string;
  children: StubEl[] = [];
  className = '';
  alt = '';
  src = '';
  textContent = '';
  dataset: Record<string, string> = {};
  style: Record<string, unknown> & { setProperty: () => void } = { setProperty: () => { /* no-op */ } };
  onclick: ((e: unknown) => void) | null = null;
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  classList = {
    classes: new Set<string>(),
    add: (...cs: string[]) => { for (const c of cs) this.classList.classes.add(c); },
    remove: (...cs: string[]) => { for (const c of cs) this.classList.classes.delete(c); },
    contains: (c: string) => this.classList.classes.has(c),
  };
  constructor(tagName: string) { this.tagName = tagName; }
  appendChild(child: StubEl): StubEl { this.children.push(child); return child; }
  querySelector(): null { return null; }
  querySelectorAll(): StubEl[] { return []; }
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
  all(): StubEl[] { return [this, ...this.children.flatMap(c => c.all())]; }
}

beforeEach(() => {
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => new StubEl(tag),
    getElementById: () => null,
    querySelector: () => null,
    body: new StubEl('body'),
  };
  (globalThis as unknown as { window: unknown }).window = { innerWidth: 1024, innerHeight: 768 };
  (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = () => 0;
  showConfirm.mockReset();
});

afterEach(() => {
  setLastOnAction(null);
  setLastView(null);
  setLastCardPool(null);
  setFocusedCompanyId(null);
  delete (globalThis as unknown as { document?: unknown }).document;
  delete (globalThis as unknown as { window?: unknown }).window;
  delete (globalThis as unknown as { requestAnimationFrame?: unknown }).requestAnimationFrame;
});

const woundedOin = {
  instanceId: OIN_INST,
  definitionId: OIN,
  status: CardStatus.Inverted,
  items: [{ instanceId: WORMSBANE_INST, definitionId: WORMSBANE, status: CardStatus.Untapped }],
  allies: [],
  hazards: [],
  followers: [],
  controlledBy: 'general',
  effectiveStats: { prowess: 5, body: 8, directInfluence: 0, corruptionPoints: 2 },
} as unknown as CharacterInPlay;

const opponentCompany = {
  id: OPP_COMPANY_ID,
  characters: [OIN_INST],
  currentSite: null, siteCardOwned: true, destinationSite: null,
  movementPath: [], onGuardCards: [], moved: false,
} as unknown as Company;

/** The hazard player's (p1's) pending choice from Indûr Dawndeath. */
const discardWormsbane: DiscardItemFromCompanyAction = {
  type: 'discard-item-from-company',
  player: 'p1' as PlayerId,
  itemInstanceId: WORMSBANE_INST,
};

/** Board seen by the hazard player: the wounded Óin is in the opponent's company. */
function hazardPlayerView(): PlayerView {
  return {
    self: { id: 'p1', companies: [], characters: {}, cardsInPlay: [], agents: [] },
    opponent: {
      id: 'p2',
      companies: [opponentCompany],
      characters: { [OIN_INST as string]: woundedOin },
      cardsInPlay: [],
      agents: [],
    },
    activePlayer: 'p2',
    phaseState: { phase: 'movement-hazard', step: 'play-hazards' },
    legalActions: [{ action: discardWormsbane, viable: true }],
  } as unknown as PlayerView;
}

function setup(view: PlayerView): ReturnType<typeof vi.fn> {
  const onAction = vi.fn();
  setLastOnAction(onAction);
  setLastView(view);
  setLastCardPool(pool);
  setCachedInstanceLookup((id: CardInstanceId) => (id === WORMSBANE_INST ? WORMSBANE : OIN) as unknown as never);
  return onAction;
}

const findItemImg = (root: StubEl): StubEl | undefined =>
  root.all().find(e => e.tagName === 'img' && e.dataset.instanceId === (WORMSBANE_INST as string));

async function clickAndConfirm(img: StubEl, onAction: ReturnType<typeof vi.fn>): Promise<void> {
  showConfirm.mockResolvedValue(true);
  img.click();
  expect(showConfirm).toHaveBeenCalledTimes(1);
  await Promise.resolve(); // flush the mocked showConfirm promise
  expect(onAction).toHaveBeenCalledWith(discardWormsbane);
}

describe('Indûr Dawndeath forced discard chosen by the hazard player on the opponent company', () => {
  test('all-companies view: the opponent item is clickable and dispatches the discard', async () => {
    const view = hazardPlayerView();
    const onAction = setup(view);
    const container = new StubEl('div');
    renderAllCompaniesView(container as unknown as HTMLElement, view, pool);

    const img = findItemImg(container);
    expect(img).toBeDefined();
    await clickAndConfirm(img!, onAction);
  });

  test('single-company view focused on the opponent: the item is clickable and dispatches the discard', async () => {
    const view = hazardPlayerView();
    const onAction = setup(view);
    setFocusedCompanyId(OPP_COMPANY_ID);
    const container = new StubEl('div');
    renderSingleView(container as unknown as HTMLElement, view, pool);

    const img = findItemImg(container);
    expect(img).toBeDefined();
    await clickAndConfirm(img!, onAction);
  });
});
