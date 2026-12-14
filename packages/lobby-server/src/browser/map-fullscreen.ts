/**
 * @module map-fullscreen
 *
 * Full-screen map overlay for the MECCG game UI.
 *
 * Shows the Middle-Earth surface map in two modes — Surface and Under-deeps.
 * The active mode is stored in map-mode.ts and shared with the radar so both
 * always reflect the same layer.
 *
 * In Surface mode the map is shown normally.  In Under-deeps mode the map
 * image is desaturated and darkened with a brownish tint.  In both modes
 * every company dot is rendered at its surface-map coordinates, but dots
 * belonging to the *other* level are rendered at very low opacity so the
 * player's attention is drawn to the current level's companies.
 */

import type {
  PlayerView,
  CardDefinition,
  Company,
  OpponentCompanyView,
  GameAction,
} from '@meccg/shared';
import { getTitleCharacter } from '@meccg/shared';
import { getUnderDeepsCoordinates } from './map-under-deeps.js';
import { getMapMode, setMapMode, type MapMode } from './map-mode.js';
import { appendMapMarkers, buildMovementLinesLayer } from './map-markers.js';
import { buildPossibleMovesLayer, getPossibleMovesPreference, setPossibleMovesPreference } from './map-movement-preview.js';

/**
 * The scaffolding every full-screen map overlay shares — returned by
 * {@link createMapOverlay} so each overlay only has to draw its own markers.
 */
export interface MapOverlay {
  /** The fixed backdrop element appended to `document.body`. */
  readonly overlay: HTMLElement;
  /** The inner panel holding the close button, layer bar and map. */
  readonly inner: HTMLElement;
  /** Close the overlay and detach its Escape key listener. */
  readonly close: () => void;
  /** Redraw the map for the current layer mode (e.g. after a hover change). */
  readonly rerender: () => void;
  /** The layer button bar, so overlays can add their own layer toggles. */
  readonly layerBar: HTMLElement;
}

/**
 * Build the shared full-screen map overlay: backdrop (click outside closes),
 * Escape to close, close button, Surface / Under-deeps layer toggle and the
 * map image. `renderContent` is called with the map container — already
 * holding the map image styled for the current mode — every time the map is
 * (re)drawn, and adds the overlay-specific markers on top.
 *
 * Used by {@link openFullMap} (company overview) and by the movement
 * destination picker (`map-site-picker.ts`).
 *
 * @param renderContent - Draws markers into the map container.
 * @param extraClass - Optional extra class on the backdrop, for per-overlay styling.
 * @param onClose - Called once when the overlay closes, however it was closed.
 */
export function createMapOverlay(
  renderContent: (mapContainer: HTMLElement, mode: MapMode) => void,
  extraClass?: string,
  onClose?: () => void,
): MapOverlay {
  // Backdrop
  const overlay = document.createElement('div');
  overlay.className = extraClass ? `map-fullscreen-overlay ${extraClass}` : 'map-fullscreen-overlay';

  let closed = false;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    onClose?.();
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener('keydown', onKeyDown);

  // Inner container
  const inner = document.createElement('div');
  inner.className = 'map-fullscreen-inner';
  overlay.appendChild(inner);

  // Close button (top-right)
  const closeBtn = document.createElement('button');
  closeBtn.className = 'map-fullscreen-close';
  closeBtn.textContent = '×';
  closeBtn.title = 'Close map';
  closeBtn.addEventListener('click', () => close());
  inner.appendChild(closeBtn);

  // Mode buttons (top-left): Surface | Under-deeps
  const layerBar = document.createElement('div');
  layerBar.className = 'map-layer-bar';

  const surfaceBtn = document.createElement('button');
  surfaceBtn.className = 'map-layer-btn';
  surfaceBtn.textContent = 'Surface';

  const underDeepsBtn = document.createElement('button');
  underDeepsBtn.className = 'map-layer-btn';
  underDeepsBtn.textContent = 'Under-deeps';

  layerBar.appendChild(surfaceBtn);
  layerBar.appendChild(underDeepsBtn);
  inner.appendChild(layerBar);

  // Map container
  const mapContainer = document.createElement('div');
  mapContainer.className = 'map-fullscreen-map';
  inner.appendChild(mapContainer);

  /** Update button active states to match the current mode. */
  const syncButtons = () => {
    const m = getMapMode();
    surfaceBtn.classList.toggle('map-layer-btn--active', m === 'surface');
    underDeepsBtn.classList.toggle('map-layer-btn--active', m === 'under-deeps');
  };

  /** Render the map image and the overlay's markers for the current mode. */
  const renderMap = () => {
    mapContainer.innerHTML = '';
    const mode = getMapMode();

    // Map image — always the surface map image; styled per mode
    const mapImg = document.createElement('img');
    mapImg.src = '/images/map-middle-earth.jpg';
    mapImg.className = mode === 'under-deeps'
      ? 'map-fullscreen-img map-fullscreen-img--under-deeps'
      : 'map-fullscreen-img';
    mapImg.alt = 'Middle-Earth Map';
    mapContainer.appendChild(mapImg);

    // Brownish colour overlay in Under-deeps mode
    if (mode === 'under-deeps') {
      const colorOverlay = document.createElement('div');
      colorOverlay.className = 'map-underdeeps-color-overlay';
      mapContainer.appendChild(colorOverlay);
    }

    renderContent(mapContainer, mode);
  };

  // Initial render
  syncButtons();
  renderMap();

  surfaceBtn.addEventListener('click', () => {
    if (getMapMode() === 'surface') return;
    setMapMode('surface');
    syncButtons();
    renderMap();
  });

  underDeepsBtn.addEventListener('click', () => {
    if (getMapMode() === 'under-deeps') return;
    setMapMode('under-deeps');
    syncButtons();
    renderMap();
  });

  document.body.appendChild(overlay);
  return { overlay, inner, close, rerender: renderMap, layerBar };
}

/**
 * Open the full-screen map overlay.
 *
 * @param view - The current player's view.
 * @param activeCompanyIndex - Index of the currently focused company.
 * @param cardPool - Card definition pool for site name lookups.
 * @param onSelectCompany - Callback with the company index when a dot is clicked.
 * @param onPlanMovement - When given and the focused company may declare
 * movement, a "Plan movement" button is shown that closes this overlay and
 * calls back with the company id (the caller opens the destination picker).
 * @param onAction - When given, a "Possible moves" marker whose destination
 * has a viable `plan-movement` action right now is clickable and sends it.
 * @param forcePossibleMoves - Turn the "Possible moves" layer on (and remember
 * it), e.g. when opened from the discard prompt's Map button.
 */
export function openFullMap(
  view: PlayerView,
  activeCompanyIndex: number,
  cardPool: Readonly<Record<string, CardDefinition>>,
  onSelectCompany: (idx: number) => void,
  onPlanMovement?: (companyId: string) => void,
  onAction?: (action: GameAction) => void,
  forcePossibleMoves = false,
): void {
  if (forcePossibleMoves) setPossibleMovesPreference(true);
  const { inner, close, rerender, layerBar } = createMapOverlay((mapContainer, mode) => {
    // Movement lines (always shown)
    const moveLines = buildMovementLinesLayer(view, cardPool, '0.4');
    if (moveLines) mapContainer.appendChild(moveLines);

    // "Possible moves" for the focused company (server-computed preview),
    // drawn beneath the company dots so those stay clickable.
    const focused = view.self.companies[activeCompanyIndex];
    if (focused && mode === 'surface' && getPossibleMovesPreference()) {
      const layer = buildPossibleMovesLayer(
        view,
        focused.id as string,
        companyLabel(focused, view, cardPool),
        cardPool,
        onAction ? (action) => { close(); onAction(action); } : undefined,
      );
      if (layer) mapContainer.appendChild(layer);
    }

    // Dots layer
    const dotsLayer = document.createElement('div');
    dotsLayer.className = 'map-fullscreen-dots';
    mapContainer.appendChild(dotsLayer);

    appendMapMarkers(dotsLayer, view, cardPool, {
      variant: 'full',
      activeCompanyIndex,
      labelOf: (company) => companyLabel(company, view, cardPool),
      onSelfDot: (dot, idx) => dot.addEventListener('click', (e) => {
        e.stopPropagation();
        close();
        onSelectCompany(idx);
      }),
    });

    // Hidden-agents badge
    const hiddenAgentCount = view.opponent.agents.filter((a) => !a.revealed).length;
    if (hiddenAgentCount > 0) {
      const badge = document.createElement('div');
      badge.className = 'map-hidden-agents-badge';
      badge.textContent = `${hiddenAgentCount} hidden agent${hiddenAgentCount === 1 ? '' : 's'}`;
      mapContainer.appendChild(badge);
    }
  });

  // "Possible moves" layer toggle, persisted like the movement-picker view.
  if (view.self.movementPreview) {
    const movesBtn = document.createElement('button');
    movesBtn.className = 'map-layer-btn map-layer-btn--toggle';
    movesBtn.textContent = 'Possible moves';
    movesBtn.title = 'Show where the focused company could move next Organization phase';
    const syncMovesBtn = () => movesBtn.classList.toggle('map-layer-btn--active', getPossibleMovesPreference());
    syncMovesBtn();
    movesBtn.addEventListener('click', () => {
      setPossibleMovesPreference(!getPossibleMovesPreference());
      syncMovesBtn();
      rerender();
    });
    layerBar.appendChild(movesBtn);
  }

  // "Plan movement" — switch this overlay into the destination picker for
  // the focused company when it may declare movement right now.
  const activeCompany = view.self.companies[activeCompanyIndex];
  if (onPlanMovement && activeCompany && hasViableMovement(view, activeCompany.id as string)) {
    const companyId = activeCompany.id as string;
    const planBtn = document.createElement('button');
    planBtn.className = 'map-plan-movement-btn';
    planBtn.textContent = `Plan movement: ${companyLabel(activeCompany, view, cardPool)}`;
    planBtn.addEventListener('click', () => {
      close();
      onPlanMovement(companyId);
    });
    inner.appendChild(planBtn);
  }
}

/** Whether the player has a viable `plan-movement` action for the company. */
export function hasViableMovement(view: PlayerView, companyId: string): boolean {
  return view.legalActions.some(ea => ea.viable
    && ea.action.type === 'plan-movement'
    && (ea.action.companyId as string) === companyId);
}

/**
 * Derive a short company label, e.g. "Gandalf's Company".
 *
 * Uses the same title-character rule as the all-companies view (avatar
 * first, then highest mind/MP/prowess) rather than the first character in
 * the company array, so the two views never disagree on which character
 * names the company.
 */
export function companyLabel(
  company: Company | OpponentCompanyView,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
): string {
  const charMap = { ...view.opponent.characters, ...view.self.characters };
  const titleChar = getTitleCharacter(company.characters, charMap, cardPool);
  if (!titleChar) return 'Company';
  const def = cardPool[titleChar.definitionId as string];
  if (!def) return 'Company';
  return def.name.endsWith('s') ? `${def.name}' Company` : `${def.name}'s Company`;
}

// Keep import to suppress unused-import errors — under-deeps coord loading
// is triggered from game-entry.ts; this file only needs the type.
void (getUnderDeepsCoordinates as unknown);
