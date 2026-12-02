/**
 * @module features/card-content
 *
 * Card vectors from printed content (item C1 of
 * specs/2026-12-01-ai-player-improvement-plan.md). A learned embedding per
 * card id needs every card to appear often in training before the net can
 * say anything about it, and MECCG has ~1,700 cards, most of them rare in
 * any one deck rotation. Describing a card by what is printed on it — type,
 * alignment, stats, skills, race, keywords, and which card-effect DSL
 * primitives it uses — lets a card the net has never seen borrow from the
 * cards it resembles.
 *
 * The table has one row per card-vocabulary index (row 0 is "unknown / no
 * card", all zeros), so a network can replace `Embedding(vocab)` with
 * `Linear(table[index])`. The column lists below are fixed, not derived from
 * the pool, so the layout does not move when cards are added; values outside
 * a list fall into that group's `other` column. Any change to the layout or
 * scaling must bump {@link CARD_CONTENT_VERSION}.
 */

import type { CardDefinition } from '@meccg/shared';
import type { CardVocab } from './vocab.js';

/** Version of the content layout; exported data and weights carry it. */
export const CARD_CONTENT_VERSION = 1;

const CARD_TYPES = [
  'hero-character', 'minion-character',
  'hero-resource-item', 'minion-resource-item',
  'hero-resource-faction', 'minion-resource-faction',
  'hero-resource-ally', 'minion-resource-ally',
  'hero-resource-event', 'minion-resource-event',
  'hazard-event', 'hazard-creature',
  'hero-site', 'minion-site', 'balrog-site', 'fallen-wizard-site', 'region',
];
const EVENT_TYPES = ['short', 'long', 'permanent'];
const ITEM_SUBTYPES = ['minor', 'major', 'greater', 'gold-ring', 'special'];
const ALIGNMENTS = ['wizard', 'ringwraith', 'stage', 'balrog', 'fallen-wizard', 'dual'];
const MP_CATEGORIES = ['character', 'item', 'faction', 'ally', 'misc'];
const SKILLS = ['warrior', 'scout', 'diplomat', 'ranger', 'sage', 'spirit-magic', 'sorcery', 'shadow-magic'];
const RACES = [
  'man', 'orc', 'dunadan', 'elf', 'dwarf', 'troll', 'dragon', 'drake', 'ringwraith', 'animal',
  'undead', 'hobbit', 'wolf', 'spider', 'wizard', 'maia', 'fallen-wizard', 'wose', 'giant',
  'awakened-plant', 'pukel-creature', 'slayer', 'balrog', 'ent', 'eagle',
];
const KEYWORDS = [
  'starting-item', 'ring', 'balrog-specific', 'hoard', 'environment', 'under-deeps', 'agent',
  'sage-only', 'corruption', 'weapon', 'leader', 'dragon-manifestation', 'palantir', 'spell',
  'dwarven-ring', 'Nazgûl', 'spawn', 'uruk-hai', 'armor', 'half-orc', 'shield', 'magic-ring',
  'spirit-magic', 'sorcery', 'ritual', 'olog-hai', 'shadow-magic', 'lesser-ring', 'helmet',
];
const SITE_TYPES = ['haven', 'free-hold', 'border-hold', 'ruins-and-lairs', 'shadow-hold', 'dark-hold'];
const REGION_TYPES = ['wilderness', 'shadow', 'border', 'coastal', 'free', 'dark'];
const EFFECT_TYPES = [
  'stat-modifier', 'on-event', 'play-target', 'duplication-limit', 'check-modifier', 'play-flag',
  'play-condition', 'grant-action', 'site-rule', 'play-window', 'stage-points', 'deck-restriction',
  'play-option', 'item-play-site', 'combat-detainment', 'cancel-attack', 'modify-attack', 'move',
  'storable-at', 'combat-attacker-chooses-defenders', 'creature-alt-event', 'ahunt-attack',
  'hand-size-modifier', 'grant-skill', 'permanent-event-auto-attack', 'combat-one-strike-per-character',
  'mp-modifier', 'trigger-attack-on-play', 'company-combat-boost', 'play-restriction', 'strike-modifier',
  'company-modifier', 'company-overt', 'leader-control', 'enemy-modifier', 'discard-self-when',
  'on-guard-reveal', 'grant-creature-keying', 'cancel-strike', 'body-check-modifier', 'draw-modifier',
  'tap-character', 'hazard-limit-environment', 'halve-strikes', 'combat-multi-attack',
  'combat-cancel-attack-by-tap', 'cancel-influence', 'force-opponent-discard', 'return-to-hand',
];

/** Numeric fields and their scale (value / scale keeps them near [-1, 1]). */
const NUMERIC_FIELDS: readonly (readonly [string, number])[] = [
  ['prowess', 10], ['body', 10], ['mind', 10], ['directInfluence', 5],
  ['marshallingPoints', 5], ['killMarshallingPoints', 5], ['corruptionPoints', 5],
  ['strikes', 5], ['prowessModifier', 5], ['bodyModifier', 5], ['corruptionModifier', 5],
  ['influenceNumber', 10], ['resourceDraws', 5], ['hazardDraws', 5],
];

/** One-hot (or multi-hot) group with an `other` column for unlisted values. */
interface Group {
  readonly name: string;
  readonly values: readonly string[];
  readonly read: (def: Record<string, unknown>) => readonly string[];
}

const asStrings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : typeof value === 'string' ? [value] : [];

const GROUPS: readonly Group[] = [
  { name: 'type', values: CARD_TYPES, read: d => asStrings(d.cardType) },
  { name: 'event', values: EVENT_TYPES, read: d => asStrings(d.eventType) },
  { name: 'subtype', values: ITEM_SUBTYPES, read: d => asStrings(d.subtype) },
  { name: 'align', values: ALIGNMENTS, read: d => asStrings(d.alignment) },
  { name: 'mp', values: MP_CATEGORIES, read: d => asStrings(d.marshallingCategory) },
  { name: 'skill', values: SKILLS, read: d => asStrings(d.skills) },
  { name: 'race', values: RACES, read: d => [...asStrings(d.race), ...asStrings(d.additionalRaces)] },
  { name: 'kw', values: KEYWORDS, read: d => asStrings(d.keywords) },
  { name: 'site', values: SITE_TYPES, read: d => asStrings(d.siteType) },
  { name: 'region', values: REGION_TYPES, read: d => asStrings(d.regionType) },
  {
    name: 'keyed-region', values: REGION_TYPES,
    read: d => (Array.isArray(d.keyedTo) ? d.keyedTo : []).flatMap(k => asStrings((k as Record<string, unknown>).regionTypes)),
  },
  {
    name: 'keyed-site', values: SITE_TYPES,
    read: d => (Array.isArray(d.keyedTo) ? d.keyedTo : []).flatMap(k => asStrings((k as Record<string, unknown>).siteTypes)),
  },
  {
    name: 'effect', values: EFFECT_TYPES,
    read: d => (Array.isArray(d.effects) ? d.effects : []).map(e => String((e as Record<string, unknown>).type)),
  },
];

/** Names of the content vector's columns, in order. */
export const CARD_CONTENT_NAMES: readonly string[] = [
  'known',
  'unique',
  ...NUMERIC_FIELDS.map(([field]) => field),
  'automatic-attacks',
  ...GROUPS.flatMap(g => [...g.values.map(v => `${g.name}:${v}`), `${g.name}:other`]),
];

/** Width of one content vector. */
export const CARD_CONTENT_WIDTH = CARD_CONTENT_NAMES.length;

/** The content vector of one card definition. */
export function cardContentVector(def: CardDefinition): number[] {
  const d = def as unknown as Record<string, unknown>;
  const row: number[] = [1, d.unique === true ? 1 : 0];
  for (const [field, scale] of NUMERIC_FIELDS) {
    const value = d[field];
    row.push(typeof value === 'number' && Number.isFinite(value) ? value / scale : 0);
  }
  row.push(Array.isArray(d.automaticAttacks) ? d.automaticAttacks.length / 3 : 0);
  for (const group of GROUPS) {
    const cells = new Array<number>(group.values.length + 1).fill(0);
    for (const value of group.read(d)) {
      const at = group.values.indexOf(value);
      // Multi-hot: a repeated value (two wilderness keyings) still reads 1.
      cells[at >= 0 ? at : group.values.length] = 1;
    }
    row.push(...cells);
  }
  return row;
}

/**
 * The content table: row `i` describes the card at vocabulary index `i`;
 * row 0 (unknown / no card) is all zeros.
 */
export function buildCardContentTable(
  cardPool: Readonly<Record<string, CardDefinition>>,
  vocab: CardVocab,
): number[][] {
  const table: number[][] = [new Array<number>(CARD_CONTENT_WIDTH).fill(0)];
  for (const id of vocab.ids) table.push(cardContentVector(cardPool[id]));
  return table;
}
