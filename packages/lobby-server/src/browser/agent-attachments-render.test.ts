/**
 * @module agent-attachments-render.test
 *
 * Regression test for report c4d5948724751d21 (game mwf7296o-3wi8yt,
 * seq 612): the hazard player had Never Seen Him (dm-74) attached to their
 * agent Anarin (`CardInPlay.attachedToAgentId`), but the board gave no hint
 * which agent carried it — the card floated in the flat cards-in-play row
 * with no badge, and the agent block itself showed nothing.
 *
 * Agent-bound permanents now carry an "On <agent>" badge in the flat row and
 * are listed under the bearing agent's name in its block.
 *
 * Uses a minimal hand-rolled DOM stub (vitest runs in node, no jsdom).
 */

import './test-dom-bootstrap.js'; // must precede the company-block import (load-time window access)
import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { loadCardPool, CardStatus } from '@meccg/shared';
import type { PlayerView, AgentInPlay, CardDefinitionId, CardInstanceId, CompanyId } from '@meccg/shared';
import { renderCardsInPlayRow } from './company-block.js';
import { renderAgentBlock } from './company-agent.js';

const pool = loadCardPool();

const NEVER_SEEN_HIM = 'dm-74' as CardDefinitionId;
const ANARIN = 'dm-1' as CardDefinitionId;
const NSH_INST = 'p1-55' as CardInstanceId;
const ANARIN_INST = 'p1-60' as CardInstanceId;
const AGENT_ID = 'agent-1-1' as CompanyId;

class StubEl {
  tagName: string;
  children: StubEl[] = [];
  className = '';
  alt = '';
  src = '';
  title = '';
  textContent = '';
  dataset: Record<string, string> = {};
  style: Record<string, unknown> = { setProperty: () => { /* no-op */ } };
  classList = {
    classes: new Set<string>(),
    add: (...cs: string[]) => { for (const c of cs) this.classList.classes.add(c); },
    contains: (c: string) => this.classList.classes.has(c),
  };
  constructor(tagName: string) { this.tagName = tagName; }
  appendChild(child: StubEl): StubEl { this.children.push(child); return child; }
  addEventListener(): void { /* no-op */ }
  /** Depth-first collect self + every descendant. */
  all(): StubEl[] { return [this, ...this.children.flatMap(c => c.all())]; }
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

const agent = {
  id: AGENT_ID,
  character: {
    instanceId: ANARIN_INST,
    definitionId: ANARIN,
    status: CardStatus.Untapped,
    items: [], allies: [], hazards: [], followers: [],
    effectiveStats: { prowess: 0, body: 0, directInfluence: 0, corruptionPoints: 0 },
  },
  revealed: false,
  siteStack: [],
  remainingActions: 2,
} as unknown as AgentInPlay;

const view = {
  self: {
    id: 'p1',
    companies: [],
    characters: {},
    agents: [agent],
    cardsInPlay: [
      { instanceId: NSH_INST, definitionId: NEVER_SEEN_HIM, status: CardStatus.Untapped, attachedToAgentId: AGENT_ID },
    ],
  },
  opponent: { id: 'p2', companies: [], characters: {}, agents: [], cardsInPlay: [] },
  activePlayer: 'p1',
  phaseState: { phase: 'organization' },
  legalActions: [],
} as unknown as PlayerView;

describe('agent-attached permanent events show their bearing agent', () => {
  test('the cards-in-play row badges Never Seen Him with the agent it is on', () => {
    const container = new StubEl('div');
    renderCardsInPlayRow(container as unknown as HTMLElement, view, pool);

    const badge = container.all().find(e => e.className.includes('company-card-agent-badge'));
    expect(badge?.textContent).toBe('On Anarin');
  });

  test('the agent block lists the attached card', () => {
    const block = renderAgentBlock(agent, view, pool, () => { /* no-op */ }) as unknown as StubEl;

    const label = block.all().find(e => e.className === 'agent-attachments');
    expect(label?.textContent).toBe('With: Never Seen Him');
  });
});
