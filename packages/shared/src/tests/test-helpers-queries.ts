/**
 * @module test-helpers-queries
 *
 * Read-only query helpers over game state used across the test suite: instance
 * lookups (findCharInstanceId, findHandCardId, charIdAt, companyIdAt, handCardId,
 * draftInstId, siteDeckInstId, getOnGuardCard, findInPile, instanceIdsInPlay,
 * definitionIdsInPlay), legal-action queries (viableActions, viableRegionPaths, viableFor,
 * viableOfType, viablePlayCharacterActions, nonViableOfType,
 * nonViablePlayCharacterActions, firstAction, grantedActionsFor, isGrantedAction),
 * constraint lookups (constraintsFromSource, singleActiveConstraint), and
 * baseProwess / phaseStateAs. Split out of test-helpers.ts (re-exported from
 * there); these pure-leaf helpers call no other test helper, importing only the
 * card pool from test-helpers-constants plus engine modules — so nothing imports
 * this module back (no cycle).
 */

import { expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { computeLegalActions, computePlayerFacingActions } from '../index.js';
import type { PlayerId, GameState, CardDefinitionId, CardInstanceId, CardInstance, GameAction, PlayCharacterAction, CharacterCard, ActivateGrantedAction, ActiveConstraint, CompanyId, OnGuardCard, MetaActionOptions, WithdrawSupportAction, ResolveStrikeAction, CorruptionCheckAction, PlayHazardAction, DeclarePathAction } from '../index.js';
import type { EvaluatedAction } from '../rules/types.js';
import { pool } from './test-helpers-constants.js';
import type { PileKey } from './test-helpers-constants.js';

/**
 * Find the draft pool instance ID for a given character definition.
 * Looks up the pool in the current draft state for the given player.
 */
export function draftInstId(state: GameState, playerIndex: number, defId: CardDefinitionId): CardInstanceId {
  if (state.phaseState.phase !== 'setup' || state.phaseState.setupStep.step !== 'character-draft') {
    throw new Error('Not in character draft phase');
  }
  const draftPool = state.phaseState.setupStep.draftState[playerIndex].pool;
  for (const inst of draftPool) {
    if (inst.definitionId === defId) return inst.instanceId;
  }
  throw new Error(`Definition ${defId} not found in player ${playerIndex}'s draft pool`);
}

/**
 * Find the site-deck instance ID for a given site definition in a player's
 * site deck. Mirrors {@link draftInstId} for sites — used by tests that pair a
 * drafted Hidden Haven (wh-75) with a Ruins & Lairs from the site deck.
 */
export function siteDeckInstId(state: GameState, playerIndex: number, defId: CardDefinitionId): CardInstanceId {
  const siteCard = state.players[playerIndex].siteDeck.find(c => c.definitionId === defId);
  if (!siteCard) throw new Error(`Definition ${defId} not found in player ${playerIndex}'s site deck`);
  return siteCard.instanceId;
}

/** Find the instance ID of a character in play by definition ID. */
export function findCharInstanceId(state: GameState, playerIdx: number, defId: CardDefinitionId): CardInstanceId {
  for (const [key, char] of Object.entries(state.players[playerIdx].characters)) {
    if (char.definitionId === defId) return key as CardInstanceId;
  }
  throw new Error(`Character ${defId} not found for player ${playerIdx}`);
}

/**
 * Find the instance ID of an item borne by any character of a player, matched
 * by item definition ID. Throws if no character bears the item. Used by tests
 * that target a specific item in play (e.g. Barrow-blade dm-119, played "with
 * the Dagger of Westernesse").
 */
export function findItemInstanceId(state: GameState, playerIdx: number, itemDefId: CardDefinitionId): CardInstanceId {
  for (const char of Object.values(state.players[playerIdx].characters)) {
    const item = char.items.find(i => i.definitionId === itemDefId);
    if (item) return item.instanceId;
  }
  throw new Error(`Item ${itemDefId as string} not borne by any character for player ${playerIdx}`);
}

/**
 * The **site definitions** a player may currently declare movement to, as
 * definition IDs resolved through that player's site deck.
 *
 * Tests that care *which version* of a location is offered need the definition,
 * not the instance: a Fallen-wizard's location deck may hold both the hero and
 * the minion card for the same place (CoE rule 1.28), and only the definition ID
 * tells the two apart. Destinations not drawn from the site deck (a sibling
 * company's site already in play) resolve to `undefined` and are dropped.
 */
export function movementDestinationDefIds(
  state: GameState,
  playerId: PlayerId,
  playerIdx: number,
): CardDefinitionId[] {
  const deck = state.players[playerIdx].siteDeck;
  return computeLegalActions(state, playerId)
    .filter(ea => ea.viable && ea.action.type === 'plan-movement')
    .map(ea => (ea.action as { destinationSite: CardInstanceId }).destinationSite)
    .map(instId => deck.find(s => s.instanceId === instId)?.definitionId)
    .filter((defId): defId is CardDefinitionId => defId !== undefined);
}

/**
 * Region paths (as region-card definition-ID sequences) the player may
 * currently declare via a viable region-movement `declare-path` action.
 * Used to assert which site paths the M/H reveal step offers — e.g. that a
 * movement-enhancer's virtual region adjacency widens the enumeration.
 */
export function viableRegionPaths(state: GameState, playerId: PlayerId): CardDefinitionId[][] {
  return computeLegalActions(state, playerId)
    .filter(ea => ea.viable && ea.action.type === 'declare-path')
    .map(ea => ea.action as DeclarePathAction)
    .filter(a => a.movementType === 'region' && a.regionPath !== undefined)
    .map(a => [...a.regionPath!]);
}

/** Get all viable actions of a specific type for a player. */
export function viableActions(state: GameState, playerId: PlayerId, actionType: string) {
  return computeLegalActions(state, playerId)
    .filter(ea => ea.viable && ea.action.type === actionType);
}

/**
 * All `move-to-influence` entries for a player — viable and blocked alike —
 * optionally narrowed to moving `characterId` under `controlledBy`. Used to
 * assert on the reasons the engine gives for refused influence moves.
 */
export function moveToInfluenceEntries(
  state: GameState,
  playerId: PlayerId,
  characterId?: CardInstanceId,
  controlledBy?: CardInstanceId | 'general',
): EvaluatedAction[] {
  return computeLegalActions(state, playerId).filter(ea => {
    if (ea.action.type !== 'move-to-influence') return false;
    if (characterId !== undefined && ea.action.characterInstanceId !== characterId) return false;
    return controlledBy === undefined || ea.action.controlledBy === controlledBy;
  });
}

/**
 * Viable `play-hazard` actions offered to `playerId` for the hand card
 * `cardInstanceId` — one per keying the engine accepts. Lets creature card
 * tests assert on exactly which `keyedBy` methods a creature can use.
 */
export function viableHazardPlays(state: GameState, playerId: PlayerId, cardInstanceId: CardInstanceId): PlayHazardAction[] {
  return viableActions(state, playerId, 'play-hazard')
    .map(ea => ea.action as PlayHazardAction)
    .filter(a => a.cardInstanceId === cardInstanceId);
}

/** All viable actions (of any type) for a player. */
export function viableFor(state: GameState, playerId: PlayerId) {
  return computeLegalActions(state, playerId).filter(ea => ea.viable);
}

/**
 * Filter a pre-computed `EvaluatedAction[]` array to viable entries of
 * the given action type. Use when a test inspects both viable and
 * non-viable entries from the same `computeLegalActions` call.
 */
export function viableOfType(
  actions: readonly EvaluatedAction[],
  actionType: string,
): EvaluatedAction[] {
  return actions.filter(ea => ea.viable && ea.action.type === actionType);
}

/**
 * All viable `play-permanent-event` actions a player can take for hand copies
 * of the given card definition. Used by card tests that assert on the offered
 * targets/modes of a specific permanent event (e.g. Wizard's Trove wh-85).
 */
export function viablePermanentEventPlays(
  state: GameState,
  playerId: PlayerId,
  playerIdx: number,
  defId: CardDefinitionId,
): import('../index.js').PlayPermanentEventAction[] {
  return computeLegalActions(state, playerId)
    .filter(ea => ea.viable && ea.action.type === 'play-permanent-event')
    .map(ea => ea.action as import('../index.js').PlayPermanentEventAction)
    .filter(a => state.players[playerIdx].hand.find(
      c => c.instanceId === a.cardInstanceId)?.definitionId === defId);
}

/**
 * Filter a pre-computed `EvaluatedAction[]` array to non-viable entries
 * of the given action type.
 */
export function nonViableOfType(
  actions: readonly EvaluatedAction[],
  actionType: string,
): EvaluatedAction[] {
  return actions.filter(ea => !ea.viable && ea.action.type === actionType);
}

/**
 * Narrow `state.phaseState` to a specific phase-state shape without the
 * noisy inline cast. Callers pick the right type via the generic argument.
 */
export function phaseStateAs<T extends GameState['phaseState']>(state: GameState): T {
  return state.phaseState as T;
}

/**
 * The queued `opponent-influence-defend` attempt payload (attacker roll,
 * influencer contribution, opponent GI, region penalty, …), or `undefined` if
 * no such resolution is pending. Used by opponent-influence tests to inspect the
 * computed modifiers before the defender rolls.
 */
export function opponentInfluenceAttempt(state: GameState) {
  const pending = state.pendingResolutions.find(r => r.kind.type === 'opponent-influence-defend');
  return pending?.kind.type === 'opponent-influence-defend' ? pending.kind.attempt : undefined;
}

/** Get all viable play-character actions for a player. */
export function viablePlayCharacterActions(state: GameState, playerId: PlayerId) {
  return computeLegalActions(state, playerId)
    .filter(ea => ea.viable && ea.action.type === 'play-character')
    .map(ea => ea.action as PlayCharacterAction);
}

/** Get all non-viable play-character actions for a player. */
export function nonViablePlayCharacterActions(state: GameState, playerId: PlayerId) {
  return computeLegalActions(state, playerId)
    .filter(ea => !ea.viable && ea.action.type === 'play-character')
    .map(ea => ea.action as PlayCharacterAction);
}

/** Get the instance ID of a card in a player's hand by position (default: first card). */
export function handCardId(
  state: GameState,
  playerIdx: number,
  index = 0,
): CardInstanceId {
  const card = state.players[playerIdx].hand[index];
  if (!card) throw new Error(`No card at hand[${index}] for player ${playerIdx}`);
  return card.instanceId;
}

/**
 * Find the instance ID of a hand card by definition ID. Throws if no
 * matching card is in the player's hand. Preferred over the common
 * `state.players[X].hand.find(c => c.definitionId === DEF)!.instanceId`
 * boilerplate when you know the card is present.
 */
export function findHandCardId(
  state: GameState,
  playerIdx: number,
  defId: CardDefinitionId,
): CardInstanceId {
  const card = state.players[playerIdx].hand.find(c => c.definitionId === defId);
  if (!card) throw new Error(`No hand card with definitionId ${defId as string} for player ${playerIdx}`);
  return card.instanceId;
}

/**
 * Get an on-guard card placed on a company (defaults to the first company
 * and first on-guard card). Throws if the indices are out of range.
 */
export function getOnGuardCard(
  state: GameState,
  playerIdx: number,
  companyIdx = 0,
  ogIdx = 0,
): OnGuardCard {
  const company = state.players[playerIdx].companies[companyIdx];
  if (!company) throw new Error(`No company at companies[${companyIdx}] for player ${playerIdx}`);
  const og = company.onGuardCards[ogIdx];
  if (!og) throw new Error(`No on-guard card at [${companyIdx}][${ogIdx}] for player ${playerIdx}`);
  return og;
}

/** Get the ID of a player's company (default: first company). */
export function companyIdAt(
  state: GameState,
  playerIdx: number,
  companyIdx = 0,
): CompanyId {
  const company = state.players[playerIdx].companies[companyIdx];
  if (!company) throw new Error(`No company at companies[${companyIdx}] for player ${playerIdx}`);
  return company.id;
}

/** Get the instance ID of a character by its position in a company. */
export function charIdAt(
  state: GameState,
  playerIdx: number,
  companyIdx = 0,
  charIdx = 0,
): CardInstanceId {
  const company = state.players[playerIdx].companies[companyIdx];
  if (!company) throw new Error(`No company at companies[${companyIdx}] for player ${playerIdx}`);
  const id = company.characters[charIdx];
  if (!id) throw new Error(`No character at companies[${companyIdx}].characters[${charIdx}] for player ${playerIdx}`);
  return id;
}

/**
 * Find the first card instance in a player's pile matching the given
 * definition or instance ID. Returns undefined if not found.
 */
export function findInPile(
  state: GameState,
  playerIdx: number,
  pile: PileKey,
  idOrDefId: CardDefinitionId | CardInstanceId,
): CardInstance | undefined {
  const list = state.players[playerIdx][pile];
  return list.find(c => c.definitionId === idOrDefId || c.instanceId === idOrDefId);
}

// ─── Convenience action helpers ─────────────────────────────────────────────

/**
 * Get the first viable action of a given type, optionally narrowed by a
 * predicate. Asserts that a match exists and returns the typed action.
 */
export function firstAction<T extends GameAction = GameAction>(
  state: GameState,
  playerId: PlayerId,
  actionType: string,
  predicate?: (action: T) => boolean,
): T {
  const match = findAction<T>(state, playerId, actionType, predicate);
  expect(match).toBeDefined();
  return match!;
}

/**
 * Find the first viable action of a given type (optionally narrowed by a
 * predicate), or undefined if none. The non-asserting variant of firstAction.
 */
export function findAction<T extends GameAction = GameAction>(
  state: GameState,
  playerId: PlayerId,
  actionType: string,
  predicate?: (action: T) => boolean,
): T | undefined {
  const actions = viableActions(state, playerId, actionType);
  const match = predicate
    ? actions.find(ea => predicate(ea.action as T))
    : actions[0];
  return match ? (match.action as T) : undefined;
}

// ─── Convenience assertions ────────────────────────────────────────────────

/** Base prowess of a character card definition (before any effects/items). */
export function baseProwess(defId: CardDefinitionId): number {
  return (pool[defId as string] as CharacterCard).prowess;
}

/** Base body of a character card definition (before any effects/items). */
export function baseBody(defId: CardDefinitionId): number {
  return (pool[defId as string] as CharacterCard).body;
}

/**
 * Viable `activate-granted-action` actions emitted for the given character
 * and action ID. Used to check which granted-action variants (e.g. the
 * standard tap and no-tap variants of `remove-self-on-roll`) are currently
 * on offer.
 */
export function grantedActionsFor(
  state: GameState,
  characterId: CardInstanceId,
  actionId: string,
  playerId: PlayerId,
): ActivateGrantedAction[] {
  return computeLegalActions(state, playerId)
    .filter(ea => ea.viable)
    .map(ea => ea.action)
    .filter((a): a is ActivateGrantedAction =>
      a.type === 'activate-granted-action'
      && a.characterId === characterId
      && a.actionId === actionId);
}

/** Definition IDs of all permanent-type cards in play for a player. */
export function definitionIdsInPlay(state: GameState, playerIdx: number): string[] {
  return state.players[playerIdx].cardsInPlay.map(c => c.definitionId as string);
}

/** Instance IDs of all permanent-type cards in play for a player. */
export function instanceIdsInPlay(state: GameState, playerIdx: number): CardInstanceId[] {
  return state.players[playerIdx].cardsInPlay.map(c => c.instanceId);
}

/** Predicate that matches an `activate-granted-action` with the given actionId. */
export function isGrantedAction(actionId: string) {
  return (action: { type: string; actionId?: string }): boolean =>
    action.type === 'activate-granted-action' && action.actionId === actionId;
}

/**
 * Return the first (and usually only) constraint on the active company.
 * Spells out a common assertion chain so call sites stay short.
 */
export function singleActiveConstraint(state: GameState): ActiveConstraint {
  expect(state.activeConstraints).toHaveLength(1);
  return state.activeConstraints[0];
}

/** Return every active constraint sourced from the given card instance. */
export function constraintsFromSource(
  state: GameState,
  source: CardInstanceId,
): readonly ActiveConstraint[] {
  return state.activeConstraints.filter(c => c.source === source);
}

/**
 * A race identifier found in the card data, with enough context to name the
 * offender in a failure message.
 */
export interface RaceDataValue {
  /** Card definition the value was found on. */
  readonly cardId: string;
  /** The key that owns the value (e.g. `race`, `enemy.race`, `races`). */
  readonly key: string;
  /** The raw value as stored in the JSON. */
  readonly value: string;
}

/**
 * Walk every card definition and collect the values of all race-typed keys —
 * `race`, `enemy.race`, `target.race`, `races`, and every other key whose name
 * mentions a race — no matter how deeply nested inside effects, conditions or
 * `$in`/`$ne` operator objects. Values are returned verbatim and are never
 * split: a race-typed slot holds exactly one canonical {@link Race}, and the
 * few creatures that belong to several races list the extras in
 * `additionalRaces` (itself a race-typed key, so its members are collected
 * too). Used by the race-vocabulary integrity test.
 */
export function collectRaceValuesFromCardData(): RaceDataValue[] {
  const found: RaceDataValue[] = [];
  const visit = (node: unknown, cardId: string, key: string | null): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, cardId, key);
      return;
    }
    if (node === null || typeof node !== 'object') {
      if (typeof node === 'string' && key !== null && /race/i.test(key)) {
        found.push({ cardId, key, value: node });
      }
      return;
    }
    for (const [childKey, childValue] of Object.entries(node)) {
      // Operator wrappers ($in, $ne, ...) carry the enclosing key's meaning.
      visit(childValue, cardId, childKey.startsWith('$') ? key : childKey);
    }
  };
  for (const card of Object.values(pool)) visit(card, card.id as string, null);
  return found;
}

/**
 * Collect every automatic-attack `creatureType` label printed on a card,
 * including the per-site-type variants of `creatureTypeBySiteType`. These are
 * card text (plural, capitalized) rather than race identifiers and reach the
 * engine only through `normalizeCreatureRace`.
 */
export function collectCreatureTypesFromCardData(): RaceDataValue[] {
  const found: RaceDataValue[] = [];
  const visit = (node: unknown, cardId: string, key: string | null): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, cardId, key);
      return;
    }
    if (node === null || typeof node !== 'object') {
      if (typeof node === 'string' && key !== null && /creatureType/i.test(key)) {
        found.push({ cardId, key, value: node });
      }
      return;
    }
    for (const [childKey, childValue] of Object.entries(node)) {
      visit(childValue, cardId, childKey);
    }
  };
  for (const card of Object.values(pool)) visit(card, card.id as string, null);
  return found;
}

/**
 * Viable agreed-early-Free-Council meta-action types (`*-early-council`)
 * offered to a human seat — i.e. from {@link computePlayerFacingActions},
 * not the engine's own legal-action set — sorted for stable comparison.
 */
export function viableEarlyCouncilActionTypes(state: GameState, playerId: PlayerId, options: MetaActionOptions = {}): string[] {
  return computePlayerFacingActions(state, playerId, options)
    .filter(a => a.viable && a.action.type.endsWith('-early-council'))
    .map(a => a.action.type)
    .sort();
}

/**
 * The viable `withdraw-support` meta-actions a human seat is offered (see
 * `withdraw-support.ts`). Read from {@link computePlayerFacingActions}, since
 * the action is never part of `computeLegalActions`.
 */
export function withdrawSupportOffers(state: GameState, playerId: PlayerId): WithdrawSupportAction[] {
  return computePlayerFacingActions(state, playerId)
    .filter(ea => ea.viable && ea.action.type === 'withdraw-support')
    .map(ea => ea.action as WithdrawSupportAction);
}

/** The `need` of the player's tap-to-fight `resolve-strike` action; fails the test if none is offered. */
export function tapToFightNeed(state: GameState, playerId: PlayerId): number {
  const resolve = computeLegalActions(state, playerId)
    .find(ea => ea.action.type === 'resolve-strike' && ea.action.tapToFight);
  expect(resolve).toBeDefined();
  return (resolve!.action as ResolveStrikeAction).need;
}

/** The `corruptionModifier` of the player's first offered `corruption-check` roll; fails the test if none is offered. */
export function corruptionRollModifier(state: GameState, playerId: PlayerId): number {
  const roll = computeLegalActions(state, playerId).find(ea => ea.action.type === 'corruption-check');
  expect(roll).toBeDefined();
  return (roll!.action as CorruptionCheckAction).corruptionModifier;
}

/**
 * Character instance ids a hazard player may currently target with a
 * character-targeting `play-hazard` (one per viable action carrying a
 * `targetCharacterId`).
 */
export function hazardCharacterTargets(state: GameState, playerId: PlayerId): CardInstanceId[] {
  return computeLegalActions(state, playerId)
    .filter(a => a.viable && a.action.type === 'play-hazard')
    .map(a => (a.action as Extract<GameAction, { type: 'play-hazard' }>).targetCharacterId)
    .filter((id): id is CardInstanceId => id !== undefined);
}

// ---- Card effect type drift guards (card-effect-types-integrity) ----

const SHARED_SRC = join(__dirname, '..');
const REPO_ROOT = join(__dirname, '../../../..');

/** Recursively collect `.ts` file paths under a directory (skipping `types/` dirs and tests). */
function listEngineSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'types' || entry.name === 'tests') continue;
      out.push(...listEngineSourceFiles(full));
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Map every top-level effect `type` used in the card pool to the ids of the
 * cards using it. Only members of `def.effects` are inspected; nested
 * condition/target `type` fields are ignored.
 */
export function collectUsedEffectTypes(poolDefs: Record<string, unknown>): Map<string, string[]> {
  const used = new Map<string, string[]>();
  for (const [id, def] of Object.entries(poolDefs)) {
    const effects = (def as { effects?: unknown }).effects;
    if (!Array.isArray(effects)) continue;
    for (const eff of effects) {
      const t = (eff as { type?: unknown } | null)?.type;
      if (typeof t !== 'string') continue;
      const ids = used.get(t) ?? [];
      if (!ids.includes(id)) ids.push(id);
      used.set(t, ids);
    }
  }
  return used;
}

/**
 * Effect types declared by the `CardEffect` union in `types/effects.ts`,
 * derived by reading the source text: first the union member names, then the
 * first `readonly type: '...'` literal in each member's interface body.
 */
export function declaredEffectTypes(): Set<string> {
  const mainText = readFileSync(join(SHARED_SRC, 'types/effects.ts'), 'utf8');
  // Some union members live in sibling files under types/effects/.
  const splitDir = join(SHARED_SRC, 'types/effects');
  const splitText = existsSync(splitDir)
    ? readdirSync(splitDir).filter(f => f.endsWith('.ts')).map(f => readFileSync(join(splitDir, f), 'utf8')).join('\n')
    : '';
  const text = `${mainText}\n${splitText}`;
  const unionStart = text.indexOf('export type CardEffect =');
  if (unionStart < 0) throw new Error('CardEffect union not found in types/effects.ts');
  const unionBody = text.slice(unionStart + 'export type CardEffect ='.length).split(/\n\n|;\n/)[0];
  const members = [...unionBody.matchAll(/\|\s*([A-Za-z0-9_]+)/g)].map(m => m[1]);
  const types = new Set<string>();
  for (const name of members) {
    const m = new RegExp(`(?:interface|type)\\s+${name}\\b[\\s\\S]*?readonly type:\\s*'([^']+)'`).exec(text);
    if (!m) throw new Error(`No effect type literal found for CardEffect member ${name}`);
    types.add(m[1]);
  }
  return types;
}

/** Text of `docs/card-effects-dsl.md`. */
export function readDslDoc(): string {
  return readFileSync(join(REPO_ROOT, 'docs/card-effects-dsl.md'), 'utf8');
}

/**
 * Concatenated text of all non-test `.ts` files under `src/engine/` and
 * `src/effects/`, plus the top-level shared modules (e.g. `item-corruption.ts`)
 * and the game-server sources, which also consume effects (view projection).
 * `types/` directories are excluded.
 */
export function engineSourceText(): string {
  const topLevel = readdirSync(SHARED_SRC)
    .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map(f => join(SHARED_SRC, f));
  return [
    ...['engine', 'effects'].flatMap(d => listEngineSourceFiles(join(SHARED_SRC, d))),
    ...topLevel,
    ...listEngineSourceFiles(join(REPO_ROOT, 'packages/game-server/src')),
  ]
    .map(f => readFileSync(f, 'utf8'))
    .join('\n');
}

/** Definition IDs of every ally attached to any of the player's characters. */
export function allyDefIdsOf(state: GameState, playerIdx: number): CardDefinitionId[] {
  return Object.values(state.players[playerIdx].characters).flatMap(c => c.allies.map(a => a.definitionId));
}

/** Definition IDs of every card in the player's discard pile. */
export function discardPileDefIdsOf(state: GameState, playerIdx: number): CardDefinitionId[] {
  return state.players[playerIdx].discardPile.map(c => c.definitionId);
}
