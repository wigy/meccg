/**
 * @module character-replace-menu.test
 *
 * Bug 14ba4885540d9e1f: with Strider (ba-1) in play and Aragorn II (tw-120)
 * in hand, the engine offered a `manifestation-swap` action during the
 * organization phase (CRF 22, Strider: "His replacement ability can be done
 * at any time that a normal resource could be played"), but the browser hand
 * renderer had no handler for it — Aragorn II showed dimmed with only the
 * non-viable play-character reason, so the player could not bring him in
 * to play Paths of the Dead. Clicking the hand card now opens a menu naming
 * the character being replaced.
 */

import './test-dom-bootstrap.js'; // must precede the render-hand import (load-time window access)
import { describe, test, expect } from 'vitest';
import { loadCardPool } from '@meccg/shared';
import type { CardDefinitionId, CardInstanceId, GameAction, PlayerId } from '@meccg/shared';
import { characterReplaceMenuItems } from './render-hand.js';
import { setCachedInstanceLookup } from './render-text-format.js';

const pool = loadCardPool();

const PLAYER = 'p1' as PlayerId;
const STRIDER = 'p1-201' as CardInstanceId;
const ARAGORN = 'p1-190' as CardInstanceId;

const swapAction: GameAction = {
  type: 'manifestation-swap',
  player: PLAYER,
  characterId: STRIDER,
  cardInstanceId: ARAGORN,
} as GameAction;

describe('a hand character that can replace an in-play manifestation', () => {
  test('Aragorn II in hand offers replacing Strider and dispatches the swap', () => {
    setCachedInstanceLookup((id: CardInstanceId): CardDefinitionId | undefined =>
      id === STRIDER ? ('ba-1' as CardDefinitionId)
        : id === ARAGORN ? ('tw-120' as CardDefinitionId)
          : undefined);
    const dispatched: GameAction[] = [];

    const items = characterReplaceMenuItems([swapAction], a => dispatched.push(a), pool);

    expect(items).toHaveLength(1);
    expect(items[0].label).toBe('Replace Strider (removed from the game)');
    items[0].onClick?.();
    expect(dispatched).toEqual([swapAction]);
  });
});
