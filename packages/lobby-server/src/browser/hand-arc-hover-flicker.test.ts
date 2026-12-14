import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Regression test for bug report 0c64b6c051c041e0 (game mx9ch6we-xn1pzu,
 * seq 593 — combat strike assignment with an 11-card hand): "When pressing
 * continue or pass, some group of cards from the right flash up and down
 * again and again".
 *
 * Root cause: a large hand is scaled to 90vw (fitHandArc) inside the 80vw
 * #hand-arc, and the outer cards are rotated outward, so the rightmost cards
 * stick out past the idle hover catch zone (10vw–90vw) into the bottom-right
 * corner where the pass/combat buttons live. With the cursor on a tucked
 * outer card there, the arc rises, the card slides away from the cursor,
 * :hover is lost, the arc drops back under the cursor — an endless loop.
 *
 * Fix: the catch zone spans the full viewport width while the hand is raised,
 * and the action panel / own deck box sit above the raised arc so they stay
 * clickable. jsdom computes no layout, so this asserts against the stylesheet
 * (same pattern as combat-hand-catch-zone-click.test.ts).
 */
describe('raised hand arc does not flicker at the screen edges', () => {
  const css = readFileSync(resolve(__dirname, '../../public/style.css'), 'utf8');

  function ruleBlock(selector: string): string {
    const start = css.indexOf(`${selector} {`);
    expect(start, `selector ${selector} not found in style.css`).toBeGreaterThanOrEqual(0);
    return css.slice(start, css.indexOf('}', start) + 1);
  }

  it('widens the catch zone to the full viewport width while hovered/peeked', () => {
    const block = ruleBlock('#hand-arc:hover::before,\n#hand-arc.kbd-peek::before');
    expect(block).toMatch(/left:\s*0\s*;/);
    expect(block).toMatch(/right:\s*0\s*;/);
    // Must come after the base catch-zone rule (equal specificity, later wins).
    expect(css.indexOf('#hand-arc:hover::before,\n')).toBeGreaterThan(css.indexOf('#hand-arc:not(:empty)::before {'));
  });

  it('keeps the action button panel above the raised hand arc', () => {
    expect(ruleBlock('#visual-panel')).toMatch(/z-index:\s*calc\(var\(--z-hover\)\s*\+\s*1\)\s*;/);
  });

  it('keeps the own deck box above the raised hand arc', () => {
    expect(ruleBlock('.deck-box--self')).toMatch(/z-index:\s*calc\(var\(--z-hover\)\s*\+\s*1\)\s*;/);
  });
});
