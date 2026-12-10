/**
 * @module engine/follower-dispersal
 *
 * Shared handling for the followers of a character that leaves play.
 *
 * CoE 2.II.2.2.3: when a character with followers is removed (discarded,
 * eliminated, returned to hand, or successfully influenced away), each of its
 * followers reverts to the controller's general influence, but its mind is
 * *not* immediately subtracted — the follower stays in play, uncontrolled,
 * until its player's next organization phase, at which point it must be
 * reassigned (general or direct influence) or discarded (CoE 3.47 overflow).
 * This mirrors the identical deferral already used for mid-combat controller
 * loss (combat-finalize.ts et al.) and for a direct-influence shortfall
 * discovered during organization (reducer-organization.ts's
 * `revertOverextendedDirectInfluenceFollowers`) — the rule does not
 * distinguish *why* the controller left, so the follower is never discarded
 * on the spot regardless of whether general influence currently has room for
 * it.
 */

import type { GameState, CharacterInPlay, CardInstanceId } from '../index.js';
import { clonePlayers, ringwraithReclaimMark } from './reducer-utils.js';
import { logDetail } from './legal-actions/log.js';

/**
 * Disperse the followers of a character leaving play: each follower reverts
 * to general influence with the mind subtraction deferred (`influenceUnsubtracted:
 * true`) rather than being discarded, per CoE 2.II.2.2.3. A follower is also
 * stamped via {@link ringwraithReclaimMark} — a Ringwraith avatar played as a
 * follower cannot actually be controlled by general influence (CoE 3.08), so
 * this starts its reclaim grace period instead.
 *
 * `characters` is the caller's *working copy* of the player's character map
 * (still containing `removedCharacter`) and is mutated in place: each
 * follower is re-tagged `controlledBy: 'general'`, and if the removed
 * character was itself a follower it is dropped from its controller's
 * `followers` list — otherwise the controller keeps a dangling id and
 * directInfluenceLedger keeps charging its mind against the controller's
 * direct influence.
 *
 * `deferred` is `false` only when the removal happens during the owner's own
 * organization phase (CoE 3.22 voluntary discard): 2.II.2.2.3's deferral
 * applies to a follower freed *outside* an organization phase, so there the
 * follower's mind is charged to general influence at once.
 */
export function freeOrDiscardFollowers(
  state: GameState,
  characters: Record<CardInstanceId, CharacterInPlay>,
  removedCharacter: CharacterInPlay,
  logPrefix: string,
  deferred = true,
): void {
  if (removedCharacter.controlledBy !== 'general') {
    const leader = characters[removedCharacter.controlledBy];
    if (leader) {
      characters[removedCharacter.controlledBy] = {
        ...leader,
        followers: leader.followers.filter(id => id !== removedCharacter.instanceId),
      };
      logDetail(`${logPrefix}: ${removedCharacter.instanceId as string} leaves its controller ${removedCharacter.controlledBy as string}'s followers`);
    }
  }
  for (const followerId of removedCharacter.followers) {
    const follower = characters[followerId];
    if (!follower) continue;
    characters[followerId] = {
      ...follower,
      controlledBy: 'general',
      ...(deferred ? { influenceUnsubtracted: true } : {}),
      ...ringwraithReclaimMark(state, follower),
    };
    logDetail(`${logPrefix}: follower ${followerId as string} reverts to general influence${deferred ? ', deferred (CoE 2.II.2.2.3)' : ' (organization phase — charged immediately)'}`);
  }
}

/**
 * Release every direct-influence bond that a forced company split has broken.
 *
 * A follower must be in the same company as the character controlling it
 * (CoE 2.II.2.2.1 / 2.II.3.2 — direct influence only controls characters in
 * the controller's company). When an effect outside the organization phase
 * splits `characterId` off into a different company (Seized by Terror
 * dm-57/dm-88 sends him back to the site of origin), that separation is
 * permanent, so:
 *
 * - if `characterId` is a follower whose controller stayed behind, he leaves
 *   the controller's `followers` list and reverts to general influence;
 * - any of his own followers left behind in the other company revert to
 *   general influence too.
 *
 * Either way the mind subtraction is deferred (`influenceUnsubtracted: true`)
 * per CoE 2.II.2.2.3: the freed character must be re-controlled during its
 * player's next organization phase or be discarded. Without this, the
 * controller kept charging the separated follower's mind against its direct
 * influence indefinitely, and the follower could never be reorganized because
 * it was not at the same site as its controller.
 *
 * Returns `state` unchanged when no bond was broken.
 */
export function releaseFollowersSeparatedByCompanySplit(
  state: GameState,
  playerIndex: number,
  characterId: CardInstanceId,
  logPrefix: string,
): GameState {
  const player = state.players[playerIndex];
  const character = player.characters[characterId];
  if (!character) return state;
  const companyOf = (id: CardInstanceId) => player.companies.find(c => c.characters.includes(id))?.id;
  const ownCompany = companyOf(characterId);

  const releasedIds: CardInstanceId[] = [];
  if (character.controlledBy !== 'general' && companyOf(character.controlledBy) !== ownCompany) {
    releasedIds.push(characterId);
  }
  for (const followerId of character.followers) {
    if (companyOf(followerId) !== ownCompany) releasedIds.push(followerId);
  }
  if (releasedIds.length === 0) return state;

  const characters = { ...player.characters };
  for (const releasedId of releasedIds) {
    const released = characters[releasedId];
    if (!released || released.controlledBy === 'general') continue;
    const controllerId = released.controlledBy;
    const controller = characters[controllerId];
    if (controller) {
      characters[controllerId] = {
        ...controller,
        followers: controller.followers.filter(id => id !== releasedId),
      };
    }
    characters[releasedId] = {
      ...released,
      controlledBy: 'general',
      influenceUnsubtracted: true,
      ...ringwraithReclaimMark(state, released),
    };
    logDetail(`${logPrefix}: follower ${releasedId as string} is no longer in the same company as its controller ${controllerId as string} — reverts to general influence, deferred (CoE 2.II.2.2.3)`);
  }

  const players = clonePlayers(state);
  players[playerIndex] = { ...player, characters };
  return { ...state, players };
}
