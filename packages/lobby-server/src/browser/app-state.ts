/**
 * @module app-state
 *
 * Shared mutable state for the browser application. All modules that need
 * to read or modify global app state import from here rather than keeping
 * their own top-level variables. This avoids circular dependencies by
 * making state a leaf dependency.
 *
 * `appState` and `cardPool` are singletons backed by `window.__meccg` so
 * that the split browser bundles (lobby, game, deck-editor) all share the
 * same objects at runtime rather than each carrying their own copy.
 */

import type { CardDefinitionId, CardInstanceId, CardDefinition, JoinMessage, DeckList, GameLength } from '@meccg/shared';
import { loadCardPool, Alignment } from '@meccg/shared';

// ---- Deck types ----

/** Summary info for a deck. */
export interface DeckSummary { id: string; name: string; alignment: string }

/** A single entry in a deck list section (pool, characters, etc.). */
export interface DeckListEntry { name: string; card: string | null; qty: number; favourite?: boolean }

/** Full deck definition including all sections. */
export interface FullDeck extends DeckSummary {
  /** Free-form notes about the deck in Markdown (strategy, play tips). */
  notes?: string;
  /**
   * Human-reviewed as actually playable (see `DeckList.approved`). Absent
   * or false means the deck has not been qualified; the AI opponent picker
   * offers approved decks only, since an unapproved one can reach a state
   * the engine cannot continue from.
   */
  approved?: boolean;
  gameLength?: GameLength;
  /** Marks the player's sealed deck (see `DeckList.sealed`). */
  sealed?: DeckList['sealed'];
  pool: DeckListEntry[];
  deck: { characters: DeckListEntry[]; hazards: DeckListEntry[]; resources: DeckListEntry[] };
  sites: DeckListEntry[];
  sideboard: DeckListEntry[];
  /** Anti-Fallen-wizard sideboard (MEWH): up to 10 cards added vs a FW opponent. */
  antiFwSideboard?: DeckListEntry[];
}

// ---- Screen type ----

/** All screen IDs used in the lobby UI. */
export type ScreenId = 'auth-screen' | 'lobby-screen' | 'decks-screen' | 'deck-editor-screen' | 'sealed-screen' | 'tournaments-screen' | 'inbox-screen' | 'credits-screen' | 'scoreboard-screen' | 'my-games-screen' | 'changelog-screen' | 'rules-screen' | 'scenarios-screen' | 'admin-screen' | 'connect-form';

// ---- Global mutable state ----

/**
 * Create the default app state object. Called only once (by the first bundle
 * to load); subsequent bundles reuse the shared instance via `window.__meccg`.
 */
function createDefaultAppState() {
  return {
  /** Active game WebSocket connection. */
  ws: null as WebSocket | null,
  /** Assigned player ID from the game server. */
  playerId: null as string | null,

  /** Lobby WebSocket connection (only in lobby mode). */
  lobbyWs: null as WebSocket | null,
  /** Current game server port (lobby mode -- direct connection). */
  gamePort: null as number | null,
  /** Current game token (lobby mode). */
  gameToken: null as string | null,

  /** Current logged-in player name (lobby mode). */
  lobbyPlayerName: null as string | null,
  /** Whether the current player may use the admin screen. */
  lobbyPlayerIsAdmin: false,
  /** Names of the players online, as of the last presence broadcast. */
  onlinePlayerNames: [] as string[],
  /** Current player's credit balance. */
  lobbyPlayerCredits: 0,
  /**
   * Name of the player whose challenge the incoming-challenge prompt is
   * currently showing (lobby mode). Kept in sync with the head of
   * `pendingChallenges` by the challenge-queue module.
   */
  challengeFrom: null as string | null,
  /**
   * FIFO of unanswered incoming challenges. The server tracks pending
   * challenges as a per-player set and any of them can be accepted by name,
   * so a second challenger must queue behind the shown prompt rather than
   * overwrite it (see challenge-queue.ts).
   */
  pendingChallenges: [] as { from: string; display: string }[],
  /** Names of players we have an outstanding (sent, not yet answered) challenge to. */
  sentChallenges: new Set<string>(),

  /** Instance ID to definition ID lookup for the current game state. */
  lastInstanceLookup: (() => undefined) as (instId: CardInstanceId) => CardDefinitionId | undefined,
  /** Company name lookup for the current game state. */
  lastCompanyNames: {} as Readonly<Record<string, string>>,
  /** Player id to display name lookup for the current game state. */
  lastPlayerNames: {} as Readonly<Record<string, string>>,
  /** Phase from the last state update, for detecting phase transitions. */
  lastPhase: null as string | null,
  /** Dice rolls from the previous state update, for detecting new rolls. */
  prevSelfDice: null as import('@meccg/shared').TwoDiceSix | null,
  prevOpponentDice: null as import('@meccg/shared').TwoDiceSix | null,
  /** Resolved strike count from the previous state, for detecting new resolutions. */
  prevResolvedCount: 0,
  /**
   * Attacking player ID from the most recent CvCC combat, preserved even after
   * combat ends so describeRollOutcome can show both rolls for the final strike
   * (when view.combat becomes null).
   */
  prevCombatAttackingPlayerId: null as import('@meccg/shared').PlayerId | null,
  /**
   * Whether a breakdown-based roll result line (see `diceRollLogEntries`)
   * was shown for the action being logged, so describeRollOutcome's
   * regular-combat `Rolled …` line would only repeat it. Reset before each
   * state's deferred effect log is flushed.
   */
  rollResultLogged: false,
  /** Current game ID (set on 'assigned' message). */
  currentGameId: null as string | null,
  /** Latest state sequence number (updated on each 'state' message). */
  currentStateSeq: 0,
  /** Current turn number (updated on each 'state' message). Null until the first state arrives. */
  currentTurnNumber: null as number | null,
  /** Current phase (updated on each 'state' message). Null until the first state arrives. */
  currentPhase: null as string | null,
  /**
   * Tutorial progress line for bug reports ("step 5/42 (item-draft)"), from
   * the latest state broadcast. Null outside tutorial games.
   */
  currentTutorialStep: null as string | null,
  /**
   * Whether the current game has been marked as cheated (a developer tool
   * was used). Sticky for the whole game once set — used to skip the cheat
   * confirmation dialog after the first confirmed use. Reset on connect.
   */
  gameCheated: false,
  /** The scenario being played (set on 'game-starting'), shown as a goal banner; null in other games. */
  scenario: null as { id: string; title: string; goal: string; puzzle?: boolean } | null,
  /** Opponent player name (lobby mode, set on 'game-starting'). */
  opponentName: null as string | null,

  /**
   * Whether the current game connection is a spectator (watching another
   * players' game). Spectators receive no legal actions and, when the game
   * ends or the connection drops, return to the lobby instead of trying to
   * rejoin as a player.
   */
  spectating: false,

  /**
   * Whether the board is showing a recorded replay rather than a live game.
   * Replays render through the ordinary board pipeline but have no socket
   * behind them, so anything that would talk to the server (auto-pass, the
   * disconnect button, rejoin) must stand down while this is set.
   */
  replaying: false,

  /** Usage statistics: the page last reported, and one waiting to be (see `stats.ts`). */
  stats: { page: null as string | null, pendingPage: null as string | null },

  /** Whether the current game is a pseudo-AI game (human controls both sides). */
  isPseudoAi: false,
  /** Second WebSocket for pseudo-AI: connects as the AI player. */
  pseudoAiWs: null as WebSocket | null,
  /** AI player's game token (pseudo-AI mode). */
  pseudoAiToken: null as string | null,
  /** The AI's selected deck, captured when the user clicks Play vs Pseudo-AI. */
  pendingAiDeck: null as FullDeck | null,

  /** Timer handle for auto-pass feature. */
  autoPassTimer: null as ReturnType<typeof setTimeout> | null,
  /**
   * Timestamp (`Date.now()`-comparable) until which user-initiated actions
   * are ignored, following an auto-pass send. Closes the race where a click
   * already in flight toward the pre-auto-pass button lands on the freshly
   * re-rendered next-phase button in the same screen position, silently
   * skipping a phase the player never meant to act on.
   */
  autoPassInputLockUntil: 0,
  /** Stack of log entry counts, pushed before each action for undo support. */
  logCountStack: [] as number[],

  /** Whether to auto-reconnect on WebSocket close. */
  autoReconnect: true,
  /** Number of consecutive failed reconnect attempts. */
  reconnectAttempts: 0,

  // ---- Deck browser state ----

  /** IDs of decks the player already owns. */
  ownedDeckIds: new Set<string>(),
  /** Cached deck catalog for looking up AI decks. */
  cachedCatalog: [] as FullDeck[],
  /** Whether the my-deck-select change handler has been installed. */
  myDeckSelectInstalled: false,
  /** Currently selected deck ID. */
  currentDeckId: null as string | null,
  /** The current player's selected deck, loaded from the lobby API. */
  currentFullDeck: null as FullDeck | null,

  // ---- Deck editor state ----

  /** Set of "deckId:cardName" keys for already-requested cards. */
  requestedCards: new Set<string>(),
  /** Set of card definition IDs for already-requested certifications. */
  requestedCertifications: new Set<string>(),

  // ---- Inbox state ----

  /** Which mail tab is active. */
  activeMailTab: 'inbox' as 'inbox' | 'sent',
  };
}

/**
 * Cross-bundle shared namespace stored on `window.__meccg`.
 *
 * The lobby bundle (`bundle.js`) populates `appState`, `cardPool`,
 * `showScreen`, and `connectLobbyWs` at startup.  The game bundle
 * (`game-bundle.js`) and deck-editor bundle (`deck-editor-bundle.js`) fill
 * in the remaining optional slots when they load.
 */
export type MeccgSharedState = {
  /** Singleton app state — the same object across all bundles. */
  appState: ReturnType<typeof createDefaultAppState>;
  /** Immutable card pool — loaded once, shared across all bundles. */
  cardPool: Readonly<Record<string, CardDefinition>>;

  // ---- Registered by the lobby bundle ----
  /** Navigate to a named screen (registered by lobby-screens). */
  showScreen: ((id: ScreenId) => void) | undefined;
  /** Open or reconnect the lobby WebSocket (registered by lobby-screens). */
  connectLobbyWs: (() => void) | undefined;
  /**
   * Re-render the online players/games list from the last snapshot
   * (registered by lobby-screens). Lets other bundles refresh the list's
   * buttons — each derives its own disabled state — instead of toggling
   * them blindly.
   */
  renderOnlineList: (() => void) | undefined;

  // ---- Registered by the game bundle ----
  /** Connect to the game server WebSocket. */
  connect: ((name: string) => void) | undefined;
  /** Disconnect from the game server. */
  disconnect: (() => void) | undefined;
  /** Reset the visual board to a blank state. */
  resetVisualBoard: (() => void) | undefined;
  /** Reset all company views. */
  resetCompanyViews: (() => void) | undefined;
  /** Open a second WebSocket as the pseudo-AI player. */
  connectPseudoAi: ((aiName: string, aiDeck?: FullDeck | null) => void) | undefined;
  /** Clear dice from the board. */
  clearDice: (() => void) | undefined;
  /** Restore dice on the board. */
  restoreDice: (() => void) | undefined;
  /** Clear all game board elements (hand, actions, companies, dice). */
  clearGameBoard: (() => void) | undefined;
  /**
   * Re-apply dev-mode UI visibility (dev menu, debug-view toggle). Called on
   * every game connect so spectator mode can force the debug controls off
   * regardless of the viewer's saved dev-mode setting.
   */
  refreshDevMode: (() => void) | undefined;
  /**
   * Open the replay viewer for a finished game, seated with the named player
   * when that name is one of the two seats. Rejects when the game has no
   * recording on the server.
   */
  startReplay: ((gameId: string, seatName: string | null, returnToOpponent?: string | null) => Promise<void>) | undefined;

  // ---- Registered by the deck-editor bundle ----
  /** Load and render the deck list. */
  loadDecks: (() => Promise<void>) | undefined;
  /** Open the deck editor for the given deck ID. */
  openDeckEditor: ((deckId: string) => Promise<void>) | undefined;

  // ---- Registered by the lobby bundle (used by the deck-editor bundle) ----
  /** Start a Heuristic-AI game with the current deck (registered by app). */
  playtestLauncher: (() => void | Promise<void>) | undefined;
};

declare global {
  interface Window {
    /** Set by the server — true when the web proxy is started with --dev. */
    __MECCG_DEV?: boolean;
    /** Set by the lobby server — true when running in lobby mode. */
    __LOBBY?: boolean;
    /** Set by the lobby server — version from package.json. */
    __MECCG_VERSION?: string;
    /**
     * Cross-bundle singleton namespace. Populated by the lobby bundle
     * at startup; the game and deck-editor bundles reuse the same objects.
     */
    __meccg?: MeccgSharedState;
  }
}

// ---- Singleton initialisation ----
// The first bundle to run creates the shared objects and stores them on
// window.__meccg.  Later bundles reuse what's already there so that all
// three bundles share exactly one appState and one cardPool object.
const _shared: MeccgSharedState = window.__meccg ?? {
  appState: createDefaultAppState(),
  cardPool: loadCardPool(),
  showScreen: undefined,
  connectLobbyWs: undefined,
  renderOnlineList: undefined,
  connect: undefined,
  disconnect: undefined,
  resetVisualBoard: undefined,
  resetCompanyViews: undefined,
  connectPseudoAi: undefined,
  clearDice: undefined,
  restoreDice: undefined,
  clearGameBoard: undefined,
  refreshDevMode: undefined,
  startReplay: undefined,
  loadDecks: undefined,
  openDeckEditor: undefined,
  playtestLauncher: undefined,
};
if (!window.__meccg) window.__meccg = _shared;

/** Shared mutable application state accessible by all browser bundles. */
export const appState = _shared.appState;

/** The full card pool loaded at startup, shared across all bundles. */
export const cardPool: Readonly<Record<string, CardDefinition>> = _shared.cardPool;

// ---- Constants ----

/** Whether the server was started in dev mode. Controls dev UI availability. */
export const SERVER_DEV = window.__MECCG_DEV === true;

/** Whether we are running under the lobby server (auth + matchmaking). */
export const LOBBY_MODE = window.__LOBBY === true;

// ---- Session storage keys ----

export const GAME_PORT_KEY = 'meccg-game-port';
export const GAME_TOKEN_KEY = 'meccg-game-token';
export const GAME_OPPONENT_KEY = 'meccg-game-opponent';
export const PSEUDO_AI_KEY = 'meccg-pseudo-ai';
/** sessionStorage key of the JSON scenario summary of the current game, if it is a scenario. */
export const SCENARIO_KEY = 'meccg-scenario';
export const PSEUDO_AI_TOKEN_KEY = 'meccg-pseudo-ai-token';
export const STORAGE_KEY = 'meccg-player-name';
export const VIEW_KEY = 'meccg-view-mode';
export const DEV_MODE_KEY = 'meccg-dev-mode';
export const AUTO_PASS_KEY = 'meccg-auto-pass';
export const LARGE_PREVIEW_KEY = 'meccg-large-card-preview';
export const BG_KEY = 'meccg-bg';
export const EDITING_DECK_KEY = 'meccg-editing-deck';
export const VIEWING_INBOX_KEY = 'meccg-viewing-inbox';
export const VIEWING_DECKS_KEY = 'meccg-viewing-decks';
export const VIEWING_CREDITS_KEY = 'meccg-viewing-credits';
export const VIEWING_SCOREBOARD_KEY = 'meccg-viewing-scoreboard';
/** Stands for the sealed deck under {@link EDITING_DECK_KEY}: it has no deck id before its first save. */
export const SEALED_EDITOR_ID = ':sealed';
export const VIEWING_SEALED_KEY = 'meccg-viewing-sealed';
export const VIEWING_TOURNAMENTS_KEY = 'meccg-viewing-tournaments';
export const VIEWING_MY_GAMES_KEY = 'meccg-viewing-my-games';
export const VIEWING_CHANGELOG_KEY = 'meccg-viewing-changelog';
export const VIEWING_RULES_KEY = 'meccg-viewing-rules';
export const VIEWING_SCENARIOS_KEY = 'meccg-viewing-scenarios';
export const VIEWING_ADMIN_KEY = 'meccg-viewing-admin';
export const MAIL_TAB_KEY = 'meccg-mail-tab';
export const ADMIN_TAB_KEY = 'meccg-admin-tab';
export const MAIL_MSG_KEY = 'meccg-mail-msg';

/**
 * Every sessionStorage key that marks "which lobby view is open" (or holds
 * per-view restore state: the open mail tab/message, the deck being edited).
 * `ADMIN_TAB_KEY` is deliberately absent — like the mail tab it survives
 * leaving the view so the admin page reopens on the tab it was left on.
 */
export const LOBBY_VIEW_KEYS = [
  VIEWING_INBOX_KEY,
  MAIL_TAB_KEY,
  MAIL_MSG_KEY,
  EDITING_DECK_KEY,
  VIEWING_DECKS_KEY,
  VIEWING_CREDITS_KEY,
  VIEWING_SCOREBOARD_KEY,
  VIEWING_SEALED_KEY,
  VIEWING_TOURNAMENTS_KEY,
  VIEWING_MY_GAMES_KEY,
  VIEWING_CHANGELOG_KEY,
  VIEWING_RULES_KEY,
  VIEWING_SCENARIOS_KEY,
  VIEWING_ADMIN_KEY,
] as const;

/**
 * Switch the lobby to one view: clear every {@link LOBBY_VIEW_KEYS} entry
 * except those in `keep`, then mark `active` (when given) as the current
 * view. The nav-mail handler passes the three mail keys as `keep` so
 * `openInbox()` can restore the previously open tab and message; plain
 * "back to the lobby" calls pass nothing and clear everything.
 */
export function switchLobbyView(active?: string, keep: readonly string[] = []): void {
  for (const key of LOBBY_VIEW_KEYS) {
    if (key === active || keep.includes(key)) continue;
    sessionStorage.removeItem(key);
  }
  if (active !== undefined) sessionStorage.setItem(active, '1');
}

/** Maximum reconnect attempts before giving up and returning to the lobby. */
export const MAX_RECONNECT_ATTEMPTS = 5;

/** Map deck file alignment strings to the Alignment enum used in JoinMessage. */
export const ALIGNMENT_MAP: Record<string, Alignment> = {
  hero: Alignment.Wizard,
  minion: Alignment.Ringwraith,
  'fallen-wizard': Alignment.FallenWizard,
  balrog: Alignment.Balrog,
};

// ---- Background images ----

export const BACKGROUNDS = [
  'images/visual-bg.png',
  'images/visual-bg-2.png',
  'images/visual-bg-3.png',
  'images/visual-bg-4.png',
  'images/visual-bg-5.png',
  'images/visual-bg-6.png',
  'images/visual-bg-7.png',
  'images/visual-bg-8.png',
  'images/visual-bg-9.png',
  'images/visual-bg-10.png',
  'images/visual-bg-11.png',
  'images/visual-bg-12.png',
  'images/visual-bg-13.png',
  'images/visual-bg-14.png',
  'images/visual-bg-15.png',
  'images/visual-bg-16.png',
  'images/visual-bg-17.png',
  'images/visual-bg-18.png',
  'images/visual-bg-19.png',
  'images/visual-bg-20.png',
  'images/visual-bg-21.png',
  'images/visual-bg-22.png',
  'images/visual-bg-23.png',
  'images/visual-bg-24.png',
  'images/visual-bg-25.png',
  'images/visual-bg-26.png',
  'images/visual-bg-27.png',
  'images/visual-bg-28.png',
  'images/visual-bg-29.png',
  'images/visual-bg-30.png',
  'images/visual-bg-31.png',
  'images/visual-bg-32.png',
  'images/visual-bg-33.png',
  'images/visual-bg-34.png',
  'images/visual-bg-35.png',
  'images/visual-bg-36.png',
  'images/visual-bg-37.png',
  'images/visual-bg-38.png',
  'images/visual-bg-39.png',
  'images/visual-bg-40.png',
  'images/visual-bg-41.png',
  'images/visual-bg-42.png',
  'images/visual-bg-43.png',
  'images/visual-bg-44.png',
  'images/visual-bg-45.png',
  'images/visual-bg-46.png',
  'images/visual-bg-47.png',
  'images/visual-bg-48.png',
  'images/visual-bg-49.png',
  'images/visual-bg-50.png',
  'images/visual-bg-51.png',
  'images/visual-bg-52.png',
  'images/visual-bg-53.png',
  'images/visual-bg-54.png',
  'images/visual-bg-55.png',
  'images/visual-bg-56.png',
  'images/visual-bg-57.png',
  'images/visual-bg-58.png',
  'images/visual-bg-59.png',
  'images/visual-bg-60.png',
  'images/visual-bg-61.png',
  'images/visual-bg-62.png',
  'images/visual-bg-63.png',
  'images/visual-bg-64.png',
  'images/visual-bg-65.png',
  'images/visual-bg-66.png',
  'images/visual-bg-67.png',
  'images/visual-bg-68.png',
  'images/visual-bg-69.png',
  'images/visual-bg-70.png',
  'images/visual-bg-71.png',
  'images/visual-bg-72.png',
  'images/visual-bg-73.png',
  'images/visual-bg-74.png',
  'images/visual-bg-75.png',
  'images/visual-bg-76.png',
  'images/visual-bg-77.png',
  'images/visual-bg-78.png',
  'images/visual-bg-79.png',
  'images/visual-bg-80.png',
];

// ---- Utility functions ----

/** Expand deck list entries into repeated card IDs, filtering out unimplemented cards. */
export function expandEntries(entries: DeckListEntry[]): CardDefinitionId[] {
  const ids: CardDefinitionId[] = [];
  for (const e of entries) {
    if (e.card !== null) {
      for (let i = 0; i < e.qty; i++) ids.push(e.card as CardDefinitionId);
    }
  }
  return ids;
}

/**
 * Convert a browser {@link FullDeck} into the shared {@link DeckList} shape so
 * the server can validate the exact same structured deck the editor did. The
 * two shapes are structurally almost identical; the only adjustments are the
 * alignment (a free-form string on `FullDeck`, a narrow union on `DeckList`)
 * and defaulting the optional sideboard sections to empty arrays.
 */
function toDeckList(deck: FullDeck): DeckList {
  // FullDeck and DeckList are structurally identical apart from the branded
  // `CardDefinitionId` on entry `card` fields (a string here) and the narrow
  // alignment union — the same `as unknown as DeckList` bridge the editor uses
  // when it validates `editingDeck`.
  return {
    id: deck.id,
    name: deck.name,
    alignment: deck.alignment,
    gameLength: (deck as { gameLength?: GameLength }).gameLength,
    pool: deck.pool,
    deck: deck.deck,
    sites: deck.sites,
    sideboard: deck.sideboard ?? [],
    antiFwSideboard: deck.antiFwSideboard ?? [],
  } as unknown as DeckList;
}

/** Build a JoinMessage from a player deck, filtering out unimplemented cards. */
export function buildJoinFromDeck(deck: FullDeck, playerName: string): JoinMessage {
  return {
    type: 'join',
    name: playerName,
    alignment: ALIGNMENT_MAP[deck.alignment] ?? Alignment.Wizard,
    draftPool: expandEntries(deck.pool),
    playDeck: [
      ...expandEntries(deck.deck.characters),
      ...expandEntries(deck.deck.resources),
      ...expandEntries(deck.deck.hazards),
    ],
    siteDeck: expandEntries(deck.sites),
    sideboard: expandEntries(deck.sideboard ?? []),
    antiFwSideboard: expandEntries(deck.antiFwSideboard ?? []),
    // The structured deck the server validates verbatim — see JoinMessage.deckList.
    deckList: toDeckList(deck),
  };
}

/** Return names of cards that have no card ID (not yet created). */
export function missingCards(deck: FullDeck): string[] {
  const allEntries = [
    ...deck.pool,
    ...deck.deck.characters, ...deck.deck.hazards, ...deck.deck.resources,
    ...deck.sites,
    ...(deck.sideboard ?? []),
    ...(deck.antiFwSideboard ?? []),
  ];
  return allEntries.filter(e => e.card === null).map(e => e.name);
}

/** Return names of cards that exist but are not yet certified. */
export function uncertifiedCards(deck: FullDeck): string[] {
  const allEntries = [
    ...deck.pool,
    ...deck.deck.characters, ...deck.deck.hazards, ...deck.deck.resources,
    ...deck.sites,
    ...(deck.sideboard ?? []),
    ...(deck.antiFwSideboard ?? []),
  ];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const e of allEntries) {
    if (e.card === null || seen.has(e.card)) continue;
    seen.add(e.card);
    const def = cardPool[e.card];
    if (def && !('certified' in def && (def as unknown as Record<string, unknown>).certified)) {
      result.push(e.name);
    }
  }
  return result;
}

/** Sort deck entries: favourites first, then known cards, then by card type, then by name. */
export function sortDeckEntries(entries: DeckListEntry[]): DeckListEntry[] {
  return [...entries].sort((a, b) => {
    // Normalize to booleans: favourite is `true` | `false` | undefined (the
    // latter two both mean "not a favourite", matching how the game and sim
    // read it as `favourite === true`). Comparing the raw values with `!==`
    // would order a `false` entry against an `undefined` one, making the
    // comparator inconsistent — the same double-negation the `!defA` axis
    // below already uses avoids that.
    if (!a.favourite !== !b.favourite) return a.favourite ? -1 : 1;
    const defA = a.card ? cardPool[a.card] : undefined;
    const defB = b.card ? cardPool[b.card] : undefined;
    if (!defA !== !defB) return defA ? -1 : 1;
    const typeA = defA?.cardType ?? '';
    const typeB = defB?.cardType ?? '';
    if (typeA !== typeB) return typeA.localeCompare(typeB);
    const nameA = defA?.name ?? a.name;
    const nameB = defB?.name ?? b.name;
    return nameA.localeCompare(nameB);
  });
}
