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
 * discovered during organization ({@link releaseOverextendedFollowers}) — the rule does not
 * distinguish *why* the controller left, so the follower is never discarded
 * on the spot regardless of whether general influence currently has room for
 * it.
 */

import type { GameState, CharacterInPlay, CardInstanceId } from '../index.js';
import { clonePlayers, ringwraithReclaimMark, updatePlayer } from './reducer-utils.js';
import { logDetail } from './legal-actions/log.js';
import { directInfluenceLedgerFor } from './legal-actions/organization.js';
import { resolveDef } from './effects/index.js';
import { recomputeDerived } from './recompute-derived.js';
import { isCharacterCard } from '../types/cards.js';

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

/**
 * CoE 2.II.2.2.3: release the followers of `playerIndex` whose controller's
 * current direct influence (`effectiveStats.directInfluence`, after any
 * reduction such as Stormcrow td-73 or Bade to Rule le-167) no longer covers
 * them, to general influence.
 *
 * Followers are paid for the same way admission pays for them
 * ({@link directInfluenceLedgerFor}: unrestricted influence first, then any
 * matching restricted allotment), so a legally admitted follower is never
 * released by this check. The followers drawing the most on the controller's
 * *unrestricted* influence are released first — that clears the shortfall in
 * the fewest releases; the rules give no order for several followers becoming
 * unaffordable at once.
 *
 * - `deferred: true` — the release happens at the end of the organization
 *   phase in which the reduction was made; the released follower is flagged
 *   `influenceUnsubtracted` so its mind is charged only from the player's next
 *   organization phase.
 * - `deferred: false` — the release happens as the player's organization phase
 *   begins, for a reduction made earlier: that phase *is* the "next
 *   organization phase" of 2.II.2.2.3, so the mind counts against general
 *   influence at once.
 *
 * A released follower is also stamped via {@link ringwraithReclaimMark}, as in
 * {@link freeOrDiscardFollowers}. Returns `state` unchanged (and no ids) when
 * nothing is released; otherwise a recomputed state and the released ids.
 */
export function releaseOverextendedFollowers(
  state: GameState,
  playerIndex: number,
  options: { readonly deferred: boolean; readonly logPrefix: string },
): { state: GameState; releasedIds: CardInstanceId[] } {
  const { deferred, logPrefix } = options;
  const player = state.players[playerIndex];
  const characters: Record<CardInstanceId, CharacterInPlay> = { ...player.characters };
  const releasedIds: CardInstanceId[] = [];

  for (const controllerId of Object.keys(player.characters) as CardInstanceId[]) {
    const controller = characters[controllerId];
    if (!controller || controller.followers.length === 0) continue;
    const available = controller.effectiveStats.directInfluence;

    const ledger = directInfluenceLedgerFor(state, controller, { characters });
    let shortfall = -ledger.unrestricted;
    if (shortfall <= 0) continue;

    const releasedFollowerIds: CardInstanceId[] = [];
    for (const { followerId, charge } of ledger.charges) {
      if (shortfall <= 0) break;
      if (charge <= 0) continue;
      releasedFollowerIds.push(followerId);
      shortfall -= charge;
    }
    if (releasedFollowerIds.length === 0) continue;

    const controllerName = resolveDef(state, controller.instanceId)?.name ?? controllerId as string;
    for (const followerId of releasedFollowerIds) {
      const follower = characters[followerId];
      const followerDef = resolveDef(state, follower.instanceId);
      const followerName = followerDef?.name ?? followerId as string;
      const followerMind = follower.effectiveStats.mind ?? (followerDef && isCharacterCard(followerDef) ? followerDef.mind : null);
      logDetail(`${logPrefix}: ${controllerName}'s direct influence (${available}) no longer covers follower ${followerName} (mind ${followerMind ?? '?'}) — releasing to general influence, ${deferred ? 'mind deferred to the next organization phase' : 'mind charged to general influence now'} (CoE 2.II.2.2.3)`);
      characters[followerId] = {
        ...follower,
        controlledBy: 'general',
        ...(deferred ? { influenceUnsubtracted: true } : {}),
        ...ringwraithReclaimMark(state, follower),
      };
      releasedIds.push(followerId);
    }
    characters[controllerId] = {
      ...controller,
      followers: controller.followers.filter(id => !releasedFollowerIds.includes(id)),
    };
  }

  if (releasedIds.length === 0) return { state, releasedIds };
  return {
    state: recomputeDerived(updatePlayer(state, playerIndex, p => ({ ...p, characters }))),
    releasedIds,
  };
}
