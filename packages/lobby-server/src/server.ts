/**
 * @module server
 *
 * Lobby server entry point. Serves static files from the web-client,
 * handles auth API routes, manages lobby WebSocket connections, and
 * spawns game-server child processes on demand.
 *
 * Usage: npx tsx src/server.ts [--dev]
 */

import './instrument.js';
import { reportError, shutdownTelemetry } from './telemetry.js';

import * as http from 'http';
import * as net from 'net';
import type { Duplex } from 'stream';
import { WebSocketServer } from 'ws';
import { LOBBY_PORT, DEV, PUBLIC_URL } from './config.js';
import { isEmailEnabled } from './email/smtp.js';
import { closeLiveReloadStreams, handleRequest } from './http/routes.js';
import { playerConnected } from './lobby/lobby.js';
import { getPayloadFromCookie } from './auth/session.js';
import { isActiveGamePort, shutdownAllGames } from './games/launcher.js';
import { lobbyLog } from './lobby-log.js';
import { ensureSystemPlayers } from './players/store.js';
import { followRequests } from './requests/shipwerk.js';
import { scheduleAiSealedWeeks } from './sealed/ai-deck.js';

ensureSystemPlayers();
scheduleAiSealedWeeks();
followRequests();

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    reportError(err, 'request');
    lobbyLog.log('error', { context: 'request', error: String(err) });
    if (!res.headersSent) {
      res.writeHead(500);
      res.end('Internal server error');
    }
  });
});

/**
 * Lobby WebSocket server — authenticates via session cookie on upgrade.
 * Incoming messages are capped at 1 MiB; `ws` closes a connection that sends
 * more with code 1009.
 */
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

/**
 * Lobby WebSocket keepalive, for the same reason as the game server's: a
 * player idling on the lobby screen generates no traffic (broadcasts only
 * happen on lobby events), so an idle-timeout proxy on the path (e.g.
 * nginx `proxy_read_timeout`) would cut the socket. Browsers answer
 * protocol pings automatically.
 */
const KEEPALIVE_INTERVAL_MS = 30_000;
const keepaliveTimer = setInterval(() => {
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) client.ping();
  }
}, KEEPALIVE_INTERVAL_MS);

server.on('upgrade', (req, socket, head) => {
  // Authenticate using the session cookie
  const payload = getPayloadFromCookie(req.headers.cookie);
  if (!payload) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  // Game-server proxy: /game/<port> is forwarded to 127.0.0.1:<port>
  // so deployments behind a single-port TLS terminator don't need the
  // 4000-5000 range exposed. The game server still authenticates the
  // client via the JWT in the join message — this proxy is a dumb pipe.
  const gameMatch = req.url ? /^\/game\/(\d+)(?:$|[/?])/.exec(req.url) : null;
  if (gameMatch) {
    const gamePort = Number(gameMatch[1]);
    if (!isActiveGamePort(gamePort)) {
      lobbyLog.log('proxy-reject', { port: gamePort, reason: 'not-active' });
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    proxyGameUpgrade(req, socket, head, gamePort);
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    playerConnected(payload.sub, ws);
  });
});

/**
 * Forward a WebSocket upgrade to a game-server child process by opening a
 * raw TCP connection to 127.0.0.1:<port>, replaying the HTTP upgrade request
 * with the path rewritten to "/", and piping both sockets together. The
 * game server accepts all upgrade paths, so "/" works regardless of what
 * the client asked for.
 */
function proxyGameUpgrade(
  req: http.IncomingMessage,
  clientSocket: Duplex,
  head: Buffer,
  gamePort: number,
): void {
  const upstream = net.connect(gamePort, '127.0.0.1');

  const destroyBoth = (): void => {
    if (!upstream.destroyed) upstream.destroy();
    if (!clientSocket.destroyed) clientSocket.destroy();
  };

  upstream.on('error', (err) => {
    reportError(err, 'proxy-upstream');
    lobbyLog.log('proxy-upstream-error', { port: gamePort, error: String(err) });
    if (!clientSocket.destroyed) {
      clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    }
    destroyBoth();
  });
  clientSocket.on('error', (err) => {
    reportError(err, 'proxy-client');
    destroyBoth();
  });

  upstream.on('connect', () => {
    const lines: string[] = [`${req.method ?? 'GET'} / HTTP/1.1`];
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const v of value) lines.push(`${key}: ${v}`);
      } else {
        lines.push(`${key}: ${value}`);
      }
    }
    lines.push('', '');
    upstream.write(lines.join('\r\n'));
    if (head && head.length > 0) upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });
}

server.listen(LOBBY_PORT, () => {
  lobbyLog.log('boot', { port: LOBBY_PORT, dev: DEV });
  if (isEmailEnabled() && !PUBLIC_URL) {
    lobbyLog.log('config-warning', { message: 'PUBLIC_URL is not set: password-reset email is disabled' });
  }
});

// Graceful shutdown. Must release the port FAST: on a nodemon restart the
// next instance starts binding within a couple of seconds, and a lingering
// close (held open by SSE streams) ends in EADDRINUSE and a crashed dev
// server. Ending the reload streams lets server.close() complete promptly;
// the fallback exit is a short safety net, not the normal path.
function shutdown(): void {
  lobbyLog.log('shutdown');
  clearInterval(keepaliveTimer);
  shutdownAllGames();
  closeLiveReloadStreams();
  wss.close();
  const flushed = shutdownTelemetry();
  server.close(() => {
    lobbyLog.close();
    void flushed.then(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 500);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
// nodemon restarts the dev server with SIGUSR2; without a handler Node dies
// immediately, shutdownAllGames() never runs, and spawned game-server
// children survive the restart — still serving the OLD code to any game the
// browser then resumes, which makes dev changes look like they never arrive.
process.on('SIGUSR2', shutdown);
