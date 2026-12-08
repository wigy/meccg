/**
 * @module players/types
 *
 * Data types for player account records stored on disk.
 */

import type { PlayerAccount } from '@meccg/shared';

/**
 * A registered player account, serialized as JSON in ~/.meccg/players/.
 * The wire-safe fields live in {@link PlayerAccount}; only the hash is
 * server-only.
 */
export interface PlayerRecord extends PlayerAccount {
  /** bcrypt password hash. */
  readonly passwordHash: string;
}
