/**
 * @module cards-in-play-row-fit.test
 *
 * Regression test for bug report 3a00432232c6fd97 (game mx8xghms-fwaoie,
 * turn 16, movement/hazard phase, state 753): "I cant see all my permanent
 * events, or minor items."
 *
 * At the reported state the reporter had 34 entries in `cardsInPlay` (dragon
 * "at Home" manifestations, Ungoliant events, three Armory cards holding
 * set-aside minor items, Crown of Flowers, permanent-event Nazgûl, …) and the
 * opponent another 6. `renderCardsInPlayRow` laid them all out on a single
 * non-wrapping, centred flex line at a fixed `--company-scale` of 0.6, so the
 * row ran off both edges of the screen and the outer cards could not be seen.
 * The row scale must now shrink so every card fits the viewport width.
 */

import './test-dom-bootstrap.js'; // must precede the company-block import (load-time window access)
import { describe, test, expect } from 'vitest';
import { cardsInPlayRowScale } from './company-block.js';

const CARD_ASPECT = 420 / 587;

/** Total row width in px at the given scale, mirroring the CSS paddings/gaps. */
function rowWidth(scale: number, cards: number, groups: number, vh: number): number {
  const cardW = vh * 0.24 * scale * CARD_ASPECT;
  return cards * cardW + 16 * (2 + 1.6 * groups + 1.5 * (groups - 1) + 0.4 * (cards - groups));
}

describe('cards-in-play row shrink-to-fit', () => {
  test('keeps the default 0.6 scale when only a few cards are in play', () => {
    expect(cardsInPlayRowScale(4, 2, 1920, 1080)).toBe(0.6);
  });

  test('shrinks so the 40 cards from the reported game fit a 1920x1080 viewport', () => {
    const scale = cardsInPlayRowScale(40, 2, 1920, 1080);
    expect(scale).toBeLessThan(0.6);
    expect(scale).toBeGreaterThanOrEqual(0.15);
    expect(rowWidth(scale, 40, 2, 1080)).toBeLessThanOrEqual(1920);
    // At the old fixed scale the row overflowed the screen.
    expect(rowWidth(0.6, 40, 2, 1080)).toBeGreaterThan(1920);
  });

  test('never shrinks below the minimum scale (the row wraps instead)', () => {
    expect(cardsInPlayRowScale(200, 2, 800, 1080)).toBe(0.15);
  });
});
