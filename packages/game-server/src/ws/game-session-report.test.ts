/**
 * @module game-session-report.test
 *
 * An exception thrown while the session handles a client message is reported
 * once, and the session handles it as before: it logs and keeps running.
 */

import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import { test, expect, vi } from 'vitest';
import { GameSession } from './game-session.js';
import { reportError } from '../telemetry.js';

const { TMP_HOME } = vi.hoisted(() => {
  const home = `${process.env.TMPDIR ?? '/tmp'}/meccg-session-report-test`;
  process.env.HOME = home;
  process.env.SAVE_DIR = `${home}/saves`;
  process.env.LOG_DIR = `${home}/logs`;
  delete process.env.JWT_SECRET;
  return { TMP_HOME: home };
});

vi.mock('../telemetry.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../telemetry.js')>()),
  reportError: vi.fn(),
}));

fs.rmSync(TMP_HOME, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP_HOME, 'logs'), { recursive: true });
fs.mkdirSync(path.join(TMP_HOME, '.meccg', 'logs', 'games'), { recursive: true });

class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  sent: string[] = [];
  send(data: string): void { this.sent.push(data); }
  close(): void { this.readyState = 3; this.emit('close'); }
}

test('a handler exception is reported once and the session keeps running', () => {
  const session = new GameSession({ playerNames: ['Alice', 'Bob'], onIdle: () => undefined });
  const boom = new Error('engine exploded');
  vi.spyOn(session as never as { handleMessage: () => void }, 'handleMessage').mockImplementation(() => { throw boom; });
  const ws = new FakeSocket();
  session.addConnection(ws as never);

  expect(() => ws.emit('message', Buffer.from(JSON.stringify({ type: 'save' })))).not.toThrow();

  expect(reportError).toHaveBeenCalledTimes(1);
  expect(reportError).toHaveBeenCalledWith(boom, 'handleMessage');
  // A malformed message is invalid user input: answered, not reported.
  ws.emit('message', Buffer.from('not json'));
  expect(ws.sent.some(s => s.includes('Invalid message format'))).toBe(true);
  expect(reportError).toHaveBeenCalledTimes(1);
});
