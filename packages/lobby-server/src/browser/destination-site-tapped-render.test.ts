/**
 * @module destination-site-tapped-render.test
 *
 * A moving company's destination site can be tapped during the
 * movement/hazard phase: Long Winter (le-117) with Doors of Night (tw-28) in
 * play taps every non-haven site with at least two Wildernesses in its site
 * path, which in the reported game included Moria, the destination of the
 * opponent's company travelling from Rivendell. The engine tapped the site
 * correctly, but `renderSiteArea` only drew the *current* site sideways, so
 * the tapped destination looked untapped — on both the own-company branch
 * and the opponent (revealed destination) branch.
 *
 * Uses the same hand-rolled DOM stub as company-active-site-badge.test.ts
 * (the package runs vitest in the default node environment, with no jsdom).
 */

import './test-dom-bootstrap.js'; // must precede the render import (load-time window access)
import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { loadCardPool, Phase, CardStatus } from '@meccg/shared';
import type { CardDefinitionId, CardInstanceId, Company, OpponentCompanyView, PlayerView } from '@meccg/shared';
import { renderSiteArea } from './company-site.js';
import { setCachedInstanceLookup } from './company-view-state.js';

const pool = loadCardPool();

const RIVENDELL = 'tw-421' as CardDefinitionId;
const MORIA = 'tw-413' as CardDefinitionId; // has a proxy image
const CURRENT_INSTANCE = 'p2-69' as CardInstanceId;
const DEST_INSTANCE = 'p2-72' as CardInstanceId;

setCachedInstanceLookup((id: CardInstanceId) => {
  if (id === CURRENT_INSTANCE) return RIVENDELL;
  if (id === DEST_INSTANCE) return MORIA;
  return undefined;
});

// --- Minimal DOM stub -------------------------------------------------------

class StubEl {
  tagName: string;
  children: StubEl[] = [];
  parent: StubEl | null = null;
  className = '';
  alt = '';
  src = '';
  textContent = '';
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  constructor(tagName: string) { this.tagName = tagName; }
  appendChild(child: StubEl): StubEl { this.children.push(child); child.parent = this; return child; }
  addEventListener(): void { /* no-op */ }
  set innerHTML(v: string) { if (v === '') this.children = []; }
  get innerHTML(): string { return ''; }
  /** Depth-first collect self + every descendant. */
  all(): StubEl[] { return [this, ...this.children.flatMap(c => c.all())]; }
  querySelectorAll(): StubEl[] { return []; }
  querySelector(): StubEl | null { return null; }
}

beforeEach(() => {
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => new StubEl(tag),
    getElementById: () => null,
  };
});

afterEach(() => {
  delete (globalThis as unknown as { document?: unknown }).document;
});

// --- Fixtures ---------------------------------------------------------------

/** Movement/hazard view after the new site is revealed, so real images show. */
const view = {
  activePlayer: 'p2',
  self: { id: 'p1' },
  phaseState: { phase: Phase.MovementHazard, step: 'play-hazards', siteRevealed: true, activeCompanyIndex: 0 },
  activeConstraints: [],
  legalActions: [],
} as unknown as PlayerView;

function ownCompany(destStatus: CardStatus): Company {
  return {
    id: 'company-p1-0',
    characters: [],
    currentSite: { instanceId: CURRENT_INSTANCE, definitionId: RIVENDELL, status: CardStatus.Untapped },
    siteCardOwned: true,
    destinationSite: { instanceId: DEST_INSTANCE, definitionId: MORIA, status: destStatus },
    movementPath: [],
    moved: false,
    siteOfOrigin: null,
    onGuardCards: [],
    hazards: [],
  } as unknown as Company;
}

function opponentCompany(destStatus: CardStatus): OpponentCompanyView {
  return {
    id: 'company-p2-0',
    characters: [],
    currentSite: { instanceId: CURRENT_INSTANCE, definitionId: RIVENDELL, status: CardStatus.Untapped },
    siteCardOwned: true,
    hasPlannedMovement: true,
    revealedDestinationSite: { instanceId: DEST_INSTANCE, definitionId: MORIA, status: destStatus },
    moved: false,
    onGuardCards: [],
    hazards: [],
  } as unknown as OpponentCompanyView;
}

/** The site image rendered for an instance id. */
function siteImg(area: HTMLElement, instanceId: CardInstanceId): StubEl | undefined {
  return (area as unknown as StubEl).all()
    .find(el => el.tagName === 'img' && el.dataset.instanceId === (instanceId as string));
}

function isTapped(el: StubEl | undefined): boolean {
  return el?.className.split(/\s+/).includes('company-card--tapped') ?? false;
}

// --- Tests ------------------------------------------------------------------

describe('tapped destination site is drawn sideways', () => {
  test('own company: a tapped destination site gets the tapped class', () => {
    const area = renderSiteArea(ownCompany(CardStatus.Tapped), view, pool, {});
    const dest = siteImg(area, DEST_INSTANCE);
    expect(dest).toBeDefined();
    expect(isTapped(dest)).toBe(true);
    expect(isTapped(siteImg(area, CURRENT_INSTANCE))).toBe(false);
  });

  test('own company: an untapped destination site does not', () => {
    const area = renderSiteArea(ownCompany(CardStatus.Untapped), view, pool, {});
    const dest = siteImg(area, DEST_INSTANCE);
    expect(dest).toBeDefined();
    expect(isTapped(dest)).toBe(false);
  });

  test('opponent company: a tapped revealed destination gets the tapped class (Long Winter + Doors of Night)', () => {
    const area = renderSiteArea(opponentCompany(CardStatus.Tapped), view, pool, {});
    const dest = siteImg(area, DEST_INSTANCE);
    expect(dest).toBeDefined();
    expect(isTapped(dest)).toBe(true);
  });

  test('opponent company: an untapped revealed destination does not', () => {
    const area = renderSiteArea(opponentCompany(CardStatus.Untapped), view, pool, {});
    const dest = siteImg(area, DEST_INSTANCE);
    expect(dest).toBeDefined();
    expect(isTapped(dest)).toBe(false);
  });

  test('current site tapped rendering is unchanged', () => {
    const c = ownCompany(CardStatus.Untapped);
    const area = renderSiteArea({ ...c, currentSite: { ...c.currentSite!, status: CardStatus.Tapped } }, view, pool, {});
    expect(isTapped(siteImg(area, CURRENT_INSTANCE))).toBe(true);
    expect(isTapped(siteImg(area, DEST_INSTANCE))).toBe(false);
  });
});
