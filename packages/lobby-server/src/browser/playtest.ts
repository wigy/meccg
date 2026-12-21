/**
 * @module playtest
 *
 * "Playtest vs AI" from the deck editor: make a deck the current deck, switch
 * to the lobby and start a Heuristic-AI game with it. The game launch itself
 * lives in `app.ts` (`launchAiGame`), which registers it on `window.__meccg` (shared across bundles) so the editor
 * bundle does not import `app.ts` (circular) or click a lobby button.
 */

import './app-state.js';
import { selectDeck } from './deck-browser.js';
import { showAlert } from './dialog.js';


/**
 * Select `deckId` as the current deck, show the lobby, then start the
 * Heuristic-AI game. Shows an alert and does nothing more when no launcher
 * has been registered.
 */
export async function playtestDeck(deckId: string): Promise<void> {
  const launcher = window.__meccg?.playtestLauncher;
  if (!launcher) {
    await showAlert('Playtest is not available right now');
    return;
  }
  await selectDeck(deckId);
  document.getElementById('nav-lobby')?.click();
  await launcher();
}
