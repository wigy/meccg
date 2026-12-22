/**
 * @module deck-validation
 *
 * Validates a {@link DeckList} against the CoE deck construction rules.
 * Each error carries a {@link DeckSection} so callers can route it to the
 * correct panel of the deck editor UI, and a human-readable message for
 * display in text logs or tooltips.
 *
 * Used in tests (verifying the engine enforces the rules) and at runtime
 * (lobby server pre-game deck check so both players see the failure list).
 */

import type { DeckList, DeckListEntry, CardDefinition } from './types/cards.js';
import type { CardDefinitionId } from './types/common.js';
import {
  isCharacterCard,
  isAvatarCharacter,
  isSiteCard,
  isItemCard,
  isFactionCard,
} from './types/cards.js';
import type { DeckRestrictionEffect } from './types/effects.js';
import { SiteType, Race, WIZARD_SPECIFIC_KEYWORD_NAMES } from './types/common.js';
import { hasPlayFlag } from './effects/play-flags.js';
import { matchesCondition } from './effects/condition-matcher.js';
import { stagePointsOfCard } from './engine/reducer-utils.js';
import { PLAY_DECK_MINIMUMS } from './constants.js';

/**
 * Which part of the deck an error belongs to.
 * Maps to a visible panel in the deck editor UI.
 */
export type DeckSection =
  | 'general'    // structural / missing section, or top-level constraint
  | 'characters' // play deck characters section (and pool characters)
  | 'resources'  // play deck resources section
  | 'hazards'    // play deck hazards section
  | 'sites'      // location deck
  | 'pool'       // starting pool (non-character cards)
  | 'sideboard'  // sideboard
  | 'anti-fw-sideboard'; // anti-Fallen-wizard sideboard (MEWH, max 10)

/**
 * A single deck validation error.
 * `section` routes the error to the right deck editor panel.
 * `card` identifies the offending card (absent for count/structural errors).
 */
export interface DeckValidationError {
  /** Which part of the deck this error belongs to. */
  readonly section: DeckSection;
  /** Human-readable explanation of the violation. */
  readonly message: string;
  /**
   * The card definition ID that triggered the error, if applicable.
   * Absent for structural/count errors that don't point to a single card.
   */
  readonly card?: CardDefinitionId;
  /**
   * Set to `not-opened` when a sealed deck holds more copies of `card` than the
   * player opened. Unlike the other errors, which any unfinished deck has, this
   * one can never be part of a deck under construction.
   */
  readonly code?: 'not-opened';
}

/** Most total mind that the agent cards of a deck may have (rule 1.05). */
export const MAX_AGENT_MIND = 36;

/** Faction races permitted in a Balrog deck (rule 1.22). */
const BALROG_ALLOWED_FACTION_RACES = new Set<Race>([
  Race.Orc, Race.Troll, Race.Wolf, Race.Animal, Race.Dragon,
]);

const HERO_RESOURCE_TYPES = new Set([
  'hero-resource-item',
  'hero-resource-faction',
  'hero-resource-ally',
  'hero-resource-event',
]);

const MINION_RESOURCE_TYPES = new Set([
  'minion-resource-item',
  'minion-resource-faction',
  'minion-resource-ally',
  'minion-resource-event',
]);

/** One alignment's rule for the play deck's resources section. */
interface ResourceSectionRule {
  /** Resource cardTypes natively allowed for the alignment. */
  readonly types: ReadonlySet<string>;
  /** Cross-side item cardType also allowed (hero/minion only — not balrog). */
  readonly crossSideItem?: string;
  /** The expectation quoted in the error message. */
  readonly requirement: string;
}

/**
 * Per-alignment resource section rules (rule 1.10 hero, 1.13 minion, 1.21
 * balrog). Each alignment allows its own resource types plus — for hero and
 * minion only — the opposite side's item type, and every alignment additionally
 * accepts a hazard flagged `playable-as-resource` (rule 1.06 / CoE 1.3.3; for
 * balrog, CoE 1.3.B3: "minion resources and/or hazards that may be played as
 * resources"). Fallen-wizard decks have no entry: they may mix hero, minion,
 * and stage resources freely.
 */
const RESOURCE_RULES: Partial<Record<DeckList['alignment'], ResourceSectionRule>> = {
  hero: {
    types: HERO_RESOURCE_TYPES,
    crossSideItem: 'minion-resource-item',
    requirement: 'hero-resource-* or minion-resource-item',
  },
  minion: {
    types: MINION_RESOURCE_TYPES,
    crossSideItem: 'hero-resource-item',
    requirement: 'minion-resource-* or hero-resource-item',
  },
  balrog: {
    types: MINION_RESOURCE_TYPES,
    requirement: 'minion-resource-*',
  },
};

/**
 * The site cardType each alignment's location deck must use (rule 1.26 hero,
 * 1.27 minion), plus (rule 1.25 / CoE 1.4.1) the designated Balrog sites
 * carrying an `any-location-deck` deck restriction. Fallen-wizard and balrog
 * location decks have their own rules (1.28 / 1.29) and no entry here.
 */
const LOCATION_DECK_SITE_TYPES: Partial<Record<DeckList['alignment'], string>> = {
  hero: 'hero-site',
  minion: 'minion-site',
};

/**
 * `hasPlayFlag`, narrowed for {@link CardDefinition}: `RegionCard` carries no
 * `effects` field at all, so the union as a whole fails `hasPlayFlag`'s weak
 * structural type check. Guard with `'effects' in def` first.
 */
export function defHasPlayFlag(def: CardDefinition, flag: Parameters<typeof hasPlayFlag>[1]): boolean {
  return 'effects' in def && hasPlayFlag(def, flag);
}

/** The entries of one deck section: a card id (or a blank slot) and a quantity. */
type DeckEntries = readonly { card: CardDefinitionId | null; qty: number }[];

/** A deck section paired with the {@link DeckSection} key its errors report under. */
type KeyedSection = readonly [DeckEntries, DeckSection];

/** Extra input for checking a deck of a limited format. */
export interface DeckValidationOptions {
  /**
   * Every card the player opened, one entry per copy. When given, the deck is
   * checked as a sealed deck: it may hold only these cards (and any sites), the
   * smaller sealed minimums apply, and the sideboard has no maximum.
   */
  readonly sealedPool?: readonly CardDefinitionId[];
}

/** The fewest cards a play deck must hold of each kind. */
interface PlayDeckMinimums {
  readonly resources: number;
  readonly hazards: number;
  /** Creature equivalents among the hazards, see {@link creatureEquivalent}. */
  readonly creatures: number;
}

/** One filled deck-section slot together with its resolved card definition. */
interface EntryDef {
  /** The entry's card definition id. */
  readonly card: CardDefinitionId;
  /** Number of copies of the card in this section. */
  readonly qty: number;
  /** The card's definition, or `undefined` when the id is not in the pool. */
  readonly def: CardDefinition | undefined;
}

/**
 * Iterate a deck section's filled slots, skipping blank slots (`card === null`)
 * and resolving each card id against the card pool. Nearly every rule loops
 * over sections this way; callers that require a known definition still guard
 * on `def` themselves.
 */
function* entryDefs(
  section: DeckEntries,
  cardPool: Readonly<Record<string, CardDefinition>>,
): Generator<EntryDef> {
  for (const entry of section) {
    if (entry.card === null) continue;
    yield { card: entry.card, qty: entry.qty, def: cardPool[entry.card] };
  }
}

/**
 * {@link entryDefs} across several sections, tagging each yielded entry with
 * the {@link DeckSection} key its errors report under.
 */
function* keyedEntryDefs(
  sections: readonly KeyedSection[],
  cardPool: Readonly<Record<string, CardDefinition>>,
): Generator<EntryDef & { readonly sectionKey: DeckSection }> {
  for (const [section, sectionKey] of sections) {
    for (const item of entryDefs(section, cardPool)) {
      yield { ...item, sectionKey };
    }
  }
}

/**
 * Total copies of each card id across the given sections.
 *
 * Rules 1.04 (unique limits) and 1.14 (fallen-wizard stricter limits) both count
 * across every section *except* the location deck — haven sites are exempt from
 * copy limits — so they share one tally.
 */
function countCopiesPerCard(sections: readonly DeckEntries[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const section of sections) {
    for (const entry of section) {
      if (entry.card === null) continue;
      counts.set(entry.card as string, (counts.get(entry.card as string) ?? 0) + entry.qty);
    }
  }
  return counts;
}

/**
 * The card's {@link DeckRestrictionEffect}s carrying the given `rule`, or an
 * empty array when the definition declares none. `RegionCard` has no `effects`
 * field at all, hence the structural guard.
 */
function deckRestrictions(
  def: CardDefinition | undefined,
  rule: DeckRestrictionEffect['rule'],
): readonly DeckRestrictionEffect[] {
  if (!def || !('effects' in def) || !def.effects) return [];
  return def.effects.filter(
    (e): e is DeckRestrictionEffect => e.type === 'deck-restriction' && e.rule === rule,
  );
}

/** True if the card declares a `deck-restriction` with the given rule. */
function hasDeckRestriction(
  def: CardDefinition | undefined,
  rule: DeckRestrictionEffect['rule'],
): boolean {
  return deckRestrictions(def, rule).length > 0;
}

/**
 * Banned-card check shared by the Fallen-wizard (rule 1.18) and Balrog
 * (rule 1.23) restrictions. Rather than an engine-side list of card ids, each
 * banned card declares its own
 * `{ "type": "deck-restriction", "rule": "excluded-from-deck" }` effect whose
 * `when` condition names the deck alignment it is banned from; this scans every
 * deck section and flags any card whose condition matches the deck being built.
 * The effect's `reason` (e.g. `"rule 1.18"`) is quoted in the message
 * (`<alignment> deck: "<name>" is not allowed (<reason>)`), so a card banned by
 * both rules still reports the rule that actually rejected it.
 */
function checkBannedCards(
  sections: readonly KeyedSection[],
  alignment: DeckList['alignment'],
  cardPool: Readonly<Record<string, CardDefinition>>,
): DeckValidationError[] {
  const errors: DeckValidationError[] = [];
  const context = { deck: { alignment } };
  for (const { card, def, sectionKey } of keyedEntryDefs(sections, cardPool)) {
    for (const restriction of deckRestrictions(def, 'excluded-from-deck')) {
      if (restriction.when && !matchesCondition(restriction.when, context)) continue;
      const name = def ? (def as { name: string }).name : (card as string);
      errors.push({
        section: sectionKey,
        message: `${alignment} deck: "${name}" is not allowed (${restriction.reason ?? 'deck restriction'})`,
        card,
      });
    }
  }
  return errors;
}

/**
 * The creature-equivalent value a single hazard copy contributes toward the
 * 12-creature minimum (CoE rule 1.5.1 / CRF 22 "Deck Construction"). An
 * ordinary hazard-creature is worth 1; the following count as half a creature
 * ("count as half of a creature, rounded down"):
 *
 * - An agent that counts as a hazard. An agent *character card* (e.g. Baduila)
 *   is ½ a creature in every deck except a Ringwraith (minion) deck, where it
 *   is a character (worth 0). An agent modelled as a hazard event — a
 *   "manifestation" agent such as My Precious (dm-29) or Lobelia (dm-28) — is
 *   always a hazard, so it is ½ a creature for every player.
 * - A hazard that may be played as either a creature or an event — the Nazgûl,
 *   the "manifestation" hunter creatures, Mouth of Sauron, … — flagged with the
 *   `playable-as-event` play-flag.
 * - An "Ahunt" or "At Home" Dragon manifestation, identified by its
 *   `ahunt-attack` / `dragon-at-home` effect.
 * - A "Spawn" permanent-event.
 *
 * Everything else (ordinary hazard events, environments, resources placed in
 * the hazard section, …) contributes 0.
 */
export function creatureEquivalent(
  def: CardDefinition | undefined,
  alignment: DeckList['alignment'],
): number {
  if (!def) return 0;
  // An agent counts as ½ a creature for every player except a Ringwraith
  // (minion) player, for whom an agent *character card* is a character, not a
  // creature (rule 1.3.R2).
  if (isCharacterCard(def) && def.keywords?.includes('agent')) {
    return alignment === 'minion' ? 0 : 0.5;
  }
  // An agent modelled as a hazard event (a "manifestation" agent such as My
  // Precious or Lobelia) is always a hazard for every player, so ½ a creature.
  if (def.cardType === 'hazard-event' && def.keywords?.includes('agent')) return 0.5;
  // A creature that is also playable as an event.
  if (defHasPlayFlag(def, 'playable-as-event')) return 0.5;
  // An "Ahunt" or "At Home" Dragon manifestation (a hazard). A "Roused" Dragon
  // faction (Smaug Roused le-285) also carries an `ahunt-attack`, but it is a
  // *resource* faction, not a hazard, so it must not be counted here.
  if (def.cardType === 'hazard-event'
    && 'effects' in def && def.effects?.some(e => e.type === 'ahunt-attack' || e.type === 'dragon-at-home')) {
    return 0.5;
  }
  // A "Spawn" permanent-event.
  if (def.cardType === 'hazard-event' && def.eventType === 'permanent' && def.keywords?.includes('spawn')) {
    return 0.5;
  }
  // An ordinary hazard creature.
  if (def.cardType === 'hazard-creature') return 1;
  return 0;
}

/** Copies of a card a deck may hold in total (rule 1.04). */
export function copyLimit(def: CardDefinition): number {
  if (isAvatarCharacter(def)) return 3;
  if ('unique' in def && def.unique) return 1;
  // A card may raise its own limit (Black Horse as-72: "You may include up to
  // nine copies of this card").
  return deckRestrictions(def, 'max-copies')[0]?.max ?? 3;
}

/**
 * The wizard a `<wizard>-specific` card belongs to (rule 1.07), if any. Such a
 * card may only be included when that wizard is an avatar of the deck.
 */
export function specificAvatarName(def: CardDefinition): string | undefined {
  if (!('keywords' in def)) return undefined;
  return (def.keywords ?? []).map(k => WIZARD_SPECIFIC_KEYWORD_NAMES[k]).find(n => n !== undefined);
}

/** Names of the avatars in the play deck. */
function declaredAvatarNames(
  characters: DeckEntries,
  cardPool: Readonly<Record<string, CardDefinition>>,
): Set<string> {
  const names = new Set<string>();
  for (const { def } of entryDefs(characters, cardPool)) {
    if (isCharacterCard(def) && isAvatarCharacter(def)) names.add(def.name);
  }
  return names;
}

/** True if the alignment may count the card among its resources. */
function isLegalResource(def: CardDefinition, alignment: DeckList['alignment']): boolean {
  const rule = RESOURCE_RULES[alignment];
  if (!rule) return def.cardType.includes('-resource-') || defHasPlayFlag(def, 'playable-as-resource');
  return rule.types.has(def.cardType)
    || def.cardType === rule.crossSideItem
    || defHasPlayFlag(def, 'playable-as-resource');
}

/** True if the alignment counts the card as a hazard. */
export function isLegalHazard(def: CardDefinition, alignment: DeckList['alignment']): boolean {
  if (def.cardType.startsWith('hazard-')) return true;
  return alignment !== 'minion' && isCharacterCard(def) && (def.keywords?.includes('agent') ?? false);
}

/**
 * True if a card may be put in the given section of a hero or minion deck, going
 * by the kind of card alone: copy limits and the rest of the deck are not looked
 * at. Any card may be put in the sideboard.
 */
export function isUsableInSection(
  def: CardDefinition,
  section: 'pool' | 'characters' | 'resources' | 'hazards' | 'sideboard' | 'sites',
  alignment: 'hero' | 'minion',
): boolean {
  const isCharacter = def.cardType === `${alignment}-character`
    || (isCharacterCard(def) && isLegalHazard(def, alignment));
  switch (section) {
    case 'pool': return isCharacter || isLegalResource(def, alignment);
    case 'characters': return isCharacter;
    case 'resources': return isLegalResource(def, alignment);
    case 'hazards': return isLegalHazard(def, alignment);
    case 'sites': return def.cardType === `${alignment}-site`;
    case 'sideboard': return true;
  }
}

/**
 * The minimums of a sealed play deck. A player whose opened cards cannot reach a
 * minimum plays everything they have instead (Council of Lórien tournament
 * policy), so each minimum is capped by the copies the player could still put in
 * that section: cards used elsewhere in the deck, copies over the rule 1.04
 * limit, and cards of an undeclared wizard do not count. Cards left in the
 * sideboard do count, so a shortage cannot be created by putting cards there.
 */
function sealedMinimums(
  deck: DeckList,
  cardPool: Readonly<Record<string, CardDefinition>>,
  owned: ReadonlyMap<string, number>,
): PlayDeckMinimums {
  const avatars = declaredAvatarNames(deck.deck.characters ?? [], cardPool);
  const usedBesides = (other: DeckEntries | undefined) =>
    countCopiesPerCard([deck.pool ?? [], deck.deck.characters ?? [], other ?? []]);
  const usedBesidesResources = usedBesides(deck.deck.hazards);
  const usedBesidesHazards = usedBesides(deck.deck.resources);

  let resources = 0;
  let hazards = 0;
  let creatures = 0;
  for (const [cardId, count] of owned) {
    const def = cardPool[cardId];
    if (!def) continue;
    const wizard = specificAvatarName(def);
    if (wizard && !avatars.has(wizard)) continue;
    const copies = Math.min(count, copyLimit(def));
    if (isLegalResource(def, deck.alignment)) {
      resources += Math.max(0, copies - (usedBesidesResources.get(cardId) ?? 0));
    }
    if (isLegalHazard(def, deck.alignment)) {
      const available = Math.max(0, copies - (usedBesidesHazards.get(cardId) ?? 0));
      hazards += available;
      creatures += available * creatureEquivalent(def, deck.alignment);
    }
  }
  const minimums = PLAY_DECK_MINIMUMS.sealed;
  return {
    resources: Math.min(minimums.resources, resources),
    hazards: Math.min(minimums.hazards, hazards),
    creatures: Math.min(minimums.creatures, Math.floor(creatures)),
  };
}

/** Card multiset of a deck section: copies per card id (or name when the id is unknown). */
function sectionCounts(entries: readonly DeckListEntry[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of entries) {
    const key = e.card ?? `name:${e.name}`;
    counts.set(key, (counts.get(key) ?? 0) + e.qty);
  }
  return counts;
}

/** Whether two card multisets hold exactly the same cards. */
function sameCounts(a: readonly DeckListEntry[], b: readonly DeckListEntry[]): boolean {
  const ca = sectionCounts(a);
  const cb = sectionCounts(b);
  if (ca.size !== cb.size) return false;
  for (const [key, qty] of ca) if (cb.get(key) !== qty) return false;
  return true;
}

/**
 * Whether two decks hold the same cards, section by section: pool, draw deck
 * (characters, hazards and resources together), sideboard and sites. Order,
 * names, notes and the split of the draw deck into categories do not matter.
 */
export function sameDeckContents(a: DeckList, b: DeckList): boolean {
  const drawDeck = (d: DeckList): DeckListEntry[] =>
    [...d.deck.characters, ...d.deck.hazards, ...d.deck.resources];
  return sameCounts(a.pool, b.pool)
    && sameCounts(drawDeck(a), drawDeck(b))
    && sameCounts(a.sideboard, b.sideboard)
    && sameCounts(a.sites, b.sites);
}

/**
 * Validate a deck against CoE deck-construction rules.
 *
 * @param deck  The deck to validate.
 * @param cardPool  Card definition lookup keyed by {@link CardDefinitionId}.
 * @param options  Set `sealedPool` to check the deck as a sealed deck.
 * @returns     Array of structured errors. Empty array means the deck is valid.
 */
export function validateDeck(
  deck: DeckList,
  cardPool: Readonly<Record<string, CardDefinition>>,
  options: DeckValidationOptions = {},
): DeckValidationError[] {
  const errors: DeckValidationError[] = [];

  // Rule 1.03 — structural completeness
  if (!Array.isArray(deck.sites)) {
    errors.push({ section: 'general', message: 'missing location deck (sites)' });
  }
  if (!Array.isArray(deck.pool)) {
    errors.push({ section: 'general', message: 'missing pool' });
  }
  if (!Array.isArray(deck.sideboard)) {
    errors.push({ section: 'general', message: 'missing sideboard' });
  }
  if (!deck.deck) {
    errors.push({ section: 'general', message: 'missing play deck' });
  } else {
    if (!Array.isArray(deck.deck.characters)) {
      errors.push({ section: 'characters', message: 'play deck missing characters section' });
    }
    if (!Array.isArray(deck.deck.hazards)) {
      errors.push({ section: 'hazards', message: 'play deck missing hazards section' });
    }
    if (!Array.isArray(deck.deck.resources)) {
      errors.push({ section: 'resources', message: 'play deck missing resources section' });
    }
  }

  if (!deck.deck) return errors;

  const characters = deck.deck.characters ?? [];
  const hazards = deck.deck.hazards ?? [];
  const resources = deck.deck.resources ?? [];
  const sites = deck.sites ?? [];
  const poolCards = deck.pool ?? [];
  const sideboard = deck.sideboard ?? [];
  const antiFwSideboard = deck.antiFwSideboard ?? [];

  // The deck sections other than the location deck, each with the key its
  // errors report under. Several rules scan exactly this set (site-misplacement,
  // wizard-specific cards — which additionally scans the location deck — and the
  // 1.18/1.23 banned-card checks).
  const nonSiteSections: readonly KeyedSection[] = [
    [characters, 'characters'],
    [hazards, 'hazards'],
    [resources, 'resources'],
    [poolCards, 'pool'],
    [sideboard, 'sideboard'],
    [antiFwSideboard, 'anti-fw-sideboard'],
  ];

  // Copies of each card across every section except the location deck, shared by
  // the rule 1.04 and rule 1.14 copy limits.
  const copiesPerCard = countCopiesPerCard([poolCards, characters, hazards, resources, sideboard, antiFwSideboard]);

  // Section typing — the location deck holds sites and nothing else.
  // Site cards may not appear in any other section, and no other card
  // type may appear in the sites section.
  for (const { card, def } of entryDefs(sites, cardPool)) {
    if (!def) continue;
    if (!isSiteCard(def)) {
      const defTyped = def as { name: string; cardType: string };
      errors.push({
        section: 'sites',
        message: `location deck: "${defTyped.name}" has cardType "${defTyped.cardType}" — only sites are allowed in the location deck`,
        card,
      });
    }
  }
  for (const { card, def, sectionKey } of keyedEntryDefs(nonSiteSections, cardPool)) {
    if (!isSiteCard(def)) continue;
    errors.push({
      section: sectionKey,
      message: `site "${def.name}" may only appear in the location deck (sites section)`,
      card,
    });
  }

  // Rule 1.04 — unique card limits (across entire deck except haven sites)
  {
    for (const [cardId, count] of copiesPerCard) {
      const def = cardPool[cardId];
      if (!def) continue;
      if (isAvatarCharacter(def)) {
        // Avatars allow up to 3 copies
        if (count > 3) {
          errors.push({
            section: 'characters',
            message: `avatar "${(def as { name: string }).name}" has ${count} copies (max 3)`,
            card: cardId as CardDefinitionId,
          });
        }
      } else if ('unique' in def && def.unique) {
        if (count > 1) {
          errors.push({
            section: isCharacterCard(def) ? 'characters' : 'resources',
            message: `unique card "${(def as { name: string }).name}" has ${count} copies (max 1)`,
            card: cardId as CardDefinitionId,
          });
        }
      } else {
        const maxCopies = copyLimit(def);
        if (count > maxCopies) {
          errors.push({
            section: isCharacterCard(def) ? 'characters' : 'resources',
            message: `non-unique card "${(def as { name: string }).name}" has ${count} copies (max ${maxCopies})`,
            card: cardId as CardDefinitionId,
          });
        }
      }
    }
  }

  // Sealed play — the deck holds only opened cards. Sites are free, so the
  // location deck is not checked. Each card is reported once, in the section
  // where its copies run out.
  const { sealedPool } = options;
  const owned = sealedPool && countCopiesPerCard([sealedPool.map(card => ({ card, qty: 1 }))]);
  if (owned) {
    const used = new Map<string, number>();
    for (const { card, qty, def, sectionKey } of keyedEntryDefs(nonSiteSections, cardPool)) {
      const before = used.get(card) ?? 0;
      const limit = owned.get(card) ?? 0;
      used.set(card, before + qty);
      if (before > limit || before + qty <= limit) continue;
      errors.push({
        section: sectionKey,
        message: `sealed deck: "${def?.name ?? card}" has ${copiesPerCard.get(card)} copies but only ${limit} opened`,
        card,
        code: 'not-opened',
      });
    }
  }
  if ((deck.gameLength === 'sealed') !== (owned !== undefined)) {
    errors.push({
      section: 'general',
      message: owned
        ? 'sealed deck: the game length must be Sealed'
        : 'the Sealed game length is only for decks built from opened packs',
    });
  }

  // Rule 1.05 — total mind of agent cards ≤ 36
  {
    let totalAgentMind = 0;
    const allSections = [poolCards, characters, hazards, resources, sideboard, antiFwSideboard];
    for (const section of allSections) {
      for (const { qty, def } of entryDefs(section, cardPool)) {
        if (!isCharacterCard(def)) continue;
        if (!def.keywords?.includes('agent')) continue;
        if (def.mind !== null) totalAgentMind += def.mind * qty;
      }
    }
    if (totalAgentMind > MAX_AGENT_MIND) {
      errors.push({
        section: 'general',
        message: `total mind of agent cards is ${totalAgentMind} (max ${MAX_AGENT_MIND})`,
      });
    }
  }

  // Rule 1.14 — fallen-wizard stricter copy limits
  // Applies on top of rule 1.04: non-unique characters and non-stage resources
  // are limited to 2 copies. Stage resources retain the standard max of 3. Stage
  // resources carry alignment 'stage'; some Fallen-wizard-only cards carry
  // alignment 'fallen-wizard' — both are treated as the 3-copy category.
  if (deck.alignment === 'fallen-wizard') {
    for (const [cardId, count] of copiesPerCard) {
      const def = cardPool[cardId];
      if (!def) continue;
      if ('unique' in def && def.unique) continue;
      if (isAvatarCharacter(def)) continue;
      // Cast once to access name/cardType without TypeScript narrowing to never
      const defTyped = def as { name: string; cardType: string; alignment?: string };
      if (isCharacterCard(def)) {
        if (count > 2) {
          errors.push({
            section: 'characters',
            message: `fallen-wizard deck: non-unique character "${defTyped.name}" has ${count} copies (max 2, rule 1.14)`,
            card: cardId as CardDefinitionId,
          });
        }
      } else {
        // Stage resources (alignment 'stage') and Fallen-wizard-only resources
        // (alignment 'fallen-wizard') keep the default max of 3.
        if (defTyped.alignment === 'fallen-wizard' || defTyped.alignment === 'stage') continue;
        if (HERO_RESOURCE_TYPES.has(defTyped.cardType) || MINION_RESOURCE_TYPES.has(defTyped.cardType)) {
          if (count > 2) {
            errors.push({
              section: 'resources',
              message: `fallen-wizard deck: non-unique resource "${defTyped.name}" has ${count} copies (max 2, rule 1.14)`,
              card: cardId as CardDefinitionId,
            });
          }
        }
      }
    }
  }

  // Rule 1.15 — fallen-wizard hazard/resource split (CoE 1.3.F2): for each
  // hazard card flagged `playable-as-resource`, a Fallen-wizard may count at
  // most two copies in the resources section — any further copy must be
  // counted as a hazard instead.
  if (deck.alignment === 'fallen-wizard') {
    const dualHazardResourceCounts = new Map<string, number>();
    for (const { card, qty, def } of entryDefs(resources, cardPool)) {
      if (!def || !defHasPlayFlag(def, 'playable-as-resource')) continue;
      dualHazardResourceCounts.set(card as string, (dualHazardResourceCounts.get(card as string) ?? 0) + qty);
    }
    for (const [cardId, count] of dualHazardResourceCounts) {
      if (count <= 2) continue;
      const def = cardPool[cardId];
      errors.push({
        section: 'resources',
        message: `fallen-wizard deck: "${(def as { name: string }).name}" has ${count} copies counted as resources (max 2, rule 1.15) — the rest must be counted as hazards`,
        card: cardId as CardDefinitionId,
      });
    }
  }

  // Rule 1.07 — avatar-specific cards (CoE 1.3.4): a card carrying a
  // `<wizard>-specific` keyword can only be included if the matching avatar
  // (e.g. "Saruman") appears as an avatar character in the play deck.
  {
    const avatarNames = declaredAvatarNames(characters, cardPool);
    // The location deck too: a `<wizard>-specific` site (Rhosgobel wh-57,
    // `radagast-specific`: "Only Radagast's companies may use this card") may
    // only be included when that wizard is the declared avatar.
    const allSections: readonly KeyedSection[] = [...nonSiteSections, [sites, 'sites']];
    for (const { card, def, sectionKey } of keyedEntryDefs(allSections, cardPool)) {
      if (!def) continue;
      const specificName = specificAvatarName(def);
      if (specificName && !avatarNames.has(specificName)) {
        errors.push({
          section: sectionKey,
          message: `"${def.name}" is specific to ${specificName} — the ${specificName} avatar must be declared to include it (rule 1.07)`,
          card,
        });
      }
    }
  }

  // Rule 1.08 / 1.11 / 1.16 / 1.19 — avatar characters match alignment
  for (const { card, def } of entryDefs(characters, cardPool)) {
    if (!isCharacterCard(def) || !isAvatarCharacter(def)) continue;
    if (deck.alignment === 'hero' && def.race !== Race.Wizard) {
      errors.push({
        section: 'characters',
        message: `hero deck: avatar "${def.name}" must be a Wizard (race is "${def.race}")`,
        card,
      });
    }
    if (deck.alignment === 'minion' && def.race !== Race.Ringwraith) {
      errors.push({
        section: 'characters',
        message: `minion deck: avatar "${def.name}" must be a Ringwraith (race is "${def.race}")`,
        card,
      });
    }
    if (deck.alignment === 'fallen-wizard' && def.alignment !== 'fallen-wizard') {
      errors.push({
        section: 'characters',
        message: `fallen-wizard deck: avatar "${def.name}" must be a Fallen-wizard avatar (alignment is "${def.alignment}")`,
        card,
      });
    }
    if (deck.alignment === 'balrog' && def.alignment !== 'balrog') {
      errors.push({
        section: 'characters',
        message: `balrog deck: avatar "${def.name}" must be a Balrog avatar (alignment is "${def.alignment}")`,
        card,
      });
    }
  }

  // Rule 1.37 — a Fallen-wizard player must declare one specific
  // Fallen-wizard avatar, at least one copy of which must be in the deck.
  // The declaration is implicit in deck construction: the deck must contain
  // exactly one distinct Fallen-wizard avatar name (in any number of copies).
  if (deck.alignment === 'fallen-wizard') {
    const fwAvatarNames = new Set<string>();
    for (const { def } of entryDefs([...characters, ...poolCards, ...sideboard], cardPool)) {
      if (isCharacterCard(def) && isAvatarCharacter(def) && def.alignment === 'fallen-wizard') {
        fwAvatarNames.add(def.name);
      }
    }
    if (fwAvatarNames.size === 0) {
      errors.push({
        section: 'characters',
        message: 'fallen-wizard deck: must include at least one copy of the declared Fallen-wizard avatar (rule 1.37)',
      });
    } else if (fwAvatarNames.size > 1) {
      errors.push({
        section: 'characters',
        message: `fallen-wizard deck: must declare a single specific Fallen-wizard avatar — found ${[...fwAvatarNames].join(', ')} (rule 1.37)`,
      });
    }
  }

  // Rule 1.09 / 1.12 — non-avatar characters match alignment.
  // Note: the pool's characters deliberately report under the 'characters'
  // section key here (the deck editor routes character-legality errors to the
  // characters panel), while rules 1.20/1.22 below report the same array under
  // 'pool'.
  for (const { card, def, sectionKey } of keyedEntryDefs([
    [poolCards, 'characters'],
    [characters, 'characters'],
  ], cardPool)) {
    if (!isCharacterCard(def) || isAvatarCharacter(def)) continue;
    if (deck.alignment === 'hero') {
      // Agents count as hazards for hero decks — allowed in hero decks
      if ('keywords' in def && Array.isArray(def.keywords) && def.keywords.includes('agent')) {
        continue;
      }
      if (def.cardType !== 'hero-character') {
        errors.push({
          section: sectionKey,
          message: `hero deck: non-avatar character "${def.name}" has cardType "${def.cardType}" — must be hero-character`,
          card,
        });
      }
    }
    if (deck.alignment === 'minion' && def.cardType !== 'minion-character') {
      errors.push({
        section: sectionKey,
        message: `minion deck: character "${def.name}" has cardType "${def.cardType}" — must be minion-character`,
        card,
      });
    }
  }

  // Rule 1.20 — balrog non-avatar characters must be minion, and rule 1.22 —
  // balrog character additional restrictions (race, mind). Both scan the same
  // pool + play-deck characters (reporting the pool under 'pool', unlike rule
  // 1.09/1.12 above), so one pass checks both — buffering so every rule 1.20
  // error still precedes the rule 1.22 errors in the result.
  if (deck.alignment === 'balrog') {
    const cardTypeErrors: DeckValidationError[] = [];
    const restrictionErrors: DeckValidationError[] = [];
    for (const { card, def, sectionKey } of keyedEntryDefs([
      [poolCards, 'pool'],
      [characters, 'characters'],
    ], cardPool)) {
      if (!isCharacterCard(def) || isAvatarCharacter(def)) continue;
      if (def.cardType !== 'minion-character') {
        cardTypeErrors.push({
          section: sectionKey,
          message: `balrog deck: character "${def.name}" has cardType "${def.cardType}" — must be minion-character`,
          card,
        });
      }
      const race = def.race;
      if (race !== Race.Orc && race !== Race.Troll) {
        restrictionErrors.push({
          section: sectionKey,
          message: `balrog deck: character "${def.name}" has race "${race}" — must be orc or troll`,
          card,
        });
      }
      if (def.mind !== null && def.mind >= 9 && !(card as string).startsWith('ba-')) {
        restrictionErrors.push({
          section: sectionKey,
          message: `balrog deck: character "${def.name}" has mind ${def.mind} ≥ 9 and is not Balrog-specific`,
          card,
        });
      }
    }
    errors.push(...cardTypeErrors, ...restrictionErrors);
  }

  // Rule 1.10 (hero) / 1.13 (minion) / 1.21 (balrog) — the resources section
  // may only hold the alignment's allowed resource types (see
  // {@link RESOURCE_RULES}). Rule 1.06 (CoE 1.3.3): a hazard card flagged
  // `playable-as-resource` (e.g. Twilight tw-106) may be considered a resource
  // for deck construction regardless of its own cardType.
  const resourceRule = RESOURCE_RULES[deck.alignment];
  if (resourceRule) {
    for (const { card, def } of entryDefs(resources, cardPool)) {
      if (!def) continue;
      if (!isLegalResource(def, deck.alignment)) {
        errors.push({
          section: 'resources',
          message: `${deck.alignment} deck: resource "${def.name}" has cardType "${def.cardType}" — must be ${resourceRule.requirement}`,
          card,
        });
      }
    }
  }

  // Rule 1.24 — non-haven sites appear at most once in location deck.
  // Exception (MEWH / rule 1.28): a Fallen-wizard's location deck may include
  // multiple copies of the Fallen-wizard site cards (Isengard, The White Towers,
  // Rhosgobel, Deep Mines).
  const nonHavenSeen = new Set<string>();
  for (const { card, qty, def } of entryDefs(sites, cardPool)) {
    if (!isSiteCard(def)) continue;
    if (def.siteType === SiteType.Haven) continue;
    if (deck.alignment === 'fallen-wizard' && def.cardType === 'fallen-wizard-site') continue;
    const cardId = card as string;
    if (qty > 1) {
      errors.push({
        section: 'sites',
        message: `location deck: non-haven site "${def.name}" has qty ${qty} — max is 1`,
        card,
      });
    } else if (nonHavenSeen.has(cardId)) {
      errors.push({
        section: 'sites',
        message: `location deck: non-haven site "${def.name}" appears more than once`,
        card,
      });
    }
    nonHavenSeen.add(cardId);
  }

  // Rule 1.26 (hero) / 1.27 (minion) — the location deck uses the alignment's
  // own site type (see {@link LOCATION_DECK_SITE_TYPES}), plus (rule 1.25 /
  // CoE 1.4.1) the designated Balrog sites that have no hero/minion
  // equivalent.
  const requiredSiteType = LOCATION_DECK_SITE_TYPES[deck.alignment];
  if (requiredSiteType) {
    for (const { card, def } of entryDefs(sites, cardPool)) {
      if (!isSiteCard(def)) continue;
      const allowedBalrogSite = def.cardType === 'balrog-site' && hasDeckRestriction(def, 'any-location-deck');
      if (def.cardType !== requiredSiteType && !allowedBalrogSite) {
        errors.push({
          section: 'sites',
          message: `${deck.alignment} deck: site "${def.name}" has cardType "${def.cardType}" — must be ${requiredSiteType} or a designated Balrog site (rule 1.25)`,
          card,
        });
      }
    }
  }

  // Rule 1.30 — play deck composition
  const minimums = owned ? sealedMinimums(deck, cardPool, owned) : PLAY_DECK_MINIMUMS.constructed;
  const resourceTotal = resources.reduce((sum, e) => sum + e.qty, 0);
  if (resourceTotal < minimums.resources) {
    errors.push({
      section: 'resources',
      message: `play deck: only ${resourceTotal} resources (min ${minimums.resources})`,
    });
  }
  if (resourceTotal > 50) {
    errors.push({
      section: 'resources',
      message: `play deck: ${resourceTotal} resources (max 50)`,
    });
  }

  // Rule 1.30 (CoE 1.5) — the play deck must contain a number of hazards
  // equal to the number of resources. Fewer or more hazards than resources
  // makes the deck illegal (e.g. 30 resources requires exactly 30 hazards).
  // A sealed player who is short of one kind plays the minimum of the other, so
  // the two differ.
  const hazardTotal = hazards.reduce((sum, e) => sum + e.qty, 0);
  const isShort = minimums.resources !== minimums.hazards;
  if (isShort ? hazardTotal !== minimums.hazards : hazardTotal !== resourceTotal) {
    errors.push({
      section: 'hazards',
      message: isShort
        ? `play deck: ${hazardTotal} hazards must be exactly ${minimums.hazards}`
        : `play deck: ${hazardTotal} hazards must equal ${resourceTotal} resources`,
    });
  }
  if (isShort && resourceTotal > minimums.resources) {
    errors.push({
      section: 'resources',
      message: `play deck: ${resourceTotal} resources must be exactly ${minimums.resources}`,
    });
  }

  // Rule 1.5.1 / CRF 22 — the hazard portion must include at least 12 creatures.
  // Agents that count as hazards, dual creature/event hazards, Dragon "Ahunt"/
  // "At Home" manifestations, and Spawn permanent-events each count as half a
  // creature; the total is rounded down for the purpose of the requirement.
  let creatureCount = 0;
  for (const { qty, def } of entryDefs(hazards, cardPool)) {
    creatureCount += creatureEquivalent(def, deck.alignment) * qty;
  }
  const effectiveCreatures = Math.floor(creatureCount);
  if (effectiveCreatures < minimums.creatures) {
    errors.push({
      section: 'hazards',
      message: `play deck: only ${effectiveCreatures} creatures in hazards (min ${minimums.creatures})`,
    });
  }

  let nonAvatarCharCount = 0;
  for (const { qty, def } of entryDefs(characters, cardPool)) {
    if (isCharacterCard(def) && !isAvatarCharacter(def)) nonAvatarCharCount += qty;
  }
  if (nonAvatarCharCount > 10) {
    errors.push({
      section: 'characters',
      message: `play deck: ${nonAvatarCharCount} non-avatar characters (max 10)`,
    });
  }

  // Rule 1.31 / 1.01 — sideboard size, capped by the declared game length
  // (rule 1.6.1): 30 for Starter or Short (the default), 35 for Long, 40 for
  // Campaign. A sealed sideboard is whatever was opened and not played.
  const sideboardTotal = sideboard.reduce((sum, e) => sum + e.qty, 0);
  const gameLength = deck.gameLength ?? 'short';
  const maxSideboard = gameLength === 'long' ? 35 : gameLength === 'campaign' ? 40 : 30;
  if (!owned && sideboardTotal > maxSideboard) {
    errors.push({
      section: 'sideboard',
      message: `sideboard: ${sideboardTotal} cards (max ${maxSideboard} for ${gameLength[0].toUpperCase()}${gameLength.slice(1)} Game)`,
    });
  }

  // MEWH — anti-Fallen-wizard sideboard: up to 10 preselected cards added to the
  // main sideboard when the opponent is a Fallen-wizard.
  const antiFwTotal = antiFwSideboard.reduce((sum, e) => sum + e.qty, 0);
  if (antiFwTotal > 10) {
    errors.push({
      section: 'anti-fw-sideboard',
      message: `anti-Fallen-wizard sideboard: ${antiFwTotal} cards (max 10)`,
    });
  }

  // Rule 1.28 — fallen-wizard location deck
  if (deck.alignment === 'fallen-wizard') {
    const fwNonHavenSeen = new Set<string>();
    for (const { card, qty, def } of entryDefs(sites, cardPool)) {
      if (!isSiteCard(def)) continue;
      if (def.cardType === 'balrog-site') {
        errors.push({
          section: 'sites',
          message: `fallen-wizard deck: site "${def.name}" has cardType "balrog-site" — not allowed`,
          card,
        });
        continue;
      }
      // FW sites may appear multiple times; hero and minion sites: 1 copy each
      if (def.cardType !== 'fallen-wizard-site') {
        const cardId = card as string;
        if (qty > 1) {
          errors.push({
            section: 'sites',
            message: `fallen-wizard deck: site "${def.name}" has qty ${qty} — hero/minion sites may appear at most once`,
            card,
          });
        } else if (fwNonHavenSeen.has(cardId)) {
          errors.push({
            section: 'sites',
            message: `fallen-wizard deck: site "${def.name}" appears more than once — hero/minion sites allowed at most once`,
            card,
          });
        }
        fwNonHavenSeen.add(cardId);
      }
    }
  }

  // Rule 1.29 — balrog location deck
  if (deck.alignment === 'balrog') {
    for (const { card, def } of entryDefs(sites, cardPool)) {
      if (!isSiteCard(def)) continue;
      if (def.cardType === 'hero-site' || def.cardType === 'fallen-wizard-site') {
        errors.push({
          section: 'sites',
          message: `balrog deck: site "${def.name}" has cardType "${def.cardType}" — not allowed`,
          card,
        });
      } else if (def.cardType === 'minion-site') {
        if (hasDeckRestriction(def, 'superseded-by-balrog-site')) {
          errors.push({
            section: 'sites',
            message: `balrog deck: site "${def.name}" requires the Balrog-specific version`,
            card,
          });
        } else if (def.siteType === SiteType.DarkHold) {
          errors.push({
            section: 'sites',
            message: `balrog deck: dark-hold site "${def.name}" requires a Balrog-specific version`,
            card,
          });
        }
      }
    }
  }

  // Rule 1.18 — fallen-wizard banned cards
  if (deck.alignment === 'fallen-wizard') {
    errors.push(...checkBannedCards(nonSiteSections, deck.alignment, cardPool));
  }

  // Rule 1.22 — balrog faction race restriction
  if (deck.alignment === 'balrog') {
    for (const { card, def } of entryDefs(resources, cardPool)) {
      if (!isFactionCard(def)) continue;
      if (!BALROG_ALLOWED_FACTION_RACES.has(def.race)) {
        errors.push({
          section: 'resources',
          message: `balrog deck: faction "${def.name}" has race "${def.race}" — must be orc, troll, wolf, animal, or dragon`,
          card,
        });
      }
    }
  }

  // Rule 1.23 — balrog banned cards
  if (deck.alignment === 'balrog') {
    errors.push(...checkBannedCards(nonSiteSections, deck.alignment, cardPool));
  }

  // Rule 1.32 — pool limits
  let poolNonAvatarCharCount = 0;
  let poolMinorItemCount = 0;
  for (const { qty, def } of entryDefs(poolCards, cardPool)) {
    if (isCharacterCard(def) && !isAvatarCharacter(def)) {
      poolNonAvatarCharCount += qty;
    } else if (isItemCard(def) && def.subtype === 'minor' && !def.unique) {
      poolMinorItemCount += qty;
    }
  }
  if (poolNonAvatarCharCount > 10) {
    errors.push({
      section: 'pool',
      message: `pool: ${poolNonAvatarCharCount} non-avatar characters (max 10)`,
    });
  }
  if (poolMinorItemCount > 2) {
    errors.push({
      section: 'pool',
      message: `pool: ${poolMinorItemCount} non-unique minor items (max 2)`,
    });
  }

  // Rule 1.7 — the pool exists solely to set up the starting company: its
  // characters are drafted into the company (rule 1.9) and its minor items are
  // placed on those characters. A card whose text forbids it from a starting
  // company therefore has no legal use in the pool and must live in the play
  // deck instead. Such cards carry a play-flag: characters flagged
  // `not-starting-character` (e.g. the manifestation Trolls Bûrat/Tûma/Wûluag,
  // Fram Framson) and minor items flagged `no-starting-company` (e.g. Records
  // Unread, Secret Book). The draft/item-draft steps already refuse to place
  // them; this check keeps them out of the pool at deck-construction time.
  for (const { card, def } of entryDefs(poolCards, cardPool)) {
    if (!def) continue;
    const cannotStart =
      (isCharacterCard(def) && defHasPlayFlag(def, 'not-starting-character')) ||
      (isItemCard(def) && defHasPlayFlag(def, 'no-starting-company'));
    if (cannotStart) {
      errors.push({
        section: 'pool',
        message: `pool: "${(def as { name: string }).name}" may not be included with a starting company — it belongs in the play deck, not the pool (rule 1.7)`,
        card,
      });
    }
  }

  // Rule 1.33 — fallen-wizard pool Stage resources (CoE 1.7.F1): a combined
  // total of exactly three stage points, including at least one non-unique
  // resource.
  if (deck.alignment === 'fallen-wizard') {
    let totalStagePoints = 0;
    let hasNonUniqueStageResource = false;
    for (const { qty, def } of entryDefs(poolCards, cardPool)) {
      const points = stagePointsOfCard(def);
      // An unknown card id yields 0 points, so the `!def` guard only narrows.
      if (!def || points === 0) continue;
      totalStagePoints += points * qty;
      if (!('unique' in def) || !def.unique) hasNonUniqueStageResource = true;
    }
    if (totalStagePoints !== 3) {
      errors.push({
        section: 'pool',
        message: `fallen-wizard pool: Stage resources total ${totalStagePoints} stage points (must be exactly 3, rule 1.33)`,
      });
    } else if (!hasNonUniqueStageResource) {
      errors.push({
        section: 'pool',
        message: 'fallen-wizard pool: Stage resources must include at least one non-unique resource (rule 1.33)',
      });
    }
  }

  // Note: card *certification* status (whether a card's effects are implemented
  // and verified by a card test) is NOT a deck-construction rule. It is surfaced
  // only in the deck editor as a per-card marker, not as a validation error
  // here — see `collectUncertifiedCards` in the lobby deck editor.

  return errors;
}
