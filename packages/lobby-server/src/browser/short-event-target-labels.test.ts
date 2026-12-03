/**
 * @module short-event-target-labels.test
 *
 * Menu labels for character-targeted plays must tell apart non-unique
 * characters that share a card name. A player with several Orc Captains
 * (le-31) playing Gifts as Given of Old (le-188) saw several identical
 * "Play on Orc Captain" buttons and picked the wrong one.
 *
 * `characterChoiceName` adds context only when a name collides: the
 * controller for a follower, otherwise the company's site, and as a last
 * resort a 1-based position. Used by `buildShortEventTargetChoices` and
 * `hazardPlayLabel`.
 */

import './test-dom-bootstrap.js'; // must precede the render-hand import (load-time window access)
import { describe, test, expect } from 'vitest';
import type {
  CardDefinition, CardDefinitionId, CardInstanceId, GameAction, PlayHazardAction, PlayerView,
} from '@meccg/shared';
import { buildShortEventTargetChoices, hazardPlayLabel } from './render-hand.js';
import { isPlainCharTargetShortEvent } from './short-event-targets.js';

const GIFTS = 'p1-40' as CardInstanceId;
const CAPTAIN_A = 'p1-1' as CardInstanceId;
const CAPTAIN_B = 'p1-2' as CardInstanceId;
const CAPTAIN_C = 'p1-3' as CardInstanceId;
const LIEUTENANT = 'p1-4' as CardInstanceId;
const MORGUL_SITE = 'p1-20' as CardInstanceId;
const DOL_GULDUR_SITE = 'p1-21' as CardInstanceId;

const DEFS: Record<string, CardDefinitionId> = {
  [CAPTAIN_A]: 'le-31' as CardDefinitionId,
  [CAPTAIN_B]: 'le-31' as CardDefinitionId,
  [CAPTAIN_C]: 'le-31' as CardDefinitionId,
  [LIEUTENANT]: 'le-21' as CardDefinitionId,
  [MORGUL_SITE]: 'le-390' as CardDefinitionId,
  [DOL_GULDUR_SITE]: 'le-367' as CardDefinitionId,
};

const cardPool: Readonly<Record<string, CardDefinition>> = {
  'le-31': { name: 'Orc Captain' } as CardDefinition,
  'le-21': { name: 'Lieutenant of Dol Guldur' } as CardDefinition,
  'le-390': { name: 'Minas Morgul' } as CardDefinition,
  'le-367': { name: 'Dol Guldur' } as CardDefinition,
};

const lookup = (id: CardInstanceId): CardDefinitionId | undefined => DEFS[id as string];

function char(id: CardInstanceId, controlledBy: string): unknown {
  return { instanceId: id, definitionId: DEFS[id as string], controlledBy };
}

/**
 * Captain A alone at Minas Morgul; Captain B (general) and Captain C (follower
 * of the Lieutenant) together at Dol Guldur.
 */
const view = {
  self: {
    id: 'p1',
    characters: {
      [CAPTAIN_A]: char(CAPTAIN_A, 'general'),
      [CAPTAIN_B]: char(CAPTAIN_B, 'general'),
      [CAPTAIN_C]: char(CAPTAIN_C, LIEUTENANT),
      [LIEUTENANT]: char(LIEUTENANT, 'general'),
    },
    companies: [
      { id: 'c1', characters: [CAPTAIN_A], currentSite: { instanceId: MORGUL_SITE } },
      { id: 'c2', characters: [LIEUTENANT, CAPTAIN_B, CAPTAIN_C], currentSite: { instanceId: DOL_GULDUR_SITE } },
    ],
  },
  opponent: { name: 'Opponent', characters: {}, companies: [] },
  chain: undefined,
} as unknown as PlayerView;

const giftsOn = (targetCharacterId: CardInstanceId): GameAction => ({
  type: 'play-short-event',
  player: 'p1',
  cardInstanceId: GIFTS,
  targetCharacterId,
}) as GameAction;

describe('character-targeted short-event labels', () => {
  test('same-named characters are told apart by site and controller', () => {
    const actions = [CAPTAIN_A, CAPTAIN_B, CAPTAIN_C].map(giftsOn);
    const labels = buildShortEventTargetChoices(actions, lookup, cardPool, view).map(c => c.label);

    expect(labels).toEqual([
      'Play on Orc Captain @ Minas Morgul',
      'Play on Orc Captain @ Dol Guldur',
      'Play on Orc Captain (follower of Lieutenant of Dol Guldur)',
    ]);
  });

  test('a unique name among the choices stays plain', () => {
    const labels = buildShortEventTargetChoices(
      [giftsOn(CAPTAIN_A), giftsOn(LIEUTENANT)], lookup, cardPool, view,
    ).map(c => c.label);
    expect(labels).toEqual(['Play on Orc Captain', 'Play on Lieutenant of Dol Guldur']);
  });

  test('a single target shows the plain label', () => {
    const labels = buildShortEventTargetChoices([giftsOn(CAPTAIN_A)], lookup, cardPool, view).map(c => c.label);
    expect(labels).toEqual(['Play on Orc Captain']);
  });

  test('identical context falls back to a position number', () => {
    const sameSiteView = {
      ...view,
      self: {
        ...view.self,
        companies: [{ id: 'c1', characters: [CAPTAIN_A, CAPTAIN_B], currentSite: { instanceId: MORGUL_SITE } }],
      },
    } as unknown as PlayerView;
    const labels = buildShortEventTargetChoices(
      [giftsOn(CAPTAIN_A), giftsOn(CAPTAIN_B)], lookup, cardPool, sameSiteView,
    ).map(c => c.label);
    expect(labels).toEqual(['Play on Orc Captain @ Minas Morgul #1', 'Play on Orc Captain @ Minas Morgul #2']);
  });
});

describe('character-targeted hazard labels', () => {
  test('hazardPlayLabel tells two same-named targets apart', () => {
    const hazardOn = (targetCharacterId: CardInstanceId): PlayHazardAction => ({
      type: 'play-hazard',
      player: 'p2',
      cardInstanceId: 'p2-9' as CardInstanceId,
      targetCharacterId,
    }) as unknown as PlayHazardAction;
    const ctx = { view, targetIds: [CAPTAIN_A, CAPTAIN_B] };
    expect(hazardPlayLabel(hazardOn(CAPTAIN_A), lookup, {}, cardPool, ctx)).toBe('Play on Orc Captain @ Minas Morgul');
    expect(hazardPlayLabel(hazardOn(CAPTAIN_B), lookup, {}, cardPool, ctx)).toBe('Play on Orc Captain @ Dol Guldur');
    // Without context the label is unchanged.
    expect(hazardPlayLabel(hazardOn(CAPTAIN_A), lookup, {}, cardPool)).toBe('Play on Orc Captain');
  });
});

describe('isPlainCharTargetShortEvent', () => {
  test('accepts a character target with an optional play-option', () => {
    expect(isPlainCharTargetShortEvent(giftsOn(CAPTAIN_A))).toBe(true);
    expect(isPlainCharTargetShortEvent({ ...giftsOn(CAPTAIN_A), optionId: 'influence-boost' } as GameAction)).toBe(true);
  });

  test('rejects plays that need a second choice', () => {
    const base = giftsOn(CAPTAIN_A);
    expect(isPlainCharTargetShortEvent({ ...base, targetGoldRingInstanceId: 'p1-9' } as GameAction)).toBe(false);
    expect(isPlainCharTargetShortEvent({ ...base, transferItemInstanceId: 'p1-9', transferToCharacterId: CAPTAIN_B } as GameAction)).toBe(false);
    expect(isPlainCharTargetShortEvent({ ...base, discardTargetInstanceId: 'p1-9' } as GameAction)).toBe(false);
    expect(isPlainCharTargetShortEvent({
      type: 'play-short-event', player: 'p1', cardInstanceId: GIFTS, targetScoutInstanceId: CAPTAIN_A,
    } as GameAction)).toBe(false);
  });
});
