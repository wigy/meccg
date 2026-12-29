/**
 * @module gangways-offer-site-click.test
 *
 * Regression test for game my7zdhgm-tf3zlc (seq 63/64): during the
 * `gangways-offer` step the engine offered `gangways-extra-move` actions from
 * Gangways over the Fire (ba-60), but the board only showed "Continue" (pass),
 * so the player could not pick the new Under-deeps destination.
 *
 * `renderSiteArea` now lists the offered destinations as clickable buttons.
 */

import './test-dom-bootstrap.js'; // must precede the render import (load-time window access)
import { describe, test, expect } from 'vitest';
import { loadCardPool, Phase, CardStatus } from '@meccg/shared';
import type { CardDefinitionId, CardInstanceId, Company, EvaluatedAction, GameAction, PlayerView } from '@meccg/shared';
import { renderSiteArea } from './company-site.js';
import { setCachedInstanceLookup } from './company-view-state.js';

const pool = loadCardPool();

const CURRENT_SITE_DEF = 'ba-100' as CardDefinitionId; // The Under-gates
const CURRENT_SITE_INSTANCE = 'p1-69' as CardInstanceId;
const DEST_SITE_DEF = 'ba-102' as CardDefinitionId; // The Under-leas
const DEST_SITE_INSTANCE = 'p1-75' as CardInstanceId;
const COMPANY_ID = 'company-p1-0';

setCachedInstanceLookup((id: CardInstanceId) => {
  if (id === CURRENT_SITE_INSTANCE) return CURRENT_SITE_DEF;
  if (id === DEST_SITE_INSTANCE) return DEST_SITE_DEF;
  return undefined;
});

// --- Minimal DOM stub, mirroring haven-return-site-click.test.ts -----------

class StubEl {
  tagName: string;
  parent: StubEl | null = null;
  children: StubEl[] = [];
  className = '';
  alt = '';
  src = '';
  textContent = '';
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  constructor(tagName: string) { this.tagName = tagName; }
  appendChild(child: StubEl): StubEl {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  replaceWith(replacement: StubEl): void {
    if (!this.parent) return;
    const idx = this.parent.children.indexOf(this);
    if (idx === -1) return;
    this.parent.children[idx] = replacement;
    replacement.parent = this.parent;
    this.parent = null;
  }
  querySelectorAll(selector: string): StubEl[] {
    const cls = selector.replace('.', '');
    return this.all().filter(el => el.className.split(' ').includes(cls));
  }
  addEventListener(type: string, handler: (e: unknown) => void): void {
    (this.listeners[type] ??= []).push(handler);
  }
  click(): void {
    for (const h of this.listeners.click ?? []) h({ stopPropagation: () => { /* no-op */ } });
  }
  all(): StubEl[] { return [this, ...this.children.flatMap(c => c.all())]; }
}

(globalThis as unknown as { document: unknown }).document = {
  createElement: (tag: string) => new StubEl(tag),
  getElementById: () => null,
};

// --- Fixtures ----------------------------------------------------------------

function companyAtSite(): Company {
  return {
    id: COMPANY_ID,
    characters: [],
    currentSite: { instanceId: CURRENT_SITE_INSTANCE, definitionId: CURRENT_SITE_DEF, status: CardStatus.Untapped },
    siteCardOwned: true,
    destinationSite: null,
    movementPath: [],
    moved: true,
    siteOfOrigin: null,
    onGuardCards: [],
    hazards: [],
  } as unknown as Company;
}

function gangwaysMoveAction(): GameAction {
  return {
    type: 'gangways-extra-move',
    player: 'p1',
    companyId: COMPANY_ID,
    destinationSite: DEST_SITE_INSTANCE,
  } as GameAction;
}

function viewWithLegalActions(actions: GameAction[], step = 'gangways-offer'): PlayerView {
  const legalActions: EvaluatedAction[] = actions.map(action => ({ action, viable: true }));
  return {
    activePlayer: 'p1',
    self: { id: 'p1', companies: [companyAtSite()] },
    opponent: { companies: [] },
    phaseState: { phase: Phase.MovementHazard, step, activeCompanyIndex: 0 },
    activeConstraints: [],
    legalActions,
  } as unknown as PlayerView;
}

/** Find rendered buttons offering an extra movement. */
function moveButtons(area: HTMLElement): StubEl[] {
  return (area as unknown as StubEl).all()
    .filter(el => el.className.includes('char-action-tooltip__btn'));
}

describe('gangways-extra-move choice list (Gangways over the Fire)', () => {
  test('lists the offered Under-deeps destination as a clickable button', () => {
    const action = gangwaysMoveAction();
    const view = viewWithLegalActions([action]);
    let dispatched: GameAction | undefined;

    const area = renderSiteArea(companyAtSite(), view, pool, {
      onAction: (a) => { dispatched = a; },
    });

    const buttons = moveButtons(area);
    expect(buttons.length).toBe(1);
    expect(buttons[0].children[0].textContent).toContain('The Under-leas');

    buttons[0].click();
    expect(dispatched).toBe(action);
  });

  test('renders no choice list when no gangways-extra-move action is offered', () => {
    const area = renderSiteArea(companyAtSite(), viewWithLegalActions([]), pool, {
      onAction: () => { /* no-op */ },
    });
    expect(moveButtons(area).length).toBe(0);
  });

  test('does not list gangways moves outside the gangways-offer step', () => {
    const view = viewWithLegalActions([gangwaysMoveAction()], 'play-hazards');
    const area = renderSiteArea(companyAtSite(), view, pool, {
      onAction: () => { /* no-op */ },
    });
    expect(moveButtons(area).length).toBe(0);
  });
});
