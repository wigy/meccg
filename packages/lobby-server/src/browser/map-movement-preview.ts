/**
 * @module map-movement-preview
 *
 * "Possible moves" layer for the full-screen map.
 *
 * The server attaches an informational movement preview to the owning
 * player's view (`view.self.movementPreview`, computed by the engine's
 * `computeCompanyMovementPreview` — the same reachability rules that produce
 * `plan-movement` actions). This module turns that preview into map markers
 * so the player can see where a company could go next Organization phase
 * from any phase of the game, e.g. while choosing what to discard at the end
 * of the turn.
 *
 * The client never re-derives reachability: it only places the destinations
 * the server listed. A marker is clickable only when a viable `plan-movement`
 * action for exactly that company and site instance exists right now; in
 * every other phase it is purely informational.
 */

import type {
  PlayerView,
  CardDefinition,
  CompanyMovementPreview,
  MovementPreviewEntry,
  GameAction,
} from '@meccg/shared';
import { isSiteCard } from '@meccg/shared';
import { getCoordinates } from './map-coordinates.js';
import { isOnCurrentLevel } from './map-mode.js';

/** `localStorage` key remembering whether the "Possible moves" layer is on. */
const POSSIBLE_MOVES_STORAGE_KEY = 'meccg-map-possible-moves';

/** Caption shown with the layer — the preview is a forecast, not a promise. */
export const POSSIBLE_MOVES_CAPTION = 'Possible moves next Organization phase (as things stand now)';

/** Whether the "Possible moves" layer is enabled (default: on). */
export function getPossibleMovesPreference(): boolean {
  try {
    return localStorage.getItem(POSSIBLE_MOVES_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Remember whether the "Possible moves" layer is enabled. */
export function setPossibleMovesPreference(on: boolean): void {
  try { localStorage.setItem(POSSIBLE_MOVES_STORAGE_KEY, on ? 'on' : 'off'); } catch { /* storage unavailable */ }
}

/** A preview destination resolved to a map position. */
export interface PlacedPreviewDestination {
  /** The server-provided preview entry. */
  readonly entry: MovementPreviewEntry;
  /** The destination site's definition. */
  readonly def: CardDefinition;
  /** Map position as `[x, y]` fractions of the map image. */
  readonly coords: [number, number];
  /** True when placed at the region centroid because the site has no own coordinates. */
  readonly approximate: boolean;
  /** The viable `plan-movement` action for this destination, if one exists right now. */
  readonly action: GameAction | null;
}

/**
 * Resolve the focused company's preview entries to map positions: the site's
 * own coordinates, else its region's centroid. Entries with neither are
 * dropped (they are still listed in the card-grid movement viewer during
 * Organization). Each placement carries the matching viable `plan-movement`
 * action when one exists, so callers can make exactly those markers clickable.
 */
export function placePreviewDestinations(
  view: PlayerView,
  companyId: string,
  cardPool: Readonly<Record<string, CardDefinition>>,
): PlacedPreviewDestination[] {
  const preview = view.self.movementPreview?.[companyId];
  if (!preview) return [];
  const placed: PlacedPreviewDestination[] = [];
  for (const entry of preview.destinations) {
    const def = cardPool[entry.siteDefinitionId as string];
    if (!def) continue;
    const own = getCoordinates(def.name);
    const regionCoords = !own && isSiteCard(def) ? getCoordinates(def.region) : null;
    const coords = own ?? regionCoords;
    if (!coords) continue;
    const match = view.legalActions.find(ea => ea.viable
      && ea.action.type === 'plan-movement'
      && (ea.action.companyId as string) === companyId
      && ea.action.destinationSite === entry.instanceId);
    placed.push({ entry, def, coords, approximate: !own, action: match?.action ?? null });
  }
  return placed;
}

/** Human-readable label for how a previewed destination would be reached. */
export function movementPreviewLabel(entry: MovementPreviewEntry): string {
  switch (entry.movementType) {
    case 'starter': return 'starter movement';
    case 'region': return entry.regionDistance !== undefined
      ? `region movement, ${entry.regionDistance} region${entry.regionDistance === 1 ? '' : 's'}`
      : 'region movement';
    case 'under-deeps': return 'Under-deeps movement';
    case 'special': return 'special movement';
  }
}

/**
 * Build the "Possible moves" layer for one company: a caption explaining
 * the forecast (plus the server's note when the company is currently barred
 * from moving) and one marker per placed destination.
 *
 * @param onChoose - Called with the `plan-movement` action when a clickable
 * marker is chosen. When omitted, every marker is informational.
 * @returns The layer, or null when the company has no preview.
 */
export function buildPossibleMovesLayer(
  view: PlayerView,
  companyId: string,
  companyName: string,
  cardPool: Readonly<Record<string, CardDefinition>>,
  onChoose?: (action: GameAction) => void,
): HTMLElement | null {
  const preview: CompanyMovementPreview | undefined = view.self.movementPreview?.[companyId];
  if (!preview) return null;

  const layer = document.createElement('div');
  layer.className = 'map-possible-moves';

  const caption = document.createElement('div');
  caption.className = 'map-possible-moves-caption';
  const count = preview.destinations.length;
  caption.textContent = `${companyName}: ${count} ${POSSIBLE_MOVES_CAPTION}`
    + (preview.note ? ` — currently blocked: ${preview.note}` : '');
  layer.appendChild(caption);

  for (const p of placePreviewDestinations(view, companyId, cardPool)) {
    const marker = document.createElement('button');
    const siteType = isSiteCard(p.def) ? p.def.siteType : 'site';
    marker.className = `map-possible-move map-possible-move--${p.entry.movementType} map-site-marker--${siteType}`;
    if (p.approximate) marker.classList.add('map-possible-move--approximate');
    if (!isOnCurrentLevel(p.def.name, p.def as { keywords?: readonly string[] })) marker.classList.add('map-dot--other-level');
    marker.style.left = `${p.coords[0] * 100}%`;
    marker.style.top = `${p.coords[1] * 100}%`;
    marker.dataset.instanceId = p.entry.instanceId as string;
    marker.dataset.siteName = p.def.name;

    const tooltip = document.createElement('div');
    tooltip.className = 'map-dot-tooltip';
    const region = isSiteCard(p.def) ? ` in ${p.def.region}` : '';
    tooltip.textContent = `${p.def.name} — ${siteType.replace(/-/g, ' ')}${region} (${movementPreviewLabel(p.entry)})`
      + (p.entry.source === 'in-play' ? ' — site already in play' : '');
    marker.appendChild(tooltip);

    const action = p.action;
    if (action && onChoose) {
      marker.classList.add('map-possible-move--selectable');
      marker.addEventListener('click', (e) => {
        e.stopPropagation();
        onChoose(action);
      });
    } else {
      marker.disabled = true;
    }
    layer.appendChild(marker);
  }

  return layer;
}
