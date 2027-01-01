/**
 * @module server
 *
 * WebSocket server entry point for a single MECCG game.
 *
 * Takes two player names as arguments. Only those names can be players;
 * everyone else is a spectator. The server exits on SIGTERM/SIGINT, or on
 * its own once no human player has been connected for a grace period —
 * the lobby watches the child exit to clear busy status and the watchable
 * game row, so a session must not outlive the humans playing it.
 *
 * Usage: npx tsx src/ws/server.ts <player1> <player2> [--dev] [--tutorial] [--scenario <id>]
 */

import './instrument.js';
import { WebSocketServer } from 'ws';
import { getScenario } from '@meccg/shared';
import { GameSession, type GameSessionOptions } from './game-session.js';
import { GAME_WS_OPTIONS } from './ws-options.js';
import { shutdownTelemetry } from '../telemetry.js';

// `--scenario <id>`: the id is the flag's value, not a player name.
const scenarioFlag = process.argv.indexOf('--scenario');
const SCENARIO_ID = scenarioFlag >= 0 ? process.argv[scenarioFlag + 1] : undefined;
const args = process.argv.filter((a, i) => !a.startsWith('--') && !(scenarioFlag >= 0 && i === scenarioFlag + 1));
const PLAYER1_NAME = args[2];
const PLAYER2_NAME = args[3];

if (!PLAYER1_NAME || !PLAYER2_NAME) {
  console.error('Usage: server <player1> <player2> [--dev]');
  process.exit(1);
}

const SCENARIO = SCENARIO_ID === undefined ? undefined : getScenario(SCENARIO_ID);
if (scenarioFlag >= 0 && !SCENARIO) {
  console.error(`Unknown scenario '${SCENARIO_ID ?? ''}'.`);
  process.exit(1);
}

const PORT = parseInt(process.env.PORT ?? '3000', 10);
const DEV = process.argv.includes('--dev') || process.env.DEV === '1';
// Set by the lobby for a sealed game: the cards each player opened.
const SEALED_POOLS = process.env.SEALED_POOLS
  ? JSON.parse(process.env.SEALED_POOLS) as GameSessionOptions['sealedPools'] : undefined;
// Set by the lobby for a tournament game: the registered deck of each player.
const LOCKED_DECKS = process.env.LOCKED_DECKS
  ? JSON.parse(process.env.LOCKED_DECKS) as GameSessionOptions['lockedDecks'] : undefined;
const TUTORIAL = process.argv.includes('--tutorial');

const wss = new WebSocketServer({ ...GAME_WS_OPTIONS, port: PORT });
const session = new GameSession({
  dev: DEV,
  tutorial: TUTORIAL,
  ...(SCENARIO ? { scenario: SCENARIO } : {}),
  playerNames: [PLAYER1_NAME, PLAYER2_NAME],
  ...(SEALED_POOLS ? { sealedPools: SEALED_POOLS } : {}),
  ...(LOCKED_DECKS ? { lockedDecks: LOCKED_DECKS } : {}),
  onIdle: () => {
    console.log('No human players connected — shutting down.');
    shutdown();
  },
});

wss.on('connection', (ws) => {
  session.addConnection(ws);
});

/**
 * WebSocket keepalive: ping every client on a short interval. Browsers
 * answer protocol pings automatically, so even an AFK player's socket
 * carries periodic traffic — without it, an idle-timeout proxy on the
 * path (e.g. nginx `proxy_read_timeout`) cuts the connection and the
 * client falls into the rejoin flow although this server is alive.
 */
const KEEPALIVE_INTERVAL_MS = 30_000;
const keepaliveTimer = setInterval(() => {
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) client.ping();
  }
}, KEEPALIVE_INTERVAL_MS);

let shuttingDown = false;

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;

  clearInterval(keepaliveTimer);
  session.gracefulShutdown();

  // Flush telemetry before exiting; the fallback timer below still bounds the wait.
  wss.close(() => {
    void shutdownTelemetry().finally(() => process.exit(0));
  });

  setTimeout(() => process.exit(0), 3000);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGUSR2', shutdown);

// Announced last: whoever waits for this line may signal the server right away,
// and a SIGTERM before the handlers above exist would kill it without a save.
console.log(`MECCG server listening on port ${PORT}${DEV ? ' (dev mode)' : ''}`);
