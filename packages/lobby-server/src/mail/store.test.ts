/**
 * @module mail/store.test
 *
 * Regression tests for mail folder listings. `listInbox` and `listSent` used
 * to parse every file inside one try/catch, so a single malformed mail file
 * threw and the catch returned `[]`: one corrupt message emptied the whole
 * inbox or sent list, while `countUnread` (which skipped bad files one by
 * one) still reported unread mail the player could not see. Listings now go
 * through json-store's `readJsonDir`, which skips bad files individually.
 */

import { describe, test, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

// config.ts reads PLAYERS_DIR once at import time, so the redirect must run
// before the store import below (same pattern as peek-message.test.ts).
const { TMP } = vi.hoisted(() => {
  const dir = `${process.env.TMPDIR ?? '/tmp'}/meccg-mail-store-test`;
  process.env.PLAYERS_DIR = dir;
  return { TMP: dir };
});

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

import { sendMail, listInbox, listSent, countUnread } from './store.js';

describe('mail folder listings', () => {
  test('a malformed mail file is skipped instead of emptying the inbox and sent list', () => {
    const id = sendMail(['reader'], {
      from: 'writer',
      sender: 'player',
      topic: 'announcement',
      subject: 'Hello',
      body: 'hi',
      keywords: {},
      sentBy: 'writer',
    });
    fs.writeFileSync(path.join(TMP, 'reader', 'mail', 'inbox', 'broken.json'), '{ not json');
    fs.writeFileSync(path.join(TMP, 'writer', 'mail', 'sent', 'broken.json'), '');

    expect(listInbox('reader').map(m => m.id)).toEqual([id]);
    expect(listSent('writer').map(m => m.id)).toEqual([id]);
    expect(countUnread('reader')).toBe(1);
  });

  test('a legacy mail file without updatedAt is listed with updatedAt = timestamp', () => {
    const dir = path.join(TMP, 'legacy', 'mail', 'inbox');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'old.json'), JSON.stringify({
      id: 'old',
      status: 'read',
      from: 'admin',
      sender: 'server',
      topic: 'announcement',
      body: 'old mail',
      timestamp: '2025-01-01T00:00:00.000Z',
      subject: 'Old',
      keywords: {},
      recipients: ['legacy'],
    }));

    expect(listInbox('legacy').map(m => [m.id, m.updatedAt])).toEqual([['old', '2025-01-01T00:00:00.000Z']]);
  });
});
