/**
 * @module scenarios/types
 *
 * Data definitions for playable scenarios: preset game positions a player can
 * practise (a combat, a movement, a corruption check) without playing a whole
 * game. A scenario is pure data — card definition ids from `card-ids.ts` — so
 * it can be validated; `buildScenarioState` turns it into a `GameState`.
 */

import type { CardDefinitionId } from '../types/common.js';

/**
 * What a puzzle asks of the player. Data, not code, so it can be validated and
 * shown. Evaluated by `evaluatePuzzle` on the human seat of the game state.
 */
export type PuzzleGoal =
  /** The human's marshalling points reach `value`. */
  | { readonly type: 'marshalling-points-at-least'; readonly value: number }
  /** A card with this definition is in play for the human (in a company's site, or at the named site). */
  | { readonly type: 'card-in-play'; readonly cardDefinitionId: CardDefinitionId; readonly at?: CardDefinitionId }
  /** A company of the human is at this site. */
  | { readonly type: 'company-at-site'; readonly site: CardDefinitionId }
  /** The character is still in play after the site's automatic attacks were faced. */
  | { readonly type: 'character-survives-combat'; readonly character: CardDefinitionId }
  /** The corruption check due after the untap phase is over and the character still carries the item. */
  | { readonly type: 'character-keeps-item'; readonly character: CardDefinitionId; readonly item: CardDefinitionId };

/** A condition that fails the puzzle at once. */
export type PuzzleFailure =
  /** The character (any of the human's characters when omitted) is no longer in play. */
  | { readonly type: 'character-eliminated'; readonly character?: CardDefinitionId }
  /** No character of the human carries the item any more. */
  | { readonly type: 'item-lost'; readonly item: CardDefinitionId };

/** The goal and limits that turn a scenario into a puzzle. */
export interface PuzzleSpec {
  readonly goal: PuzzleGoal;
  /** The puzzle fails when the human has applied more actions than this. */
  readonly maxPlayerActions?: number;
  /** Conditions that fail the puzzle. */
  readonly failWhen?: readonly PuzzleFailure[];
}

/** How a puzzle stands. */
export type PuzzleOutcome = 'solved' | 'failed' | 'running';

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
  /** Present when the scenario is a puzzle: a goal the server checks. */
  readonly puzzle?: PuzzleSpec;
}

/** The scenario fields the lobby lists (no setup data). */
export interface ScenarioSummary {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly goal: string;
  readonly difficulty: ScenarioDifficulty;
}
