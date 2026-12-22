/**
 * @module puzzle-banner.test
 *
 * The in-game puzzle banner: the action budget while the puzzle runs, the
 * solved and failed results, and the Retry and Back to puzzles buttons.
 * Uses the hand-rolled DOM stub pattern of `scenarios-page.test.ts`.
 */

import './test-dom-bootstrap.js'; // must precede the puzzle-banner import
import { describe, test, expect, beforeEach, vi } from 'vitest';
import {
  clearPuzzleBanner, setPuzzleBannerCallbacks, setPuzzleProgress, setPuzzleResult,
} from './puzzle-banner.js';

class StubButton {
  private listeners: (() => void)[] = [];
  addEventListener(_type: string, cb: () => void): void { this.listeners.push(cb); }
  click(): void { for (const cb of this.listeners) cb(); }
}

class StubBanner {
  private html = '';
  hiddenClass = true;
  buttons: Record<string, StubButton> = {};
  classList = {
    add: (c: string): void => { if (c === 'hidden') this.hiddenClass = true; },
    remove: (c: string): void => { if (c === 'hidden') this.hiddenClass = false; },
  };
  get innerHTML(): string { return this.html; }
  set innerHTML(value: string) {
    this.html = value;
    this.buttons = {};
    for (const m of value.matchAll(/<button class="([^"]*)"/g)) this.buttons[m[1]] = new StubButton();
  }
  querySelector(selector: string): StubButton | null { return this.buttons[selector.slice(1)] ?? null; }
}

let banner: StubBanner;
const retry = vi.fn();
const back = vi.fn();

beforeEach(() => {
  banner = new StubBanner();
  (globalThis as unknown as { document: unknown }).document = {
    getElementById: (id: string) => (id === 'puzzle-banner' ? banner : null),
  };
  retry.mockReset();
  back.mockReset();
  setPuzzleBannerCallbacks(retry, back);
  clearPuzzleBanner();
});

describe('puzzle banner', () => {
  test('is hidden when there is no puzzle', () => {
    expect(banner.hiddenClass).toBe(true);
    expect(banner.innerHTML).toBe('');
  });

  test('shows the action budget while the puzzle runs, without buttons', () => {
    setPuzzleProgress({ scenarioId: 'reach-the-pass', actions: 3, maxActions: 5 });
    expect(banner.hiddenClass).toBe(false);
    expect(banner.innerHTML).toContain('Actions: 3 / 5');
    expect(banner.innerHTML).not.toContain('Retry');
  });

  test('shows only the count for a puzzle without a budget', () => {
    setPuzzleProgress({ scenarioId: 'x', actions: 2 });
    expect(banner.innerHTML).toContain('Actions: 2');
    expect(banner.innerHTML).not.toContain('Actions: 2 /');
  });

  test('shows the solved banner with Retry and Back to puzzles', () => {
    setPuzzleProgress({ scenarioId: 'reach-the-pass', actions: 6, maxActions: 7 });
    setPuzzleResult({ scenarioId: 'reach-the-pass', outcome: 'solved', actions: 7 });
    expect(banner.innerHTML).toContain('Solved in 7 actions');
    expect(banner.innerHTML).toContain('Retry');
    expect(banner.innerHTML).toContain('Back to puzzles');
    expect(banner.innerHTML).not.toContain('Actions: ');
  });

  test('uses the singular for one action', () => {
    setPuzzleResult({ scenarioId: 'x', outcome: 'solved', actions: 1 });
    expect(banner.innerHTML).toContain('Solved in 1 action<');
  });

  test('shows the failed banner with its reason', () => {
    setPuzzleResult({ scenarioId: 'survive-the-strike', outcome: 'failed', actions: 15, reason: 'more than 14 actions used' });
    expect(banner.innerHTML).toContain('Failed: more than 14 actions used');
    expect(banner.innerHTML).toContain('puzzle-banner-failed');
  });

  test('escapes the reason', () => {
    setPuzzleResult({ scenarioId: 'x', outcome: 'failed', actions: 1, reason: '<b>x</b>' });
    expect(banner.innerHTML).not.toContain('<b>x</b>');
  });

  test('a later progress message does not replace a result', () => {
    setPuzzleResult({ scenarioId: 'x', outcome: 'solved', actions: 4 });
    setPuzzleProgress({ scenarioId: 'x', actions: 4, maxActions: 5 });
    expect(banner.innerHTML).toContain('Solved in 4 actions');
  });

  test('Retry restarts the same scenario and Back to puzzles leaves', () => {
    setPuzzleResult({ scenarioId: 'corruption-check', outcome: 'failed', actions: 3, reason: 'a character was lost' });
    banner.querySelector('.puzzle-retry-btn')!.click();
    expect(retry).toHaveBeenCalledWith('corruption-check');
    banner.querySelector('.puzzle-back-btn')!.click();
    expect(back).toHaveBeenCalledTimes(1);
  });

  test('clearing hides the banner', () => {
    setPuzzleResult({ scenarioId: 'x', outcome: 'solved', actions: 4 });
    clearPuzzleBanner();
    expect(banner.hiddenClass).toBe(true);
  });
});
