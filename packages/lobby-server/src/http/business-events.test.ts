/**
 * @module http/business-events.test
 *
 * Business events emitted by the HTTP handlers: one log record per successful
 * action, none for refused requests, and no personal data in any record.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { describe, test, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { logs } from '@opentelemetry/api';
import { InMemoryLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs';

process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-events-test-'));
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

const records = new InMemoryLogRecordExporter();
const provider = new LoggerProvider({ processors: [new SimpleLogRecordProcessor({ exporter: records })] });
let server: http.Server;
let base = '';
let alice = '';

beforeAll(async () => {
  logs.setGlobalLoggerProvider(provider);
  const { handleRequest } = await import('./routes.js');
  const { createPlayer } = await import('../players/store.js');
  const { signLobbyToken } = await import('../auth/jwt.js');
  createPlayer({ name: 'alice', email: 'alice@example.com', passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
  alice = `meccg-session=${signLobbyToken('alice')}`;
  server = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

beforeEach(() => { records.reset(); });

/** POST JSON and return the status. */
async function post(p: string, body: unknown, cookie?: string): Promise<number> {
  const res = await fetch(base + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  await res.arrayBuffer();
  return res.status;
}

describe('business events', () => {
  test('registration emits player.registered with no attributes and no personal data', async () => {
    expect(await post('/api/register', { name: 'Frodo Baggins', email: 'frodo@shire.example', password: 'longenoughpassword' })).toBe(201);
    const found = records.getFinishedLogRecords();
    expect(found).toHaveLength(1);
    expect(found[0].eventName).toBe('player.registered');
    expect(found[0].attributes).toEqual({});
    const text = JSON.stringify([found[0].body, found[0].attributes]).toLowerCase();
    expect(text).not.toContain('frodo');
    expect(text).not.toContain('shire');
  });

  test('an invalid registration emits nothing', async () => {
    expect(await post('/api/register', { name: 'x', email: 'x@example.com', password: 'longenoughpassword' })).toBe(400);
    expect(records.getFinishedLogRecords()).toEqual([]);
  });

  test('saving a deck emits deck.saved with the card count only', async () => {
    const deck = {
      id: 'secret-deck-id', name: 'Secret Deck Name', alignment: 'hero',
      pool: [{ name: 'A', card: null, qty: 1 }],
      deck: { characters: [{ name: 'B', card: null, qty: 2 }], hazards: [{ name: 'C', card: null, qty: 3 }], resources: [] },
      sites: [{ name: 'D', card: null, qty: 4 }], sideboard: [],
    };
    expect(await post('/api/my-decks', deck, alice)).toBe(201);
    const found = records.getFinishedLogRecords();
    expect(found).toHaveLength(1);
    expect(found[0].eventName).toBe('deck.saved');
    expect(found[0].attributes).toEqual({ 'deck.card_count': 10 });
    expect(JSON.stringify(found[0]).includes('secret')).toBe(false);
  });

  test('a refused deck save emits nothing', async () => {
    expect(await post('/api/my-decks', { name: 'no id' }, alice)).toBe(400);
    expect(records.getFinishedLogRecords()).toEqual([]);
  });
});
