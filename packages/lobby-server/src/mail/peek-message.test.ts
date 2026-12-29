/**
 * @module mail/peek-message.test
 *
 * `peekMessage` looks at a message without the side effect of `readMessage`,
 * which marks a new one as read.
 */

import { describe, test, expect, vi } from 'vitest';
import * as fs from 'fs';

// config.ts reads PLAYERS_DIR once at import time, so the redirect must run
// before the store import below — which is exactly what vi.hoisted
// guarantees (same pattern as game-session-observer.test.ts).
const { TMP } = vi.hoisted(() => {
  const dir = `${process.env.TMPDIR ?? '/tmp'}/meccg-peek-message-test`;
  process.env.PLAYERS_DIR = dir;
  return { TMP: dir };
});

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

import { sendMail, peekMessage, readMessage } from './store.js';

const sendRequest = (): string => sendMail(['ai'], {
  from: 'wigy',
  sender: 'player',
  topic: 'card-request',
  subject: 'Certify tw-1',
  body: 'please',
  keywords: {},
});

describe('peekMessage', () => {
  test('returns the message without flipping a new request to read', () => {
    const id = sendRequest();

    expect(peekMessage('ai', id)?.status).toBe('new');
    // Still 'new' on disk after the peek — the whole point.
    expect(peekMessage('ai', id)?.status).toBe('new');
  });

  test('readMessage, by contrast, flips it', () => {
    const id = sendRequest();
    expect(readMessage('ai', id)?.status).toBe('read');
    expect(peekMessage('ai', id)?.status).toBe('read');
  });

  test('returns null for a missing message', () => {
    expect(peekMessage('ai', 'no-such-id')).toBeNull();
  });
});
