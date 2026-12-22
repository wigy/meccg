/**
 * @module scenarios/types
 *
 * Data definitions for playable scenarios: preset game positions a player can
 * practise (a combat, a movement, a corruption check) without playing a whole
 * game. A scenario is pure data — card definition ids from `card-ids.ts` — so
 * it can be validated; `buildScenarioState` turns it into a `GameState`.
 */

import type { CardDefinitionId } from '../types/common.js';

/** Phases a scenario may start in. */
export type ScenarioPhase = 'untap' | 'organization' | 'long-event';

/** One character of a scenario company. */
export interface ScenarioCharacter {
  /** The character card. */
  readonly card: CardDefinitionId;
  /** Items the character carries. */
  readonly items?: readonly CardDefinitionId[];
  /** Hazards (e.g. corruption cards) attached to the character, owned by the opponent. */
  readonly hazards?: readonly CardDefinitionId[];
}

/** A company standing at a site. */
export interface ScenarioCompany {
  /** The site the company is at. */
  readonly site: CardDefinitionId;
  /** The company's characters. */
  readonly characters: readonly ScenarioCharacter[];
}

/** The starting position, from the human (hero) player's point of view. */
export interface ScenarioSetup {
  /** The phase the game starts in. The human is the active player. */
  readonly phase: ScenarioPhase;
  /** The human's companies. */
  readonly companies: readonly ScenarioCompany[];
  /** The human's hand. */
  readonly hand: readonly CardDefinitionId[];
  /** The human's site deck: the sites the company may travel to. */
  readonly sites: readonly CardDefinitionId[];
  /** The human's play deck, top card first (resources and hazards share one deck). */
  readonly playDeck: readonly CardDefinitionId[];
  /** Permanent events already in play for the human. */
  readonly cardsInPlay?: readonly CardDefinitionId[];
}

/** Difficulty label shown on the Scenarios page. */
export type ScenarioDifficulty = 'easy' | 'medium' | 'hard';

/** A playable scenario. */
export interface ScenarioDefinition {
  /** Kebab-case, unique. */
  readonly id: string;
  /** Short title. */
  readonly title: string;
  /** What the situation is. */
  readonly description: string;
  /** What the player should try, shown as text. */
  readonly goal: string;
  /** How hard the situation is. */
  readonly difficulty: ScenarioDifficulty;
  /** Fixed RNG seed so the situation is repeatable. */
  readonly seed: number;
  /** The starting position. */
  readonly setup: ScenarioSetup;
}

/** The scenario fields the lobby lists (no setup data). */
export interface ScenarioSummary {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly goal: string;
  readonly difficulty: ScenarioDifficulty;
}
