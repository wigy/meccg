/**
 * @module http/body-limit.test
 *
 * Request body size limit: `readBody` stops reading once a body passes
 * `MAX_BODY_BYTES`, and the routes answer such a request with a 413 (without
 * reporting it as a crash) while the server keeps serving other requests.
 *
 * Same setup as `routes.test.ts`: a real HTTP server around `handleRequest`,
 * with HOME pointed at a throwaway directory before `routes.ts` is imported.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import { PassThrough } from 'stream';
import type { AddressInfo } from 'net';
import { describe, test, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

const { reportError } = vi.hoisted(() => ({ reportError: vi.fn() }));
vi.mock('../telemetry.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../telemetry.js')>(),
  reportError,
}));

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-body-limit-test-'));
process.env.HOME = home;
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

let server: http.Server;
let port = 0;
/** Server-side sockets, in the order they connected. */
const serverSockets: import('net').Socket[] = [];

beforeAll(async () => {
  const { handleRequest } = await import('./routes.js');
  const { createPlayer } = await import('../players/store.js');
  const { hashPassword } = await import('../auth/password.js');
  server = http.createServer((req, res) => { void handleRequest(req, res); });
  server.on('connection', (socket) => { serverSockets.push(socket); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  port = (server.address() as AddressInfo).port;
  createPlayer({ name: 'alice', email: 'alice@example.com', passwordHash: await hashPassword('right-password'), createdAt: '2026-01-01T00:00:00.000Z' });
});

afterAll(() => {
  server.close();
  fs.rmSync(home, { recursive: true, force: true });
});

beforeEach(() => { reportError.mockClear(); });

/**
 * POST `body` and resolve with the response status and body. Write errors
 * after the response (the server drops the socket once it has answered) are
 * ignored.
 */
function post(urlPath: string, body: Buffer | string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    let answered = false;
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      answered = true;
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() }));
      res.on('error', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', (err) => { if (!answered) reject(err); });
    req.end(body);
  });
}

describe('readBody', () => {
  test('rejects with BodyTooLargeError once the limit is passed', async () => {
    const { readBody, BodyTooLargeError } = await import('./routes.js');
    const stream = new PassThrough();
    const read = readBody(stream as unknown as http.IncomingMessage, 10);
    stream.write(Buffer.alloc(6, 'a'));
    stream.write(Buffer.alloc(5, 'a'));
    await expect(read).rejects.toBeInstanceOf(BodyTooLargeError);
  });

  test('does not report the aborted error that follows a too-large body', async () => {
    const { readBody, BodyTooLargeError } = await import('./routes.js');
    const stream = new PassThrough();
    const read = readBody(stream as unknown as http.IncomingMessage, 10);
    stream.write(Buffer.alloc(11, 'a'));
    await expect(read).rejects.toBeInstanceOf(BodyTooLargeError);
    // What Node emits when the 413 answer destroys the unfinished request.
    stream.emit('error', Object.assign(new Error('aborted'), { code: 'ECONNRESET' }));
    expect(reportError).not.toHaveBeenCalled();
  });

  test('reports other read errors', async () => {
    const { readBody } = await import('./routes.js');
    const stream = new PassThrough();
    const read = readBody(stream as unknown as http.IncomingMessage);
    stream.emit('error', new Error('boom'));
    await expect(read).rejects.toThrow('boom');
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  test('resolves normally just below the limit', async () => {
    const { readBody, MAX_BODY_BYTES } = await import('./routes.js');
    const stream = new PassThrough();
    const read = readBody(stream as unknown as http.IncomingMessage);
    stream.end(Buffer.alloc(MAX_BODY_BYTES, 'a'));
    expect((await read).length).toBe(MAX_BODY_BYTES);
  });
});

describe('request body limit', () => {
  test('a 2 MiB login body answers 413 and the server keeps serving', async () => {
    const res = await post('/api/login', Buffer.alloc(2 * 1024 * 1024, 'a'));
    expect(res.status).toBe(413);
    expect(JSON.parse(res.body)).toEqual({ error: 'Request body too large' });

    // Wait until the server has dropped the socket of the unfinished body, and
    // the request's 'aborted' error has fired, before checking nothing was reported.
    const socket = serverSockets[serverSockets.length - 1];
    if (!socket.destroyed) await new Promise(resolve => socket.once('close', resolve));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(socket.destroyed).toBe(true);
    expect(reportError).not.toHaveBeenCalled();

    const models = await fetch(`http://127.0.0.1:${port}/api/models`);
    expect(models.status).toBe(200);
  });

  test('a 10 KB JSON login body with wrong credentials still answers 401', async () => {
    const body = JSON.stringify({ name: 'alice', password: 'wrong-password', padding: 'x'.repeat(10 * 1024) });
    const res = await post('/api/login', body);
    expect(res.status).toBe(401);
  });
});
