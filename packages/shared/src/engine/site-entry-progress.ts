/**
 * @module site-entry-progress
 *
 * Two reactive post-reduce rules for resource permanent-events borne by a
 * character that track where their bearer goes:
 *
 * - {@link applySiteEntryProgress} — the `progress-on-site-entry` effect.
 *   Each time the bearer's company *enters* its site during a site phase and
 *   the effect's condition holds, the card advances one step: untapped →
 *   tapped → inverted. Detected as the prev/next `siteEntered` edge of the
 *   active company (every entry path — no automatic-attacks, automatic-attacks
 *   resolved, agent-attack windows — ends by setting `siteEntered`), so it
 *   fires at most once per site phase and never in the site phase in which
 *   the card was played (the company had to have entered already).
 * - {@link sweepAllyBoundItems} — the `discard-self-when-ally-leaves` effect.
 *   A card stamped with `boundToAllyInstanceId` at play time is discarded as
 *   soon as that ally no longer travels with a character in the bearer's
 *   company.
 *
 * Used by Padding Feet (as-96).
 */

import type { AllyInPlay, CardInstanceId, Company, GameState, PlayerState } from '../index.js';
import type { ProgressOnSiteEntryEffect, DiscardSelfWhenAllyLeavesEffect } from '../types/effects.js';
import { Alignment, CardStatus } from '../types/common.js';
import { Phase } from '../types/state-phases.js';
import { isCharacterCard } from '../types/cards.js';
import { matchesCondition } from '../effects/condition-matcher.js';
import { getEffectiveSkills } from './effects/resolver.js';
import { logDetail } from './legal-actions/log.js';
import { companySiteName, defById, getCardEffects, removeAttachment, toCardInstance, updateCharacter, updatePlayer } from './reducer-utils.js';

/**
 * Races of every character in an opponent **hero** (Wizard-player) company at
 * the same site as `company` — compared by site *name*, since the two players
 * hold different printings of a shared location. Empty when the opponent is
 * not a hero player or `company` has no site.
 */
export function sameSiteOpponentHeroRaces(state: GameState, playerIndex: number, company: Company | undefined): string[] {
  const siteName = companySiteName(state, company);
  if (!siteName) return [];
  const races: string[] = [];
  state.players.forEach((opp, oi) => {
    if (oi === playerIndex || opp.alignment !== Alignment.Wizard) return;
    for (const oc of opp.companies) {
      if (companySiteName(state, oc) !== siteName) continue;
      for (const cId of oc.characters) {
        const ch = opp.characters[cId];
        const def = ch ? defById(state, ch.definitionId) : undefined;
        if (def && isCharacterCard(def)) races.push(def.race);
      }
    }
  });
  return races;
}

/** Instance ids of every ally travelling with a character in `company`. */
export function companyAllyInstances(player: PlayerState, company: Company): AllyInPlay[] {
  return company.characters.flatMap(cId => player.characters[cId]?.allies ?? []);
}

/**
 * Prev/next diff: when the active company has just entered its site this
 * step, advance every `progress-on-site-entry` card its characters bear whose
 * condition holds (untapped → tapped, tapped → inverted).
 */
export function applySiteEntryProgress(prev: GameState, next: GameState): GameState {
  const ps = next.phaseState;
  if (ps.phase !== Phase.Site || !ps.siteEntered) return next;
  const prevPs = prev.phaseState;
  if (prevPs.phase === Phase.Site && prevPs.siteEntered && prevPs.activeCompanyIndex === ps.activeCompanyIndex) return next;

  const pi = next.players.findIndex(p => p.id === next.activePlayer);
  if (pi < 0) return next;
  const player = next.players[pi];
  const company = player.companies[ps.activeCompanyIndex];
  if (!company) return next;

  const siteName = companySiteName(next, company);
  const opponentHeroRaces = sameSiteOpponentHeroRaces(next, pi, company);
  let working = next;
  for (const charId of company.characters) {
    const ch = working.players[pi].characters[charId];
    if (!ch) continue;
    const charDef = defById(working, ch.definitionId);
    for (const item of ch.items) {
      const itemDef = defById(working, item.definitionId);
      const effect = getCardEffects(itemDef).find(
        (e): e is ProgressOnSiteEntryEffect => e.type === 'progress-on-site-entry',
      );
      if (!effect) continue;
      const ctx = {
        site: { name: siteName, opponentHeroRaces },
        bearer: {
          race: charDef && isCharacterCard(charDef) ? charDef.race : undefined,
          skills: getEffectiveSkills(working, ch, charDef as { skills?: readonly string[] } | undefined),
        },
      };
      if (effect.condition && !matchesCondition(effect.condition, ctx)) {
        logDetail(`progress-on-site-entry: "${itemDef?.name}" on ${charId as string} — company entered ${siteName ?? '?'} but condition fails (opponent hero races: [${opponentHeroRaces.join(', ')}])`);
        continue;
      }
      const nextStatus = item.status === CardStatus.Untapped ? CardStatus.Tapped
        : item.status === CardStatus.Tapped ? CardStatus.Inverted
          : undefined;
      if (!nextStatus) {
        logDetail(`progress-on-site-entry: "${itemDef?.name}" on ${charId as string} already inverted — no change`);
        continue;
      }
      logDetail(`progress-on-site-entry: "${itemDef?.name}" on ${charId as string} — company entered ${siteName ?? '?'} with condition met → ${item.status} → ${nextStatus}`);
      working = updatePlayer(working, pi, p => updateCharacter(p, charId, c => ({
        ...c,
        items: c.items.map(i => i.instanceId === item.instanceId ? { ...i, status: nextStatus } : i),
      })));
    }
  }
  return working;
}

/**
 * Sweep: discard every character-borne card bound to an ally (via
 * `boundToAllyInstanceId`) whose ally no longer travels with a character in
 * the bearer's company.
 */
export function sweepAllyBoundItems(state: GameState): GameState {
  if (state.phaseState.phase === Phase.Setup) return state;
  let working = state;
  for (let pi = 0; pi < working.players.length; pi++) {
    for (const ch of Object.values(working.players[pi].characters)) {
      for (const item of ch.items) {
        if (!item.boundToAllyInstanceId) continue;
        const player = working.players[pi];
        const company = player.companies.find(co => co.characters.includes(ch.instanceId));
        const stillThere = company
          ? companyAllyInstances(player, company).some(a => a.instanceId === item.boundToAllyInstanceId)
          : false;
        if (stillThere) continue;
        const def = defById(working, item.definitionId);
        const effect = getCardEffects(def).find(
          (e): e is DiscardSelfWhenAllyLeavesEffect => e.type === 'discard-self-when-ally-leaves',
        );
        logDetail(`discard-self-when-ally-leaves: "${def?.name ?? '?'}" on ${ch.instanceId as string} — ${effect?.allyName ?? 'bound ally'} (${item.boundToAllyInstanceId as string}) left the company → discarding`);
        const removed = removeAttachment(working.players[pi], 'items', item.instanceId);
        if (!removed) continue;
        working = updatePlayer(working, pi, () => ({
          ...removed.player,
          discardPile: [...removed.player.discardPile, toCardInstance(item)],
        }));
      }
    }
  }
  return working;
}

/**
 * Play-time binding for `discard-self-when-ally-leaves`: when `itemInstanceId`
 * (just attached to `charId`) carries the effect and an ally of that name is
 * with a character in the bearer's company, stamp the ally's instance id onto
 * the item. Called from permanent-event resolution (`chain-reducer.ts`).
 */
export function bindItemToCompanyAlly(state: GameState, charId: CardInstanceId, itemInstanceId: CardInstanceId): GameState {
  for (let pi = 0; pi < state.players.length; pi++) {
    const player = state.players[pi];
    const ch = player.characters[charId];
    if (!ch) continue;
    const item = ch.items.find(i => i.instanceId === itemInstanceId);
    if (!item) return state;
    const effect = getCardEffects(defById(state, item.definitionId)).find(
      (e): e is DiscardSelfWhenAllyLeavesEffect => e.type === 'discard-self-when-ally-leaves',
    );
    if (!effect) return state;
    const company = player.companies.find(co => co.characters.includes(charId));
    const ally = company
      ? companyAllyInstances(player, company).find(a => defById(state, a.definitionId)?.name === effect.allyName)
      : undefined;
    if (!ally) {
      logDetail(`discard-self-when-ally-leaves: no ${effect.allyName} in ${charId as string}'s company at play — card not bound`);
      return state;
    }
    logDetail(`discard-self-when-ally-leaves: binding ${itemInstanceId as string} to ${effect.allyName} (${ally.instanceId as string})`);
    return updatePlayer(state, pi, p => updateCharacter(p, charId, c => ({
      ...c,
      items: c.items.map(i => i.instanceId === itemInstanceId ? { ...i, boundToAllyInstanceId: ally.instanceId } : i),
    })));
  }
  return state;
}
