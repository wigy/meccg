/**
 * @module played-card-popup.test
 *
 * Improvement request b3a53307555466b0 (game mwro8q6q-396enh, seq 157): the
 * AI played Risky Blow (tw-319) as a strike event for Celeborn and the only
 * trace on screen was a log line. Opponent card plays now pop up the card's
 * face; these tests pin which actions qualify.
 */

import './test-dom-bootstrap.js';
import { describe, test, expect } from 'vitest';
import { loadCardPool } from '@meccg/shared';
import type { CardDefinitionId, CardInstanceId, GameAction } from '@meccg/shared';
import { playedCardDefIdForPopup } from './played-card-popup.js';

const pool = loadCardPool();
const RISKY_BLOW = 'tw-319' as CardDefinitionId;
const lookup = (id: CardInstanceId): CardDefinitionId | undefined =>
  (id as string) === 'p2-27' ? RISKY_BLOW : undefined;

const riskyBlow = {
  type: 'play-strike-event',
  player: 'p2',
  cardInstanceId: 'p2-27',
} as unknown as GameAction;

describe('played card popup (improvement b3a53307555466b0)', () => {
  test('opponent playing Risky Blow as a strike event pops up the card', () => {
    expect(playedCardDefIdForPopup(riskyBlow, 'p1', lookup, pool)).toBe(RISKY_BLOW);
  });

  test('the local player\'s own play does not pop up', () => {
    expect(playedCardDefIdForPopup(riskyBlow, 'p2', lookup, pool)).toBeNull();
  });

  test('face-down placements never pop up (no hidden-info leak)', () => {
    const onGuard = { type: 'place-on-guard', player: 'p2', cardInstanceId: 'p2-27' } as unknown as GameAction;
    expect(playedCardDefIdForPopup(onGuard, 'p1', lookup, pool)).toBeNull();
  });

  test('unknown card identity does not pop up', () => {
    const other = { ...riskyBlow, cardInstanceId: 'p2-99' } as unknown as GameAction;
    expect(playedCardDefIdForPopup(other, 'p1', lookup, pool)).toBeNull();
  });
});
