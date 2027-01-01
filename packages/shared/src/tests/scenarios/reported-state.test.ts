/**
 * @module reported-state.test
 *
 * The readable form of a state in a bug report can be turned back.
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
});
