/**
 * @module playtest
 *
 * "Playtest vs AI" from the deck editor: make a deck the current deck, switch
 * to the lobby and start a Heuristic-AI game with it. The game launch itself
 * lives in `app.ts` (`launchAiGame`), which registers it here so the editor
 * bundle does not import `app.ts` (circular) or click a lobby button.
 */

import { selectDeck } from './deck-browser.js';
import { showAlert } from './dialog.js';

let launcher: (() => void | Promise<void>) | null = null;

/** Register the function that starts the Heuristic-AI game from the lobby. */
export function registerPlaytestLauncher(fn: () => void | Promise<void>): void {
  launcher = fn;
}

/**
 * Select `deckId` as the current deck, show the lobby, then start the
 * Heuristic-AI game. Shows an alert and does nothing more when no launcher
 * has been registered.
 */
export async function playtestDeck(deckId: string): Promise<void> {
  if (!launcher) {
    await showAlert('Playtest is not available right now');
    return;
  }
  await selectDeck(deckId);
  document.getElementById('nav-lobby')?.click();
  await launcher();
}
