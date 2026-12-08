/**
 * @module render-selection-state
 *
 * Shared mutable state for two-step selection flows in the visual UI.
 * Several hand-card interactions require the player to first click a card
 * (selecting it) and then click a target (character, company, or site).
 * This module holds one {@link SelectionSlot} per flow so both the hand
 * renderer and the company view can coordinate without circular imports.
 */

import type { CardDefinitionId, CardDefinition, CardInstanceId, GameAction, PlayerView } from '@meccg/shared';

/**
 * Targeting instruction text displayed when the player is in a two-step
 * selection flow (item draft, play-character, move-to-influence).
 * Takes priority over phase-based instructions when set.
 */
let targetingInstruction: string | null = null;

/**
 * Set or clear the targeting instruction shown in the phase meter breadcrumb
 * (#phase-target-hint). Called from within render modules and by external
 * modules (e.g. company-view) when entering/exiting two-step selection flows.
 */
export function setTargetingInstruction(text: string | null): void {
  targetingInstruction = text;
  const el = document.getElementById('phase-target-hint');
  if (!el) return;
  el.textContent = text ? ` — ${text}` : '';
}

/** Get the current targeting instruction (re-applied by renderPhaseMeter). */
export function getTargetingInstruction(): string | null {
  return targetingInstruction;
}

/** Arguments a two-step selection flow needs to re-render the board later. */
export interface SelectionRenderCache {
  view: PlayerView;
  cardPool: Readonly<Record<string, CardDefinition>>;
  onAction: (action: GameAction) => void;
}

/** One independent render-cache slot; `set(null)` clears it. */
export interface RenderCacheSlot {
  get(): SelectionRenderCache | null;
  set(cache: SelectionRenderCache | null): void;
}

/**
 * The selected card of one two-step selection flow, plus the flow's own
 * render cache (so clearing one flow never disturbs another).
 */
export interface SelectionSlot<T> {
  /** The current selection, or `null` when nothing is selected. */
  get(): T | null;
  /** Set (or with `null`, drop) the selection. */
  set(id: T | null): void;
  /** Drop the selection and the targeting instruction it showed. */
  clear(): void;
  /** Whether `id` is the current (non-null) selection. */
  isSelected(id: T | null): boolean;
  /** Cached arguments for re-rendering while the flow is active. */
  readonly cache: RenderCacheSlot;
}

/** Create an empty selection slot for one two-step selection flow. */
function selectionSlot<T = CardInstanceId>(): SelectionSlot<T> {
  let selected: T | null = null;
  let cache: SelectionRenderCache | null = null;
  return {
    get: () => selected,
    set: (id) => { selected = id; },
    clear: () => { selected = null; setTargetingInstruction(null); },
    isSelected: (id) => selected !== null && id !== null && selected === id,
    cache: { get: () => cache, set: (next) => { cache = next; } },
  };
}

/**
 * Item draft: the definition ID of the item clicked in the hand arc. Valid
 * target characters are highlighted on the table; clicking one sends the
 * assign-starting-item action.
 */
export const itemDraftSlot = selectionSlot<CardDefinitionId>();

/**
 * Play-character: the character clicked in the hand arc; the company view
 * highlights valid target companies.
 */
export const characterPlaySlot = selectionSlot();

/**
 * Faction influence attempt: the faction clicked in the hand arc; the company
 * view highlights untapped characters.
 */
export const factionInfluenceSlot = selectionSlot();

/**
 * Resource/item play: the resource or item clicked in the hand arc; the
 * company view highlights untapped characters.
 */
export const resourcePlaySlot = selectionSlot();

/**
 * Ally play: the ally clicked in the hand arc (or discard pile); the company
 * view highlights untapped characters.
 */
export const allyPlaySlot = selectionSlot();

/** The on-guard action associated with the currently selected hazard. */
let selectedHazardOnGuardAction: GameAction | null = null;
const hazardBaseSlot = selectionSlot();

/**
 * Hazard character targeting: a hazard that can target characters AND be
 * placed on-guard. Clicking an opponent character plays the hazard on that
 * character; clicking the site places it on-guard (`onGuardAction`).
 */
export const hazardPlaySlot = {
  ...hazardBaseSlot,
  /** Set the selected hazard and its on-guard action. */
  set(id: CardInstanceId | null, onGuardAction?: GameAction | null): void {
    hazardBaseSlot.set(id);
    selectedHazardOnGuardAction = onGuardAction ?? null;
  },
  /** Drop the selected hazard, its on-guard action and the targeting instruction. */
  clear(): void {
    selectedHazardOnGuardAction = null;
    hazardBaseSlot.clear();
  },
  /** The on-guard action for the currently selected hazard. */
  onGuardAction: (): GameAction | null => selectedHazardOnGuardAction,
};

/**
 * Opponent influence: the untapped character clicked to make an
 * opponent-influence-attempt; opponent cards are highlighted.
 */
export const opponentInfluenceSlot = selectionSlot();

/**
 * Short-event character targeting: a short-event with multiple eligible
 * character targets (e.g. Stealth choosing a scout); the company view
 * highlights valid target characters.
 */
export const shortEventSlot = selectionSlot();

/**
 * Cancel-attack scout targeting: a cancel-attack card (e.g. Concealment) with
 * multiple eligible scouts; the combat view highlights valid scout characters.
 */
export const cancelAttackSlot = selectionSlot();

/**
 * Permanent-event character targeting: a character-targeting permanent event
 * played from hand with multiple eligible characters; the company view
 * highlights valid target characters.
 */
export const permanentEventPlaySlot = selectionSlot();

/**
 * Tap-alt-permanent-event character targeting: the in-play
 * creature-permanent-event (e.g. Adûnaphel tw-2, which when tapped taps any
 * one character) whose eligible target characters (of either player) the
 * company view highlights. Distinct from {@link permanentEventPlaySlot},
 * which targets a character while *playing* a permanent-event from hand.
 */
export const tapAltPermanentEventSlot = selectionSlot();

/**
 * Permanent-event long-event targeting (Echo of All Joy td-110): a permanent
 * event with multiple eligible own in-play resource long-events; the board
 * highlights valid target long-events for a second click. Distinct from
 * {@link permanentEventPlaySlot}, which targets a character.
 */
export const longEventTargetSlot = selectionSlot();

/** The attacking character the player has first-clicked during CvCC attacker assignment. */
export const cvccAttackerSlot = selectionSlot();

/**
 * The defending character the player has first-clicked during CvCC defender
 * phase assignment. After selecting a defender (golden → green), the player
 * clicks an attacker (blue) to create the full pair.
 */
export const cvccDefenderSlot = selectionSlot();
