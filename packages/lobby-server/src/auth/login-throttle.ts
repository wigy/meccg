/**
 * @module auth/login-throttle
 *
 * Per-account limit on failed logins, against online password guessing.
 * After {@link MAX_LOGIN_FAILURES} failures within {@link LOGIN_WINDOW_MS}
 * of the first one, logins for that name are refused until the window ends.
 *
 * Counted per lowercase account name only, not per IP address: behind a
 * reverse proxy every client may share one address. The state is in memory
 * and lost on restart.
 */

/** Failed logins allowed in one window before the name is blocked. */
export const MAX_LOGIN_FAILURES = 10;

/** Length of a failure window, counted from its first failure. */
export const LOGIN_WINDOW_MS = 15 * 60_000;

/** Above this many entries, each recorded failure sweeps expired ones. */
const SWEEP_THRESHOLD = 10_000;

interface FailureWindow {
  failures: number;
  windowStart: number;
}

const failuresByName = new Map<string, FailureWindow>();

function key(name: string): string {
  return name.toLowerCase();
}

function expired(entry: FailureWindow, now: number): boolean {
  return now - entry.windowStart >= LOGIN_WINDOW_MS;
}

/** The window of `name`, or undefined (dropping it) when it has expired. */
function currentWindow(k: string, now: number): FailureWindow | undefined {
  const entry = failuresByName.get(k);
  if (entry && expired(entry, now)) {
    failuresByName.delete(k);
    return undefined;
  }
  return entry;
}

/** Milliseconds until `name` may log in again, or null when it is not blocked. */
export function isLoginBlocked(name: string, now = Date.now()): number | null {
  const entry = currentWindow(key(name), now);
  if (!entry || entry.failures < MAX_LOGIN_FAILURES) return null;
  return entry.windowStart + LOGIN_WINDOW_MS - now;
}

/**
 * Count a failed login for `name`, starting a new window when the old one has
 * expired. Returns true when this failure blocks the name, which happens once
 * per window.
 */
export function recordLoginFailure(name: string, now = Date.now()): boolean {
  if (failuresByName.size > SWEEP_THRESHOLD) {
    for (const [k, entry] of failuresByName) {
      if (expired(entry, now)) failuresByName.delete(k);
    }
  }
  const k = key(name);
  const entry = currentWindow(k, now);
  if (!entry) {
    failuresByName.set(k, { failures: 1, windowStart: now });
    return false;
  }
  entry.failures++;
  return entry.failures === MAX_LOGIN_FAILURES;
}

/** Forget the failures of `name`, after a successful login or password reset. */
export function clearLoginFailures(name: string): void {
  failuresByName.delete(key(name));
}
