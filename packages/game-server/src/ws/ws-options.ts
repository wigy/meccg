/**
 * @module ws/ws-options
 *
 * Options of the game server's `WebSocketServer`, shared by `server.ts` and
 * its tests.
 */

import type { ServerOptions } from 'ws';

/**
 * Largest incoming WebSocket message (1 MiB). Join messages carry one deck
 * and are a few KB; `ws` closes a connection that sends more with code 1009.
 * Outgoing state messages are not limited.
 */
export const MAX_WS_PAYLOAD_BYTES = 1024 * 1024;

/** Options for the game `WebSocketServer`, apart from how it listens. */
export const GAME_WS_OPTIONS = { maxPayload: MAX_WS_PAYLOAD_BYTES } as const satisfies ServerOptions;

/**
 * Whether a socket error is `ws` refusing a message over `maxPayload`: an
 * expected client-input case, already answered by closing with code 1009.
 */
export function isOversizedMessageError(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH';
}
