/**
 * @module cancel-attack-targets
 *
 * Pure helpers shared by the combat renderer for `cancel-attack` targeting:
 * collecting in-play tap-to-cancel hosts, and grouping a selected hand card's
 * scout-targeted actions by scout. Kept dependency-free (types only) so both
 * are unit-testable without pulling in the browser render graph.
 */

import type { CardInstanceId } from '@meccg/shared';

/**
 * Collect the instance IDs of every in-play card in a defending company that can
 * host a direct tap-to-cancel `cancel-attack` ability: the company's characters,
 * their equipped **items** (e.g. Torque of Hues, Helm of Fear, Star-glass), and
 * their allies (e.g. Goldberry). These IDs distinguish in-play cancel-attack
 * actions (whose `cardInstanceId` is a board card) from hand-card cancel-attack
 * effects (short events like Concealment), which render from the hand instead.
 *
 * Items were previously omitted, so an item's `cancel-attack` action never landed
 * in the combat view's `cancelAttackInPlayMap` and the item stayed unclickable —
 * the player could not tap Torque of Hues to cancel an automatic attack (or any
 * attack) at all.
 */
export function inPlayCancelAttackIds(
  characters: readonly CardInstanceId[],
  charMap: Record<string, {
    readonly items: readonly { readonly instanceId: CardInstanceId }[];
    readonly allies: readonly { readonly instanceId: CardInstanceId }[];
  }>,
): Set<string> {
  const ids = new Set<string>();
  for (const charId of characters) {
    ids.add(charId as string);
    const char = charMap[charId as string];
    if (!char) continue;
    for (const item of char.items) {
      ids.add(item.instanceId as string);
    }
    for (const ally of char.allies) {
      ids.add(ally.instanceId as string);
    }
  }
  return ids;
}

/**
 * Group the selected hand card's `cancel-attack` actions by the character the
 * player must click to commit them: the scout being tapped to pay the cost
 * (e.g. Concealment), or — for costless cards that instead name a target
 * character — the `targetCharacterId` (e.g. Flatter a Foe's influence-check
 * maker, Token of Goodwill's diplomat, Escape's character to wound). Actions
 * with neither (fully costless, untargeted cards like Dark Quarrels) are
 * excluded; those dispatch straight from the hand click.
 *
 * A dual-mode card (e.g. The Tormented Earth: "Cancels the attack or gives
 * the attack -3 prowess, your choice") is offered as two separate actions
 * naming the same scout — one per mode. Grouping into a list (rather than
 * keeping only the last action seen per character) preserves every mode so
 * the combat view can let the player choose, instead of one mode silently
 * overwriting the other in a single-action map.
 */
export function groupCancelAttackActionsByScout<
  T extends {
    readonly cardInstanceId: CardInstanceId;
    readonly scoutInstanceId?: CardInstanceId;
    readonly targetCharacterId?: CardInstanceId;
  },
>(actions: readonly T[], selectedCardInstanceId: CardInstanceId): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const action of actions) {
    if (action.cardInstanceId !== selectedCardInstanceId) continue;
    const clickTarget = action.scoutInstanceId ?? action.targetCharacterId;
    if (!clickTarget) continue;
    const list = map.get(clickTarget as string) ?? [];
    list.push(action);
    map.set(clickTarget as string, list);
  }
  return map;
}

/**
 * Name the kind of character the player must click to commit a hand card's
 * cancel-attack, for the targeting instruction ("Click a highlighted <noun>
 * to play <card>"). Derived from the card's `cancel-attack` effect: its
 * `requiredSkill` (e.g. Concealment → "scout") or `requiredRace` (e.g.
 * Vanishment → "Wizard"); otherwise any character qualifies ("character").
 *
 * Previously the noun was "scout" whenever the action carried a
 * `scoutInstanceId` — the field naming whichever character pays the cost —
 * so Vanishment ("Wizard only") told the player to click a scout.
 */
export function cancelAttackTargetNoun(
  effects: readonly { readonly type: string; readonly requiredSkill?: string; readonly requiredRace?: string }[] | undefined,
): string {
  for (const effect of effects ?? []) {
    if (effect.type !== 'cancel-attack') continue;
    if (effect.requiredSkill) return effect.requiredSkill;
    if (effect.requiredRace) return effect.requiredRace.charAt(0).toUpperCase() + effect.requiredRace.slice(1);
  }
  return 'character';
}

/**
 * Select the direct tap-to-cancel `cancel-attack` actions whose host is an
 * in-play card (character, item or ally) of the viewing player in a company
 * **other** than the attacked one. The engine offers these for effects with
 * `anyCompany: true` — Adûnaphel the Ringwraith (le-50): "if at a Darkhaven,
 * she may tap to cancel one hazard creature attack not played at a site
 * against any one of your companies".
 *
 * The combat arena only draws the attacked company, so such a host has no
 * card to click; the action was legal yet unreachable and the defender could
 * only Pass (game my8smvnx-u9sd4f, seq 350: Adûnaphel untapped at Dol Guldur
 * while Barrow-wight attacked her player's other company). The combat view
 * renders a button for each action returned here.
 *
 * Excluded: actions hosted in the attacked company (those stay card clicks),
 * hand-card cancels (their `cardInstanceId` is not in play, or they name a
 * `scoutInstanceId` / `targetCharacterId`), and any `mode` variant such as
 * `free-later-cancel`, which already has its own button.
 *
 * @param actions The candidate actions (typically the viable legal actions).
 * @param attackedCompanyIds In-play ids of the attacked company, from {@link inPlayCancelAttackIds}.
 * @param ownInPlayIds In-play ids of all the viewer's companies, from {@link inPlayCancelAttackIds}.
 */
export function otherCompanyCancelAttackActions<
  T extends {
    readonly type: string;
    readonly cardInstanceId?: CardInstanceId;
    readonly scoutInstanceId?: CardInstanceId;
    readonly targetCharacterId?: CardInstanceId;
    readonly mode?: string;
  },
>(
  actions: readonly T[],
  attackedCompanyIds: ReadonlySet<string>,
  ownInPlayIds: ReadonlySet<string>,
): T[] {
  return actions.filter(action => {
    if (action.type !== 'cancel-attack') return false;
    if (action.scoutInstanceId || action.targetCharacterId || action.mode) return false;
    const id = action.cardInstanceId as string | undefined;
    if (!id) return false;
    return ownInPlayIds.has(id) && !attackedCompanyIds.has(id);
  });
}
