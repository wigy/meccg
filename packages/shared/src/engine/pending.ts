/**
 * @module engine/pending
 *
 * Owner of the {@link PendingResolution} queue and the
 * {@link ActiveConstraint} list at the top of {@link GameState}.
 *
 * Reducers and on-event triggers must go through this module — nothing
 * else may touch `state.pendingResolutions` or `state.activeConstraints`
 * directly. The helpers here are pure: they take a state and return a new
 * one (or read-only data derived from it).
 *
 * See `specs/2026-04-08-pending-effects-plan.md` for the rationale and design.
 */

import type {
  GameState,
  PlayerId,
  CompanyId,
  CardInstanceId,
  CardDefinitionId,
  PendingResolution,
  ResolutionId,
  ResolutionScope,
  ActiveConstraint,
  ConstraintId,
  ConstraintScope,
  ScopeBoundary,
  Company,
} from '../index.js';
import { matchesContext } from '../effects/condition-matcher.js';
import { formatSignedNumber } from '../format-helpers.js';
import { logDetail } from './legal-actions/log.js';

// ---- ID minting ----

/**
 * Mint a fresh, globally-unique resolution ID. Uses a simple counter
 * embedded in the prefix; collisions across saves are not a concern
 * because resolution IDs are not persisted across reloads.
 */
function mintResolutionId(state: GameState): ResolutionId {
  const n = state.pendingResolutions.length + state.stateSeq;
  return `r-${n}-${Date.now().toString(36)}` as ResolutionId;
}

/** Mint a fresh, globally-unique constraint ID. */
function mintConstraintId(state: GameState): ConstraintId {
  const n = state.activeConstraints.length + (state.suspendedConstraints?.length ?? 0) + state.stateSeq;
  return `c-${n}-${Date.now().toString(36)}` as ConstraintId;
}

/**
 * Whether two {@link ResolutionScope}s describe the same sweep boundary.
 * Used to group a batch of `selectableOrder` corruption checks that were
 * enqueued together (same actor, same scope) even when they came from
 * different source cards — e.g. two different attached hazards each
 * forcing a check on untap-phase-end. Shared between the legal-action
 * computer (`corruptionCheckActions`, which offers one roll action per
 * sibling) and the resolver (`applyResolution`'s corruption-check handler,
 * which must accept whichever sibling the player actually rolled).
 */
export function scopesMatch(a: ResolutionScope, b: ResolutionScope): boolean {
  switch (a.kind) {
    case 'phase':
      return b.kind === 'phase' && a.phase === b.phase;
    case 'phase-step':
      return b.kind === 'phase-step' && a.phase === b.phase && a.step === b.step;
    case 'company-mh-subphase':
      return b.kind === 'company-mh-subphase' && a.companyId === b.companyId;
    case 'company-site-subphase':
      return b.kind === 'company-site-subphase' && a.companyId === b.companyId;
  }
}

// ---- Pending resolution helpers ----

/**
 * Append a new pending resolution to the queue. The id is minted by the
 * helper; callers pass everything else.
 */
export function enqueueResolution(
  state: GameState,
  r: Omit<PendingResolution, 'id'>,
): GameState {
  const id = mintResolutionId(state);
  const entry: PendingResolution = { ...r, id };
  return {
    ...state,
    pendingResolutions: [...state.pendingResolutions, entry],
  };
}

/**
 * Instance IDs of everything a character carries — items, allies, and
 * attached (corruption) hazards. This is the `possessions` list a
 * corruption-check resolution names, so a failed check knows what the
 * character would drop with them.
 */
export function characterPossessions(
  char: {
    readonly items: readonly { readonly instanceId: CardInstanceId }[];
    readonly allies: readonly { readonly instanceId: CardInstanceId }[];
    readonly hazards: readonly { readonly instanceId: CardInstanceId }[];
  },
): CardInstanceId[] {
  return [
    ...char.items.map(i => i.instanceId),
    ...char.allies.map(a => a.instanceId),
    ...char.hazards.map(h => h.instanceId),
  ];
}

/**
 * {@link characterPossessions} for a character known only by instance ID:
 * looks the character up on whichever player holds them. Empty when the
 * character is no longer in play.
 */
export function characterPossessionsById(
  state: GameState,
  characterId: CardInstanceId,
): CardInstanceId[] {
  for (const p of state.players) {
    const char = p.characters[characterId];
    if (char) return characterPossessions(char);
  }
  return [];
}

/**
 * Convenience wrapper around {@link enqueueResolution} for the most common
 * case: enqueuing a `corruption-check` kind. Fills in `possessions: []`,
 * `modifier: 0`, and `transferredItemId: null` by default, which matches
 * how most callers use it.
 *
 * Keep the callsite terse: pass only the fields that actually vary.
 */
export function enqueueCorruptionCheck(
  state: GameState,
  opts: {
    readonly source: PendingResolution['source'];
    readonly actor: PlayerId;
    readonly scope: PendingResolution['scope'];
    readonly characterId: CardInstanceId;
    readonly reason: string;
    readonly modifier?: number;
    readonly possessions?: readonly CardInstanceId[];
    readonly transferredItemId?: CardInstanceId | null;
    readonly combinedTransferItemId?: CardInstanceId | null;
    readonly companionItemIds?: readonly CardInstanceId[];
    readonly failureMode?: 'discard-ring-only' | 'discard-instead-of-eliminate';
    readonly onSuccess?: import('../types/effects.js').TriggeredAction;
    readonly awardKillMpTo?: PlayerId;
    readonly selectableOrder?: boolean;
    readonly allowSupport?: boolean;
    readonly noResourceAid?: boolean;
    readonly blockedBy?: readonly ResolutionId[];
    readonly alsoDiscardItemId?: CardInstanceId | null;
  },
): GameState {
  return enqueueResolution(state, {
    source: opts.source,
    actor: opts.actor,
    scope: opts.scope,
    ...(opts.blockedBy ? { blockedBy: opts.blockedBy } : {}),
    kind: {
      type: 'corruption-check',
      characterId: opts.characterId,
      modifier: opts.modifier ?? 0,
      reason: opts.reason,
      possessions: opts.possessions ?? [],
      transferredItemId: opts.transferredItemId ?? null,
      combinedTransferItemId: opts.combinedTransferItemId ?? null,
      companionItemIds: opts.companionItemIds ?? [],
      failureMode: opts.failureMode,
      onSuccess: opts.onSuccess,
      awardKillMpTo: opts.awardKillMpTo,
      selectableOrder: opts.selectableOrder,
      allowSupport: opts.allowSupport,
      noResourceAid: opts.noResourceAid,
      alsoDiscardItemId: opts.alsoDiscardItemId ?? null,
    },
  });
}

/**
 * Replace the `kind` payload of a queued resolution, keeping its queue
 * position (no-op if the id is absent).
 *
 * Multi-step resolutions that stay queued between player actions (e.g. the
 * two rolls of a `gold-ring-test` with `rollCount: 2`) must update in place:
 * dequeue-then-enqueue would move the resolution behind anything the same
 * card enqueued after it, letting an unrelated check jump the queue mid-test.
 */
export function replaceResolutionKind(
  state: GameState,
  id: ResolutionId,
  kind: PendingResolution['kind'],
): GameState {
  let found = false;
  const next = state.pendingResolutions.map(r => {
    if (r.id !== id) return r;
    found = true;
    return { ...r, kind };
  });
  if (!found) return state;
  return { ...state, pendingResolutions: next };
}

/** Remove the resolution with the given id from the queue (no-op if absent). */
export function dequeueResolution(state: GameState, id: ResolutionId): GameState {
  const next = state.pendingResolutions.filter(r => r.id !== id);
  if (next.length === state.pendingResolutions.length) return state;
  return { ...state, pendingResolutions: next };
}

/**
 * The first pending resolution waiting on the given actor, or null if
 * none. Resolutions for other actors are skipped (they will surface when
 * those actors compute legal actions). An entry whose `blockedBy` list
 * still names a queued resolution is skipped too — the actor must wait
 * until every blocking entry has drained (Ren the Unclean tw-83: "The
 * moving player makes corruption checks first").
 */
export function topResolutionFor(state: GameState, actor: PlayerId): PendingResolution | null {
  const queuedIds = new Set(state.pendingResolutions.map(r => r.id));
  for (const r of state.pendingResolutions) {
    if (r.actor !== actor) continue;
    if (r.blockedBy?.some(id => queuedIds.has(id))) continue;
    return r;
  }
  return null;
}

/** All resolutions currently queued for the given actor (FIFO order). */
export function pendingResolutionsFor(state: GameState, actor: PlayerId): readonly PendingResolution[] {
  return state.pendingResolutions.filter(r => r.actor === actor);
}

// ---- Active constraint helpers ----

/**
 * Append a new active constraint. The id is minted by the helper, and the
 * current phase is stamped as `addedInPhase` unless the caller supplied one.
 */
export function addConstraint(
  state: GameState,
  c: Omit<ActiveConstraint, 'id'>,
): GameState {
  const id = mintConstraintId(state);
  const entry: ActiveConstraint = { addedInPhase: state.phaseState.phase, ...c, id };
  return {
    ...state,
    activeConstraints: [...state.activeConstraints, entry],
  };
}

/** Remove the constraint with the given id (no-op if absent). */
export function removeConstraint(state: GameState, id: ConstraintId): GameState {
  const suspended = state.suspendedConstraints ?? [];
  const nextSuspended = suspended.filter(c => c.id !== id);
  const next = state.activeConstraints.filter(c => c.id !== id);
  if (next.length === state.activeConstraints.length && nextSuspended.length === suspended.length) return state;
  return {
    ...state,
    activeConstraints: next,
    ...(nextSuspended.length !== suspended.length ? { suspendedConstraints: nextSuspended } : {}),
  };
}

/** An {@link ActiveConstraint} of kind `check-modifier`. */
export type CheckModifierConstraint = ActiveConstraint & {
  readonly kind: Extract<ActiveConstraint['kind'], { type: 'check-modifier' }>;
};

/**
 * Who a check is made by, for {@link matchingCheckModifiers}: each given id
 * selects the `check-modifier` constraints targeting that character, company
 * or player. `ctx`, when given, is the context a constraint's own `when` gate
 * is evaluated against (a constraint whose `when` fails is skipped); without
 * it, `when` gates are not consulted.
 */
export interface CheckModifierScope {
  readonly characterId?: CardInstanceId;
  readonly companyId?: CompanyId;
  readonly playerId?: PlayerId;
  readonly ctx?: object;
}

/**
 * The active `check-modifier` constraints keyed to `check` (e.g.
 * `corruption`, `influence`, `riddling`, `burglary`) that apply to a check
 * made within `scope`, in constraint order. Shared by every legal-action
 * preview and resolver of such a check so the `need` shown to the player can
 * never drift from the roll actually made.
 */
export function matchingCheckModifiers(
  state: GameState,
  check: string,
  scope: CheckModifierScope,
): CheckModifierConstraint[] {
  const { characterId, companyId, playerId, ctx } = scope;
  return state.activeConstraints.filter((c): c is CheckModifierConstraint => {
    if (c.kind.type !== 'check-modifier' || c.kind.check !== check) return false;
    const t = c.target;
    const targeted = (t.kind === 'character' && characterId !== undefined && t.characterId === characterId)
      || (t.kind === 'company' && companyId !== undefined && t.companyId === companyId)
      || (t.kind === 'player' && playerId !== undefined && t.playerId === playerId);
    if (!targeted) return false;
    return !ctx || !c.kind.when || matchesContext(c.kind.when, ctx);
  });
}

/**
 * Whether `c` is an automatic success the player chooses where to spend: a
 * player-wide `autoPass` constraint (Nenya tw-291's "any one corruption
 * check … is automatically successful"). Unlike a character-targeted one
 * (Ancient Black Axe as-122, aimed at a specific check when activated), it
 * applies to — and is consumed by — only the check the player declares it on.
 */
export function isOptionalAutoPass(c: CheckModifierConstraint): boolean {
  return c.target.kind === 'player' && c.kind.autoPass === true;
}

/**
 * `constraints` without the optional auto-passes (see
 * {@link isOptionalAutoPass}) except the one the player chose to spend,
 * `chosenAutoPassId`, if any.
 */
export function selectChosenCheckModifiers(
  constraints: readonly CheckModifierConstraint[],
  chosenAutoPassId: ConstraintId | undefined,
): CheckModifierConstraint[] {
  return constraints.filter(c => !isOptionalAutoPass(c) || c.id === chosenAutoPassId);
}

/** Sum of the `value`s of the given `check-modifier` constraints. */
export function sumCheckModifiers(constraints: readonly CheckModifierConstraint[]): number {
  return constraints.reduce((sum, c) => sum + c.kind.value, 0);
}

/**
 * Remove the one-shot `check-modifier` constraints among `constraints` once
 * the check they modified has been made. A `lasting` one (Shifter of Hues
 * wh-115) applied but stays until its scope sweeps it.
 */
export function consumeOneShotCheckModifiers(
  state: GameState,
  constraints: readonly CheckModifierConstraint[],
): GameState {
  for (const c of constraints) {
    const desc = `${c.kind.check} ${formatSignedNumber(c.kind.value)}${c.kind.autoPass ? ', auto-pass' : ''}`;
    if (c.kind.lasting) {
      logDetail(`Lasting check-modifier constraint ${c.id as string} (${desc}) applied, not consumed`);
      continue;
    }
    logDetail(`Consuming one-shot check-modifier constraint ${c.id as string} (${desc})`);
    state = removeConstraint(state, c.id);
  }
  return state;
}

/**
 * The most strikes of one attack `characterId` may choose to face under an
 * active `multi-strike-allowance` constraint (Skin-changer td-152), or `null`
 * when no such constraint targets him.
 */
export function multiStrikeAllowance(state: GameState, characterId: CardInstanceId): number | null {
  let max: number | null = null;
  for (const c of state.activeConstraints) {
    if (c.kind.type !== 'multi-strike-allowance') continue;
    if (c.target.kind !== 'character' || c.target.characterId !== characterId) continue;
    max = Math.max(max ?? 0, c.kind.maxStrikes);
  }
  return max;
}

/** All active constraints whose target is the given company. */
export function constraintsOnCompany(
  state: GameState,
  companyId: CompanyId,
): readonly ActiveConstraint[] {
  return state.activeConstraints.filter(c => c.target.kind === 'company' && c.target.companyId === companyId);
}

/**
 * Fell Beast (tw-33): true when `creatureDefinitionId` (owned by `playerId`)
 * already carries a `nazgul-boost-used` marker — "Cannot be duplicated on a
 * given Nazgûl."
 */
export function hasNazgulBoostBeenUsed(
  state: GameState,
  playerId: PlayerId,
  creatureDefinitionId: CardDefinitionId,
): boolean {
  return state.activeConstraints.some(
    c => c.kind.type === 'nazgul-boost-used'
      && c.target.kind === 'player'
      && c.target.playerId === playerId
      && c.kind.creatureDefinitionId === creatureDefinitionId,
  );
}

/**
 * Fell Beast (tw-33): permanently mark `creatureDefinitionId` (owned by
 * `playerId`) as having received a Fell Beast boost, so no later Fell Beast
 * can be duplicated on the same Nazgûl.
 */
export function markNazgulBoostUsed(
  state: GameState,
  source: CardInstanceId,
  sourceDefinitionId: CardDefinitionId,
  playerId: PlayerId,
  creatureDefinitionId: CardDefinitionId,
): GameState {
  return addConstraint(state, {
    source,
    sourceDefinitionId,
    scope: { kind: 'until-cleared' },
    target: { kind: 'player', playerId },
    kind: { type: 'nazgul-boost-used', creatureDefinitionId },
  });
}

/**
 * True when the given company is currently shielded by a
 * `cancel-return-and-site-tap` constraint (Promptings of Wisdom wh-34,
 * Piercing All Shadows wh-47, Govern the Storms wh-45): hazard effects that
 * would force the company to return to its site of origin, or that would tap
 * its current or new site, are negated for the rest of the turn. Consulted by
 * every mechanism capable of producing either effect — CoE rule 5.31
 * environment enforcement (`findForcingEnvironment`), CoE rule 2.IV.4
 * successful-strike/agent-discard return-to-origin, and `tap-sites-in-play`.
 */
export function hasCancelReturnAndSiteTap(state: GameState, companyId: CompanyId): boolean {
  return constraintsOnCompany(state, companyId).some(c => c.kind.type === 'cancel-return-and-site-tap');
}

/**
 * True when the company carries a `storage-as-darkhaven` constraint
 * (Messenger of Mordor le-204) bound to the site it currently occupies: its
 * items and resource events that can be stored at a Darkhaven may be stored
 * there. A company that has since moved elsewhere loses the allowance.
 */
export function companyStoresAsDarkhaven(state: GameState, company: Company): boolean {
  const siteDefId = company.currentSite?.definitionId;
  if (!siteDefId) return false;
  return constraintsOnCompany(state, company.id).some(
    c => c.kind.type === 'storage-as-darkhaven' && c.kind.siteDefinitionId === siteDefId,
  );
}

/**
 * True when the constraint was left by the given card, compared by NAME:
 * duplication limits apply per card name, and the same card may exist as
 * several printings across sets (Greed le-113 / tw-42, Incite Denizens
 * le-116 / td-34). Matching only the definition id would let a mixed-set
 * deck evade the limit by playing one printing of each — chain entries and
 * in-play copies are already counted by name. Falls back to definition-id
 * equality when either definition is missing from the pool.
 */
export function constraintFromCard(
  state: GameState,
  constraint: ActiveConstraint,
  definitionId: CardDefinitionId,
): boolean {
  if (constraint.sourceDefinitionId === definitionId) return true;
  const name = state.cardPool[definitionId]?.name;
  return name !== undefined && state.cardPool[constraint.sourceDefinitionId]?.name === name;
}

/**
 * Count active constraints sourced from the given card — any printing of it,
 * see {@link constraintFromCard}. Used to enforce `duplication-limit` effects:
 * each play of the card leaves a constraint behind, so the active count is how
 * many copies are "in force".
 *
 * Pass `scopeKind` to count only constraints with a matching scope (e.g.
 * `'attack'` for attack-scoped duplication limits); omit it to count every
 * constraint from the definition regardless of scope.
 */
export function countConstraintsFromDefinition(
  state: GameState,
  definitionId: CardDefinitionId,
  scopeKind?: ConstraintScope['kind'],
): number {
  return state.activeConstraints.filter(
    c =>
      constraintFromCard(state, c, definitionId) &&
      (scopeKind === undefined || c.scope.kind === scopeKind),
  ).length;
}

// ---- Sweep ----

/**
 * Drop every pending resolution and active constraint whose scope has
 * expired at the given boundary. Called by phase reducers at every
 * relevant transition.
 *
 * The matching rules are:
 *
 *  - `phase-end: P` clears resolutions whose scope is `phase: P` or
 *    `phase-step: P/*`, and constraints whose scope is `phase: P`.
 *  - `phase-step-end: P/S` clears resolutions whose scope is
 *    `phase-step: P/S`. Constraints with phase scope are unaffected.
 *  - `company-mh-end: C` clears resolutions whose scope is
 *    `company-mh-subphase: C` and constraints with `company-mh-phase: C`.
 *  - `company-site-end: C` clears resolutions whose scope is
 *    `company-site-subphase: C` and constraints with `company-site-phase: C`.
 *  - `turn-end` clears constraints whose scope is `turn`. Resolutions
 *    are not turn-scoped today, so they are unaffected.
 *  - `untap-phase-end: playerId/turnNumber` clears constraints whose scope
 *    is `next-untap-phase` owned by `playerId` and created on an earlier
 *    turn than `turnNumber`.
 */
export function sweepExpired(state: GameState, boundary: ScopeBoundary): GameState {
  const keepResolution = (r: PendingResolution): boolean => {
    const s = r.scope;
    switch (boundary.kind) {
      case 'phase-end':
        if (s.kind === 'phase' && s.phase === boundary.phase) return false;
        if (s.kind === 'phase-step' && s.phase === boundary.phase) return false;
        return true;
      case 'phase-step-end':
        if (s.kind === 'phase-step' && s.phase === boundary.phase && s.step === boundary.step) return false;
        return true;
      case 'company-mh-end':
        if (s.kind === 'company-mh-subphase' && s.companyId === boundary.companyId) return false;
        return true;
      case 'company-site-end':
        if (s.kind === 'company-site-subphase' && s.companyId === boundary.companyId) return false;
        return true;
      case 'attack-end':
        return true;
      case 'organization-phase-end':
        // No ResolutionScope is keyed to the organization phase boundary.
        return true;
      case 'untap-phase-end':
        // No ResolutionScope is keyed to the untap phase boundary.
        return true;
      case 'long-event-phase-end':
        // No ResolutionScope is keyed to the long-event phase boundary.
        return true;
      case 'turn-end':
        return true;
    }
  };

  const keepConstraint = (c: ActiveConstraint): boolean => {
    const s = c.scope;
    switch (boundary.kind) {
      case 'phase-end':
        if (s.kind === 'phase' && s.phase === boundary.phase) return false;
        return true;
      case 'phase-step-end':
        return true;
      case 'company-mh-end':
        if (s.kind === 'company-mh-phase' && s.companyId === boundary.companyId) return false;
        return true;
      case 'company-site-end':
        if (s.kind === 'company-site-phase' && s.companyId === boundary.companyId) return false;
        return true;
      case 'attack-end':
        if (s.kind === 'attack') return false;
        return true;
      case 'organization-phase-end':
        // "Through your next organization phase": drop it at the owner's
        // organization-phase end, but not the one it was created in (same turn
        // number) — that is the phase the card was activated during.
        if (s.kind === 'next-organization-phase'
          && s.playerId === boundary.playerId
          && boundary.turnNumber > s.afterTurn) return false;
        return true;
      case 'untap-phase-end':
        // "Through your next untap phase": drop it at the owner's untap-phase
        // end, but not the one it was created in — Book of Mazarbul is tapped
        // during the organization phase, which always comes after the untap
        // phase in the same turn, so `afterTurn` guards this the same way
        // `next-organization-phase` guards itself.
        if (s.kind === 'next-untap-phase'
          && s.playerId === boundary.playerId
          && boundary.turnNumber > s.afterTurn) return false;
        return true;
      case 'long-event-phase-end':
        // "The long-event effect will remain until the appropriate time": drop
        // it when its owner's hazard long-events are swept ([2.III.3]), but
        // never in the turn it was created in — that long-event phase already
        // passed before the effect was declared during the M/H phase.
        if (s.kind === 'next-long-event-phase'
          && s.playerId === boundary.hazardPlayerId
          && boundary.turnNumber > s.afterTurn) return false;
        return true;
      case 'turn-end':
        if (s.kind === 'turn') return false;
        return true;
    }
  };

  const newResolutions = state.pendingResolutions.filter(keepResolution);
  const newConstraints = state.activeConstraints.filter(keepConstraint);
  // Constraints suspended by Noose of the Sea (td-51) still expire on time.
  const suspended = state.suspendedConstraints ?? [];
  const newSuspended = suspended.filter(keepConstraint);

  if (
    newResolutions.length === state.pendingResolutions.length &&
    newConstraints.length === state.activeConstraints.length &&
    newSuspended.length === suspended.length
  ) {
    return state;
  }
  return {
    ...state,
    pendingResolutions: newResolutions,
    activeConstraints: newConstraints,
    ...(newSuspended.length !== suspended.length ? { suspendedConstraints: newSuspended } : {}),
  };
}

/**
 * Whether a hand card already has a play queued against it.
 *
 * Some plays are not applied when they are declared: a resource played into a
 * company holding on-guard cards is captured as a pending `on-guard-window`
 * resolution so the hazard player may reveal first, and the card waits in hand
 * until that window closes (`reducer-site.ts`).
 *
 * The legal-action emitters read `player.hand` directly, so without this the
 * same card is offered again while its own play is still pending — and
 * declaring it again simply queues another window, changing nothing else. Each
 * queued window holds its own copy of the deferred action, so when they resolve
 * the first play removes the card from hand and the second fails in
 * `handlePlayResourceShortEvent` with 'Card not found in hand'.
 *
 * Reproducible before this guard at seed 599 (heuristic vs h2, decks
 * challenge-deck-a / challenge-deck-b): one card declared five times running,
 * and the game ending in an engine error. Both agents did it; neither knew.
 *
 * CoE 5.1 says a short event is discarded after it resolves, and the engine
 * models "declared but not resolved" by leaving the card in hand behind the
 * window. That is an implementation choice, but a card whose play is already
 * pending is not a card that can be played again.
 */
export function hasPendingPlay(state: GameState, cardInstanceId: CardInstanceId): boolean {
  return state.pendingResolutions.some(resolution => {
    if (resolution.source === cardInstanceId) return true;
    const kind = resolution.kind as { deferredAction?: { cardInstanceId?: CardInstanceId } };
    return kind.deferredAction?.cardInstanceId === cardInstanceId;
  });
}
