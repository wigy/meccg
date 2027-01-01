import { describe, it, expect } from 'vitest';
import { assignProwessText } from './combat-later-attacks-suffix.js';

/**
 * Regression test for the strike-assignment banner (game myb58y49-izjlk2,
 * seq 285): Black Arrow (tw-494) gives -1 prowess to "any one attack" of
 * Assassin (tw-8, three attacks of one strike each). The engine now applies
 * it to the first attack only, so the banner must show that the later
 * attacks keep their printed prowess.
 */
describe('assignProwessText', () => {
  it('shows the later attacks\' prowess after a current-attack-only modifier', () => {
    const text = assignProwessText({
      strikeProwess: 10,
      multiAttackCount: 3,
      currentAttackOnlyModifiers: { prowess: -1 },
    });
    expect(text).toContain('at 10 prowess (later attacks: 11 prowess)');
  });

  it('adds no hint when there is no current-attack-only modifier', () => {
    const text = assignProwessText({ strikeProwess: 11, multiAttackCount: 3 });
    expect(text).toBe('at 11 prowess');
    expect(text).not.toContain('later attacks');
  });

  it('adds no hint for a single-attack creature', () => {
    const text = assignProwessText({ strikeProwess: 8, currentAttackOnlyModifiers: { prowess: -1 } });
    expect(text).toBe('at 8 prowess');
  });
});
