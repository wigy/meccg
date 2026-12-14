/**
 * @module map-markers
 *
 * Geometry and marker helpers shared by the two map renderers — the minimap
 * radar (`map-radar.ts`) and the full-screen overlay (`map-fullscreen.ts`).
 *
 * Both renderers draw the same information on the same surface-map coordinate
 * system and differ only in presentation: the radar uses bare `title`
 * tooltips and small markers, the full map uses hover tooltip elements and
 * larger markers with a `--full` class. Everything that is purely about
 * *where* a marker goes — resolving an agent's position, laying out dashed
 * movement lines, spreading co-located dots apart — is the same in both and
 * lives here.
 */

import type {
  PlayerView,
  CardDefinition,
  CardInstanceId,
  Company,
  OpponentCompanyView,
  AgentInPlay,
  OpponentAgentView,
} from '@meccg/shared';
import { getCoordinates } from './map-coordinates.js';
import { isOnCurrentLevel } from './map-mode.js';
import { resolveCardDef } from './company-site.js';

/** SVG namespace for the movement-overlay layer. */
export const SVG_NS = 'http://www.w3.org/2000/svg';

/** CSS class applied to dots/agents on the level that is NOT currently selected. */
export const DIM_CLASS = 'map-dot--other-level';

/**
 * Resolve a site reference to its position on the surface map.
 *
 * Every marker both renderers draw starts from this same three-step lookup:
 * instance id → site definition → surface-map coordinates, with any step able
 * to come up empty (an unresolvable instance, or a site with no printed map
 * position such as an Under-deeps location).
 *
 * @returns The coordinates, the site name and its definition (needed for
 * level checks), or null if the reference has no map position.
 */
export function resolveSitePosition(
  site: { readonly instanceId: CardInstanceId } | null | undefined,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
): { coords: [number, number]; name: string; def: CardDefinition } | null {
  if (!site) return null;
  const def = resolveCardDef(site.instanceId, view, cardPool);
  if (!def) return null;
  const coords = getCoordinates(def.name);
  if (!coords) return null;
  return { coords, name: def.name, def };
}

/**
 * Resolve the first usable site named in a card's `homesite` field.
 *
 * `homesite` is a comma-separated list that may contain non-site entries
 * ("Any Dark-hold", "None"); those are skipped, as are named sites with no
 * surface-map coordinates. Returns the bare site name so callers can build
 * their own label from it.
 *
 * @returns The coordinates and site name, or null if none of the entries resolve.
 */
export function resolveHomesitePosition(
  agentDef: CardDefinition | undefined,
): { coords: [number, number]; name: string } | null {
  const homesite = agentDef && 'homesite' in agentDef ? (agentDef as { homesite: string }).homesite : undefined;
  if (!homesite) return null;

  for (const part of homesite.split(',')) {
    const name = part.trim();
    if (name.startsWith('Any ') || name === 'None') continue;
    const coords = getCoordinates(name);
    if (coords) return { coords, name };
  }

  return null;
}

/**
 * Resolve the map position for one of the player's own agents.
 *
 * Uses the top of the agent's `siteStack` when deployed; falls back to the
 * first concrete name in the card's `homesite` field when the agent has not
 * yet been placed, in which case the returned site name carries a `(home)`
 * suffix to make the distinction visible in tooltips.
 */
export function resolveAgentPosition(
  agent: AgentInPlay,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
): { coords: [number, number] | null; siteName: string } {
  if (agent.siteStack.length > 0) {
    const currentSite = agent.siteStack[agent.siteStack.length - 1];
    const siteDef = resolveCardDef(currentSite.instanceId, view, cardPool);
    if (!siteDef) return { coords: null, siteName: '' };
    return { coords: getCoordinates(siteDef.name), siteName: siteDef.name };
  }

  // Agent not yet deployed — try homesite from card definition
  const home = resolveHomesitePosition(cardPool[agent.character.definitionId]);
  if (!home) return { coords: null, siteName: '' };
  return { coords: home.coords, siteName: `${home.name} (home)` };
}

/**
 * Build an SVG layer with dashed movement lines from each company's current
 * site to its destination site — own companies' declared destinations plus the
 * opponent's revealed ones. Lines whose origin is on the other map level are
 * drawn at low opacity, matching how the dots themselves are dimmed.
 *
 * @param strokeWidth - Line width in viewBox units; the radar and the full map
 * use the same 0-100 viewBox but very different pixel sizes, so each passes its
 * own value.
 * @returns The SVG layer, or null if no company has a destination.
 */
export function buildMovementLinesLayer(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  strokeWidth: string,
): SVGSVGElement | null {
  const lines: Array<{ x1: number; y1: number; x2: number; y2: number; dimmed: boolean }> = [];

  const addLine = (
    currentSiteId: CardInstanceId,
    destSiteId: CardInstanceId,
  ): void => {
    const currentDef = resolveCardDef(currentSiteId, view, cardPool);
    const destDef = resolveCardDef(destSiteId, view, cardPool);
    if (!currentDef || !destDef) return;
    const c = getCoordinates(currentDef.name);
    const d = getCoordinates(destDef.name);
    if (!c || !d) return;
    const dimmed = !isOnCurrentLevel(currentDef.name, currentDef as { keywords?: readonly string[] });
    lines.push({ x1: c[0] * 100, y1: c[1] * 100, x2: d[0] * 100, y2: d[1] * 100, dimmed });
  };

  for (const company of view.self.companies) {
    if (!company.currentSite || !company.destinationSite) continue;
    addLine(company.currentSite.instanceId, company.destinationSite.instanceId);
  }

  for (const company of view.opponent.companies) {
    if (!company.currentSite || !company.revealedDestinationSite) continue;
    addLine(company.currentSite.instanceId, company.revealedDestinationSite.instanceId);
  }

  if (lines.length === 0) return null;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'map-destination-line');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');

  for (const { x1, y1, x2, y2, dimmed } of lines) {
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', String(x1));
    line.setAttribute('y1', String(y1));
    line.setAttribute('x2', String(x2));
    line.setAttribute('y2', String(y2));
    line.setAttribute('stroke', 'rgba(0, 0, 0, 0.75)');
    line.setAttribute('stroke-width', strokeWidth);
    if (dimmed) line.setAttribute('opacity', '0.15');
    svg.appendChild(line);
  }

  return svg;
}

/**
 * Append company dots to a layer, arranging any that share a position side by
 * side so a stack of companies at one site stays individually clickable.
 *
 * @param stepPx - Horizontal spacing between co-located dots (dot width + gap).
 */
export function appendSpreadDots<T extends { dot: HTMLElement; x: number; y: number }>(
  dotsLayer: HTMLElement,
  pendingDots: readonly T[],
  stepPx: number,
): void {
  const groups = new Map<string, T[]>();
  for (const item of pendingDots) {
    const key = `${Math.round(item.x * 10000)},${Math.round(item.y * 10000)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }

  for (const group of groups.values()) {
    if (group.length > 1) {
      const total = group.length;
      group.forEach(({ dot }, i) => {
        const dx = (i - (total - 1) / 2) * stepPx;
        dot.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), -50%)`;
      });
    }
    for (const { dot } of group) dotsLayer.appendChild(dot);
  }
}

/**
 * Presentation variant of a marker: the compact minimap radar (bare `title`
 * tooltips) or the full-screen overlay (`--full` class + hover tooltip element).
 */
export type MarkerVariant = 'radar' | 'full';

/** Horizontal spacing between co-located company dots (dot width + gap). */
const SPREAD_STEP_PX: Readonly<Record<MarkerVariant, number>> = {
  radar: 10, // 8px dot + 2px gap
  full: 14,
};

/** Place an absolutely positioned marker at surface-map coordinates (0-1 fractions). */
export function positionAt(el: HTMLElement, [x, y]: readonly [number, number]): void {
  el.style.left = `${x * 100}%`;
  el.style.top = `${y * 100}%`;
}

/**
 * Build the two-line hover tooltip used by every full-map marker: a bold-ish
 * primary label over a dimmed secondary line (site name, destination, …).
 */
export function buildDotTooltip(primary: string, secondary: string): HTMLElement {
  const tooltip = document.createElement('div');
  tooltip.className = 'map-dot-tooltip';
  const line1 = document.createElement('div');
  line1.textContent = primary;
  const line2 = document.createElement('div');
  line2.textContent = secondary;
  line2.style.opacity = '0.75';
  tooltip.appendChild(line1);
  tooltip.appendChild(line2);
  return tooltip;
}

/**
 * Create a positioned `map-dot` / `map-agent` marker with the given modifier
 * class, plus the `--full` modifier on the full map.
 */
function createMarker(
  base: 'map-dot' | 'map-agent',
  modifier: string,
  variant: MarkerVariant,
  coords: readonly [number, number],
): HTMLElement {
  const el = document.createElement('div');
  el.className = variant === 'full' ? `${base} ${modifier} ${base}--full` : `${base} ${modifier}`;
  positionAt(el, coords);
  return el;
}

/**
 * Create a destination dot (own declared or opponent revealed destination).
 * The radar shows `→ site` as a title; the full map shows it under the
 * company label in a hover tooltip.
 */
function createDestinationDot(
  modifier: string,
  dest: { coords: [number, number]; name: string },
  variant: MarkerVariant,
  label: () => string,
  dimmed: boolean,
): HTMLElement {
  const dot = createMarker('map-dot', modifier, variant, dest.coords);
  if (variant === 'radar') dot.title = `→ ${dest.name}`;
  if (dimmed) dot.classList.add(DIM_CLASS);
  if (variant === 'full') dot.appendChild(buildDotTooltip(label(), `→ ${dest.name}`));
  return dot;
}

/**
 * Create an agent diamond labelled `agentName` / `siteName`, dimmed when
 * `levelSiteName` is on the other map level.
 */
function createAgentDiamond(
  modifier: string,
  coords: readonly [number, number],
  agentName: string,
  siteName: string,
  levelSiteName: string,
  variant: MarkerVariant,
): HTMLElement {
  const diamond = createMarker('map-agent', modifier, variant, coords);
  if (variant === 'radar') diamond.title = `${agentName} — ${siteName}`;
  if (!isOnCurrentLevel(levelSiteName)) diamond.classList.add('map-agent--other-level');
  if (variant === 'full') diamond.appendChild(buildDotTooltip(agentName, siteName));
  return diamond;
}

/** Options for {@link appendMapMarkers}. */
export interface MapMarkerOptions {
  /** Which renderer the markers are for. */
  readonly variant: MarkerVariant;
  /** Index of the focused own company (drawn with the `active` role). */
  readonly activeCompanyIndex: number;
  /** Index of the focused opponent company, if any (`opponent-active` role). */
  readonly activeOpponentIndex?: number;
  /** Company label for full-map tooltips; not used on the radar. */
  readonly labelOf?: (company: Company | OpponentCompanyView) => string;
  /** Called with each own company's dot, e.g. to make it clickable. */
  readonly onSelfDot?: (dot: HTMLElement, idx: number) => void;
}

/**
 * Draw every company dot, destination dot, agent diamond and the CvCC combat
 * marker into a dots layer. Co-located company dots are spread side by side;
 * markers on the other map level get the dimmed classes.
 */
export function appendMapMarkers(
  dotsLayer: HTMLElement,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  opts: MapMarkerOptions,
): void {
  const { variant } = opts;
  const pendingDots: Array<{ dot: HTMLElement; x: number; y: number }> = [];

  /** Draw one company's dot and (if any) its destination dot; returns the company dot. */
  const addCompany = (
    company: Company | OpponentCompanyView,
    role: string,
    destSite: { readonly instanceId: CardInstanceId } | null | undefined,
    destModifier: string,
    skipDestWithoutDot: boolean,
  ): HTMLElement | null => {
    const label = (): string => opts.labelOf?.(company) ?? '';
    const site = resolveSitePosition(company.currentSite, view, cardPool);
    let dimmed = false;
    let dot: HTMLElement | null = null;
    if (site) {
      const [x, y] = site.coords;
      dot = createMarker('map-dot', `map-dot--${role}`, variant, site.coords);
      if (variant === 'radar') {
        dot.title = site.name;
      } else {
        const name = label();
        dot.title = `${name} — ${site.name}`;
        dot.appendChild(buildDotTooltip(name, site.name));
      }
      dimmed = !isOnCurrentLevel(site.name, site.def as { keywords?: readonly string[] });
      if (dimmed) dot.classList.add(DIM_CLASS);
      pendingDots.push({ dot, x, y });
    } else if (skipDestWithoutDot) {
      return null;
    }

    const dest = resolveSitePosition(destSite, view, cardPool);
    if (dest) dotsLayer.appendChild(createDestinationDot(destModifier, dest, variant, label, dimmed));
    return dot;
  };

  view.self.companies.forEach((company, idx) => {
    const role = idx === opts.activeCompanyIndex ? 'active' : 'own';
    // The full map draws no destination for an own company whose dot is off-map.
    const dot = addCompany(company, role, company.destinationSite, 'map-dot--destination', variant === 'full');
    if (dot) opts.onSelfDot?.(dot, idx);
  });

  view.opponent.companies.forEach((company, idx) => {
    const role = idx === opts.activeOpponentIndex ? 'opponent-active' : 'opponent';
    addCompany(company, role, company.revealedDestinationSite, 'map-dot--opponent-destination', false);
  });

  appendSpreadDots(dotsLayer, pendingDots, SPREAD_STEP_PX[variant]);

  // Own agents are always shown (face-up or face-down): the player knows where they are.
  for (const agent of view.self.agents) {
    const { coords, siteName } = resolveAgentPosition(agent, view, cardPool);
    if (!coords) continue;
    const agentName = cardPool[agent.character.definitionId]?.name ?? 'Unknown agent';
    const modifier = agent.revealed ? 'map-agent--own-revealed' : 'map-agent--own-hidden';
    dotsLayer.appendChild(createAgentDiamond(modifier, coords, agentName, siteName, siteName, variant));
  }

  // Revealed opponent agents at their homesite; face-down ones have no known position.
  for (const agent of view.opponent.agents) {
    if (!agent.revealed || !agent.characterDefinitionId) continue;
    const diamond = createOpponentAgentDiamond(agent, cardPool, variant);
    if (diamond) dotsLayer.appendChild(diamond);
  }

  const combatMarker = createCombatMarker(view, cardPool, variant === 'full');
  if (combatMarker) dotsLayer.appendChild(combatMarker);
}

/** Create a diamond for a revealed opponent agent at its homesite, or null if it has none. */
function createOpponentAgentDiamond(
  agent: OpponentAgentView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  variant: MarkerVariant,
): HTMLElement | null {
  const agentDef = agent.characterDefinitionId ? cardPool[agent.characterDefinitionId as string] : undefined;
  const home = resolveHomesitePosition(agentDef);
  if (!home) return null;
  const agentName = agentDef?.name ?? 'Agent';
  return createAgentDiamond('map-agent--opponent-revealed', home.coords, agentName, `${home.name} (home)`, home.name, variant);
}

/**
 * Create a ⚔ crossed-swords marker at the CvCC combat site.
 * Returns null when there is no active CvCC combat or the site has no coordinates.
 * @param fullMap - true for the full-screen map (larger icon), false for the radar.
 */
export function createCombatMarker(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  fullMap: boolean,
): HTMLElement | null {
  if (!view.combat) return null;

  const companyId = view.combat.companyId;

  // Defending company may be ours or the opponent's depending on who is viewing.
  const selfCompany = view.self.companies.find(c => c.id === companyId);
  const oppCompany = view.opponent.companies.find(c => c.id === companyId);
  const site = resolveSitePosition(selfCompany?.currentSite ?? oppCompany?.currentSite ?? null, view, cardPool);
  if (!site) return null;

  const marker = document.createElement('div');
  marker.className = fullMap ? 'map-combat-marker map-combat-marker--full' : 'map-combat-marker';
  positionAt(marker, site.coords);
  marker.textContent = '⚔';
  marker.title = `CvCC: ${site.name}`;
  return marker;
}
