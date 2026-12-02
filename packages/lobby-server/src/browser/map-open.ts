/**
 * @module map-open
 *
 * Opens (or closes) the full-screen map for the live game from anywhere in
 * the UI: the End key (`keyboard-shortcuts.ts`) and the "Map" button shown
 * while a discard choice is pending (`render-instructions.ts`). Both use the
 * last rendered view, the focused company and the last action callback, so
 * the map works in every phase — including the end-of-turn discard, where
 * players want to check where their companies could go before choosing what
 * to discard.
 */

import { openFullMap } from './map-fullscreen.js';
import { openMovementMap } from './map-site-picker.js';
import { getLastView, getLastCardPool, getLastOnAction, getFocusedCompanyId, setFocusedCompanyId, setSavedFocusedCompanyId, rerender } from './company-view-state.js';
import { areCoordinatesLoaded } from './map-coordinates.js';

/**
 * Toggle the full-screen game map. Closes it when already open; otherwise
 * opens it on the focused company.
 *
 * @param showPossibleMoves - Force the "Possible moves" layer on.
 * @returns True when the map was opened or closed, false when it cannot be
 * shown yet (no view rendered or map coordinates still loading).
 */
export function toggleGameMap(showPossibleMoves = false): boolean {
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
  onAction ?? undefined, showPossibleMoves);
  return true;
}
