/**
 * @module ally-home-haven
 *
 * Post-action housekeeping for the `discard-allies-away-from-home` card
 * effect — *Reluctant Final Parting* (dm-84):
 *
 * > Discard any ally if its current site is an Under-deeps site or if its
 * > current site's nearest Haven/Darkhaven is not the same as the nearest
 * > Haven/Darkhaven for the site at which the ally can be played. Determine
 * > nearest Haven using site cards of the same alignment (minion/hero) as the
 * > ally. … This card has no effect on The Balrog ally.
 *
 * While any card carrying the effect is in play (either player's
 * `cardsInPlay`), every ally in play — both players' — is checked after each
 * action:
 *
 * - The ally's current site is its controlling character's company's
 *   `currentSite`. An Under-deeps site (the `under-deeps` keyword) discards it.
 * - Otherwise the site is re-read as the same-named site card of the ally's
 *   alignment (hero ally → hero site card, minion ally → minion site card — never the
 *   Balrog / Fallen-wizard printings,
 *   falling back to the site actually in play when no such card exists) and
 *   its nearest Haven taken (a Haven is its own nearest Haven).
 * - The ally's "home" Havens are the nearest Havens of **every** site card of
 *   the ally's alignment at which the ally can be played
 *   ({@link isCardPlayableAtSiteDef} — named sites, site types, regions,
 *   `any` entries, `play-target` site filters). The ally stays only when the
 *   current site's nearest Haven is one of them.
 *
 * Allies whose name is listed in `exemptAllyNames` (The Balrog) are ignored.
 * Each discarded ally goes to its controlling player's discard pile; cards
 * bound to it are cleaned up by the later orphan sweeps in `reducer.ts`.
 */
import type { GameState, PlayerState, CardInstance, SiteCard, AllyCard } from '../index.js';
import { Phase } from '../types/state-phases.js';
import { isAllyCard, isSiteCard } from '../types/cards.js';
import { logDetail } from './legal-actions/log.js';
import { defById, findCardEffect, toCardInstance, isCardPlayableAtSiteDef } from './reducer-utils.js';

/**
 * Site card types used to judge nearest Havens for an ally — "using site
 * cards of the same alignment (minion/hero) as the ally". Balrog and
 * Fallen-wizard site cards are not consulted (a Balrog-site Moria is a
 * Darkhaven, which would wrongly widen a minion ally's home).
 */
function siteCardTypesFor(ally: AllyCard): readonly string[] {
  return ally.cardType === 'minion-resource-ally' ? ['minion-site'] : ['hero-site'];
}

/** The nearest Haven of a site card — a Haven is its own nearest Haven. */
function nearestHavenOf(site: SiteCard): string | undefined {
  if (site.siteType === 'haven') return site.name;
  return site.nearestHaven ? site.nearestHaven : undefined;
}

/** True when the site card carries the `under-deeps` keyword. */
function isUnderDeeps(site: SiteCard): boolean {
  return (site.keywords as readonly string[] | undefined)?.includes('under-deeps') === true;
}

/** All site cards in the pool, grouped by card type, cached per pool. */
const sitesCache = new WeakMap<object, readonly SiteCard[]>();
function allSites(state: GameState): readonly SiteCard[] {
  const cached = sitesCache.get(state.cardPool);
  if (cached) return cached;
  const sites = (Object.values(state.cardPool)).filter(isSiteCard);
  sitesCache.set(state.cardPool, sites);
  return sites;
}

/**
 * The same-named site card of the ally's alignment, or `fallback` (the site
 * card actually in play) when the alignment has no such card.
 */
function siteForAlignment(state: GameState, ally: AllyCard, fallback: SiteCard): SiteCard {
  const types = siteCardTypesFor(ally);
  if (types.includes(fallback.cardType)) return fallback;
  for (const type of types) {
    const match = allSites(state).find(s => s.cardType === type && s.name === fallback.name);
    if (match) return match;
  }
  return fallback;
}

/**
 * The nearest Havens of every site card of the ally's alignment at which the
 * ally can be played.
 */
export function allyHomeHavens(state: GameState, ally: AllyCard): ReadonlySet<string> {
  const types = siteCardTypesFor(ally);
  const havens = new Set<string>();
  for (const site of allSites(state)) {
    if (!types.includes(site.cardType)) continue;
    if (!isCardPlayableAtSiteDef(ally, site, state)) continue;
    const haven = nearestHavenOf(site);
    if (haven) havens.add(haven);
  }
  return havens;
}

/**
 * Why the ally must be discarded at `currentSite`, or `null` if it stays.
 */
export function allyAwayFromHomeReason(state: GameState, ally: AllyCard, currentSite: SiteCard): string | null {
  if (isUnderDeeps(currentSite)) return `its site ${currentSite.name} is an Under-deeps site`;
  const site = siteForAlignment(state, ally, currentSite);
  const haven = nearestHavenOf(site);
  const home = allyHomeHavens(state, ally);
  if (haven !== undefined && home.has(haven)) return null;
  return `nearest Haven of ${site.name} (${haven ?? 'none'}) is not among its playable sites' [${[...home].join(', ')}]`;
}

/** Ally names exempt from every in-play `discard-allies-away-from-home` effect, or null if none is in play. */
function activeExemptions(state: GameState): ReadonlySet<string> | null {
  let exempt: Set<string> | null = null;
  for (const player of state.players) {
    for (const card of player.cardsInPlay) {
      const effect = findCardEffect(defById(state, card.definitionId), 'discard-allies-away-from-home');
      if (!effect) continue;
      exempt ??= new Set(effect.exemptAllyNames ?? []);
      // Several sources: an ally is exempt only if every source exempts it.
      for (const name of [...exempt]) {
        if (!(effect.exemptAllyNames ?? []).includes(name)) exempt.delete(name);
      }
    }
  }
  return exempt;
}

/**
 * Discards every ally that is away from its home Haven (or at an Under-deeps
 * site) while a `discard-allies-away-from-home` card is in play.
 */
export function sweepAlliesAwayFromHome(state: GameState): GameState {
  if (state.phaseState.phase === Phase.Setup) return state;
  const exempt = activeExemptions(state);
  if (!exempt) return state;

  let changed = false;
  const players = state.players.map((player): PlayerState => {
    const removed: CardInstance[] = [];
    let characters = player.characters;
    for (const company of player.companies) {
      if (!company.currentSite) continue;
      const siteDef = defById(state, company.currentSite.definitionId);
      if (!isSiteCard(siteDef)) continue;
      for (const charId of company.characters) {
        const char = characters[charId];
        if (!char || char.allies.length === 0) continue;
        const allies = char.allies.filter(a => {
          const def = defById(state, a.definitionId);
          if (!isAllyCard(def) || exempt.has(def.name)) return true;
          const reason = allyAwayFromHomeReason(state, def, siteDef);
          if (!reason) return true;
          logDetail(`discard-allies-away-from-home: discarding ${player.name}'s ally "${def.name}" — ${reason}`);
          removed.push(toCardInstance(a));
          return false;
        });
        if (allies.length !== char.allies.length) {
          characters = { ...characters, [charId]: { ...char, allies } };
        }
      }
    }
    if (removed.length === 0) return player;
    changed = true;
    return { ...player, characters, discardPile: [...player.discardPile, ...removed] };
  }) as unknown as GameState['players'];

  return changed ? { ...state, players } : state;
}
