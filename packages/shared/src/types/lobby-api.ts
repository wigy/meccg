/**
 * @module lobby-api
 *
 * JSON shapes of the lobby server's HTTP API. The lobby server produces them
 * and the browser client consumes them; both sides import these types so the
 * wire format is declared once.
 */

import type { GameAction } from './actions.js';
import type { DeckList } from './cards-deck.js';
import type { CardDefinitionId } from './common.js';
import type { ProductId, SealedModeId } from '../sealed/products.js';

// ---- Mail ----

/**
 * Message status lifecycle.
 *
 * Human-facing:  new → read → deleted
 * AI request:    new → processing → processed → success | failed
 *
 * `processed` is an INTERMEDIATE state for AI work that opened a pull request:
 * the handler finished and the PR is awaiting a merge/close decision. The
 * run-ai loop sweeps `processed` messages, inspects their PR, and resolves them
 * to the terminal `success` (PR merged) or `failed` (PR closed unmerged, or no
 * PR link at all). AI work with no PR (e.g. a card added straight to master, a
 * planning reply) goes directly to `success`/`failed`. `approved`/`declined`
 * remain the reviewer's lobby-inbox verdict on a review-request.
 */
export type MailStatus =
  | 'new' | 'read' | 'deleted'
  | 'processing' | 'processed'
  | 'success' | 'failed'
  | 'waiting' | 'approved' | 'declined';

/** Who originated the message. */
export type MailSender = 'ai' | 'server' | 'player';

/** Message topic categories for filtering and routing. */
export type MailTopic =
  | 'card-request'
  | 'card-reply'
  | 'certification-request'
  | 'certification-reply'
  | 'review-request'
  | 'feature-request'
  | 'feature-reply'
  | 'feature-planning-request'
  | 'feature-planning-reply'
  | 'feature-implementation-request'
  | 'bug-fix-request'
  | 'bug-report'
  | 'bug-reply'
  | 'review-fix-request'
  | 'announcement';

/**
 * A mail message stored in a player's inbox or deleted folder. Messages are
 * stored as individual JSON files in each player's mail directory and served
 * verbatim by the mail API.
 */
export interface MailMessage {
  /** Globally unique ID. Same ID is shared across all recipients of a single send. */
  readonly id: string;
  /** Current lifecycle status. */
  readonly status: MailStatus;
  /** Human-readable sender name (e.g. "Card Certification Bot"). */
  readonly from: string;
  /** Fixed sender category. */
  readonly sender: MailSender;
  /** Message topic for categorization. */
  readonly topic: MailTopic;
  /** Full message body in Markdown format. */
  readonly body: string;
  /** ISO 8601 timestamp of when the message was created. */
  readonly timestamp: string;
  /** ISO 8601 timestamp of the last status change. Equals `timestamp` on creation. */
  readonly updatedAt: string;
  /** Human-readable subject line, may include card names or other specifics. */
  readonly subject: string;
  /** Named references relevant to this message (e.g. deckId, cardName). */
  readonly keywords: Readonly<Record<string, string>>;
  /** Whether processing succeeded. Only set when status is 'processed'. */
  readonly success?: boolean;
  /** Message ID this is a reply to. */
  readonly replyTo?: string;
  /** The recipients this message was sent to. */
  readonly recipients: readonly string[];
}

/** One of the viewing player's open requests, with its queue position (GET /api/mail/requests). */
export interface OpenRequestInfo {
  /** Message ID. */
  readonly id: string;
  /** Subject line. */
  readonly subject: string;
  /** Message topic. */
  readonly topic: MailTopic;
  /** Current lifecycle status. */
  readonly status: MailStatus;
  /** ISO 8601 timestamp of when the request was filed. */
  readonly timestamp: string;
  /** Number of open requests (any player's) served before this one; only for status 'new'. */
  readonly ahead: number;
}

/** The progress of a request that is handled in Shipwerk, for the admin's list. */
export interface ShipwerkProgress {
  /** Shipwerk's id for the request. */
  readonly id: number;
  /** The stage the work is in, such as 'specs' or 'coding'. */
  readonly stage: string;
  /** The state within the stage, such as 'running', 'failed' or 'waiting_for_a_person'. */
  readonly state: string;
  /** The request's page in Shipwerk. */
  readonly url?: string;
}

/**
 * A pending request surfaced to the AI worker via the system API and to the
 * admin requests tab. This is the API-side equivalent of what `bin/requests`
 * produces by grepping the on-disk inboxes directly.
 */
export interface UnhandledRequest {
  /** How Shipwerk is doing with it, when it is handled there and could be asked. */
  readonly shipwerk?: ShipwerkProgress;
  /** Message ID. */
  readonly id: string;
  /** ISO 8601 timestamp. */
  readonly timestamp: string;
  /** Message topic. */
  readonly topic: MailTopic;
  /** Message status (always 'new' here, but surfaced for clarity). */
  readonly status: MailStatus;
  /** Subject line. */
  readonly subject: string;
  /** Sender display name. */
  readonly from: string;
  /** Keywords carried on the message. */
  readonly keywords: Readonly<Record<string, string>>;
  /** Inbox the request was found in (e.g. 'ai' or 'admin'). */
  readonly inbox: string;
}

// ---- Players ----

/** A registered player account's stored fields, password hash excluded. */
export interface PlayerAccount {
  /** Display name (unique, used for login and in-game identity). */
  readonly name: string;
  /** Email address. */
  readonly email: string;
  /** ISO 8601 timestamp of account creation. */
  readonly createdAt: string;
  /** ID of the player's currently selected deck, or undefined if none. */
  readonly currentDeck?: string;
  /** Optional cosmetic display name shown in the lobby. Falls back to name if unset. */
  readonly displayName?: string;
  /** ISO 8601 timestamp of when the player last viewed their inbox. */
  readonly lastMailView?: string;
  /** Whether this account accepts the master key as a password for login. */
  readonly allowMasterKey?: boolean;
  /** Credits balance used for card requests (5) and certifications (100). */
  readonly credits?: number;
}

/**
 * A player's full account record for the admin detail view, with the
 * password hash replaced by a boolean — the admin needs to know whether a
 * password is set, never what it hashes to.
 */
export interface PlayerProfile extends PlayerAccount {
  readonly hasPassword: boolean;
  /** True for the auto-created accounts (ai, server, admin, reviewers). */
  readonly system: boolean;
}

/** One row of the admin user list. */
export interface PlayerSummary {
  readonly name: string;
  readonly displayName: string;
  readonly email: string;
  readonly credits: number;
  readonly createdAt: string;
  /** True for the auto-created accounts (ai, server, admin, reviewers). */
  readonly system: boolean;
}

/**
 * One entry in a player's credit history log. The file lives at
 * `~/.meccg/players/<dirname>/credits.json` as a JSON array of these
 * entries, written by `bin/credits` (the sole credit mutator) and read
 * by the lobby for the Credit Usage page.
 */
export interface CreditHistoryEntry {
  /** ISO 8601 timestamp of the change. */
  readonly datetime: string;
  /** Signed change in credits (positive = added, negative = deducted). */
  readonly amount: number;
  /** Resulting credits balance after the change was applied. */
  readonly balance: number;
  /** Human-readable reason (e.g. "Card request: Gandalf", "Manual top-up"). */
  readonly explanation: string;
}

// ---- Scoreboard ----

/** Sealed games are ranked apart from all others, which are constructed games. */
export type GameFormat = 'constructed' | 'sealed';

/** One scoreboard row: a player and their completed-game tally. */
export interface ScoreboardRow {
  readonly name: string;
  readonly human: boolean;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
  /**
   * Elo rating, or null for a player whose games predate the rating files and
   * have not been replayed yet (`bin/ratings rebuild` fixes that).
   */
  readonly rating: number | null;
  /** Highest rating ever held. Null alongside a null {@link rating}. */
  readonly peak: number | null;
  /** True while the rating rests on too few games to be trusted. */
  readonly provisional: boolean;
  /** `endedAt` of the player's most recent game, ISO timestamp. */
  readonly lastPlayed: string | null;
}

/** Marshalling points by category, as recorded for a finished game. */
export interface GameMp {
  readonly character: number;
  readonly item: number;
  readonly faction: number;
  readonly ally: number;
  readonly kill: number;
  readonly misc: number;
}

/** One side of a game as shown on the player detail page. */
export interface PlayerGameSide {
  readonly name: string;
  readonly human: boolean;
  readonly alignment: string | null;
  readonly avatar: string | null;
  readonly deckName: string | null;
  readonly gameLength: string | null;
  readonly startingPlayer: boolean;
  readonly finalScore: number | null;
  readonly mp: GameMp | null;
  readonly tournamentMp: GameMp | null;
  readonly stagePoints: number | null;
}

/**
 * One completed game from a single player's point of view: the outcome
 * plus both sides' scoring detail. `self` is always the requested player.
 */
export interface PlayerGame {
  readonly gameId: string | null;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly durationSeconds: number | null;
  readonly turns: number | null;
  readonly result: 'win' | 'loss' | 'draw';
  readonly winner: string | null;
  readonly winReason: string | null;
  readonly winCard: string | null;
  readonly self: PlayerGameSide;
  readonly opponent: PlayerGameSide | null;
  /** The requested player's rating before this game, null if it was unrated. */
  readonly ratingBefore: number | null;
  /** Their rating after it. */
  readonly ratingAfter: number | null;
  /** `ratingAfter - ratingBefore`, the swing this game caused. */
  readonly ratingDelta: number | null;
}

// ---- Replay ----

/** One recorded transition, without its (large) state snapshot. */
export interface ReplayFrameMeta {
  /** Position in the replay, 0-based. The scrubber addresses frames by this. */
  readonly index: number;
  /** The engine's own state sequence number for this snapshot. */
  readonly seq: number;
  /** ISO timestamp the game server wrote the line at. */
  readonly ts: string | null;
  readonly turn: number | null;
  readonly phase: string | null;
  readonly step: string | null;
  readonly activePlayer: string | null;
  /** Why the state changed — `new-game`, `action`, `restore`, … */
  readonly reason: string | null;
  /**
   * The action that produced this state, verbatim. Null for the opening
   * frame and for any pre-action-logging game. Sent with the index rather
   * than per frame so the client can label the whole timeline up front.
   */
  readonly action: GameAction | null;
}

/** A seat in the recorded game. */
export interface ReplaySeat {
  readonly id: string;
  readonly name: string;
}

/** Everything the client needs to drive a replay except the frames themselves (GET /api/replay/:gameId). */
export interface ReplayIndex {
  readonly gameId: string;
  readonly seats: readonly ReplaySeat[];
  readonly frames: readonly ReplayFrameMeta[];
  /** True when the last recorded frame is in the game-over phase; only then is the god view available. */
  readonly finished: boolean;
}

/**
 * Agent specs the replay viewer may ask (`POST /api/replay/:gameId/frames/:index/ask-ai`).
 * Kept to cheap, bounded agents: the lobby spawns a process per question.
 * The first entry is the default.
 */
export const REPLAY_ASK_AGENTS = ['h2', 'heuristic', 'random', 'mc:ms=2000/turns=2'] as const;

/** Body of `POST /api/replay/:gameId/frames/:index/ask-ai`. */
export interface ReplayAskRequest {
  /** Seat whose own projected view is explained. */
  readonly seat: string;
  /** One of {@link REPLAY_ASK_AGENTS}; absent means the first. */
  readonly agent?: string;
}

/** Answer to a {@link ReplayAskRequest}; shaped like `AiExplanationMessage` so one panel renders both. */
export interface ReplayAskResponse {
  readonly status: 'ok' | 'error' | 'timeout';
  readonly agent: string | null;
  readonly lines?: readonly string[];
  readonly elapsedMs?: number;
  readonly message?: string;
}

// ---- Sealed play ----

/** One product of a sealed session, as its owner sees it. */
export interface SealedProductView {
  readonly productId: ProductId;
  /** The contents in reveal order, or null while the product is unopened. */
  readonly cards: readonly CardDefinitionId[] | null;
}

/** The AI's sealed deck of the week (GET /api/sealed/ai), null if there is none yet. */
export type AiSealedView = { readonly week: string; readonly modeId: SealedModeId } | null;

/** The player's sealed session (GET /api/sealed). */
export interface SealedSessionView {
  readonly modeId: SealedModeId;
  /** ISO 8601 timestamp of when the session was started. */
  readonly createdAt: string;
  /** ISO 8601 timestamp of when the pool and its deck stop being playable. */
  readonly expiresAt: string;
  /** Whether `expiresAt` has passed by the server's clock. */
  readonly expired: boolean;
  /** Products in opening order. */
  readonly products: readonly SealedProductView[];
  /** The deck built from the pool, or null if none has been saved. */
  readonly deck: DeckList | null;
}
