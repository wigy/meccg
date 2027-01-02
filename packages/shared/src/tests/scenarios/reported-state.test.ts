/**
 * @module reported-state.test
 *
 * The readable form of a state in a bug report can be turned back, also the
 * form of reports from before v0.304.0.
 */

import { describe, test, expect } from 'vitest';
import { nameCards, unnameCards } from '../../index.js';

const name = (id: string): string => id === 'tw-156' ? 'Gandalf' : '';

describe('nameCards', () => {
  test('labels cards and can be undone', () => {
    const card = { instanceId: 'p1-8', definitionId: 'tw-156' };
    const state = {
      hand: [card, { instanceId: 'p2-10', definitionId: 'dm-3b' }],
      inPlay: { 'p1-8': { ...card, status: 'tapped', items: [card] } },
      // An entry's own `card` must not be taken for the entry being a card.
      chain: [{ card, declaredBy: 'p1' }, { card: null, declaredBy: 'p2' }],
      odd: { instanceId: 'fetched', definitionId: 'tw-156' },
      text: 'p1-8 played Gandalf', seq: 4, none: null,
    };
    const named = JSON.parse(JSON.stringify(nameCards(state, name))) as typeof state;
    expect(named.hand).toEqual(['p1-8 tw-156 Gandalf', 'p2-10 dm-3b']);
    expect(named.inPlay['p1-8']).toEqual({ cardIs: 'p1-8 tw-156 Gandalf', status: 'tapped', items: ['p1-8 tw-156 Gandalf'] });
    expect(unnameCards(named)).toEqual(state);
  });

  test('reads the labels of older reports', () => {
    const card = { instanceId: 'p1-8', definitionId: 'tw-156' };
    const old = {
      characters: { 'p1-8': { card: 'p1-8 tw-156 Gandalf', status: 'tapped', allies: [{ card: 'p1-9 tw-246 Gollum', status: 'untapped' }] } },
      chain: { entries: [{ card: 'p1-8 tw-156 Gandalf', declaredBy: 'p1' }] },
      invertedDragon: { card: 'p1-8 tw-156 Gandalf', pile: 'killPile', pileOwner: 'p1' },
    };
    expect(unnameCards(old)).toEqual({
      characters: { 'p1-8': { ...card, status: 'tapped', allies: [{ instanceId: 'p1-9', definitionId: 'tw-246', status: 'untapped' }] } },
      chain: { entries: [{ card, declaredBy: 'p1' }] },
      invertedDragon: { card, pile: 'killPile', pileOwner: 'p1' },
    });
  });
});

