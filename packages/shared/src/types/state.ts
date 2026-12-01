/**
 * @module state
 *
 * Runtime game state types for the MECCG engine.
 *
 * The server maintains a single authoritative `GameState` object that is
 * updated purely via a reducer: `(state, action) -> state`. This module
 * re-exports all state types from their sub-modules and defines the
 * top-level GameState interface plus instance resolution helpers.
 *
 * Sub-modules:
 * - {@link module:state-cards} — Card instances, characters, companies, events, MPs
 * - {@link module:state-player} — Per-player state
 * - {@link module:state-phases} — Phase enums and phase-specific state
 * - {@link module:state-combat} — Combat, chain, and pending effects
 */

import {
  PlayerId,
  CardInstanceId,
  CardDefinitionId,
  ById,
  ByCardDefinitionId,
  RegionType,
} from './common.js';
import { CardDefinition } from './cards.js';
import type { GameLength } from './cards.js';
import type { GameAction } from './actions.js';

// Re-export everything from sub-modules
export * from './state-agents.js';
export * from './state-cards.js';
export * from './state-player.js';
export * from './state-phases.js';
export * from './state-combat.js';

// Import types needed for GameState
import type { PlayerState } from './state-player.js';
import type { PhaseState } from './state-phases.js';
import { Phase, SetupStep } from './state-phases.js';
import type { CombatState, ChainState, PendingEffect } from './state-combat.js';
import type { PendingResolution, ActiveConstraint, ConstraintId } from './pending.js';

// ---- Hazard Hosts (Rule 8.35 — Prisoners) ----

/**
 * A hazard host is a hazard permanent-event with a `take-prisoner` effect.
 * When the strike it is played on succeeds, the targeted character is taken
 * prisoner at the rescue site drawn from the hazard player's location deck.
 *
 * The host card and rescue site card remain as part of this record for the
 * lifetime of the imprisonment. Prisoner characters stay in
 * `player.characters` (the "no card disappears" invariant is preserved) and
 * gain a `character-is-prisoner` active constraint pointing back here.
 *
 * Rule 8.35 / 8.36 — CoE Rules.
 */
export interface HazardHost {
  /** The hazard permanent-event card instance (stays here — does not disappear). */
  readonly hostCard: import('./state-cards.js').CardInstance;
  /** The rescue site card instance (drawn from the hazard player's location deck). */
  readonly rescueSiteCard: import('./state-cards.js').CardInstance;
  /** Instance IDs of characters currently held prisoner by this host. */
  readonly prisoners: readonly CardInstanceId[];
  /** PlayerId of the hazard player who controls this host. */
  readonly ownedBy: PlayerId;
  /**
   * Rescue-attack fixed at capture time, overriding the host card's own
   * definition — set when the attack's shape depends on the capturer
   * (To Get You Away dm-92: "Same race as agent").
   */
  readonly rescueAttacks?: readonly import('./effects.js').RescueAttack[];
}

// ---- RNG ----

/**
 * Deterministic random number generator state.
 *
 * Using a seeded PRNG ensures that dice rolls and shuffles are reproducible
 * for replays, debugging, and testing. The counter increments with each
 * random number consumed.
 */
export interface RngState {
  /** The initial seed value for the PRNG algorithm. */
  readonly seed: number;
  /** Number of random values consumed so far (used to advance the PRNG sequence). */
  readonly counter: number;
}

// ---- Full Game State ----

/**
 * A support tap that may still be withdrawn (see `GameState.withdrawableSupport`
 * and `WithdrawSupportAction`). Records how the +bonus was banked so the
 * withdrawal can reverse exactly that bookkeeping.
 */
export type WithdrawableSupport =
  /** `support-strike`: +1 on the strike at `strikeIndex` (its `supportCount`). */
  | { readonly kind: 'strike'; readonly player: PlayerId; readonly source: CardInstanceId; readonly strikeIndex: number }
  /** Free Council character support: +1 on `pendingCheck.supportCount`. */
  | { readonly kind: 'fc-check'; readonly player: PlayerId; readonly source: CardInstanceId }
  /** Support banked as a one-shot corruption `check-modifier` constraint (pending checks, item boosts). */
  | { readonly kind: 'check-modifier'; readonly player: PlayerId; readonly source: CardInstanceId; readonly constraintId: ConstraintId };

/**
 * The complete, authoritative game state maintained by the server.
 *
 * This is the single source of truth for the entire game. The engine is a
 * pure reducer: `(GameState, GameAction) -> GameState`. The state includes
 * all hidden information (both players' hands, deck contents, etc.) and is
 * never sent directly to clients -- instead, a projection function produces
 * a per-player `PlayerView` with hidden information redacted.
 */
export interface GameState {
  /** Unique identifier for this game session, shared with all clients. */
  readonly gameId: string;
  /** Both players' complete state, as a fixed-size tuple. */
  readonly players: readonly [PlayerState, PlayerState];
  /** The player whose turn it currently is, or null during simultaneous phases (e.g. character draft). */
  readonly activePlayer: PlayerId | null;
  /** The current phase and its phase-specific bookkeeping state. */
  readonly phaseState: PhaseState;
  /**
   * Active combat sub-state, or null when no combat is in progress.
   * Combat is phase-independent: it can be triggered during Movement/Hazard
   * (creature hazards) or Site phase (automatic attacks, on-guard creatures,
   * agent attacks). When non-null, combat actions take priority over the
   * enclosing phase's normal actions.
   */
  readonly combat: CombatState | null;
  /**
   * Active chain of effects sub-state, or null when no chain is in progress.
   * The chain is phase-independent: it layers on top of any phase where cards
   * can be played. When non-null, chain actions take priority over both combat
   * and the enclosing phase's normal actions.
   */
  readonly chain: ChainState | null;
  /** The static card definition pool, keyed by CardDefinitionId. Loaded once at game start. */
  readonly cardPool: ByCardDefinitionId<CardDefinition>;
  /** Current turn number (1-based), incremented each time the active player changes. */
  readonly turnNumber: number;
  /** The player who won the initiative roll and took the first turn. Null during setup before the roll. */
  readonly startingPlayer: PlayerId | null;
  /** Queue of effects waiting to be resolved before the game can proceed. */
  readonly pendingEffects: readonly PendingEffect[];
  /**
   * Discrete pieces of work the engine has queued for the players to
   * resolve before continuing (Shape A — see `engine/pending.ts`).
   * Replaces the per-phase ad-hoc `pending*` fields. While any entry
   * targets the actor of an incoming action, only resolution actions
   * are legal for that actor. Drains FIFO per actor and is swept
   * automatically at scope boundaries.
   */
  readonly pendingResolutions: readonly PendingResolution[];
  /**
   * Scoped restrictions on the legal-action menu of some target
   * (company, character, or player) — see `engine/pending.ts`.
   * Filters but never blocks; auto-clears at the matching scope
   * boundary. Used by River, Lost in Free-domains, Stealth, and
   * future modal-restriction cards.
   */
  readonly activeConstraints: readonly ActiveConstraint[];
  /**
   * Constraints temporarily lifted out of {@link activeConstraints} by a
   * `suspend-short-event-effects` card (Noose of the Sea td-51): the on-going
   * effects of organization-phase resource short-events, cancelled for an
   * affected company during the movement/hazard and site phases. Restored by
   * `sweepSuspendedShortEventConstraints` once the suspension lapses; scope
   * sweeps (`sweepExpired`) and `removeConstraint` apply here too. Absent
   * means empty.
   */
  readonly suspendedConstraints?: readonly ActiveConstraint[];
  /**
   * Region types of each company's site path this turn, keyed by company id
   * and stamped with the turn they belong to (a stale `turnNumber` counts as
   * empty). Recorded by `sweepSuspendedShortEventConstraints` from the active
   * company's `resolvedSitePath` during its movement/hazard phase, so "a
   * company with a Coastal Sea in its site path" (Noose of the Sea td-51)
   * stays answerable through the site phase.
   */
  readonly sitePathsThisTurn?: {
    readonly turnNumber: number;
    readonly byCompany: Readonly<Record<string, readonly RegionType[]>>;
  };
  /**
   * Active hazard hosts — hazard permanent-events with a `take-prisoner`
   * effect that are currently holding one or more characters prisoner.
   * Each entry records the host card, the rescue site, and the prisoner
   * character instance IDs. Prisoners remain in `player.characters` for
   * the invariant that no card instance ever disappears.
   *
   * Rule 8.35 / 8.36 — CoE Rules.
   */
  readonly hazardHosts: readonly HazardHost[];
  /**
   * Card **names** that have permanently claimed their card's once-per-game
   * "no other copy may do this" lock (`grant-action` with `singletonLock`).
   *
   * Pass the Doors of Dol Guldur (dm-154) ends "Once tapped, no other copy of
   * this card can be tapped." The restriction outlives the copy that claimed
   * it — that copy is later *stored*, leaving `cardsInPlay` for the
   * marshalling-point pile — so it cannot be derived from any card's current
   * status and is instead recorded here, never cleared. Keyed by name (not
   * instance) so copies from different printings of the same card share one
   * lock, mirroring how `duplication-limit` scope `game` counts by name.
   *
   * Absent on states built before the field existed; treat as empty.
   */
  readonly singletonTapLocks?: readonly string[];
  /**
   * Site definition ids where an at-home Dragon manifestation (a "\<Dragon\> at
   * Home" permanent-event's augmented automatic-attack — not the lair's
   * baseline printed Dragon attack, which CoE rule g.man.3 excludes from
   * "manifestations") has been fully defeated.
   *
   * Recorded permanently in `combat-finalize.ts` alongside the per-character
   * `CharacterInPlay.dragonAtHomeVictorySiteId` stamp, but scoped to the site
   * itself rather than to whichever characters won the fight — the site
   * remains "where a Dragon was defeated" even after the winning company
   * disbands or its characters leave play. Queried by `siteMatchesEntry`
   * (`reducer-utils.ts`) as `site.dragonAtHomeVictory` for faction/ally
   * `playableAt` `when` clauses — used by Returned Exiles (td-146): "Playable
   * at a tapped or untapped site where an at home Dragon manifestation was
   * defeated."
   *
   * Absent on states built before the field existed; treat as empty.
   */
  readonly dragonAtHomeVictorySiteIds?: readonly CardDefinitionId[];
  /**
   * Definition ids of the cards played this turn, stamped with the turn they
   * belong to. Recorded centrally by `reduce` (`reducer.ts`) for every
   * card-play action (short/long/permanent events, hazards, faction influence
   * attempts); a record whose `turnNumber` differs from the current
   * {@link GameState.turnNumber} is stale and counts as empty.
   *
   * Read by the per-turn `prohibit-card-play` variant (`maxPerTurn`) — used by
   * Leucaruth at Home (td-44): "only one unique Dragon manifestation may be
   * played per turn."
   *
   * Absent on states built before the field existed; treat as empty.
   */
  readonly cardsPlayedThisTurn?: {
    readonly turnNumber: number;
    readonly definitionIds: readonly CardDefinitionId[];
  };
  /** Deterministic RNG state for reproducible dice rolls and shuffles. */
  readonly rng: RngState;
  /** Monotonically increasing sequence number for state changes, used for log replay. */
  readonly stateSeq: number;
  /**
   * Reverse actions accumulated during the current phase. Each time a player
   * takes an organization action, the engine computes the action(s) that would
   * undo it and appends them here. Cleared automatically at every phase transition.
   * Used by legal-action computation to mark regressive (undo) actions.
   */
  readonly reverseActions: readonly GameAction[];
  /**
   * Tracks who gets one more turn after a player calls the Free Council.
   * Null means no call has been made. When set, the identified player gets
   * their final turn before the game transitions to the Free Council phase.
   */
  readonly lastTurnFor: PlayerId | null;
  /**
   * The player whose agreed-early-Free-Council proposal is awaiting the
   * opponent's answer (see `ProposeEarlyCouncilAction`), or null/absent when
   * no proposal is pending. Optional so games saved before this field
   * existed load as "no proposal".
   */
  readonly earlyCouncilProposal?: PlayerId | null;
  /**
   * Support taps that may still be taken back with a `withdraw-support`
   * action. Each support tap appends an entry; any other action clears the
   * list (see `reduce`), so a support is only withdrawable until anything
   * else happens — the roll it was meant for, a card play, the opponent
   * acting. Optional so games saved before this field existed load as empty.
   */
  readonly withdrawableSupport?: readonly WithdrawableSupport[];
  /**
   * Dev-only: when set, the next dice roll will produce this total (2-12)
   * instead of using the RNG. The individual dice are randomly split to
   * sum to the target. Consumed (reset to null) after one roll.
   */
  readonly cheatRollTotal: number | null;
  /**
   * When true, play decks are never shuffled: the deck order supplied in the
   * game config is the literal draw order (index 0 = top of the deck). Both
   * the pre-draft shuffle at game creation and the `shuffle-play-deck` setup
   * step become order-preserving no-ops. Used by scripted games — the guided
   * tutorial — where the script must know every card drawn at every step.
   * Absent/false in normal games.
   */
  readonly orderedDecks?: boolean;
  /**
   * The predetermined game length (CoE rule 1.1 / 10.2) governing the
   * marshalling-point threshold and deck-exhaustion counts needed to end the
   * game (see {@link GAME_LENGTH_RULES} in `constants.ts`). Set at game
   * creation from the reconciled `gameLength` of both players' decks.
   * Absent defaults to `'short'`.
   */
  readonly gameLength?: GameLength;
  /**
   * True once any developer-tools (debug menu) command has been used in
   * this game. A cheated game is played out normally, but its end result
   * is never recorded — neither to the per-game statistics record nor to
   * any player's game history. Once set the flag is never cleared.
   */
  readonly cheated: boolean;
  /**
   * Identities (instanceId → definitionId) of every card instance whose
   * definition has become publicly known at some point during the game.
   *
   * A card enters this map automatically when it lands in a location
   * classified as public to the opponent (e.g. `cardsInPlay`, the chain,
   * a company site, a revealed on-guard slot, the post-draft `drafted`
   * list). Once in the map the entry persists even if the instance later
   * moves back into a private pile (e.g. a played short event ends up
   * face-down in its owner's discard): the opponent already saw the
   * identity, so it remains part of the public record.
   *
   * Consumed by {@link extractActionCardDefs} to decide which identities
   * from a just-applied action may be named in the opponent's toast / log.
   * If an instance is absent from this map, its identity is private and
   * the audience sees "a card" instead of the real name.
   *
   * Maintained as a single choke-point in the reducer's post-pass — no
   * per-reducer-path instrumentation is required.
   */
  readonly revealedInstances: ById<CardDefinitionId>;
  /**
   * Identities (instanceId → definitionId) of card instances an explicit
   * game effect has revealed while they sit in a normally-private pile
   * (e.g. Rolled down to the Sea, wh-29, forcing the opponent to reveal
   * their hand; Riddling Talk, td-148, revealing the opponent's hand for a
   * guess; a peek/fetch effect showing specific play-deck or hand cards).
   *
   * Unlike {@link revealedInstances}, this map is populated only by
   * explicit reveal call sites — never by the automatic public-occupancy
   * accrual. That distinction matters because a card can become publicly
   * known merely by passing through an unrelated public zone (e.g. a
   * character played into a company) and later return to a private hand:
   * the opponent legitimately knew its identity while it was in play, but
   * that knowledge must not leak into the *hand* view once the character
   * is back in hand — CoE 2.II.8 returns overflowing characters to hand
   * precisely because they are being treated as unplayed again. Consumed
   * by the opponent's hand and play-deck redaction in `projection.ts`.
   */
  readonly handRevealedInstances: ById<CardDefinitionId>;
}

// ---- Instance resolution helpers ----

/** All pile names on PlayerState that store CardInstance arrays. */
const PILE_NAMES = [
  'hand', 'playDeck', 'discardPile', 'siteDeck', 'siteDiscardPile',
  'sideboard', 'killPile', 'outOfPlayPile',
] as const;

/**
 * Resolves a {@link CardInstanceId} to its {@link CardDefinitionId} by
 * searching all piles, in-play cards, characters, items, allies, and events.
 *
 * This replaces the old `state.instanceMap` lookup. It searches in-play
 * structures first (O(1) character lookup) then falls through to piles.
 *
 * @returns The definition ID, or undefined if the instance ID is not found.
 */
export function resolveInstanceId(state: GameState, instanceId: CardInstanceId): CardDefinitionId | undefined {
  // Callers legitimately pass an optional field that is absent. Without this
  // guard `company.currentSite?.instanceId === instanceId` is `undefined ===
  // undefined` for a company with no site — the lookup "matches" a null site
  // and the next expression dereferences it.
  if (instanceId === undefined || instanceId === null) return undefined;

  // Game states are immutable, so a lookup's answer for a given state object
  // never changes. The first few lookups on a state scan linearly (many
  // intermediate reducer states are only queried once or twice); after that
  // the whole state is indexed once and every further lookup is O(1).
  // Effect resolution and derived-stat recomputation resolve hundreds of ids
  // per state, which made the linear scan ~15% of simulation CPU.
  let memo = instanceIndexCache.get(state);
  if (memo === undefined) {
    memo = { lookups: 0, index: null };
    instanceIndexCache.set(state, memo);
  }
  if (memo.index !== null) return memo.index.get(instanceId);
  if (++memo.lookups > INDEX_AFTER_LOOKUPS) {
    const index = new Map<CardInstanceId, CardDefinitionId>();
    visitInstances(state, ref => {
      // First occurrence wins, matching the scan order (see visitInstances).
      if (!index.has(ref.instanceId)) index.set(ref.instanceId, ref.definitionId);
      return false;
    });
    memo.index = index;
    return index.get(instanceId);
  }
  let found: CardDefinitionId | undefined;
  visitInstances(state, ref => {
    if (ref.instanceId !== instanceId) return false;
    found = ref.definitionId;
    return true;
  });
  return found;
}

/** A card reference as stored in any zone of the game state. */
interface InstanceRef {
  readonly instanceId: CardInstanceId;
  readonly definitionId: CardDefinitionId;
}

/** Visitor for {@link visitInstances}; returning `true` stops the walk. */
type InstanceVisitor = (ref: InstanceRef) => boolean;

/** Lookups on one state before {@link resolveInstanceId} indexes it. */
const INDEX_AFTER_LOOKUPS = 4;

/** Per-state lookup memo for {@link resolveInstanceId}. */
const instanceIndexCache = new WeakMap<GameState, {
  lookups: number;
  index: Map<CardInstanceId, CardDefinitionId> | null;
}>();

/**
 * Walks every card reference in the state — piles, in-play cards,
 * characters, items, allies, events, chain, combat stores, hazard hosts and
 * setup draft zones — in resolution priority order, stopping as soon as
 * `visit` returns `true`. Returns whether the walk was stopped.
 *
 * Order matters for the one case of an instance ID present in two zones at
 * once: company sites are visited before `cardsInPlay`, so a resource acting
 * as a virtual site resolves to its site-shaped definition.
 */
function visitInstances(state: GameState, visit: InstanceVisitor): boolean {
  for (const player of state.players) {
    // Characters first: the original lookup checked the instanceId-keyed
    // character record before any attachment.
    for (const ch of Object.values(player.characters)) {
      if (visit(ch)) return true;
    }

    // Items, allies, hazards on characters
    for (const ch of Object.values(player.characters)) {
      for (const item of ch.items) {
        if (visit(item)) return true;
        // A creature stored on an item (Elven Rope ba-34) lives only here
        // while stored.
        if (item.storedCreature && visit(item.storedCreature)) return true;
      }
      for (const ally of ch.allies) {
        if (visit(ally)) return true;
      }
      for (const hazard of ch.hazards) {
        if (visit(hazard)) return true;
        // A creature held off to the side with a hazard (Foes Shall Fall
        // dm-59) lives only here while held.
        if (hazard.heldCreature && visit(hazard.heldCreature)) return true;
      }
      // Creatures taken as trophies (MELE §8.37) live only here once taken.
      for (const trophy of ch.trophies ?? []) {
        if (visit(trophy)) return true;
      }
    }

    // Company sites and on-guard cards. Checked before `cardsInPlay` (below) so
    // that a resource card acting as a virtual site (`acts-as-site`, e.g.
    // Wondrous Maps td-171) resolves to its site-shaped definition when
    // referenced via `currentSite`/`destinationSite` — such a card shares one
    // instance ID between its `cardsInPlay` entry (the resource-event
    // definition) and its company-site entry (the synthesized site
    // definition). No other card has one instance ID present in two zones at
    // once, so this ordering is a no-op for everything else.
    for (const company of player.companies) {
      if (company.currentSite && visit(company.currentSite)) return true;
      if (company.destinationSite && visit(company.destinationSite)) return true;
      for (const card of company.onGuardCards) {
        if (visit(card)) return true;
      }
      for (const hazard of company.hazards) {
        if (visit(hazard)) return true;
      }
    }

    // General cards in play
    for (const card of player.cardsInPlay) {
      if (visit(card)) return true;
      // A Dragon held inverted with Legendary Hoard (td-127) lives only here.
      if (card.invertedDragon && visit(card.invertedDragon.card)) return true;
    }

    // Agent characters and their site stacks
    for (const agent of player.agents) {
      if (visit(agent.character)) return true;
      for (const item of agent.character.items) {
        if (visit(item)) return true;
      }
      for (const ally of agent.character.allies) {
        if (visit(ally)) return true;
      }
      for (const hazard of agent.character.hazards) {
        if (visit(hazard)) return true;
      }
      for (const trophy of agent.character.trophies ?? []) {
        if (visit(trophy)) return true;
      }
      for (const site of agent.siteStack) {
        if (visit(site)) return true;
      }
    }

    // Piles
    for (const pileName of PILE_NAMES) {
      const pile = player[pileName];
      for (const card of pile) {
        if (visit(card)) return true;
      }
    }

    // Reserved creatures (Summons from Long Sleep / as-39)
    for (const r of player.reservedCreatures) {
      if (visit(r.creature)) return true;
    }
  }


  // Cards on the chain of effects
  if (state.chain) {
    for (const entry of state.chain.entries) {
      if (entry.card && visit(entry.card)) return true;
    }
  }

  // Combat item stores. During the item-salvage phase an eliminated
  // character's items live ONLY in `combat.salvageItems` (they have already
  // left the character), so skipping them here made every salvaged item
  // unresolvable for the duration of the sub-phase. `discardItemOptions`
  // (An Article Missing, Pick-pocket) is scanned for the same reason.
  if (state.combat) {
    for (const item of state.combat.salvageItems ?? []) {
      if (visit(item)) return true;
    }
    for (const item of state.combat.discardItemOptions ?? []) {
      if (visit(item)) return true;
    }
  }

  // Hazard hosts (prisoner-holding cards: Troll-purse dm-95, etc.). The host
  // card and its rescue-site reference live only here while the host is active.
  // (`prisoners` are instance-id references to characters held elsewhere.)
  for (const host of state.hazardHosts) {
    if (visit(host.hostCard)) return true;
    if (visit(host.rescueSiteCard)) return true;
  }

  // Setup-phase draft zones: cards minted into draft pools / drafted lists /
  // set-aside / site selection live in phaseState until the draft is finalized.
  if (state.phaseState.phase === Phase.Setup) {
    const step = state.phaseState.setupStep;
    const find = (cards: readonly InstanceRef[]): boolean => {
      for (const c of cards) {
        if (visit(c)) return true;
      }
      return false;
    };
    if (step.step === SetupStep.CharacterDraft) {
      for (const ds of step.draftState) {
        if (find(ds.pool) || find(ds.drafted) || find(ds.draftedStageResources)
          || (ds.currentPick ? find([ds.currentPick]) : false)) return true;
      }
      for (const arr of step.setAside) {
        if (find(arr)) return true;
      }
    } else if (step.step === SetupStep.ItemDraft) {
      for (const ids of step.itemDraftState) {
        if (find(ids.unassignedItems)) return true;
      }
      for (const pool of step.remainingPool) {
        if (find(pool)) return true;
      }
    } else if (step.step === SetupStep.CharacterDeckDraft) {
      for (const dds of step.deckDraftState) {
        if (find(dds.remainingPool)) return true;
      }
    } else if (step.step === SetupStep.StartingSiteSelection) {
      for (const ss of step.siteSelectionState) {
        if (find(ss.selectedSites)) return true;
      }
    }
  }

  return false;
}


/**
 * Returns the {@link PlayerId} that owns a card instance.
 *
 * Every instance ID is minted as `<playerId>-<counter>` (see `engine/init.ts`),
 * so deck-ownership is encoded in the prefix and derivable in O(1) without
 * any state lookup. Deck-ownership never transfers in MECCG — a hazard
 * played by player A against player B's company is physically located in B's
 * zones but its instance ID still belongs to A. This is exactly the
 * "who played it" attribution needed by rules like the Dragon manifestation
 * MP rule (defeating player earns MPs only if the manifestation was played
 * by the opponent).
 */
export function ownerOf(instanceId: CardInstanceId): PlayerId {
  const s = instanceId as string;
  const i = s.lastIndexOf('-');
  return s.slice(0, i) as PlayerId;
}
