/**
 * @module scenarios/catalog
 *
 * The built-in scenarios. All are hero-only: a human hero player against a
 * passive opponent (see `buildScenarioState`). Definitions are data; the
 * catalog test validates every entry against the card pool and builds it.
 */

import {
  ARAGORN, LEGOLAS, RIVENDELL, LORIEN, MORIA, OLD_FOREST, BARROW_DOWNS,
  DAGGER_OF_WESTERNESSE, THE_MITHRIL_COAT, LURE_OF_THE_SENSES, SCROLL_OF_ISILDUR,
} from '../card-ids.js';
import { SHIELD_OF_IRON_BOUND_ASH } from '../tutorial/ids.js';
import type { CardDefinitionId } from '../types/common.js';
import type { ScenarioDefinition } from './types.js';

/** Rhosgobel, a free-hold near Lórien where minor items may be played. */
const RHOSGOBEL = 'tw-420' as CardDefinitionId;

/** Goblin-gate, the shadow-hold at the foot of the High Pass. */
const GOBLIN_GATE = 'tw-398' as CardDefinitionId;

/** Twenty-odd copies of a harmless card, so the play deck never runs dry. */
function filler(card: CardDefinitionId, count: number): CardDefinitionId[] {
  return Array.from({ length: count }, () => card);
}

/** The built-in scenarios, in the order the Scenarios page lists them. */
export const SCENARIOS: readonly ScenarioDefinition[] = [
  {
    id: 'first-company-move',
    title: 'Your first move',
    description: 'A hero company rests at Lórien at the start of its organization phase. You hold two minor items in hand.',
    goal: 'Move the company to Rhosgobel and play an item there.',
    difficulty: 'easy',
    seed: 101,
    setup: {
      phase: 'organization',
      companies: [{ site: LORIEN, characters: [{ card: ARAGORN }, { card: LEGOLAS }] }],
      hand: [DAGGER_OF_WESTERNESSE, SHIELD_OF_IRON_BOUND_ASH],
      sites: [LORIEN, RHOSGOBEL, RIVENDELL, MORIA],
      playDeck: filler(DAGGER_OF_WESTERNESSE, 20),
    },
  },
  {
    id: 'survive-the-strike',
    title: 'Survive the strike',
    description: 'A company sets out from Rivendell for the Barrow-downs, where a wight lurks. Its automatic attack will strike the company when it arrives.',
    goal: 'Travel to the Barrow-downs and win the combat without losing a character.',
    difficulty: 'medium',
    seed: 202,
    puzzle: {
      goal: { type: 'character-survives-combat', character: ARAGORN },
      maxPlayerActions: 14,
      failWhen: [
        { type: 'character-eliminated', character: ARAGORN },
        { type: 'character-eliminated', character: LEGOLAS },
      ],
    },
    setup: {
      phase: 'organization',
      companies: [{
        site: RIVENDELL,
        characters: [{ card: ARAGORN, items: [DAGGER_OF_WESTERNESSE] }, { card: LEGOLAS }],
      }],
      hand: [THE_MITHRIL_COAT],
      sites: [RIVENDELL, BARROW_DOWNS, OLD_FOREST, MORIA],
      playDeck: filler(DAGGER_OF_WESTERNESSE, 20),
    },
  },
  {
    id: 'corruption-check',
    title: 'The weight of temptation',
    description: 'Aragorn carries the Scroll of Isildur while the Lure of the Senses weighs on his heart. His corruption check is due at the end of his untap phase; Legolas stands by and can lend support.',
    goal: 'Pass the corruption check and keep the item.',
    difficulty: 'hard',
    seed: 6,
    puzzle: {
      goal: { type: 'character-keeps-item', character: ARAGORN, item: SCROLL_OF_ISILDUR },
      maxPlayerActions: 3,
      failWhen: [{ type: 'character-eliminated', character: ARAGORN }, { type: 'item-lost', item: SCROLL_OF_ISILDUR }],
    },
    setup: {
      phase: 'untap',
      companies: [{
        site: LORIEN,
        characters: [{ card: ARAGORN, items: [SCROLL_OF_ISILDUR], hazards: [LURE_OF_THE_SENSES] }, { card: LEGOLAS }],
      }],
      hand: [],
      sites: [LORIEN, RIVENDELL, MORIA],
      playDeck: filler(DAGGER_OF_WESTERNESSE, 20),
    },
  },
  {
    id: 'reach-the-pass',
    title: 'Reach the pass',
    description: 'A company stands in Rivendell with the way east open before it. Goblin-gate guards the foot of the High Pass.',
    goal: 'Bring the company to Goblin-gate in as few actions as you can.',
    difficulty: 'easy',
    seed: 404,
    puzzle: {
      goal: { type: 'company-at-site', site: GOBLIN_GATE },
      // Seven, not six: the shortest line (plan, two passes, select company, declare path, draw, pass) takes seven counted actions.
      maxPlayerActions: 7,
    },
    setup: {
      phase: 'organization',
      companies: [{
        site: RIVENDELL,
        characters: [{ card: ARAGORN }, { card: LEGOLAS }],
      }],
      hand: [],
      sites: [RIVENDELL, GOBLIN_GATE, OLD_FOREST, MORIA],
      playDeck: filler(DAGGER_OF_WESTERNESSE, 20),
    },
  },
];

/** Look a scenario up by id. */
export function getScenario(id: string): ScenarioDefinition | undefined {
  return SCENARIOS.find(s => s.id === id);
}
