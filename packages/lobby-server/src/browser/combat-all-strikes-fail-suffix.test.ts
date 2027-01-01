import { describe, it, expect } from 'vitest';
import { withAllStrikesFailSuffix } from './combat-all-strikes-fail-suffix.js';
import { withDetainmentSuffix } from './combat-detainment-suffix.js';

/**
 * Regression test for the combat situation banner (game myace4x0-tkf5w7,
 * seq 1591+): True Fána (tw-354) was cast by Saruman (tw-181) against the
 * 4-strike, prowess-7 automatic attack of Nûrniag Camp (as-140). The roll
 * succeeded and the state had `combat.forcedStrikeDefeat: true`, but the
 * banner read exactly like a normal strike assignment, so the player could
 * not tell that every strike of the attack would fail.
 */
describe('withAllStrikesFailSuffix', () => {
  const text = 'Assign 4 strikes at 7 prowess — Your turn • 0 assigned, 4 remaining';

  it('appends an All strikes fail marker when every strike is forced to fail', () => {
    expect(withAllStrikesFailSuffix(text, true)).toBe(`${text} (All strikes fail)`);
  });

  it('leaves the banner text unchanged for a normal attack', () => {
    expect(withAllStrikesFailSuffix(text, false)).toBe(text);
  });

  it('puts the Detainment marker after the All strikes fail marker', () => {
    expect(withDetainmentSuffix(withAllStrikesFailSuffix(text, true), true))
      .toBe(`${text} (All strikes fail) (Detainment)`);
  });
});
