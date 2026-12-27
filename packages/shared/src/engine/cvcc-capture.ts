/**
 * @module engine/cvcc-capture
 *
 * Company-vs-company capture hosts — the `cvcc-capture-off-to-side` effect
 * (Sack Over the Head as-99):
 *
 *   "Playable on a Troll minion whose company is attacking a hero company with
 *    at least one Dwarf or Hobbit. For each successful strike against a Dwarf
 *    or Hobbit, the character is not wounded, but rather placed 'off to the
 *    side' with this card. Discard if no characters are placed with this card.
 *    Target Troll cannot move to a Darkhaven. At the start of your turn, make a
 *    roll for each character placed with this card. If the result is greater
 *    than 8, the character is eliminated. If target Troll is wounded or removed
 *    from active play, discard this card and the surviving Dwarves and Hobbits
 *    form a company at the Troll's current site or new site."
 *
 * CRF: "Affects any Hobbit or Dwarf wounded by the attack, not just those
 * wounded by the Troll. Its effect is not considered to be taking prisoners."
 * — so captives are ordinary MEAS §1 set-aside cards (no prisoner scoring),
 * and every successful strike of the attack counts, whichever attacker made it.
 *
 * Pieces:
 *
 * - **Play** ({@link cvccCapturePlayActions} / {@link handlePlayCvccCaptureEvent}):
 *   a `play-permanent-event` with `targetCharacterId` offered to the attacking
 *   player inside the CvCC (pre-assignment and the attacker's step of each
 *   strike sequence). Resolves at once — like Sacrifice of Form's in-combat
 *   play — into `cardsInPlay` with `attachedTo` the target, and arms the
 *   combat via `CombatState.cvccCaptureHostInstanceId`.
 * - **Capture** ({@link cvccCaptureAppliesToStrike}): `resolveStrikeCvCC`
 *   turns a successful strike against a victim-race defender into
 *   `result: 'captured'` (no wound, no body check), queuing the defender on
 *   the host's `pendingCvccCaptives`. The physical placement is deferred
 *   until the attack ends (the host is no longer the combat's armed host) so
 *   no character data vanishes while other strikes still resolve.
 * - **Lifecycle sweep** ({@link sweepCvccCapture}, `postReduce`, before
 *   `sweepSetAside`): places pending captives; discards a host with no
 *   character placed with it once its attack is over; and when the target is
 *   wounded or has left play, discards the host and releases the captives
 *   (with the possessions set aside alongside them) as one new company at the
 *   target's current site.
 * - **Escape roll** ({@link enqueueCvccCaptureEscapeRolls}): at the start of
 *   the controller's turn (untap phase entry) one `dice-check` per captive;
 *   above the threshold → `eliminate-set-aside-character`
 *   ({@link eliminateSetAsideCharacter}).
 *
 * Captives are placed with `setAsideCompanyCharacter`, which appends the
 * character card followed by its items and allies to the host's `setAside`
 * list. That order is the grouping record: every non-character child belongs
 * to the nearest preceding character child ({@link setAsideGroups}).
 */

import type { GameState, CardInstanceId, PlayerId, PlayerState, CombatState, EvaluatedAction, CharacterInPlay, Company, SiteInPlay, CardInstance } from '../index.js';
import type { CardInPlay, ItemInPlay, AllyInPlay } from '../types/state-cards.js';
import type { CvccCaptureOffToSideEffect } from '../types/effects.js';
import type { ReducerResult } from './reducer-utils.js';
import { CardStatus } from '../types/common.js';
import { isCharacterCard, isAllyCard } from '../types/cards.js';
import { ownerOf } from '../types/state.js';
import { Phase } from '../types/state-phases.js';
import { getPlayerIndex } from '../state-utils.js';
import { logDetail } from './legal-actions/log.js';
import { viableAction } from './legal-actions/evaluated.js';
import { cardName, cleanupEmptyCompanies, companyById, defById, findCardEffect, findCharacterCompany, nextCompanyId, playerById, removeById, findById, updatePlayer, toCardInstance } from './reducer-utils.js';
import { setAsideCompanyCharacter, isSetAsideCard } from './set-aside.js';
import { freeOrDiscardFollowers } from './follower-dispersal.js';
import { freshCharacterInPlay } from './state-factories.js';
import { enqueueResolution } from './pending.js';

const EFFECT = 'cvcc-capture-off-to-side' as const;

/** The card's `cvcc-capture-off-to-side` effect, if it has one. */
function captureEffectOf(state: GameState, definitionId: CardInPlay['definitionId']): CvccCaptureOffToSideEffect | undefined {
  return findCardEffect(defById(state, definitionId), EFFECT);
}

/** Printed race of a character definition (empty string for non-characters). */
function raceOf(state: GameState, definitionId: CardInPlay['definitionId']): string {
  const def = defById(state, definitionId);
  return def && isCharacterCard(def) ? (def.race as string) : '';
}

/**
 * Legal `play-permanent-event` actions for `cvcc-capture-off-to-side` cards in
 * the attacking player's hand during a CvCC. Requires: the player is the
 * attacker; no capture host is armed for this attack yet; the defending
 * player's alignment is one of `defenderAlignments`; the defending company has
 * at least one `victimRaces` character. One action per attacking character of
 * `targetRace`.
 */
export function cvccCapturePlayActions(state: GameState, playerId: PlayerId, combat: CombatState): EvaluatedAction[] {
  if (!combat.isCvCC || combat.attackSource.type !== 'company-attack') return [];
  if (playerId !== combat.attackingPlayerId) return [];
  if (combat.cvccCaptureHostInstanceId !== undefined) return [];
  const atkPlayer = playerById(state, combat.attackingPlayerId);
  const defPlayer = playerById(state, combat.defendingPlayerId);
  if (!atkPlayer || !defPlayer) return [];
  const atkCompany = companyById(atkPlayer.companies, combat.attackSource.attackingCompanyId);
  const defCompany = companyById(defPlayer.companies, combat.companyId);
  if (!atkCompany || !defCompany) return [];

  const actions: EvaluatedAction[] = [];
  for (const card of atkPlayer.hand) {
    const eff = captureEffectOf(state, card.definitionId);
    if (!eff) continue;
    const name = cardName(state, card.definitionId);
    if (!eff.defenderAlignments.includes(defPlayer.alignment as string)) {
      logDetail(`${name}: defending company is not a ${eff.defenderAlignments.join('/')} company — not playable`);
      continue;
    }
    const hasVictim = defCompany.characters.some(id => {
      const ch = defPlayer.characters[id];
      return ch !== undefined && eff.victimRaces.includes(raceOf(state, ch.definitionId));
    });
    if (!hasVictim) {
      logDetail(`${name}: defending company has no ${eff.victimRaces.join('/')} — not playable`);
      continue;
    }
    for (const charId of atkCompany.characters) {
      const ch = atkPlayer.characters[charId];
      if (!ch || raceOf(state, ch.definitionId) !== eff.targetRace) continue;
      logDetail(`${name}: playable on attacking ${eff.targetRace} ${charId as string}`);
      actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId: card.instanceId, targetCharacterId: charId }));
    }
  }
  return actions;
}

/**
 * Combat handler for `play-permanent-event` — only `cvcc-capture-off-to-side`
 * cards are playable mid-combat. Validates against
 * {@link cvccCapturePlayActions}, moves the card from hand into the player's
 * `cardsInPlay` attached to the target character, and arms the combat.
 */
export function handlePlayCvccCaptureEvent(state: GameState, action: import('../index.js').GameAction, combat: CombatState): ReducerResult {
  if (action.type !== 'play-permanent-event') return { state, error: `Expected play-permanent-event, got ${action.type}` };
  const legal = cvccCapturePlayActions(state, action.player, combat).some(ea =>
    ea.action.type === 'play-permanent-event'
    && ea.action.cardInstanceId === action.cardInstanceId
    && ea.action.targetCharacterId === action.targetCharacterId);
  if (!legal) return { state, error: 'This permanent-event cannot be played during this combat' };

  const playerIdx = getPlayerIndex(state, action.player);
  const handCard = findById(state.players[playerIdx].hand, action.cardInstanceId);
  if (!handCard || !action.targetCharacterId) return { state, error: 'Card not found in hand' };
  const targetId = action.targetCharacterId;

  logDetail(`${cardName(state, handCard.definitionId)}: played on attacking ${targetId as string} — successful strikes of this attack against victims capture instead of wounding`);
  const next = updatePlayer(state, playerIdx, p => ({
    ...p,
    hand: removeById(p.hand, handCard.instanceId),
    cardsInPlay: [
      ...p.cardsInPlay,
      { instanceId: handCard.instanceId, definitionId: handCard.definitionId, status: CardStatus.Untapped, attachedTo: targetId },
    ],
  }));
  return { state: { ...next, combat: { ...combat, cvccCaptureHostInstanceId: handCard.instanceId } } };
}

/**
 * True when the strike just won by the attacker against `defenderDefinitionId`
 * captures instead of wounding: the combat is armed with a capture host that
 * is still in play (not set aside) and the defender's race is a victim race.
 */
export function cvccCaptureAppliesToStrike(state: GameState, combat: CombatState, defenderDefinitionId: CardInPlay['definitionId']): boolean {
  const hostId = combat.cvccCaptureHostInstanceId;
  if (!hostId) return false;
  const host = findLiveHost(state, hostId);
  if (!host) return false;
  const eff = captureEffectOf(state, host.card.definitionId);
  return !!eff && eff.victimRaces.includes(raceOf(state, defenderDefinitionId));
}

/** Locate a live (non-set-aside) host card in either player's `cardsInPlay`. */
function findLiveHost(state: GameState, hostId: CardInstanceId): { playerIdx: number; card: CardInPlay } | undefined {
  for (let i = 0; i < state.players.length; i++) {
    const card = state.players[i].cardsInPlay.find(c => c.instanceId === hostId && !isSetAsideCard(c));
    if (card) return { playerIdx: i, card };
  }
  return undefined;
}

/**
 * Split a host's `setAside` list into per-character groups: each character
 * child followed by the non-character children (its items/allies) placed after
 * it. Non-character children before any character are returned ungrouped in
 * `loose`.
 */
export function setAsideGroups(state: GameState, childIds: readonly CardInstanceId[], holder: PlayerState): { groups: { characterId: CardInstanceId; possessions: CardInPlay[] }[]; loose: CardInPlay[] } {
  const groups: { characterId: CardInstanceId; possessions: CardInPlay[] }[] = [];
  const loose: CardInPlay[] = [];
  for (const id of childIds) {
    const card = holder.cardsInPlay.find(c => c.instanceId === id);
    if (!card) continue;
    if (isCharacterCard(defById(state, card.definitionId))) {
      groups.push({ characterId: id, possessions: [] });
    } else if (groups.length > 0) {
      groups[groups.length - 1].possessions.push(card);
    } else {
      loose.push(card);
    }
  }
  return { groups, loose };
}

/** Remove the given children from the holder's `cardsInPlay` and from their host's `setAside`. */
function detachChildren(state: GameState, holderIdx: number, hostId: CardInstanceId, ids: ReadonlySet<string>): GameState {
  return updatePlayer(state, holderIdx, p => ({
    ...p,
    cardsInPlay: p.cardsInPlay
      .filter(c => !ids.has(c.instanceId as string))
      .map(c => {
        if (c.instanceId !== hostId || !c.setAside) return c;
        const pruned = c.setAside.filter(id => !ids.has(id as string));
        if (pruned.length > 0) return { ...c, setAside: pruned };
        const { setAside: _s, ...rest } = c;
        void _s;
        return rest;
      }),
  }));
}

/**
 * Index of the player owning a card held off to the side with a host
 * controlled by `holderIdx`: its {@link ownerOf} player, falling back to the
 * holder's opponent (captives are always taken from the opposing company).
 */
function captiveOwnerIdx(state: GameState, holderIdx: number, instanceId: CardInstanceId): number {
  const idx = state.players.findIndex(p => p.id === ownerOf(instanceId));
  return idx >= 0 ? idx : 1 - holderIdx;
}

/** Append cards to the discard pile of each card's owner. */
function discardToOwners(state: GameState, holderIdx: number, cards: readonly CardInstance[]): GameState {
  let s = state;
  for (const card of cards) {
    const idx = captiveOwnerIdx(s, holderIdx, card.instanceId);
    s = updatePlayer(s, idx, p => ({ ...p, discardPile: [...p.discardPile, card] }));
  }
  return s;
}

/**
 * `dice-check` branch `eliminate-set-aside-character`: eliminate a captive
 * held off to the side — the character card to its owner's out-of-play pile,
 * its set-aside possessions to their owners' discard piles. No-op if the card
 * is no longer set aside.
 */
export function eliminateSetAsideCharacter(state: GameState, characterId: CardInstanceId): GameState {
  const holderIdx = state.players.findIndex(p => p.cardsInPlay.some(c => c.instanceId === characterId && isSetAsideCard(c)));
  if (holderIdx < 0) {
    logDetail(`eliminate-set-aside-character: ${characterId as string} is not set aside — no-op`);
    return state;
  }
  const holder = state.players[holderIdx];
  const child = holder.cardsInPlay.find(c => c.instanceId === characterId)!;
  const hostId = child.setAsideHost!;
  const host = holder.cardsInPlay.find(c => c.instanceId === hostId);
  const group = setAsideGroups(state, host?.setAside ?? [], holder).groups.find(g => g.characterId === characterId);
  const possessions = group?.possessions ?? [];
  const ids = new Set<string>([characterId as string, ...possessions.map(c => c.instanceId as string)]);
  logDetail(`${cardName(state, child.definitionId)} held off to the side is eliminated — ${possessions.length} possession(s) discarded`);

  let s = detachChildren(state, holderIdx, hostId, ids);
  s = updatePlayer(s, captiveOwnerIdx(s, holderIdx, characterId), p => ({ ...p, outOfPlayPile: [...p.outOfPlayPile, toCardInstance(child)] }));
  return discardToOwners(s, holderIdx, possessions.map(toCardInstance));
}

/**
 * At the start of the active player's turn, enqueue one escape roll per
 * character held off to the side with each of their `cvcc-capture-off-to-side`
 * hosts: 2d6 greater than `eliminateRollAbove` eliminates the character.
 */
export function enqueueCvccCaptureEscapeRolls(state: GameState): GameState {
  const activeId = state.activePlayer;
  if (!activeId) return state;
  const player = state.players[getPlayerIndex(state, activeId)];
  let next = state;
  for (const host of player.cardsInPlay) {
    if (isSetAsideCard(host) || !host.setAside?.length) continue;
    const eff = captureEffectOf(state, host.definitionId);
    if (!eff) continue;
    for (const { characterId } of setAsideGroups(state, host.setAside, player).groups) {
      const child = player.cardsInPlay.find(c => c.instanceId === characterId)!;
      const name = cardName(state, child.definitionId);
      logDetail(`Start of turn: ${cardName(state, host.definitionId)} — escape roll for ${name} (eliminated if > ${eff.eliminateRollAbove})`);
      next = enqueueResolution(next, {
        source: host.instanceId,
        actor: activeId,
        scope: { kind: 'phase', phase: Phase.Untap },
        kind: {
          type: 'dice-check',
          label: `${cardName(state, host.definitionId)}: ${name} is eliminated if > ${eff.eliminateRollAbove}`,
          roller: activeId,
          modifiers: [],
          threshold: eff.eliminateRollAbove,
          comparison: 'gt',
          targetInstanceId: characterId,
          onPass: { type: 'eliminate-set-aside-character' },
          continuation: { kind: 'dequeue-only' },
        },
      });
    }
  }
  return next;
}

/** Place each pending captive of a just-ended attack off to the side with its host. */
function placePendingCaptives(state: GameState, hostId: CardInstanceId, captives: readonly CardInstanceId[]): GameState {
  if (!findLiveHost(state, hostId)) {
    if (captives.length > 0) logDetail(`CvCC capture: host ${hostId as string} left play during the attack — ${captives.length} capture(s) lapse`);
    return state;
  }
  let s = state;
  for (const charId of captives) {
    const ownerIdx = s.players.findIndex(p => p.characters[charId] !== undefined);
    if (ownerIdx < 0) continue;
    const owner = s.players[ownerIdx];
    // The captive leaves its leader's followers, and its own followers revert
    // to general influence, before it goes off to the side.
    const characters: Record<CardInstanceId, CharacterInPlay> = { ...owner.characters };
    freeOrDiscardFollowers(s, characters, characters[charId], 'cvcc-capture');
    characters[charId] = { ...characters[charId], followers: [] };
    s = updatePlayer(s, ownerIdx, p => ({ ...p, characters }));
    logDetail(`CvCC capture: ${cardName(s, owner.characters[charId].definitionId)} placed off to the side with ${hostId as string}`);
    s = setAsideCompanyCharacter(s, hostId, charId);
  }
  return cleanupEmptyCompanies(s);
}

/**
 * Release every character group held with a host: rebuild each captive as an
 * untapped character under general influence carrying its set-aside items and
 * allies, and form one new company per owner at `site`. Loose possessions (no
 * character) are discarded to their owners.
 */
function releaseCaptives(state: GameState, holderIdx: number, hostId: CardInstanceId, childIds: readonly CardInstanceId[], site: SiteInPlay | null): GameState {
  const holder = state.players[holderIdx];
  const { groups, loose } = setAsideGroups(state, childIds, holder);
  const ids = new Set<string>();
  for (const g of groups) {
    ids.add(g.characterId as string);
    for (const c of g.possessions) ids.add(c.instanceId as string);
  }
  for (const c of loose) ids.add(c.instanceId as string);
  let s = detachChildren(state, holderIdx, hostId, ids);
  s = discardToOwners(s, holderIdx, loose.map(toCardInstance));

  const byOwner = new Map<number, CharacterInPlay[]>();
  for (const g of groups) {
    const child = holder.cardsInPlay.find(c => c.instanceId === g.characterId)!;
    const items: ItemInPlay[] = [];
    const allies: AllyInPlay[] = [];
    for (const p of g.possessions) {
      const entry = { instanceId: p.instanceId, definitionId: p.definitionId, status: CardStatus.Untapped };
      if (isAllyCard(defById(s, p.definitionId))) allies.push(entry);
      else items.push(entry);
    }
    const ch: CharacterInPlay = { ...freshCharacterInPlay(child, 'general', items), allies };
    const owner = captiveOwnerIdx(s, holderIdx, g.characterId);
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), ch]);
  }

  for (const [ownerIdx, chars] of byOwner) {
    const player = s.players[ownerIdx];
    const company: Company = {
      id: nextCompanyId(player),
      characters: chars.map(c => c.instanceId),
      currentSite: site,
      siteCardOwned: false,
      destinationSite: null,
      movementPath: [],
      moved: false,
      siteOfOrigin: null,
      onGuardCards: [],
      hazards: [],
    };
    logDetail(`CvCC capture release: ${chars.map(c => cardName(s, c.definitionId)).join(', ')} form company ${company.id as string} at ${site?.definitionId ?? 'no known site'}`);
    const characters = { ...player.characters };
    for (const c of chars) characters[c.instanceId] = c;
    s = updatePlayer(s, ownerIdx, p => ({ ...p, characters, companies: [...p.companies, company] }));
  }
  return s;
}

/** Move a live host card from its holder's `cardsInPlay` to the holder's discard pile. */
function discardHost(state: GameState, holderIdx: number, hostId: CardInstanceId): GameState {
  const host = state.players[holderIdx].cardsInPlay.find(c => c.instanceId === hostId);
  if (!host) return state;
  return updatePlayer(state, holderIdx, p => ({
    ...p,
    cardsInPlay: p.cardsInPlay.filter(c => c.instanceId !== hostId),
    discardPile: [...p.discardPile, toCardInstance(host)],
  }));
}

/** The site of the company holding `characterId` in `state` (current site), if any. */
function characterSite(state: GameState | undefined, playerIdx: number, characterId: CardInstanceId | undefined): SiteInPlay | null {
  if (!state || !characterId) return null;
  const player = state.players[playerIdx];
  const company = player ? findCharacterCompany(player.companies, characterId) : undefined;
  return company?.currentSite ?? null;
}

/**
 * `postReduce` sweep for `cvcc-capture-off-to-side` hosts (runs before
 * `sweepSetAside`, so released captives are never discarded as orphans):
 *
 * 1. An attack armed with a capture host just ended → place its pending
 *    captives off to the side with the host.
 * 2. A host whose target character is wounded or no longer in play → release
 *    its captives as a new company at the target's current (last known) site
 *    and discard the host. Also covers a host that left play in the same step
 *    as its target (captives still orphaned in `cardsInPlay`).
 * 3. A host outside its own attack with no character placed with it → discard.
 */
export function sweepCvccCapture(prev: GameState | undefined, next: GameState): GameState {
  let s = next;

  // Place the captives of hosts whose attack is over.
  for (let i = 0; i < s.players.length; i++) {
    for (const host of s.players[i].cardsInPlay) {
      if (!host.pendingCvccCaptives || s.combat?.cvccCaptureHostInstanceId === host.instanceId) continue;
      const captives = host.pendingCvccCaptives;
      s = updatePlayer(s, i, p => ({
        ...p,
        cardsInPlay: p.cardsInPlay.map(c => {
          if (c.instanceId !== host.instanceId) return c;
          const { pendingCvccCaptives: _p, ...rest } = c;
          void _p;
          return rest;
        }),
      }));
      s = placePendingCaptives(s, host.instanceId, captives);
    }
  }

  // Hosts that vanished together with their target: release their orphans.
  if (prev) {
    for (let i = 0; i < prev.players.length; i++) {
      for (const host of prev.players[i].cardsInPlay) {
        if (isSetAsideCard(host) || !host.setAside?.length || !captureEffectOf(prev, host.definitionId)) continue;
        if (findLiveHost(s, host.instanceId)) continue;
        const targetGone = !host.attachedTo || !s.players[i].characters[host.attachedTo];
        if (!targetGone) continue;
        const orphans = host.setAside.filter(id => s.players[i].cardsInPlay.some(c => c.instanceId === id && c.setAsideHost === host.instanceId));
        if (orphans.length === 0) continue;
        logDetail(`CvCC capture: host ${host.instanceId as string} left play with its target — releasing captives`);
        s = releaseCaptives(s, i, host.instanceId, orphans, characterSite(prev, i, host.attachedTo) ?? host.attachedBearerSite ?? null);
      }
    }
  }

  for (let i = 0; i < s.players.length; i++) {
    for (const host of [...s.players[i].cardsInPlay]) {
      if (isSetAsideCard(host) || !captureEffectOf(s, host.definitionId)) continue;
      const target = host.attachedTo ? s.players[i].characters[host.attachedTo] : undefined;
      if (!target || target.status === CardStatus.Inverted) {
        const site = characterSite(s, i, host.attachedTo) ?? characterSite(prev, i, host.attachedTo) ?? host.attachedBearerSite ?? null;
        logDetail(`${cardName(s, host.definitionId)}: target ${host.attachedTo as string} ${target ? 'wounded' : 'left play'} — discarding, captives form a company`);
        if (host.setAside?.length) s = releaseCaptives(s, i, host.instanceId, host.setAside, site);
        s = discardHost(s, i, host.instanceId);
        continue;
      }
      const site = characterSite(s, i, host.attachedTo);
      if (site && site.instanceId !== host.attachedBearerSite?.instanceId) {
        s = updatePlayer(s, i, p => ({
          ...p,
          cardsInPlay: p.cardsInPlay.map(c => c.instanceId === host.instanceId ? { ...c, attachedBearerSite: site } : c),
        }));
      }
      if (s.combat?.cvccCaptureHostInstanceId === host.instanceId) continue;
      const holder = s.players[i];
      const live = s.players[i].cardsInPlay.find(c => c.instanceId === host.instanceId)!;
      if (setAsideGroups(s, live.setAside ?? [], holder).groups.length === 0) {
        logDetail(`${cardName(s, host.definitionId)}: no characters placed with it — discarded`);
        s = discardHost(s, i, host.instanceId);
      }
    }
  }
  return s;
}
