/**
 * @module render-utils
 *
 * Shared DOM rendering helpers used by both the setup-phase renderer (render.ts)
 * and the play-phase company view renderer (company-view.ts). Extracted to avoid
 * duplication of card image creation and common DOM utilities.
 */

import type { CardDefinition, CardInstanceId, CardDefinitionId, CharacterInPlay, GameAction, RegionType, PlayerView, ViewCard, Alignment } from '@meccg/shared';
import { cardImageProxyPath, effectiveItemCorruptionPoints, isItemCard, isCharacterCard, hasPlayFlag, viableActions } from '@meccg/shared';

/**
 * All legal actions of the given `type` (or any of the given types) whose
 * `key` field equals `id`. Folds the "scan the legal-actions array for
 * entries of one action type keyed to a specific card instance" idiom
 * repeated by the finder functions in render-hand.ts and company-block.ts.
 *
 * `key` defaults to `cardInstanceId` — the id field most action shapes use —
 * and can name any other id field (`factionInstanceId`, `sourceCardId`, ...).
 * The result is narrowed to the action variant(s) selected by `type`, so call
 * sites keep their typed returns without casting; the single internal cast is
 * needed because `key` is not statically tied to each variant's fields.
 */
export function actionsOfTypeFor<K extends GameAction['type']>(
  actions: readonly GameAction[],
  type: K | readonly K[],
  id: string,
  key = 'cardInstanceId',
): Extract<GameAction, { type: K }>[] {
  const types: readonly string[] = typeof type === 'string' ? [type] : type;
  return actions.filter(
    (a): a is Extract<GameAction, { type: K }> =>
      types.includes(a.type) && (a as unknown as Record<string, unknown>)[key] === id,
  );
}

/**
 * Add a situation banner (a `situation-banner-row` holding a
 * `situation-banner` with `title` and a `situation-banner-detail` line) to
 * `parent` — appended by default, or prepended with `prepend`. `id` is set
 * on the row so a caller can find and remove it later.
 */
export function appendSituationBanner(
  parent: HTMLElement,
  title: string,
  detail: string,
  options?: { prepend?: boolean; id?: string },
): HTMLElement {
  const row = document.createElement('div');
  if (options?.id) row.id = options.id;
  row.className = 'situation-banner-row';

  const banner = document.createElement('div');
  banner.className = 'situation-banner';
  banner.textContent = title;

  const detailEl = document.createElement('div');
  detailEl.className = 'situation-banner-detail';
  detailEl.textContent = detail;
  banner.appendChild(detailEl);

  row.appendChild(banner);
  if (options?.prepend) parent.prepend(row);
  else parent.appendChild(row);
  return row;
}

/** The action variant(s) selected by action type(s) `K`. */
type ActionOf<K extends GameAction['type']> = Extract<GameAction, { type: K }>;

/** The viable legal actions of `view` whose type is `type` (or one of `type`). */
function viableOfType<K extends GameAction['type']>(view: PlayerView, type: K | readonly K[]): ActionOf<K>[] {
  const types: readonly string[] = typeof type === 'string' ? [type] : type;
  return viableActions(view.legalActions).filter((a): a is ActionOf<K> => types.includes(a.type));
}

/**
 * Index the viable legal actions of the given type(s) by `keyOf(action)`,
 * keeping one action per key — the last one wins when several share a key.
 * Actions for which `keyOf` returns `undefined` are skipped.
 */
export function indexViable<K extends GameAction['type']>(
  view: PlayerView,
  type: K | readonly K[],
  keyOf: (action: ActionOf<K>) => string | undefined,
): Map<string, ActionOf<K>> {
  const result = new Map<string, ActionOf<K>>();
  for (const action of viableOfType(view, type)) {
    const key = keyOf(action);
    if (key !== undefined) result.set(key, action);
  }
  return result;
}

/**
 * Group the viable legal actions of the given type(s) by `keyOf(action)`,
 * keeping every action per key in legal-action order. Actions for which
 * `keyOf` returns `undefined` are skipped.
 */
export function groupViable<K extends GameAction['type']>(
  view: PlayerView,
  type: K | readonly K[],
  keyOf: (action: ActionOf<K>) => string | undefined,
): Map<string, ActionOf<K>[]> {
  const result = new Map<string, ActionOf<K>[]>();
  for (const action of viableOfType(view, type)) {
    const key = keyOf(action);
    if (key === undefined) continue;
    const existing = result.get(key);
    if (existing) existing.push(action);
    else result.set(key, [action]);
  }
  return result;
}

/** Get an element by ID, throwing if not found. */
export function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Element #${id} not found`);
  return el;
}

/**
 * Create a card image element from a definition.
 * Sets data-card-id for hover preview integration and optionally
 * data-instance-id for FLIP animation tracking.
 */
export function createCardImage(defId: string, def: CardDefinition, imgPath: string, className = 'drafted-card', instanceId?: string): HTMLImageElement {
  const img = document.createElement('img');
  img.src = imgPath;
  img.alt = def.name;
  img.dataset.cardId = defId;
  if (instanceId) img.dataset.instanceId = instanceId;
  img.className = className;
  return img;
}

/**
 * Resolve `defId` to its definition and proxy image path and build a
 * {@link createCardImage}, or return `null` when the definition is unknown or
 * has no image path. Folds the ubiquitous "look up def, bail if missing,
 * compute imgPath, bail if missing, then createCardImage" guard repeated across
 * the board and company renderers. `className` defaults to createCardImage's
 * own default so call sites that pass none are unchanged.
 */
export function createCardImageFromDefId(
  defId: CardDefinitionId | string,
  cardPool: Readonly<Record<string, CardDefinition>>,
  className = 'drafted-card',
  instanceId?: string,
): HTMLImageElement | null {
  const def = cardPool[defId as string];
  if (!def) return null;
  const imgPath = cardImageProxyPath(def);
  if (!imgPath) return null;
  return createCardImage(defId as string, def, imgPath, className, instanceId);
}

/**
 * Create the card image for `defId`/`instanceId`, falling back to a face-down
 * card-back image (with `fallbackAlt` as the alt text) when the definition is
 * unknown or has no proxy image path. The returned element always carries
 * `className`. Shared by the company-site renderers (on-guard cards,
 * active-constraint cards, agent-attack thumbnails), which each build this same
 * "real image, otherwise card-back" element.
 */
export function createCardImageOrBack(
  instanceId: CardInstanceId,
  defId: CardDefinitionId | undefined,
  cardPool: Readonly<Record<string, CardDefinition>>,
  className: string,
  fallbackAlt: string,
): HTMLImageElement {
  const def = defId ? cardPool[defId as string] : undefined;
  const imgPath = def ? cardImageProxyPath(def) : undefined;
  if (def && imgPath) {
    return createCardImage(defId as string, def, imgPath, className, instanceId as string);
  }
  const img = document.createElement('img');
  img.src = '/images/card-back.jpg';
  img.alt = fallbackAlt;
  img.className = className;
  return img;
}

/** Create a face-down card image (card back). */
export function createFaceDownCard(altText: string): HTMLImageElement {
  const img = document.createElement('img');
  img.src = '/images/card-back.jpg';
  img.alt = altText;
  img.className = 'drafted-card drafted-card-facedown';
  return img;
}

/**
 * Map from region type to the filename of its original MECCG icon.
 * Icons sourced from the MECCG Set Editor (usmcgeek/meccg on GitHub).
 *
 * - Wilderness: pine tree
 * - Shadow: half-shaded tower
 * - Dark: solid tower
 * - Coastal: waves
 * - Free: outlined tower with window
 * - Border: half-shaded tower with door
 */
const REGION_TYPE_ICONS: Record<RegionType, string> = {
  wilderness: 'w',
  shadow: 's',
  dark: 'd',
  coastal: 'c',
  free: 'f',
  border: 'b',
};

/**
 * Create an inline image element for a region type symbol using the
 * original MECCG icons.
 *
 * @param regionType - The region type to render.
 * @param size - Width and height in pixels (default 16).
 * @returns An HTMLElement wrapping the icon image.
 */
export function createRegionTypeIcon(regionType: RegionType, size = 16): HTMLElement {
  const code = REGION_TYPE_ICONS[regionType];
  const el = document.createElement('span');
  el.className = 'region-type-icon';
  el.title = regionType;
  const img = document.createElement('img');
  img.src = `/images/regions/${code}.png`;
  img.alt = regionType;
  img.width = size;
  img.height = size;
  el.appendChild(img);
  return el;
}

/**
 * The card definitions of every card in play, both players'. Game-wide effects
 * carried by a permanent event reach cards of either side (an
 * `in-play-item-modifier` raises the corruption points of *all* matching items,
 * not only its controller's), so renderers that need them must consult both
 * `cardsInPlay` lists. Unknown definitions (redacted cards) are skipped.
 */
export function inPlayCardDefs(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
): CardDefinition[] {
  return [...view.self.cardsInPlay, ...view.opponent.cardsInPlay]
    .map(c => cardPool[c.definitionId as string])
    .filter((d): d is CardDefinition => d != null);
}

/**
 * Definitions of the permanent events bound to one specific item via
 * `CardInPlay.attachedToItem` (either player's `cardsInPlay`). Fed to
 * {@link effectiveItemCorruptionPoints} so item-bound corruption modifiers
 * (Free to Choose dm-133: "Target item gives 2 fewer corruption points")
 * reach that item's CP badge.
 */
export function itemAttachedEventDefs(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  itemInstanceId: CardInstanceId,
): CardDefinition[] {
  return [...view.self.cardsInPlay, ...view.opponent.cardsInPlay]
    .filter(c => c.attachedToItem === itemInstanceId)
    .map(c => cardPool[c.definitionId as string])
    .filter((d): d is CardDefinition => d != null);
}

/**
 * Definitions of every card in either player's marshalling-point pile. Fed to
 * {@link effectiveItemCorruptionPoints} so "if stored" item modifiers (Into
 * the Smoking Cone dm-146: "If stored, all ring items give one less corruption
 * point") reach the CP badges; defeated creatures in the same pile carry no
 * such modifier and are ignored.
 */
export function storedCardDefs(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
): CardDefinition[] {
  // Tolerate a view without piles (partial board views built for rendering).
  const piles: (readonly ViewCard[] | undefined)[] = [view.self.killPile, view.opponent.killPile];
  return piles.flatMap(pile => pile ?? [])
    .map(c => cardPool[c.definitionId as string])
    .filter((d): d is CardDefinition => d != null);
}

/**
 * Find the display name of the in-play permanent event carrying the
 * `reduce-attacks-to-one` play-flag (*Forewarned Is Forearmed*), or
 * `undefined` if it is not in play or its definition is redacted from this
 * view. Used by the combat situation banner to name the card responsible
 * for isolating a multi-attack creature to a single uncancelable attack
 * (`combat.isolated`) — without this, a player facing (or making) such an
 * attack has no way to see which card caused it (bug cbf2c68230315b0d).
 */
export function findIsolatingEventName(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
): string | undefined {
  return inPlayCardDefs(view, cardPool)
    .find(def => hasPlayFlag(def, 'reduce-attacks-to-one'))
    ?.name;
}

/**
 * Render item cards attached to a character inside a group container, each
 * wrapped with its corruption-point badge (matching `renderCharacterColumn`'s
 * in-play item rendering) so a starting item's CP is visible as soon as it is
 * assigned during setup, not only once play has advanced to the company view.
 */
export function appendItemCards(
  container: HTMLElement,
  char: CharacterInPlay,
  cardPool: Readonly<Record<string, CardDefinition>>,
  view: PlayerView,
  bearerAlignment?: Alignment,
): void {
  const inPlayDefs = inPlayCardDefs(view, cardPool);
  const storedDefs = storedCardDefs(view, cardPool);
  const charDef = cardPool[char.definitionId as string];
  const bearerRace = isCharacterCard(charDef) ? charDef.race : undefined;
  for (const item of char.items) {
    const itemDef = cardPool[item.definitionId as string];
    const itemEl = createCardImageFromDefId(item.definitionId, cardPool, 'drafted-card drafted-item', item.instanceId as string);
    if (!itemEl) continue;
    const itemCp = itemDef && isItemCard(itemDef) ? effectiveItemCorruptionPoints(itemDef, inPlayDefs, bearerAlignment, bearerRace, storedDefs, itemAttachedEventDefs(view, cardPool, item.instanceId)) : 0;
    if (itemCp > 0) {
      const itemWrap = document.createElement('div');
      itemWrap.className = 'item-card-wrap';
      itemWrap.appendChild(itemEl);
      const cpBadge = document.createElement('div');
      cpBadge.className = 'item-cp-badge';
      cpBadge.textContent = `${itemCp} CP`;
      itemWrap.appendChild(cpBadge);
      container.appendChild(itemWrap);
    } else {
      container.appendChild(itemEl);
    }
  }
}

/**
 * Append a "+" toggle that reveals the raw JSON of an action, for debugging
 * what the engine actually offered.
 *
 * Shared by the human action list (`render-actions.ts`) and the pseudo-AI
 * action list (`pseudo-ai.ts`), which had byte-identical copies — one nested
 * inside its renderer, one at module scope.
 */
export function addJsonToggle(container: HTMLElement, action: GameAction): void {
  const toggle = document.createElement('span');
  toggle.className = 'action-json-toggle';
  toggle.textContent = '+';
  toggle.title = 'Show JSON';
  const pre = document.createElement('pre');
  pre.className = 'action-json hidden';
  pre.textContent = JSON.stringify(action, null, 2);
  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    pre.classList.toggle('hidden');
    const nowVisible = !pre.classList.contains('hidden');
    toggle.textContent = nowVisible ? '−' : '+';
    toggle.title = nowVisible ? 'Hide JSON' : 'Show JSON';
  });
  container.appendChild(toggle);
  container.appendChild(pre);
}

/**
 * The in-play card a `play-permanent-event` action attaches to when the
 * target is itself a card in play: a resource long-event (Echo of All Joy
 * td-110, `targetLongEventInstanceId`) or a permanent-event of either player
 * (Legendary Hoard td-127, `targetPermanentEventInstanceId`). Both share the
 * same click-the-card-then-click-the-target flow.
 */
export function permanentEventCardTargetId(a: GameAction): CardInstanceId | undefined {
  if (a.type !== 'play-permanent-event') return undefined;
  return a.targetLongEventInstanceId ?? a.targetPermanentEventInstanceId;
}
