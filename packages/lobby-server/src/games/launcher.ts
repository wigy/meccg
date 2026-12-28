/**
 * @module games/launcher
 *
 * Spawns game-server child processes for each new game. Each game gets
 * its own port (incrementing from GAME_PORT_BASE) and receives the
 * JWT_SECRET via environment variable so it can verify player tokens.
 * The launcher waits for the game server to print its "listening" message
 * before returning, ensuring clients don't connect before it's ready.
 */

import { spawn, type ChildProcess } from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { PUZZLE_RESULT_PREFIX } from '@meccg/shared';
import type { CardDefinitionId, DeckList, GameAction, EvaluatedAction } from '@meccg/shared';
import { GAME_PORT_BASE, JWT_SECRET, DEV } from '../config.js';
import { signGameToken } from '../auth/jwt.js';
import { lobbyLog } from '../lobby-log.js';
import { neutralError, reportError } from '../telemetry.js';

const GAME_SERVER_ENTRY = path.join(__dirname, '../../../game-server/src/ws/server.ts');

/**
 * tsx tsconfig for spawned game servers: maps @meccg/shared onto its SOURCE
 * instead of the package's built dist. The children run TypeScript via tsx
 * anyway, and resolving dist made them hostage to stale/mid-edit compiler
 * output (a half-emitted tutorial script once crashed every broadcast).
 */
const GAME_SERVER_TSCONFIG = path.join(__dirname, '../../../game-server/tsconfig.dev.json');

/**
 * Build a port allocator over a shared cursor: each call claims a candidate
 * port SYNCHRONOUSLY before probing it, and only returns a port its own
 * probe saw free.
 *
 * The order matters under concurrency. The old shape — probe `nextPort` in
 * a loop, then claim with `nextPort++` — read the shared cursor across the
 * probe's await: two overlapping launches both probed the same value, the
 * first claimed it, and the second claimed the NEXT port without ever
 * probing it. If that port was held by an orphaned game server from a
 * previous lobby instance (exactly the state the probe loop exists for),
 * the spawned server failed to bind and the caller hit the 15 s startup
 * timeout. Overlapping launches are routine: both players of a crashed
 * game rejoin at once, or two players start AI games together.
 *
 * Exported for tests; the module uses one instance over the real probe.
 */
export function createPortAllocator(
  startPort: number,
  probe: (port: number) => Promise<boolean>,
): () => Promise<number> {
  let next = startPort;
  return async (): Promise<number> => {
    let port = next++;
    while (!await probe(port)) {
      lobbyLog.log('port-in-use', { port });
      port = next++;
    }
    return port;
  };
}

/** The lobby's game-server port allocator, probing with {@link isPortFree}. */
const allocatePort = createPortAllocator(GAME_PORT_BASE, port => isPortFree(port));

/** Active game processes keyed by port. */
const activeGames = new Map<number, ChildProcess>();

/**
 * The minimal child surface {@link registerGameChild} needs — an object that
 * emits `exit` and can be killed. Lets the registration invariant be tested
 * with a fake emitter instead of a real spawned process.
 */
export interface ManagedChild {
  on(event: 'exit', listener: (code: number | null) => void): unknown;
  kill(signal?: NodeJS.Signals): unknown;
}

/**
 * Track a spawned game child under its port and guarantee it is untracked
 * when it exits — the single place that owns the `activeGames` entry's
 * lifetime, so a child that dies at any point (including before it finished
 * starting) can never leave a stale entry that keeps {@link isActiveGamePort}
 * reporting a dead port as live. `endCallbacks` fires on exit; it is empty
 * until the caller wires up `onEnd`, so an early-exit no-ops safely.
 */
export function registerGameChild(
  port: number,
  child: ManagedChild,
  endCallbacks: readonly (() => void)[],
): void {
  activeGames.set(port, child as ChildProcess);
  child.on('exit', (code) => {
    lobbyLog.log('game-exit', { port, code });
    activeGames.delete(port);
    for (const cb of endCallbacks) cb();
  });
}

/** Test-only: read the active-games size, to assert cleanup happened. */
export function activeGameCount(): number {
  return activeGames.size;
}

/** IPC relay for pseudo-AI games, allowing the lobby to forward actions. */
export interface PseudoAiRelay {
  /** Register callback for when the AI receives legal actions from the game server. */
  onActions(callback: (actions: readonly EvaluatedAction[], phase: string) => void): void;
  /** Send the human's chosen action to the pseudo-AI client. */
  sendPick(action: GameAction): void;
}

/** Result of launching a game. */
export interface LaunchResult {
  /** Port the game server is listening on. */
  readonly port: number;
  /**
   * The game id the server logs under — `~/.meccg/logs/games/<gameId>.jsonl`.
   * Returned so the lobby can hand it to the Ask AI observer, whose whole view
   * of the position is that log (`specs/2026-08-17-ask-ai-observer.md`).
   */
  readonly gameId: string;
  /** JWT tokens for [player1, player2]. */
  readonly tokens: [string, string];
  /** Register a callback for when the game ends (child process exits). */
  onEnd(callback: () => void): void;
  /** IPC relay for pseudo-AI games. Null for regular and random-AI games. */
  readonly pseudoAiRelay: PseudoAiRelay | null;
}

/** Options for launching a game. */
export interface LaunchOptions {
  /** Whether player2 is an AI (spawn a headless AI client). */
  ai?: boolean;
  /**
   * Catalog deck ID for the AI opponent to use, forwarded as `--deck <id>`.
   * Mutually exclusive with {@link aiDeckContent} — exactly one of the two
   * is required when `ai` is set.
   */
  aiDeckId?: string;
  /**
   * A player-owned deck's full content for the AI opponent to use, when the
   * deck is not in the shared catalog (`@meccg/sim`'s catalog-only `loadDeck`
   * cannot see it — see `resolveAiDeckId` in `lobby/lobby.ts`). Serialized to
   * a temp file and forwarded as `--deck-file <path>` instead of `--deck
   * <id>`; the temp file is removed once the game-server child exits.
   */
  aiDeckContent?: DeckList;
  /** Whether the AI is a pseudo-AI (human controls both sides via IPC relay). */
  pseudoAi?: boolean;
  /**
   * Trained-model weights path for a Real-AI opponent. Forwarded to the
   * spawned AI client as `--model <path>`; without it the client plays the
   * heuristic strategy.
   */
  aiModelPath?: string;
  /**
   * Sim agent registry spec for the AI opponent (e.g. `mc:ms=2000/turns=2`),
   * forwarded as `--agent <spec>`. Falls back to the `MECCG_AI_AGENT`
   * environment variable, which is how a non-default agent is selected
   * server-wide without a lobby protocol change.
   */
  aiAgentSpec?: string;
  /**
   * Launch the guided tutorial: the game server runs with `--tutorial`,
   * player2 ("Mentor") is played server-side by the game session's
   * TutorialController, and no AI client is spawned.
   */
  tutorial?: boolean;
  /**
   * Launch a scenario (preset position, see `@meccg/shared` scenarios): the
   * game server runs with `--scenario <id>`, player2 is the passive opponent
   * played server-side, and no AI client is spawned. Scenario games are not
   * autosaved or recorded.
   */
  scenario?: string;
  /**
   * Scenario games that are puzzles: called once with the result the game
   * server reports on its stdout (the lobby's only way to learn it). A result
   * for another scenario than `scenario` is ignored.
   */
  onPuzzleResult?: (result: { outcome: 'solved' | 'failed'; actions: number }) => void;
  /**
   * Makes the game a sealed one: the cards each player opened, by player name.
   * The game server starts it only with decks built from these cards.
   */
  sealedPools?: Readonly<Record<string, readonly CardDefinitionId[]>>;
  /**
   * Makes the game a tournament game: the registered deck of each player, by
   * player name. The game server refuses a join with any other deck.
   */
  lockedDecks?: Readonly<Record<string, DeckList>>;
}

/**
 * Launch a new game-server process for the given players.
 * Waits for the server to be ready before resolving.
 * Returns the port, game tokens, and an onEnd hook.
 */
/** Check if a port is available by attempting to listen on it briefly. */
function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => { server.close(() => resolve(true)); });
    server.listen(port);
  });
}

/**
 * Forward a child process output stream to the lobby log line by line under
 * the given event name. `onLine` additionally sees each line (e.g. to detect
 * the game server's "listening" message).
 */
function forwardChildLines(
  stream: NodeJS.ReadableStream | null,
  event: string,
  port: number,
  onLine?: (line: string) => void,
): void {
  let pending = '';
  stream?.on('data', (data: Buffer) => {
    // Buffer a trailing partial line until its newline arrives in a later chunk.
    const parts = (pending + data.toString()).split('\n');
    pending = parts.pop() ?? '';
    for (const line of parts.filter(Boolean)) {
      lobbyLog.log(event, { port, line });
      onLine?.(line);
    }
  });
}

/**
 * Stop a spawned AI client and everything `npx` started underneath it.
 *
 * The client runs four processes deep (`npm exec` → `sh -c` → `tsx` → the
 * client's own node), and none of those forward a signal, so `aiChild.kill()`
 * reaps the wrapper and leaves the client running against a server that no
 * longer exists. Clients are spawned `detached` so each leads its own process
 * group; signalling the negative pid reaches the whole group.
 */
function killAiClient(aiChild: ChildProcess): void {
  if (aiChild.exitCode !== null || aiChild.signalCode !== null || !aiChild.pid) return;
  try {
    process.kill(-aiChild.pid, 'SIGTERM');
  } catch (err) {
    // expected: ESRCH means the group already exited or never formed; any other error is reported.
    if ((err as NodeJS.ErrnoException).code !== 'ESRCH') reportError(err, 'killAiClient');
    // No such group (already exited, or it never formed) — try the child itself.
    if (!aiChild.killed) aiChild.kill();
  }
}

/** Directory the lobby writes resolved player-owned AI decks into, one file per game. */
const AI_DECK_TMP_DIR = path.join(os.tmpdir(), 'meccg-ai-decks');

/**
 * The argv for a spawned AI client (headless AI or pseudo-AI relay) and the
 * temp deck file to clean up afterward, if any. Split out from
 * {@link launchGame} so the deck-file plumbing is testable without spawning a
 * real process.
 *
 * `options.aiDeckContent` takes a player-owned deck (not in the shared
 * catalog `@meccg/sim`'s `loadDeck` reads from) and writes it to a temp file
 * passed as `--deck-file <path>`; otherwise `options.aiDeckId` is forwarded
 * as `--deck <id>` exactly as before this existed. Exactly one of the two
 * must be set — {@link resolveAiDeckId} in `lobby/lobby.ts` guarantees this
 * for every real launch.
 */
export function buildAiClientArgs(
  aiScript: string,
  port: number,
  playerName: string,
  token: string,
  options: LaunchOptions,
): { readonly args: readonly string[]; readonly deckFilePath?: string } {
  const args = ['tsx', aiScript, String(port), playerName, token];
  let deckFilePath: string | undefined;
  if (options.aiDeckContent) {
    fs.mkdirSync(AI_DECK_TMP_DIR, { recursive: true });
    deckFilePath = path.join(AI_DECK_TMP_DIR, `${port}-${Date.now()}.json`);
    fs.writeFileSync(deckFilePath, JSON.stringify(options.aiDeckContent));
    args.push('--deck-file', deckFilePath);
  } else if (options.aiDeckId) {
    args.push('--deck', options.aiDeckId);
  } else {
    throw new Error('aiDeckId or aiDeckContent is required to start an AI game');
  }
  // A sim agent spec wins over a trained model: it is the more general
  // seam (`bc:weights.json` is itself a valid spec), and it is how a
  // non-model agent such as the flat Monte-Carlo searcher is selected.
  const agentSpec = options.aiAgentSpec ?? process.env.MECCG_AI_AGENT;
  if (agentSpec) args.push('--agent', agentSpec);
  else if (options.aiModelPath) args.push('--model', options.aiModelPath);
  return { args, deckFilePath };
}

/** Delete a temp AI-deck file written by {@link buildAiClientArgs}, ignoring errors. */
export function cleanupAiDeckFile(deckFilePath: string | undefined): void {
  if (!deckFilePath) return;
  try {
    fs.rmSync(deckFilePath, { force: true });
  } catch (err) {
    reportError(neutralError(err), 'cleanupAiDeckFile');
    lobbyLog.log('error', { context: 'ai-deck-file-cleanup', error: String(err) });
  }
}

/**
 * Parse the JSON after the puzzle-result prefix of a game server's stdout line.
 * Null when it is malformed, names another scenario, or carries a bad outcome
 * or action count.
 */
export function parsePuzzleResult(json: string, scenarioId: string | undefined): { outcome: 'solved' | 'failed'; actions: number } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    reportError(err, 'parsePuzzleResult');
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const { scenarioId: id, outcome, actions } = parsed as Record<string, unknown>;
  if (id !== scenarioId || (outcome !== 'solved' && outcome !== 'failed')) return null;
  if (typeof actions !== 'number' || !Number.isInteger(actions) || actions < 0) return null;
  return { outcome, actions };
}

export async function launchGame(player1: string, player2: string, options?: LaunchOptions): Promise<LaunchResult> {
  // Skips ports that are still in use (e.g. orphaned game servers from a
  // previous lobby instance) — see createPortAllocator for why the claim
  // must precede the probe.
  const port = await allocatePort();
  const gameId = `${player1}-vs-${player2}-${Date.now()}`;
  const tokens: [string, string] = [
    signGameToken(player1, gameId),
    signGameToken(player2, gameId),
  ];

  const env = {
    ...process.env,
    PORT: String(port),
    JWT_SECRET,
    DEV: DEV ? '1' : '',
    SEALED_POOLS: options?.sealedPools ? JSON.stringify(options.sealedPools) : '',
    LOCKED_DECKS: options?.lockedDecks ? JSON.stringify(options.lockedDecks) : '',
  };

  const serverArgs = ['tsx', '--tsconfig', GAME_SERVER_TSCONFIG, GAME_SERVER_ENTRY, player1, player2, '--dev'];
  if (options?.tutorial) serverArgs.push('--tutorial');
  if (options?.scenario) serverArgs.push('--scenario', options.scenario);
  const child = spawn('npx', serverArgs, {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const endCallbacks: (() => void)[] = [];

  // Track the child and wire its exit cleanup BEFORE the startup await, so the
  // port is always removed from activeGames when the child exits — including a
  // crash during startup or a kill on timeout. Previously the cleanup handler
  // was wired up only after a successful start, so a child that died before
  // "listening" left a stale entry behind and isActiveGamePort kept reporting
  // a dead port as live for the rest of the lobby's life.
  registerGameChild(port, child, endCallbacks);

  // Wait for the game server to print its "listening" message
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        // Kill the orphan: on timeout the child is still running, so without
        // this it would linger forever holding its port.
        child.kill('SIGTERM');
        reject(new Error(`Game server on port ${port} failed to start within 15s`));
      }, 15000);

      // Deviation from the spec's `puzzleResult` game-record field: scenario
      // games write no game record, so the game server reports the result as a
      // PUZZLE_RESULT stdout line, accepted once and only for this launch.
      let puzzleReported = false;
      forwardChildLines(child.stdout, 'game-stdout', port, (line) => {
        if (line.includes('listening on port')) {
          clearTimeout(timeout);
          resolve();
        }
        if (!puzzleReported && options?.onPuzzleResult && line.startsWith(PUZZLE_RESULT_PREFIX)) {
          const result = parsePuzzleResult(line.slice(PUZZLE_RESULT_PREFIX.length), options.scenario);
          if (result) {
            puzzleReported = true;
            options.onPuzzleResult(result);
          }
        }
      });

      forwardChildLines(child.stderr, 'game-stderr', port);

      child.on('exit', (code) => {
        clearTimeout(timeout);
        reject(new Error(`Game server exited with code ${code} before becoming ready`));
      });
    });
  } catch (err) {
    reportError(err, 'launchGame');
    // The exit handler above clears activeGames; make sure a still-running
    // child is stopped too (covers a resolve/reject race), then rethrow.
    if (activeGames.has(port)) {
      child.kill('SIGTERM');
      activeGames.delete(port);
    }
    throw err;
  }

  // If this is an AI game, spawn the AI client now (server is ready)
  let pseudoAiRelay: PseudoAiRelay | null = null;

  if (options?.ai) {
    const isPseudo = options.pseudoAi ?? false;
    const aiScript = path.join(__dirname, '../../../text-client/src/', isPseudo ? 'pseudo-ai-client.ts' : 'ai-client.ts');
    const { args: aiArgs, deckFilePath } = buildAiClientArgs(aiScript, port, player2, tokens[1], options);
    const aiChild = spawn('npx', aiArgs, {
      env: process.env,
      stdio: isPseudo ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
      // Own process group, so the game's end can actually stop the client —
      // see killAiClient for why the child alone is not enough.
      detached: true,
    });
    forwardChildLines(aiChild.stdout, 'ai-stdout', port);
    forwardChildLines(aiChild.stderr, 'ai-stderr', port);
    child.on('exit', () => {
      killAiClient(aiChild);
      // The AI client re-reads this file on every reconnect (its join
      // payload is rebuilt from scratch each time), so it must live for the
      // whole game — only safe to remove once the game server itself is gone.
      cleanupAiDeckFile(deckFilePath);
    });

    // Wire up IPC relay for pseudo-AI games
    if (isPseudo) {
      const actionCallbacks: ((actions: readonly EvaluatedAction[], phase: string) => void)[] = [];
      aiChild.on('message', (msg: { type: string; actions?: readonly EvaluatedAction[]; phase?: string }) => {
        if (msg.type === 'pseudo-ai-actions' && msg.actions && msg.phase) {
          for (const cb of actionCallbacks) cb(msg.actions, msg.phase);
        }
      });
      pseudoAiRelay = {
        onActions(callback) { actionCallbacks.push(callback); },
        sendPick(action) {
          try {
            aiChild.send({ type: 'pseudo-ai-pick', action });
          } catch (err) {
            reportError(err, 'pseudo-ai-send');
            lobbyLog.log('error', { context: 'pseudo-ai-send', error: String(err) });
          }
        },
      };
    }
  }

  return {
    port,
    gameId,
    tokens,
    onEnd(callback: () => void) {
      endCallbacks.push(callback);
    },
    pseudoAiRelay,
  };
}

/** Check whether a port is currently hosting an active game-server child process. */
export function isActiveGamePort(port: number): boolean {
  return activeGames.has(port);
}

/**
 * Kill the game-server child on `port` if it is still running, resolving
 * once the process has exited. Used when a relaunch replaces a still-live
 * server: the old child would otherwise linger until its idle-exit grace
 * period ran out, showing the same game twice in the watchable list.
 * Waiting for the exit matters because the child writes a final autosave
 * on SIGTERM — a caller that deletes or restores saves must not race it.
 * The exit fires the normal onEnd cleanup.
 */
export function killGame(port: number): Promise<void> {
  const child = activeGames.get(port);
  if (!child) return Promise.resolve();
  lobbyLog.log('game-kill', { port });
  return new Promise((resolve) => {
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
  });
}

/** Kill all active game server processes (called on lobby shutdown). */
export function shutdownAllGames(): void {
  for (const [port, child] of activeGames) {
    lobbyLog.log('game-kill', { port });
    child.kill('SIGTERM');
  }
  activeGames.clear();
}
