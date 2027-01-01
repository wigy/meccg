import { describe, it, expect } from 'vitest';
import type { GameAction, PlayerId, CardInstanceId } from '@meccg/shared';
import { otherCompanyCancelAttackActions } from './cancel-attack-targets.js';
import { otherCompanyCancelAttackLabel } from './combat-button-label.js';

/**
 * Regression tests for the button of a tap-to-cancel ability hosted in a
 * company other than the attacked one.
 *
 * Bug report (game my8smvnx-u9sd4f, seq 350): Adûnaphel the Ringwraith (le-50,
 * p1-0) stood untapped alone at Dol Guldur, a Darkhaven, while Barrow-wight
 * attacked her player's other company on the move. The engine offered her
 * `anyCompany` cancel-attack in the pre-assignment window, but the combat
 * arena only draws the attacked company, so the action had no click target
 * and the defender could only Pass.
 */
describe('otherCompanyCancelAttackActions', () => {
  const P1 = 'p1' as PlayerId;
  const id = (s: string) => s as CardInstanceId;

  const attackedIds = new Set(['p1-99', 'p1-110', 'p1-109', 'p1-101', 'p1-4', 'p1-103']);
  const ownIds = new Set([...attackedIds, 'p1-0', 'p1-8']);

  const adunaphelCancel: GameAction = { type: 'cancel-attack', player: P1, cardInstanceId: id('p1-0') };

  it('returns the cancel-attack of Adûnaphel in another company (reported case)', () => {
    const actions: GameAction[] = [{ type: 'pass', player: P1 }, adunaphelCancel];
    expect(otherCompanyCancelAttackActions(actions, attackedIds, ownIds)).toEqual([adunaphelCancel]);
  });

  it('excludes a cancel-attack hosted in the attacked company (e.g. Torque of Hues)', () => {
    const torque: GameAction = { type: 'cancel-attack', player: P1, cardInstanceId: id('p1-103') };
    expect(otherCompanyCancelAttackActions([torque], attackedIds, ownIds)).toEqual([]);
  });

  it('excludes hand-card cancels, free-later-cancel and non-cancel actions', () => {
    const actions: GameAction[] = [
      { type: 'cancel-attack', player: P1, cardInstanceId: id('p1-200') },
      { type: 'cancel-attack', player: P1, cardInstanceId: id('p1-0'), scoutInstanceId: id('p1-0') },
      { type: 'cancel-attack', player: P1, cardInstanceId: id('p1-0'), targetCharacterId: id('p1-0') },
      { type: 'cancel-attack', player: P1, cardInstanceId: id('p1-0'), mode: 'free-later-cancel' },
      { type: 'pass', player: P1 },
      { type: 'haven-join-attack', player: P1, characterId: id('p1-0') } as GameAction,
    ];
    expect(otherCompanyCancelAttackActions(actions, attackedIds, ownIds)).toEqual([]);
  });
});

describe('otherCompanyCancelAttackLabel', () => {
  it('names the card that taps', () => {
    expect(otherCompanyCancelAttackLabel('Adûnaphel the Ringwraith')).toBe('Cancel Attack (tap Adûnaphel the Ringwraith)');
  });
});
