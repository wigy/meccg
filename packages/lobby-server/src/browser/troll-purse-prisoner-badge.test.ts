/**
 * @module troll-purse-prisoner-badge.test
 *
 * Regression test for bug report 9563473c8b976a47 (game mxosip6p-yzxsb9,
 * seq 97–100): "Beretar died?" A successful strike from the Troll-purse
 * (dm-95) repeated automatic-attack at Mount Gundabad took Beretar prisoner —
 * the engine correctly removed him from his company and recorded him on the
 * Troll-purse hazard host (CoE 8.35) — but the browser UI never rendered
 * prisoners anywhere, so Beretar simply vanished from the board and looked
 * dead.
 *
 * `renderInPlayCardImage` now captions a hazard host card with the names of
 * the characters it holds prisoner (read from the `character-is-prisoner`
 * active constraints), both where the host renders beneath its occupied site
 * (`showSiteBadge: false`) and in the flat cards-in-play row.
 */

import './test-dom-bootstrap.js'; // must precede the company-block import (load-time window access)
import { describe, test, expect } from 'vitest';
import { loadCardPool, CardStatus, Phase } from '@meccg/shared';
import type { CardDefinitionId, CardInstanceId, PlayerView } from '@meccg/shared';
import { renderInPlayCardImage } from './company-block.js';

const pool = loadCardPool();

const TROLL_PURSE = 'dm-95' as CardDefinitionId;
const MOUNT_GUNDABAD = 'tw-416' as CardDefinitionId;
const BERETAR = 'tw-128' as CardDefinitionId;
const HOST_INST = 'p2-49' as CardInstanceId;
const BERETAR_INST = 'p1-175' as CardInstanceId;

class StubEl {
  tagName: string;
  children: StubEl[] = [];
  className = '';
  alt = '';
  src = '';
  textContent = '';
  title = '';
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  classList = {
    add: (...cs: string[]) => {
      const set = new Set(this.className.split(' ').filter(Boolean));
      for (const c of cs) set.add(c);
      this.className = [...set].join(' ');
    },
    contains: (c: string) => this.className.split(' ').includes(c),
  };
  constructor(tagName: string) { this.tagName = tagName; }
  appendChild(child: StubEl): StubEl { this.children.push(child); return child; }
  addEventListener(): void { /* no-op */ }
  all(): StubEl[] { return [this, ...this.children.flatMap(c => c.all())]; }
}

(globalThis as unknown as { document: unknown }).document = {
  createElement: (tag: string) => new StubEl(tag),
  getElementById: () => null,
};

function view(withPrisoner: boolean): PlayerView {
  return {
    activePlayer: 'p1',
    self: {
      id: 'p1',
      characters: {
        [BERETAR_INST]: { instanceId: BERETAR_INST, definitionId: BERETAR, status: CardStatus.Inverted },
      },
      cardsInPlay: [],
    },
    opponent: { id: 'p2', characters: {}, cardsInPlay: [] },
    phaseState: { phase: Phase.EndOfTurn },
    activeConstraints: withPrisoner
      ? [{
        id: 'c-96',
        source: HOST_INST,
        sourceDefinitionId: TROLL_PURSE,
        scope: { kind: 'until-cleared' },
        target: { kind: 'character', characterId: BERETAR_INST },
        kind: { type: 'character-is-prisoner', hostInstanceId: HOST_INST },
      }]
      : [],
    legalActions: [],
  } as unknown as PlayerView;
}

const hostCard = {
  instanceId: HOST_INST,
  definitionId: TROLL_PURSE,
  status: CardStatus.Untapped,
  attachedToSite: MOUNT_GUNDABAD,
};

function badgeTexts(el: HTMLElement): string[] {
  return (el as unknown as StubEl).all()
    .filter(e => e.className === 'company-card-site-badge')
    .map(e => e.textContent);
}

describe('Troll-purse prisoner badge (bug 9563473c8b976a47)', () => {
  test('host beneath its occupied site names the prisoner', () => {
    const el = renderInPlayCardImage(hostCard, view(true), pool, undefined, { showSiteBadge: false });
    expect(el).not.toBeNull();
    expect(badgeTexts(el!)).toEqual(['Prisoner: Beretar']);
  });

  test('host in the flat row shows both its site and the prisoner', () => {
    const el = renderInPlayCardImage(hostCard, view(true), pool);
    expect(el).not.toBeNull();
    expect(badgeTexts(el!)).toEqual(['Mount Gundabad', 'Prisoner: Beretar']);
  });

  test('host with no prisoners gets no prisoner caption', () => {
    const el = renderInPlayCardImage(hostCard, view(false), pool, undefined, { showSiteBadge: false });
    expect(el).not.toBeNull();
    expect(badgeTexts(el!)).toEqual([]);
  });
});
