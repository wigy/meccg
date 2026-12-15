/**
 * @module map-open
 *
 * Opens (or closes) the full-screen map for the live game with the End key
 * (`keyboard-shortcuts.ts`). Uses the last rendered view, the focused company
 * and the last action callback, so the map works in every phase — including
 * the end-of-turn discard, where players want to check where their companies
 * could go before choosing what to discard.
 */

import { openFullMap } from './map-fullscreen.js';
import { openMovementMap } from './map-site-picker.js';
import { getLastView, getLastCardPool, getLastOnAction, getFocusedCompanyId, setFocusedCompanyId, setSavedFocusedCompanyId, rerender } from './company-view-state.js';
import { areCoordinatesLoaded } from './map-coordinates.js';

/**
 * Toggle the full-screen game map. Closes it when already open; otherwise
 * opens it on the focused company.
 *
 * @returns True when the map was opened or closed, false when it cannot be
 * shown yet (no view rendered or map coordinates still loading).
 */
export function toggleGameMap(): boolean {
  const existing = document.querySelector<HTMLElement>('.map-fullscreen-overlay');
  if (existing) {
    existing.querySelector<HTMLButtonElement>('.map-fullscreen-close')?.click();
    return true;
  }
  const view = getLastView();
  const pool = getLastCardPool();
  const onAction = getLastOnAction();
  if (!view || !pool || !areCoordinatesLoaded()) return false;
  const focusedId = getFocusedCompanyId();
  const selfIdx = focusedId ? view.self.companies.findIndex(c => c.id === focusedId) : 0;
  openFullMap(view, selfIdx < 0 ? 0 : selfIdx, pool, (idx) => {
    setFocusedCompanyId(view.self.companies[idx]?.id ?? null);
    setSavedFocusedCompanyId(view.self.companies[idx]?.id ?? null);
    rerender();
  }, onAction ? (companyId) => openMovementMap(view, pool, companyId, onAction) : undefined,
  onAction ?? undefined);
  return true;
}
