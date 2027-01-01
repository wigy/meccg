/**
 * @module auth/login-throttle.test
 *
 * The per-account failed-login limit, driven with an injected clock.
 */

import { describe, test, expect } from 'vitest';
import { isLoginBlocked, recordLoginFailure, clearLoginFailures, MAX_LOGIN_FAILURES, LOGIN_WINDOW_MS } from './login-throttle.js';

const T0 = 1_000_000;

function fail(name: string, times: number, now = T0): boolean[] {
  return Array.from({ length: times }, () => recordLoginFailure(name, now));
}

describe('login throttle', () => {
  test('nine failures do not block; the tenth blocks and returns the time left', () => {
    expect(MAX_LOGIN_FAILURES).toBe(10);
    expect(fail('nine', 9).some(Boolean)).toBe(false);
    expect(isLoginBlocked('nine', T0)).toBeNull();

    expect(recordLoginFailure('nine', T0 + 1000)).toBe(true);
    expect(isLoginBlocked('nine', T0 + 1000)).toBe(LOGIN_WINDOW_MS - 1000);
    expect(isLoginBlocked('nine', T0 + 60_000)).toBe(LOGIN_WINDOW_MS - 60_000);
  });

  test('the block is reported once per window', () => {
    const blocks = fail('once', 15).filter(Boolean);
    expect(blocks).toHaveLength(1);
  });

  test('the block ends after LOGIN_WINDOW_MS', () => {
    fail('window', 10);
    expect(isLoginBlocked('window', T0 + LOGIN_WINDOW_MS - 1)).toBe(1);
    expect(isLoginBlocked('window', T0 + LOGIN_WINDOW_MS)).toBeNull();
    // A new window starts from scratch.
    expect(fail('window', 9, T0 + LOGIN_WINDOW_MS).some(Boolean)).toBe(false);
    expect(isLoginBlocked('window', T0 + LOGIN_WINDOW_MS)).toBeNull();
  });

  test('failures older than the window start a new window', () => {
    fail('old', 9);
    recordLoginFailure('old', T0 + LOGIN_WINDOW_MS);
    expect(isLoginBlocked('old', T0 + LOGIN_WINDOW_MS)).toBeNull();
  });

  test('clearLoginFailures unblocks', () => {
    fail('cleared', 10);
    expect(isLoginBlocked('cleared', T0)).not.toBeNull();
    clearLoginFailures('cleared');
    expect(isLoginBlocked('cleared', T0)).toBeNull();
  });

  test('names are matched case-insensitively', () => {
    fail('Bob', 5);
    fail('BOB', 5);
    expect(isLoginBlocked('bob', T0)).not.toBeNull();
    clearLoginFailures('bOb');
    expect(isLoginBlocked('Bob', T0)).toBeNull();
  });

  test('every spelling that reaches the same account shares one counter', () => {
    fail('John Doe', 4);
    fail('john_doe', 3);
    fail('John.Doe', 3);
    expect(isLoginBlocked('JOHN-DOE', T0)).not.toBeNull();
    clearLoginFailures('john doe');
    expect(isLoginBlocked('John_Doe', T0)).toBeNull();
  });
});
