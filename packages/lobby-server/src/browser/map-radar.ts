/**
 * @module map-radar
 *
 * Renders the minimap radar widget shown in the single-company view.
 *
 * The radar is a compact fixed-size element showing the Middle-Earth map
 * with coloured dots for all companies:
 * - Active company: gold dot with a pulse animation
 * - Other own companies: grey dots
 * - Opponent companies: red dots
 *
 * When the active company is at an Under-deeps site, the radar renders the
 * Under-deeps schematic instead of the surface map. A small indicator in the
 * top-left corner shows the cave symbol (⛏) to signal the underground layer.
 *
 * If a self company has a declared `destinationSite` (during Organization
 * phase), a small green destination dot is shown at the destination's
 * coordinates alongside the company's current-site dot.
 *
 * Clicking the radar fires the custom `map-radar-click` event on the element,
 * which is picked up by the company-views wiring to open the full map overlay.
 *
 * The radar is not shown when the active company has no site (guards against
 * the null-currentSite case that can occur during setup).
 */

import type { PlayerView, CardDefinition } from '@meccg/shared';
import { getMapMode } from './map-mode.js';
import { appendMapMarkers, buildMovementLinesLayer } from './map-markers.js';

/** Index into the combined list of all companies (self first, then opponent). */
export type CompanyIndex = number;

/**
 * Create the minimap radar widget for the single-company view.
 *
 * @param view - The current player's view.
 * @param activeCompanyIndex - The index of the active company in `view.self.companies`.
 * @param cardPool - The full card definition pool for name lookups.
 * @returns A `<div class="map-radar">` element, or null if the active company has no site.
 */
export function createRadar(
  view: PlayerView,
  activeCompanyIndex: number,
  cardPool: Readonly<Record<string, CardDefinition>>,
  activeOpponentIndex?: number,
): HTMLElement | null {
  const activeCompany = view.self.companies[activeCompanyIndex];
  const hasAnySelfSite = view.self.companies.some(c => c.currentSite);
  const hasAnyAgent = view.self.agents.length > 0 || view.opponent.agents.some(a => a.revealed);
  if (!activeCompany?.currentSite && !hasAnySelfSite && !hasAnyAgent) return null;

  const mode = getMapMode();

  const radar = document.createElement('div');
  // Stable id: the guided tutorial's 'map' pointer anchor attaches here.
  radar.id = 'map-radar';
  radar.className = mode === 'under-deeps' ? 'map-radar map-radar--under-deeps-mode' : 'map-radar';
  radar.title = 'Click to open full map';

  // Map background image
  const mapBg = document.createElement('div');
  mapBg.className = 'map-bg';
  radar.appendChild(mapBg);

  // Movement lines SVG layer (drawn behind the dots)
  const moveLines = buildMovementLinesLayer(view, cardPool, '1');
  if (moveLines) radar.appendChild(moveLines);

  // Dot container — overlaid on the map background
  const dotsLayer = document.createElement('div');
  dotsLayer.className = 'map-dots';
  radar.appendChild(dotsLayer);

  appendMapMarkers(dotsLayer, view, cardPool, { variant: 'radar', activeCompanyIndex, activeOpponentIndex });

  // Clicking the radar fires a custom event
  radar.addEventListener('click', () => {
    radar.dispatchEvent(new CustomEvent('map-radar-click', { bubbles: true }));
  });

  return radar;
}
