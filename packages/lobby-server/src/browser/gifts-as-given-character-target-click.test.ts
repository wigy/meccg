/**
 * @module gifts-as-given-character-target-click.test
 *
 * Character-targeted short events such as Gifts as Given of Old (le-188) used
 * to open a menu of "Play on <name>" buttons, which could not tell several
 * non-unique Orc Captains (le-31) apart. They now use the two-step flow:
 * select the card in hand, then click the highlighted character on the board.
 *
 * With the card selected, every eligible character column is highlighted and
 * clicking each one dispatches the action that targets that very instance.
 *
 * Uses the DOM stub pattern of `stealth-ally-target-click.test.ts`.
 */

import './test-dom-bootstrap.js'; // must precede the company-block import (load-time window access)
import { describe, test, expect, afterEach } from 'vitest';
import { loadCardPool, Phase, CardStatus } from '@meccg/shared';
import type {
  CardDefinitionId, CardInstanceId, CharacterInPlay, Company, EvaluatedAction, GameAction, PlayerView,
} from '@meccg/shared';
import { renderCompanyBlock } from './company-block.js';
import { setSelectedShortEvent, clearShortEventSelection } from './render-selection-state.js';

const pool = loadCardPool();

const ORC_CAPTAIN = 'le-31' as CardDefinitionId;
const CAPTAIN_A = 'p1-1' as CardInstanceId;
const CAPTAIN_B = 'p1-2' as CardInstanceId;
const GIFTS = 'p1-40' as CardInstanceId;
const COMPANY_ID = 'company-p1-0';

// --- Minimal DOM stub ------------------------------------------------------

class StubEl {
  tagName: string;
  parent: StubEl | null = null;
  children: StubEl[] = [];
  className = '';
  alt = '';
  src = '';
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  classList = {
    classes: new Set<string>(),
    add: (...cs: string[]) => { for (const c of cs) this.classList.classes.add(c); },
    contains: (c: string) => this.classList.classes.has(c),
  };
  constructor(tagName: string) { this.tagName = tagName; }
  appendChild(child: StubEl): StubEl {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  querySelectorAll(): StubEl[] { return []; }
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

afterEach(() => {
  clearShortEventSelection();
});

// --- Fixtures ----------------------------------------------------------------

function company(): Company {
  return {
    id: COMPANY_ID,
    characters: [CAPTAIN_A, CAPTAIN_B],
    currentSite: null,
    siteCardOwned: true,
    destinationSite: null,
    movementPath: [],
    onGuardCards: [],
    moved: false,
    hazards: [],
  } as unknown as Company;
}

function captain(id: CardInstanceId): CharacterInPlay {
  return {
    instanceId: id,
    definitionId: ORC_CAPTAIN,
    status: CardStatus.Untapped,
    items: [],
    allies: [],
    hazards: [],
    followers: [],
    controlledBy: 'general',
    effectiveStats: { prowess: 5, body: 8, directInfluence: 2, corruptionPoints: 0 },
  } as unknown as CharacterInPlay;
}

const giftsOn = (targetCharacterId: CardInstanceId): GameAction => ({
  type: 'play-short-event',
  player: 'p1',
  cardInstanceId: GIFTS,
  targetCharacterId,
}) as GameAction;

function viewWithLegalActions(actions: GameAction[]): PlayerView {
  const legalActions: EvaluatedAction[] = actions.map(action => ({ action, viable: true }));
  return {
    self: {
      id: 'p1',
      companies: [company()],
      characters: { [CAPTAIN_A]: captain(CAPTAIN_A), [CAPTAIN_B]: captain(CAPTAIN_B) },
      cardsInPlay: [],
    },
    opponent: { id: 'p2', companies: [], characters: {}, cardsInPlay: [] },
    activePlayer: 'p1',
    phaseState: { phase: Phase.Organization, step: null },
    legalActions,
  } as unknown as PlayerView;
}

/** The highlighted click target for a character instance, if any. */
function targetEl(block: HTMLElement, id: CardInstanceId): StubEl | undefined {
  return (block as unknown as StubEl).all().find(
    el => el.classList.contains('company-card--influence-target') && el.listeners.click
      && (el.dataset.instanceId === (id as string) || el.all().some(c => c.dataset.instanceId === (id as string))),
  );
}

describe('Gifts as Given of Old on one of two Orc Captains', () => {
  test('both captains are highlighted and each click plays on that captain', () => {
    const actionA = giftsOn(CAPTAIN_A);
    const actionB = giftsOn(CAPTAIN_B);

    for (const [id, expected] of [[CAPTAIN_A, actionA], [CAPTAIN_B, actionB]] as const) {
      setSelectedShortEvent(GIFTS);
      const view = viewWithLegalActions([actionA, actionB]);
      let dispatched: GameAction | undefined;
      const block = renderCompanyBlock(company(), view.self.characters, view, pool, 'self', {
        onAction: (a) => { dispatched = a; },
      });

      expect(targetEl(block, CAPTAIN_A)).toBeDefined();
      expect(targetEl(block, CAPTAIN_B)).toBeDefined();

      targetEl(block, id)!.click();
      expect(dispatched).toBe(expected);
    }
  });

  test('no captain is highlighted when the card is not selected', () => {
    const view = viewWithLegalActions([giftsOn(CAPTAIN_A), giftsOn(CAPTAIN_B)]);
    const block = renderCompanyBlock(company(), view.self.characters, view, pool, 'self', {
      onAction: () => { /* no-op */ },
    });
    expect(targetEl(block, CAPTAIN_A)).toBeUndefined();
    expect(targetEl(block, CAPTAIN_B)).toBeUndefined();
  });
});
