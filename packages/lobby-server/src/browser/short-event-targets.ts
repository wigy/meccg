/**
 * @module short-event-targets
 *
 * Helpers for picking the right character when a card offers one action per
 * eligible character.
 *
 * - {@link isPlainCharTargetShortEvent} recognises `play-short-event` actions
 *   that name only a target character (and maybe a play-option), e.g. Gifts as
 *   Given of Old (le-188). The hand renders these with the two-step "select the
 *   card, then click a highlighted character" flow, so the player clicks the
 *   character itself and duplicate names do not matter.
 * - {@link characterChoiceName} names a character in a menu that is still
 *   needed, adding context when several choices share a card name (e.g.
 *   several non-unique Orc Captains).
 */

import type {
  CardDefinition, CardDefinitionId, CardInstanceId, GameAction, PlayerView, PlayShortEventAction,
} from '@meccg/shared';

/**
 * Keys a plain character-targeted `play-short-event` action may carry. Any
 * other key is a second choice (transfer, gold ring, discard target, scout,
 * …) that the board click alone cannot express, so such actions keep the menu.
 */
const PLAIN_CHAR_TARGET_KEYS: ReadonlySet<string> = new Set([
  'type', 'player', 'cardInstanceId', 'targetCharacterId', 'optionId',
]);

/**
 * True for a `play-short-event` action whose only target is a character
 * (`targetCharacterId`), optionally with a play-option (`optionId`). Cards
 * that also need a second choice (Pledge of Conduct transfers, gold-ring
 * tests, scout taps, discard targets) are excluded.
 */
export function isPlainCharTargetShortEvent(a: GameAction): a is PlayShortEventAction {
  if (a.type !== 'play-short-event' || !a.targetCharacterId) return false;
  for (const [key, value] of Object.entries(a)) {
    if (value === undefined) continue;
    if (!PLAIN_CHAR_TARGET_KEYS.has(key)) return false;
  }
  return true;
}

/** Card name of an instance, via the character map or the instance lookup. */
function instanceName(
  id: CardInstanceId,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  lookup: (id: CardInstanceId) => CardDefinitionId | undefined,
): string {
  const defId = view.self?.characters?.[id]?.definitionId
    ?? view.opponent?.characters?.[id]?.definitionId
    ?? lookup(id);
  return (defId && cardPool[defId as string]?.name) ?? '?';
}

/**
 * Extra context for a character whose name collides with another choice:
 * the controlling character for a follower, otherwise the site of its
 * company. Empty when nothing is known.
 */
function characterContext(
  id: CardInstanceId,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  lookup: (id: CardInstanceId) => CardDefinitionId | undefined,
): string {
  const char = view.self?.characters?.[id] ?? view.opponent?.characters?.[id];
  const controller = char?.controlledBy;
  if (controller && controller !== 'general') {
    return ` (follower of ${instanceName(controller, view, cardPool, lookup)})`;
  }
  const companies = [...(view.self?.companies ?? []), ...(view.opponent?.companies ?? [])];
  const company = companies.find(c => c.characters.includes(id));
  const siteId = company?.currentSite?.instanceId;
  if (siteId) {
    const siteDefId = lookup(siteId);
    const siteName = siteDefId ? cardPool[siteDefId as string]?.name : undefined;
    if (siteName) return ` @ ${siteName}`;
  }
  return '';
}

/**
 * Display name for `charInstId` among the character choices `allTargetIds`.
 *
 * Returns the plain card name when it is unique among the choices. Otherwise
 * adds context: `Orc Captain (follower of Lieutenant of Dol Guldur)` for a
 * follower, else `Orc Captain @ Minas Morgul` for its company's site, and as
 * a last resort a 1-based position among the still-identical choices
 * (`Orc Captain #2`).
 */
export function characterChoiceName(
  charInstId: CardInstanceId,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  allTargetIds: readonly CardInstanceId[],
  lookup: (id: CardInstanceId) => CardDefinitionId | undefined,
): string {
  const name = instanceName(charInstId, view, cardPool, lookup);
  const ids = [...new Set([...allTargetIds, charInstId])];
  const sameName = ids.filter(id => instanceName(id, view, cardPool, lookup) === name);
  if (sameName.length <= 1) return name;

  const withContext = (id: CardInstanceId): string => name + characterContext(id, view, cardPool, lookup);
  const label = withContext(charInstId);
  const identical = sameName.filter(id => withContext(id) === label);
  if (identical.length <= 1) return label;
  return `${label} #${identical.indexOf(charInstId) + 1}`;
}
