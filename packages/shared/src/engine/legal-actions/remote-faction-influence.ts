/**
 * @module legal-actions/remote-faction-influence
 *
 * `remote-faction-influence` (Old Road tw-294): "Tap a character at a untapped
 * Haven during the site phase. The character makes an attempt to bring a
 * faction into play (reveal the faction with the card). The length of the
 * site path from this Haven to the site at which the faction can be played
 * must be two or less (this must be verified by an available site card). The
 * influence check for this attempt is modified by -1 and is not modified by
 * the influencing character's direct influence. If the attempt is successful
 * tap the character's site. May be used to influence an opponent's faction
 * only when you are attempting to bring your copy of the faction into play."
 *
 * Emits, during the site phase's play-resources step, `influence-attempt`
 * actions carrying `viaRemoteInfluence` for every (faction in hand ×
 * reachable faction site × untapped character) and — for an opponent's
 * in-play faction — reveal-only `opponent-influence-attempt` variants. The
 * reachability test ({@link remoteInfluenceSites}) is shared with the
 * declare handlers in `reducer-site.ts`, which re-validate the choice.
 */

import type { GameState, PlayerId, PlayerState, CardInstanceId, CardDefinitionId, CardInstance, SitePhaseState, EvaluatedAction, FactionCard, SiteCard, CardDefinition } from '../../index.js';
import type { RemoteFactionInfluenceEffect } from '../../types/effects.js';
import type { RemoteFactionInfluenceTerms, RemoteInfluenceChoice } from '../../types/actions-site.js';
import { isSiteCard, isFactionCard, isCharacterCard, isResourceEventCard } from '../../types/cards.js';
import { CardStatus } from '../../types/common.js';
import {
  defById, findCardEffect, findPlayConditionEffects, countCopiesInPlay, isHavenForPlayer, siteMatchesEntry,
  siteRegionTypeOf, siteHasDragonAtHomeVictory, siteFactionLockedByAgentHomeSite, effectiveGeneralInfluence,
} from '../reducer-utils.js';
import { isUnderDeepsSurfaceSite } from './organization-companies.js';
import { manifestationOfEntityInPlay, manifestationInCardsInPlay, manifestIdOf } from '../manifestations.js';
import { buildControllerInPlayNames } from '../recompute-derived.js';
import { factionInfluenceModifier } from '../faction-influence-modifier.js';
import { crossAlignmentInfluencePenalty } from '../../alignment-rules.js';
import { notPlayable } from './action-builders.js';
import { viableAction } from './evaluated.js';
import { logDetail } from './log.js';

/** The `remote-faction-influence` effect on a card definition, if any. */
export function findRemoteFactionInfluenceEffect(def: CardDefinition | undefined): RemoteFactionInfluenceEffect | undefined {
  if (!isResourceEventCard(def)) return undefined;
  return findCardEffect(def, 'remote-faction-influence');
}

/** The roll terms a `remote-faction-influence` effect imposes for a chosen faction site. */
export function remoteInfluenceTerms(effect: RemoteFactionInfluenceEffect, siteDefinitionId: CardDefinitionId): RemoteFactionInfluenceTerms {
  return { siteDefinitionId, modifier: effect.checkModifier, ignoreDirectInfluence: effect.ignoreDirectInfluence === true };
}

/** Number of regions in a printed site path (a doubled region type counts twice). */
function sitePathLength(path: readonly string[]): number {
  return path.reduce((n, r) => n + (r.startsWith('double-') ? 2 : 1), 0);
}

/**
 * Site cards "available" to `player` that verify a site path of at most
 * `maxLength` regions from the Haven `havenDef`: hero site cards in the
 * player's location deck or under the player's companies, whose nearest
 * Haven is `havenDef` (or Havens whose haven path to it is that short).
 * The Haven itself is excluded — a faction playable there is influenced
 * normally.
 */
export function remoteInfluenceSites(
  state: GameState,
  player: PlayerState,
  havenDef: SiteCard,
  maxLength: number,
): SiteCard[] {
  const candidateIds = new Set<string>();
  for (const c of player.siteDeck) candidateIds.add(c.definitionId as string);
  for (const company of player.companies) {
    if (company.currentSite) candidateIds.add(company.currentSite.definitionId as string);
    if (company.destinationSite) candidateIds.add(company.destinationSite.definitionId as string);
  }
  const sites: SiteCard[] = [];
  for (const id of candidateIds) {
    const def = defById(state, id as CardDefinitionId);
    if (!def || !isSiteCard(def) || def.name === havenDef.name) continue;
    const path = def.siteType === 'haven'
      ? def.havenPaths?.[havenDef.name]
      : def.nearestHaven === havenDef.name ? def.sitePath : undefined;
    if (!path || sitePathLength(path) > maxLength) continue;
    sites.push(def);
  }
  return sites;
}

/** Whether `factionDef` can be played at `siteDef` (its printed `playableAt` list). */
export function factionPlayableAtSite(state: GameState, factionDef: FactionCard, siteDef: SiteCard): boolean {
  return factionDef.playableAt.some(entry => siteMatchesEntry(
    siteDef, entry, siteDef.siteType, siteRegionTypeOf(state, siteDef),
    isUnderDeepsSurfaceSite(state, siteDef), siteHasDragonAtHomeVictory(state, siteDef.id),
  ));
}

/** Faction sites reachable from the haven for `factionDef`, excluding sites an agent lock bars faction plays at. */
export function reachableFactionSites(state: GameState, factionDef: FactionCard, sites: readonly SiteCard[]): SiteCard[] {
  return sites.filter(site => factionPlayableAtSite(state, factionDef, site)
    && !siteFactionLockedByAgentHomeSite(state, site.name));
}

/** Result of {@link remoteFactionInfluenceActions}. */
export interface RemoteFactionInfluenceResult {
  readonly actions: EvaluatedAction[];
  /** Hand instances (events and factions) these actions account for. */
  readonly evaluated: ReadonlySet<string>;
}

/**
 * Old Road-style remote faction influence actions for the active company's
 * play-resources step.
 */
export function remoteFactionInfluenceActions(
  state: GameState,
  playerId: PlayerId,
  siteState: SitePhaseState,
  company: { readonly characters: readonly CardInstanceId[]; readonly currentSite: { readonly definitionId: CardDefinitionId; readonly status: CardStatus } | null },
  player: PlayerState,
): RemoteFactionInfluenceResult {
  const actions: EvaluatedAction[] = [];
  const evaluated = new Set<string>();
  const events = player.hand
    .map(c => ({ card: c, effect: findRemoteFactionInfluenceEffect(defById(state, c.definitionId)) }))
    .filter((e): e is { card: typeof e.card; effect: RemoteFactionInfluenceEffect } => e.effect !== undefined);
  if (events.length === 0) return { actions, evaluated };

  const siteDef = company.currentSite ? defById(state, company.currentSite.definitionId) : undefined;
  const atHaven = !!siteDef && isSiteCard(siteDef)
    && isHavenForPlayer(siteDef, player.alignment, { state, siteDefinitionId: siteDef.id, playerId });
  const untapped = company.characters
    .map(id => player.characters[id])
    .filter(ch => ch !== undefined && ch.status === CardStatus.Untapped && isCharacterCard(defById(state, ch.definitionId)));

  for (const { card: eventCard, effect } of events) {
    evaluated.add(eventCard.instanceId as string);
    const eventName = defById(state, eventCard.definitionId)?.name ?? 'card';
    const reason = !atHaven || !siteDef || !isSiteCard(siteDef)
      ? 'the company is not at a Haven'
      : company.currentSite?.status !== CardStatus.Untapped
        ? 'the Haven is tapped'
        : untapped.length === 0 ? 'no untapped character at the Haven' : undefined;
    if (reason || !siteDef || !isSiteCard(siteDef)) {
      logDetail(`${eventName}: not playable — ${reason}`);
      actions.push(notPlayable(playerId, eventCard.instanceId, `${eventName}: ${reason}`));
      continue;
    }

    const sites = remoteInfluenceSites(state, player, siteDef, effect.maxSitePathLength);
    logDetail(`${eventName}: sites verified within ${effect.maxSitePathLength} regions of ${siteDef.name}: [${sites.map(s => s.name).join(', ')}]`);
    let emitted = 0;

    // ── Your own faction from hand ────────────────────────────────────────
    for (const factionCard of player.hand) {
      const factionDef = defById(state, factionCard.definitionId);
      if (!factionDef || !isFactionCard(factionDef)) continue;
      if (factionPlayableAtSite(state, factionDef, siteDef)) continue; // normal play at this Haven
      if (factionDef.unique && countCopiesInPlay(state, factionDef.name) > 0) continue;
      if (manifestIdOf(factionDef) !== undefined
        && (manifestationOfEntityInPlay(state, factionDef) ?? manifestationInCardsInPlay(state, factionDef))) continue;
      const inPlayNames = buildControllerInPlayNames(state, playerId);
      if (findPlayConditionEffects(factionDef, 'card-in-play').some(c => c.cardName && !inPlayNames.includes(c.cardName))) continue;

      for (const target of reachableFactionSites(state, factionDef, sites)) {
        const terms = remoteInfluenceTerms(effect, target.id);
        for (const ch of untapped) {
          const chDef = defById(state, ch.definitionId);
          if (factionDef.requiredInfluencerName !== undefined && chDef?.name !== factionDef.requiredInfluencerName) continue;
          const influence = factionInfluenceModifier(state, player, factionDef, factionCard.instanceId, ch.instanceId, target.id, 0, terms);
          if (!influence) continue;
          const need = influence.autoInfluence ? 0 : factionDef.influenceNumber - influence.modifier;
          logDetail(`${eventName}: ${chDef?.name ?? '?'} may influence ${factionDef.name} (at ${target.name}) from ${siteDef.name}, need ${need}`);
          actions.push(viableAction({
            type: 'influence-attempt',
            player: playerId,
            factionInstanceId: factionCard.instanceId,
            influencingCharacterId: ch.instanceId,
            need,
            explanation: `${eventName} from ${siteDef.name} to ${target.name}: need roll >= ${need} (influence # ${factionDef.influenceNumber}, ${influence.parts.join(', ')})`,
            viaRemoteInfluence: { eventInstanceId: eventCard.instanceId, siteDefinitionId: target.id },
          }));
          evaluated.add(factionCard.instanceId as string);
          emitted++;
        }
      }
    }

    // ── An opponent's faction, only while revealing your copy ─────────────
    const opponent = state.players.find(p => p.id !== playerId);
    const oppAllowed = siteState.siteEntered && state.turnNumber > 2 && siteState.opponentInteractionThisTurn === null;
    if (opponent && oppAllowed) {
      const crossPenalty = crossAlignmentInfluencePenalty(player.alignment, opponent.alignment);
      const opponentGI = effectiveGeneralInfluence(state, opponent.id) - opponent.generalInfluenceUsed;
      for (const factionInPlay of opponent.cardsInPlay) {
        const factionDef = defById(state, factionInPlay.definitionId);
        if (!factionDef || !isFactionCard(factionDef) || factionDef.noOpponentInfluence) continue;
        if (factionPlayableAtSite(state, factionDef, siteDef)) continue; // normal re-influence here
        const copy = player.hand.find(h => defById(state, h.definitionId)?.name === factionDef.name && isFactionCard(defById(state, h.definitionId)));
        if (!copy) continue;
        const target = reachableFactionSites(state, factionDef, sites)[0];
        if (!target) continue;
        for (const ch of untapped) {
          const chName = defById(state, ch.definitionId)?.name ?? '?';
          const explanation = `${eventName} from ${siteDef.name} to ${target.name}: DI not counted, ${effect.checkModifier} modifier, opponent GI: ${opponentGI}, faction in-play influence #: ${factionDef.inPlayInfluenceNumber ?? factionDef.influenceNumber} (reveal identical → target treated as 0)${crossPenalty ? `, cross-alignment penalty: ${crossPenalty}` : ''}`;
          logDetail(`${eventName}: ${chName} may re-influence opponent's ${factionDef.name} revealing own copy`);
          actions.push(viableAction({
            type: 'opponent-influence-attempt',
            player: playerId,
            influencingCharacterId: ch.instanceId,
            targetPlayer: opponent.id,
            targetInstanceId: factionInPlay.instanceId,
            targetKind: 'faction',
            revealedCardInstanceId: copy.instanceId,
            explanation,
            viaRemoteInfluence: { eventInstanceId: eventCard.instanceId, siteDefinitionId: target.id },
          }));
          emitted++;
        }
      }
    }

    if (emitted === 0) {
      logDetail(`${eventName}: no faction playable within ${effect.maxSitePathLength} regions of ${siteDef.name}`);
      actions.push(notPlayable(playerId, eventCard.instanceId, `${eventName}: no faction in hand playable at a site within ${effect.maxSitePathLength} regions of ${siteDef.name}`));
    }
  }
  return { actions, evaluated };
}

/**
 * Re-validate a declared {@link RemoteInfluenceChoice} for the declare
 * handlers: the event is in hand and carries `remote-faction-influence`, the
 * untapped influencer stands at an untapped Haven, and the chosen site is
 * verified within the event's path length. Faction-specific playability is
 * checked by the caller ({@link reachableFactionSites}).
 */
export function validateRemoteInfluence(
  state: GameState,
  player: PlayerState,
  influencerId: CardInstanceId,
  choice: RemoteInfluenceChoice,
): { readonly effect: RemoteFactionInfluenceEffect; readonly eventCard: CardInstance; readonly site: SiteCard } | { readonly error: string } {
  const eventCard = player.hand.find(c => c.instanceId === choice.eventInstanceId);
  const effect = eventCard ? findRemoteFactionInfluenceEffect(defById(state, eventCard.definitionId)) : undefined;
  if (!eventCard || !effect) return { error: 'Remote-influence event not found in hand' };
  const company = player.companies.find(c => c.characters.includes(influencerId));
  const haven = company?.currentSite ? defById(state, company.currentSite.definitionId) : undefined;
  if (!company?.currentSite || !haven || !isSiteCard(haven)
    || !isHavenForPlayer(haven, player.alignment, { state, siteDefinitionId: haven.id, playerId: player.id })) {
    return { error: 'Remote influence requires the influencer to be at a Haven' };
  }
  if (company.currentSite.status !== CardStatus.Untapped) return { error: 'Remote influence requires an untapped Haven' };
  const site = remoteInfluenceSites(state, player, haven, effect.maxSitePathLength).find(s => s.id === choice.siteDefinitionId);
  if (!site) return { error: `Site ${choice.siteDefinitionId as string} is not verified within ${effect.maxSitePathLength} regions of ${haven.name}` };
  logDetail(`Remote influence: ${haven.name} → ${site.name} verified (max ${effect.maxSitePathLength} regions)`);
  return { effect, eventCard, site };
}
