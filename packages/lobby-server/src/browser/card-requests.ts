/**
 * @module card-requests
 *
 * Requests to the AI about single cards, shared by the deck editor and the
 * Sealed page: which ones are still open, and asking for a certification.
 */

import { appState } from './app-state.js';
import { apiGet, apiSend } from './api.js';
import { showAlert } from './dialog.js';

/** The parts of a sent mail that tell which card it is about. */
interface SentMail { topic: string; status: string; keywords: Record<string, string> }

/** Reload the player's open card and certification requests from the sent mails. */
export async function loadOpenCardRequests(): Promise<void> {
  const r = await apiGet<{ messages: SentMail[] }>('/api/mail/sent');
  appState.requestedCards = new Set<string>();
  appState.requestedCertifications = new Set<string>();
  if (!r.ok) return;
  for (const msg of r.data.messages) {
    // A request is still "pending" (its card/cert chip stays marked) until it
    // reaches a terminal state. `processed` means the work is done and its PR
    // is awaiting a merge/close decision; `success`/`failed` are the final
    // verdicts, and `declined` one nobody will work on — none of these should
    // re-mark the card as still-requested.
    const pending = !['processed', 'success', 'failed', 'declined'].includes(msg.status);
    if (pending && msg.topic === 'card-request' && msg.keywords.deckId && msg.keywords.cardName) {
      appState.requestedCards.add(`${msg.keywords.deckId}:${msg.keywords.cardName}`);
    }
    if (pending && msg.topic === 'certification-request' && msg.keywords.cardId) {
      appState.requestedCertifications.add(msg.keywords.cardId);
    }
  }
}

/**
 * Ask for the certification of a card. The card counts as requested at once;
 * `refresh` redraws its buttons then, and again if the request fails.
 */
export async function requestCertification(cardId: string, refresh: () => void): Promise<void> {
  if (appState.requestedCertifications.has(cardId)) return;
  appState.requestedCertifications.add(cardId);
  refresh();
  const r = await apiSend('/api/certification-requests', 'POST', { cardId });
  if (r.ok) return;
  appState.requestedCertifications.delete(cardId);
  refresh();
  await showAlert(r.error ?? 'Certification request failed');
}
