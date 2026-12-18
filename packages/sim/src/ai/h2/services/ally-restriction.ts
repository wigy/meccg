/**
 * @module ai/h2/services/ally-restriction
 *
 * Allies who are discarded when their company arrives outside their home
 * regions: Treebeard (tw-353), Leaflock (tw-265), Skinbark (tw-328), Tom
 * Bombadil (tw-350) and Last Child of Ungoliant (le-153) — and allies
 * discarded when their company *moves* to a site outside the places they may
 * go: Mistress Lobelia (dm-178, Bree / Old Forest / The White Towers / The
 * Shire) and Nenseldë the Wingild (td-142, the Belfalas coast).
 *
 * Two questions price this and they have to agree. `travel` asks what a
 * particular trip costs, and `organization` asks which goals an arrangement
 * can serve. When only `travel` knew, the arrangement credited a company with
 * goals the trip would then refuse, so a five-character company stayed beside
 * Treebeard and no split ever looked worth making.
 */

import { isSiteCard, matchesCondition } from '@meccg/shared';
import type { CardDefinition, CardInstanceId, PlayerView } from '@meccg/shared';
import type { Standing } from '../core/types.js';
import type { Tunables } from '../core/tunables.js';
import type { MpDelta, MpSource } from '../core/tsd.js';

/** The fields of an ally's effects this module reads. */
type AllyEffect = {
  readonly type?: string;
  readonly event?: string;
  readonly apply?: { readonly type?: string; readonly select?: string; readonly to?: string };
  readonly when?: Parameters<typeof matchesCondition>[0];
};

/** Whether an effect discards the card carrying it (`move self → discard`). */
function isSelfDiscard(e: AllyEffect): boolean {
  return e.apply?.type === 'move' && e.apply.select === 'self' && e.apply.to === 'discard';
}

/**
 * Whether an ally's own effects discard it the moment its company arrives at
 * `site`.
 *
 * Two shapes express the same restriction:
 * - `on-event: company-arrives-at-site` gated on `site.region` (Treebeard);
 * - `on-event: bearer-company-moves` gated on `destination.name` /
 *   `destination.region` (Mistress Lobelia, Nenseldë the Wingild).
 *
 * A `bearer-company-moves` gate is only matched against the destination: one
 * that also reads the movement type or the path (Evil Things Lingering ba-45,
 * discarded on *any* region movement) does not match here, since those are
 * not restrictions on where the company may go.
 *
 * Mirrors the engine's own matches in `fireAllyArrivalEffects` and the
 * `bearer-company-moves` discard step (`mh-hazard-play.ts`) rather than
 * importing them: the sim depends only on `@meccg/shared`'s public surface,
 * not on internal reducer helpers.
 */
function allyDiscardedByArrivingAt(
  ally: CardDefinition | undefined,
  site: { readonly name?: string; readonly region: string; readonly siteType?: string },
): boolean {
  const effects = (ally as unknown as { readonly effects?: readonly AllyEffect[] } | undefined)?.effects ?? [];
  return effects.some(e => {
    if (e.type !== 'on-event' || !isSelfDiscard(e)) return false;
    if (e.event === 'company-arrives-at-site') {
      return !e.when || matchesCondition(e.when, { site: { region: site.region } });
    }
    if (e.event === 'bearer-company-moves') {
      return e.when !== undefined && matchesCondition(e.when, {
        destination: { name: site.name, region: site.region, siteType: site.siteType },
      });
    }
    return false;
  });
}

/** What a roster loses by arriving at a site. */
export interface ArrivalAllyLoss {
  /** Definition ids of the allies discarded by arriving. */
  readonly allyDefinitionIds: readonly string[];
  /**
   * Priced the way `character-value` prices losing a character: the
   * marshalling points leaving with the ally, plus the flat
   * `eliminationTempoCost` every loss carries.
   */
  readonly harmTsd: number;
}

/** The allies `characterIds` would lose by arriving at `siteDefinitionId`. */
export function allyLossOnArrival(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  characterIds: readonly (CardInstanceId | string)[],
  siteDefinitionId: string,
  standing: Standing,
  tunables: Tunables,
): ArrivalAllyLoss {
  const site = cardPool[siteDefinitionId];
  if (!site || !isSiteCard(site) || site.region === undefined) return { allyDefinitionIds: [], harmTsd: 0 };
  const destination = {
    name: site.name,
    region: site.region,
    siteType: (site as unknown as { readonly siteType?: string }).siteType,
  };
  const lost = characterIds
    .flatMap(id => view.self.characters[id as CardInstanceId]?.allies ?? [])
    .map(ally => ally.definitionId as string)
    .filter(definitionId => allyDiscardedByArrivingAt(cardPool[definitionId], destination));
  const harmTsd = lost.reduce((sum, definitionId) => {
    const fields = cardPool[definitionId] as unknown as
      { readonly marshallingPoints?: number; readonly marshallingCategory?: string } | undefined;
    const points = fields?.marshallingPoints ?? 0;
    const source = (fields?.marshallingCategory ?? 'ally') as MpSource;
    const delta: MpDelta = points ? { [source]: -points } : {};
    return sum + (standing.tsd - standing.tsdAfter(delta)) + tunables.eliminationTempoCost;
  }, 0);
  return { allyDefinitionIds: lost, harmTsd };
}
