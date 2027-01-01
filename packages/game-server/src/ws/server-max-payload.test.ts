/**
 * @module ws/server-max-payload.test
 *
 * The game `WebSocketServer` options cap incoming messages: a client that
 * sends more than 1 MiB is closed with code 1009 by `ws`, the socket error is
 * recognised as expected input, and ordinary messages still arrive.
 */

import type { AddressInfo } from 'net';
import { describe, test, expect, afterEach } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { GAME_WS_OPTIONS, isOversizedMessageError } from './ws-options.js';

let wss: WebSocketServer | null = null;

afterEach(async () => {
  for (const client of wss?.clients ?? []) client.terminate();
  await new Promise<void>(resolve => wss ? wss.close(() => resolve()) : resolve());
  wss = null;
});

/** Start a server with the game options; record what its connections receive and which errors they raise. */
async function startServer(): Promise<{ url: string; received: string[]; errors: unknown[] }> {
  const received: string[] = [];
  const errors: unknown[] = [];
  const server = new WebSocketServer({ ...GAME_WS_OPTIONS, port: 0 });
  wss = server;
  server.on('connection', (ws) => {
    ws.on('message', (raw: Buffer) => received.push(raw.toString()));
    ws.on('error', (err) => errors.push(err));
  });
  await new Promise<void>(resolve => server.once('listening', () => resolve()));
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, received, errors };
}

function open(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

describe('game WebSocket max payload', () => {
  test('a 2 MiB message closes the connection with code 1009', async () => {
    const { url, received, errors } = await startServer();
    const client = await open(url);
    const code = await new Promise<number>((resolve) => {
      client.on('error', () => { /* the server may drop the socket mid-send */ });
      client.once('close', (c: number) => resolve(c));
      client.send(Buffer.alloc(2 * 1024 * 1024, 'a'));
    });
    expect(code).toBe(1009);
    expect(received).toHaveLength(0);
    expect(errors).toHaveLength(1);
    expect(isOversizedMessageError(errors[0])).toBe(true);
  });

  test('a small message is still delivered', async () => {
    const { url, received } = await startServer();
    const client = await open(url);
    client.send(JSON.stringify({ type: 'join', name: 'alice' }));
    await expect.poll(() => received).toEqual([JSON.stringify({ type: 'join', name: 'alice' })]);
    client.close();
  });

  test('other errors are not treated as oversized messages', () => {
    expect(isOversizedMessageError(new Error('boom'))).toBe(false);
    expect(isOversizedMessageError(null)).toBe(false);
  });
});
