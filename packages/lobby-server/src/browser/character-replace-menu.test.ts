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
 *
 * Bug 02c29db58cf2aa76: with Folco Boffin (dm-180) at Rivendell and Sam
 * Gamgee (tw-180) in hand, the engine offered both a normal `play-character`
 * and a `discard-to-recruit`, but the renderer's play-character branch took
 * precedence and the recruit was unreachable. The hand card now opens a menu
 * offering both choices.
 */

import './test-dom-bootstrap.js'; // must precede the render-hand import (load-time window access)
import { describe, test, expect } from 'vitest';
import { loadCardPool } from '@meccg/shared';
import type { CardDefinitionId, CardInstanceId, GameAction, PlayerId } from '@meccg/shared';
import { characterReplaceMenuItems, discardOnlyChoices, playOrReplaceCharacterMenuItems } from './render-hand.js';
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

describe('a hand character that can be played normally or replace an in-play character', () => {
  const FOLCO = 'p1-152' as CardInstanceId;
  const SAM = 'p1-153' as CardInstanceId;
  const recruitAction: GameAction = {
    type: 'discard-to-recruit',
    player: PLAYER,
    characterId: FOLCO,
    cardInstanceId: SAM,
  } as GameAction;

  test('Sam Gamgee in hand offers both normal play and replacing Folco Boffin', () => {
    setCachedInstanceLookup((id: CardInstanceId): CardDefinitionId | undefined =>
      id === FOLCO ? ('dm-180' as CardDefinitionId)
        : id === SAM ? ('tw-180' as CardDefinitionId)
          : undefined);
    const dispatched: GameAction[] = [];
    let playedNormally = 0;

    const items = playOrReplaceCharacterMenuItems(
      'Sam Gamgee', () => { playedNormally++; }, [recruitAction], a => dispatched.push(a), pool,
    );

    expect(items.map(i => i.label)).toEqual([
      'Play Sam Gamgee to a company',
      'Replace Folco Boffin (discarded)',
    ]);
    items[0].onClick?.();
    expect(playedNormally).toBe(1);
    expect(dispatched).toEqual([]);
    items[1].onClick?.();
    expect(dispatched).toEqual([recruitAction]);
  });
});

describe('a hand character that can replace an in-play character or be discarded at end of turn', () => {
  const FOLCO = 'p1-152' as CardInstanceId;
  const BILBO = 'p1-154' as CardInstanceId;
  const recruitAction: GameAction = {
    type: 'discard-to-recruit',
    player: PLAYER,
    characterId: FOLCO,
    cardInstanceId: BILBO,
  } as GameAction;
  const discardAction: GameAction = { type: 'discard-card', player: PLAYER, cardInstanceId: BILBO } as GameAction;

  test('Bilbo in hand during the end-of-turn discard step offers replacing Folco Boffin and discarding', () => {
    setCachedInstanceLookup((id: CardInstanceId): CardDefinitionId | undefined =>
      id === FOLCO ? ('dm-180' as CardDefinitionId)
        : id === BILBO ? ('tw-131' as CardDefinitionId)
          : undefined);
    const dispatched: GameAction[] = [];
    const onAction = (a: GameAction): void => { dispatched.push(a); };

    const extra = discardOnlyChoices(discardAction, undefined)
      .map(c => ({ label: c.label, onClick: () => onAction(c.action) }));
    const items = characterReplaceMenuItems([recruitAction], onAction, pool, extra);

    expect(items.map(i => i.label)).toEqual(['Replace Folco Boffin (discarded)', 'Discard']);
    items[0].onClick?.();
    items[1].onClick?.();
    expect(dispatched).toEqual([recruitAction, discardAction]);
  });
});
