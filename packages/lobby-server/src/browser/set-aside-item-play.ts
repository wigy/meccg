/**
 * @module set-aside-item-play
 *
 * Board affordance for items played from a set-aside slot rather than from
 * hand — chiefly Armory (dm-116): "When you otherwise would be allowed to play
 * a minor item from your hand at a Border-hold, Free-hold, or Haven, you may
 * play an item from under Armory instead." The engine offers these as
 * `play-hero-resource` actions with `fromSetAside: true`, one per eligible
 * bearer, keyed by the set-aside item's own instance ID. The item lives in
 * `cardsInPlay` (under its host), not in hand, so the hand arc never sees it;
 * the in-play card renderer uses {@link findSetAsideItemPlayActions} to make
 * the stored card clickable and feed it into the ordinary two-step
 * resource-play character targeting.
 *
 * The same applies to special rings kept "off to the side" with Rumours of
 * Rings (ba-31): after a gold-ring test the engine offers
 * `play-ring-after-test` with `source: 'set-aside'` for the cached ring, and
 * {@link findSetAsideRingPlayActions} lets the in-play renderer make the
 * cached ring clickable.
 */

import type { CardInstanceId, GameAction, PlayHeroResourceAction, PlayRingAfterTestAction } from '@meccg/shared';

/**
 * Every legal `play-hero-resource` action that plays the given set-aside
 * card (`fromSetAside: true`) — one entry per eligible bearer.
 */
export function findSetAsideItemPlayActions(
  legalActions: readonly GameAction[],
  instanceId: CardInstanceId,
): PlayHeroResourceAction[] {
  return legalActions.filter(
    (a): a is PlayHeroResourceAction => a.type === 'play-hero-resource'
      && a.cardInstanceId === instanceId
      && a.fromSetAside === true,
  );
}

/**
 * Every legal `play-ring-after-test` action (Rule 9.21 ring-play-offer) that
 * plays the given ring from a set-aside cache (`source: 'set-aside'`, Rumours
 * of Rings ba-31). The bearer is fixed by the pending resolution, so at most
 * one entry is expected per ring.
 */
export function findSetAsideRingPlayActions(
  legalActions: readonly GameAction[],
  instanceId: CardInstanceId,
): PlayRingAfterTestAction[] {
  return legalActions.filter(
    (a): a is PlayRingAfterTestAction => a.type === 'play-ring-after-test'
      && a.ringInstanceId === instanceId
      && a.source === 'set-aside',
  );
}
