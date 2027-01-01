/**
 * @module engine/region-keying
 *
 * Helpers for `region-keying-boost` environment effects (Withered Lands,
 * td-85). A boost lets one region in a company's site path count as additional
 * regions of another type when checking whether a hazard creature can be keyed
 * to that company.
 *
 * The creature-keying matchers live in two places — `findCreatureKeyingMatches`
 * (legal-actions, for emitting playable creatures) and `checkCreatureKeying`
 * (reducer, for validating a play). Both consult these helpers so the boost is
 * honoured identically on the read and write paths. The underlying site path is
 * never mutated: instead `regionPathsWithBoosts` produces candidate paths and
 * the caller tests each.
 */

import type { GameState } from '../types/state.js';
import type { RegionType } from '../types/common.js';
import type { CardEffect, RegionKeyingBoost, RegionNameKeyingGrant, RegionTypeRemap } from '../types/effects.js';
import type { CreatureKeyRestriction } from '../types/cards-hazards.js';
import { matchesCondition } from '../effects/condition-matcher.js';
import { getEffectiveRegionType } from './effective.js';
import { inPlayEffects } from './reducer-utils.js';

export type { RegionKeyingBoost, RegionTypeRemap };

/**
 * Fold active `region.type` `override` constraints (Choking Shadows tw-21,
 * Deeper Shadow le-179 — "treat one Wilderness as a Shadow-land") into a
 * traversed region-type path. The override **replaces** the region's type
 * (the region *is considered* the new type — its printed type no longer
 * counts for keying). When the type and name arrays are index-parallel
 * (region movement) the replacement happens at the region's own index.
 * Otherwise (starter/special movement, where the type path comes from site
 * cards and is not name-parallel) one occurrence of the region's printed
 * type — resolved from the region card — is replaced, falling back to
 * appending the override type when the printed type is absent from the
 * path. The name-scoped override still requires its region to actually be
 * on the traversed path (`pathNames`).
 */
export function applyRegionTypeOverrides(
  state: GameState,
  pathTypes: readonly RegionType[],
  pathNames: readonly string[],
): RegionType[] {
  if (pathTypes.length === pathNames.length) {
    return pathTypes.map((rt, i) => getEffectiveRegionType(state, pathNames[i], rt));
  }
  const result = [...pathTypes];
  for (const c of state.activeConstraints) {
    if (c.kind.type !== 'attribute-modifier' || c.kind.attribute !== 'region.type' || c.kind.op !== 'override') continue;
    const regionName = (c.kind.filter as { 'region.name'?: string } | undefined)?.['region.name'];
    if (!regionName || !pathNames.includes(regionName)) continue;
    const overrideType = c.kind.value as RegionType;
    const regionDef = Object.values(state.cardPool).find(
      d => (d as { cardType?: string }).cardType === 'region' && d.name === regionName,
    ) as { regionType?: RegionType } | undefined;
    const printed = regionDef?.regionType;
    const index = printed !== undefined ? result.indexOf(printed) : -1;
    if (index >= 0) result[index] = overrideType;
    else result.push(overrideType);
  }
  return result;
}

/**
 * Build the candidate region-type paths a creature may be keyed against:
 * name-scoped overrides (replacement, above), class remaps (Fell Winter),
 * name-keyed conversions (Girdle of Radagast — applied last so they win,
 * and only when the arrays are name-parallel), and finally keying boosts
 * (Withered Lands) as one variant each. This is the single source of truth
 * shared by the offering side (`findCreatureKeyingMatches`) and the
 * validating side (`checkCreatureKeying`): deriving the path in either
 * place independently is exactly how a keying gets offered and then
 * rejected (or vice versa).
 */
export function computeCandidateRegionPaths(
  state: GameState,
  pathTypes: readonly RegionType[],
  pathNames: readonly string[],
  inPlayNames: readonly string[],
): RegionType[][] {
  const overridden = applyRegionTypeOverrides(state, pathTypes, pathNames);
  const remapped = applyRegionTypeRemaps(overridden, collectRegionTypeRemaps(state, inPlayNames));
  const converted = pathTypes.length === pathNames.length
    ? applyRegionTypeConversions(remapped, pathNames, collectRegionTypeConversions(state))
    : remapped;
  return regionPathsWithBoosts(converted, collectRegionKeyingBoosts(state));
}

/**
 * Collect every region treatment offered by active `region-keying-boost`
 * constraints (e.g. Withered Lands). The constraints are global environment
 * effects, so all are returned regardless of which company is being keyed.
 */
export function collectRegionKeyingBoosts(state: GameState): RegionKeyingBoost[] {
  const boosts: RegionKeyingBoost[] = [];
  for (const c of state.activeConstraints) {
    if (c.kind.type === 'region-keying-boost') {
      boosts.push(...c.kind.boosts);
    }
  }
  return boosts;
}

/**
 * Build the set of candidate region-type paths a creature may be keyed against:
 * the base path plus, for each applicable boost, one variant where a single
 * region of the boost's `from` type is replaced by `count` regions of its
 * `asType`. A boost contributes a variant only when the path actually contains
 * a region of its `from` type. Boosts are never combined — each variant applies
 * exactly one boost (the card grants "one ... or one ... or one"), so the base
 * path is always included as the no-boost option.
 */
export function regionPathsWithBoosts(
  basePath: readonly RegionType[],
  boosts: readonly RegionKeyingBoost[],
): RegionType[][] {
  const paths: RegionType[][] = [[...basePath]];
  for (const b of boosts) {
    const idx = basePath.indexOf(b.from);
    if (idx === -1) continue;
    const variant = [...basePath];
    variant.splice(idx, 1);
    for (let i = 0; i < b.count; i++) variant.push(b.asType);
    paths.push(variant);
  }
  return paths;
}

/**
 * Collect every region-type substitution offered by active `region-type-remap`
 * effects (e.g. Fell Winter, le-111). Scans both players' `cardsInPlay` for the
 * effect and — for each whose optional `when` gate holds against the given
 * in-play name list (Fell Winter's remap requires Doors of Night in play) —
 * returns its `remap` entries. Because the gate is evaluated live, the remap
 * activates and deactivates as its gating card enters or leaves play.
 */
export function collectRegionTypeRemaps(
  state: GameState,
  inPlayNames: readonly string[],
): RegionTypeRemap[] {
  const remaps: RegionTypeRemap[] = [];
  const whenCtx = { inPlay: inPlayNames };
  for (const { effect: e } of inPlayEffects(state, 'region-type-remap')) {
    if (e.when && !matchesCondition(e.when, whenCtx)) continue;
    remaps.push(...e.remap);
  }
  return remaps;
}

/**
 * View-side counterpart of {@link collectRegionTypeRemaps}: resolve the active
 * `region-type-remap` entries (Fog tw-241, Fell Winter le-111, Morgul Night
 * tw-62, …) from a bare list of cards in play and a card pool, without a full
 * `GameState`. The browser client uses this to show a company's site path
 * with the region types the engine actually keys against (CRF 2.IV.ii.2: a
 * region-type modification is reflected in all site paths) instead of the
 * printed ones. Each effect's optional `when` gate is evaluated against the
 * names of the given cards in play, exactly as the engine does.
 */
export function regionTypeRemapsFromCardsInPlay(
  cardsInPlay: readonly { readonly definitionId: string }[],
  cardPool: Readonly<Record<string, unknown>>,
): RegionTypeRemap[] {
  const defs = cardsInPlay
    .map(c => cardPool[c.definitionId] as { name?: string; effects?: readonly CardEffect[] } | undefined)
    .filter((d): d is { name?: string; effects?: readonly CardEffect[] } => d !== undefined);
  const whenCtx = { inPlay: defs.map(d => d.name).filter((n): n is string => n !== undefined) };
  const remaps: RegionTypeRemap[] = [];
  for (const def of defs) {
    for (const e of def.effects ?? []) {
      if (e.type !== 'region-type-remap') continue;
      if (e.when && !matchesCondition(e.when, whenCtx)) continue;
      remaps.push(...e.remap);
    }
  }
  return remaps;
}

/**
 * Apply the collected region-type remaps to a traversed region-type path. Every
 * region is mapped from its **printed** type (the remaps are applied
 * simultaneously, never chained), so a table of `border→wilderness` and
 * `free→border` turns `[free, border]` into `[border, wilderness]` — not
 * `[border, wilderness]` via a cascade of `free→border→wilderness`. Returns the
 * path unchanged when there are no remaps.
 */
export function applyRegionTypeRemaps(
  path: readonly RegionType[],
  remaps: readonly RegionTypeRemap[],
): RegionType[] {
  if (remaps.length === 0) return [...path];
  return path.map(rt => {
    const entry = remaps.find(r => r.from === rt);
    return entry ? entry.to : rt;
  });
}

/**
 * One active `region-type-conversion` (Girdle of Radagast, wh-110): the set of
 * region **names** whose type is replaced by {@link to} for creature keying.
 */
export interface RegionTypeConversion {
  readonly regions: ReadonlySet<string>;
  readonly to: RegionType;
}

/**
 * The set of region names anchored by a site-bound `region-type-conversion`
 * card: the bound site's own `region`, plus (when `includeAdjacent`) every
 * region named in that region card's `adjacentRegions`. Returns an empty set
 * when the site or its region cannot be resolved.
 */
function anchoredRegionSet(
  state: GameState,
  siteDefId: string,
  includeAdjacent: boolean,
): Set<string> {
  const set = new Set<string>();
  const siteDef = state.cardPool[siteDefId as keyof typeof state.cardPool] as
    { region?: string } | undefined;
  const region = siteDef?.region;
  if (!region) return set;
  set.add(region);
  if (includeAdjacent) {
    for (const cardDef of Object.values(state.cardPool)) {
      const rc = cardDef as { cardType?: string; name?: string; adjacentRegions?: readonly string[] };
      if (rc.cardType === 'region' && rc.name === region) {
        for (const adj of rc.adjacentRegions ?? []) set.add(adj);
        break;
      }
    }
  }
  return set;
}

/**
 * Collect every persistent `region-type-conversion` in play (Girdle of
 * Radagast, wh-110). Scans both players' `cardsInPlay` for the effect on a card
 * bound to a site (`attachedToSite`), resolving each into the set of region
 * names it converts and the target type. Because the conversion is read live
 * from `cardsInPlay`, it activates and deactivates as the card enters or leaves
 * play.
 */
export function collectRegionTypeConversions(state: GameState): RegionTypeConversion[] {
  const out: RegionTypeConversion[] = [];
  for (const { card, effect: e } of inPlayEffects(state, 'region-type-conversion')) {
    const siteDefId = card.attachedToSite;
    if (card.pendingTriggerAttack || !siteDefId) continue;
    const regions = anchoredRegionSet(state, siteDefId as string, e.includeAdjacent ?? false);
    if (regions.size > 0) out.push({ regions, to: e.to });
  }
  return out;
}

/**
 * Replace the type of every traversed region whose **name** is targeted by an
 * active conversion (the last matching conversion wins). The type path and name
 * path are index-parallel (each declared region contributes one type and one
 * name together), so the replacement is applied per index. Returns the path
 * unchanged when there are no conversions.
 */
export function applyRegionTypeConversions(
  pathTypes: readonly RegionType[],
  pathNames: readonly string[],
  conversions: readonly RegionTypeConversion[],
): RegionType[] {
  if (conversions.length === 0) return [...pathTypes];
  return pathTypes.map((rt, i) => {
    const name = pathNames[i];
    if (name === undefined) return rt;
    let value = rt;
    for (const conv of conversions) {
      if (conv.regions.has(name)) value = conv.to;
    }
    return value;
  });
}

/**
 * Collect every additional-keying grant offered by active
 * `region-name-keying-grant` effects (Angmar Arises dm-44, In Darkness Bind
 * Them dm-65). Scans both players' `cardsInPlay` —
 * these are global permanent environments, so all grants apply regardless of
 * which player's creature or company is being keyed.
 */
export function collectRegionNameKeyingGrants(state: GameState): RegionNameKeyingGrant[] {
  const grants: RegionNameKeyingGrant[] = [];
  for (const { effect } of inPlayEffects(state, 'region-name-keying-grant')) grants.push(...effect.grants);
  return grants;
}

/**
 * Whether a creature's printed `regionTypes` keying offers the grant's
 * `ifRegionTypes` as one of its alternatives. A `regionTypes` array is an OR
 * over distinct types, with repeated entries raising that type's required
 * count (see `satisfiedRegionTypes`), so Barrow-wight's `["shadow", "dark"]`
 * means "one Shadow-land OR one Dark-domain" and matches a `["shadow"]`
 * grant. Every type in the grant must appear on the creature with exactly the
 * grant's count — Wild Fell Beast's `["shadow", "shadow"]` (double
 * Shadow-land) does not match `["shadow"]`.
 */
function regionTypesOfferGrant(keyTypes: readonly RegionType[], grantTypes: readonly RegionType[]): boolean {
  const countOf = (types: readonly RegionType[], rt: RegionType) => types.filter(t => t === rt).length;
  return grantTypes.length > 0 && grantTypes.every(rt => countOf(keyTypes, rt) === countOf(grantTypes, rt));
}

/**
 * Build synthetic `regionNames`-only {@link CreatureKeyRestriction} entries
 * for a creature's own printed `keyedTo`, one per active grant whose
 * `ifRegionTypes` is one of the creature's `regionTypes` alternatives with the
 * same count (a creature keyed to a *single* Shadow-land — alone or alongside
 * other types, e.g. Barrow-wight's `["shadow", "dark"]` — matches
 * `["shadow"]`; one keyed to
 * *double* Shadow-lands, `["shadow", "shadow"]`, does not — CRF: "May not be
 * used to play creatures keyed to double Shadow-lands"). An entry gated by its
 * own `when` clause (e.g. Elf-lord Revealed in Wrath le-69's Shadow-land
 * keying, active only while Doors of Night is out of play) only contributes a
 * grant while that `when` currently holds — the card text reads "any creature
 * that CAN be keyed to a single Shadow-land", which is false for such a
 * creature whenever its own gate is closed. Callers append the result to the
 * local `extraKeyedTo` list consulted by the offering
 * (`findCreatureKeyingMatches`) and validating (`checkCreatureKeying`) sides —
 * never to `def.keyedTo` itself, so unrelated consumers of the creature's
 * printed keying (detainment, on-guard reveals) are unaffected.
 */
export function extraKeyedToFromRegionNameGrants(
  keyedTo: readonly CreatureKeyRestriction[],
  grants: readonly RegionNameKeyingGrant[],
  whenContext: Record<string, unknown>,
): CreatureKeyRestriction[] {
  const extra: CreatureKeyRestriction[] = [];
  for (const key of keyedTo) {
    if (!key.regionTypes || key.regionTypes.length === 0) continue;
    if (key.when && !matchesCondition(key.when, whenContext)) continue;
    for (const grant of grants) {
      if (regionTypesOfferGrant(key.regionTypes, grant.ifRegionTypes)) {
        extra.push({ regionNames: grant.regionNames });
      }
    }
  }
  return extra;
}
