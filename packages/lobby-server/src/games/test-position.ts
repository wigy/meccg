/**
 * @module games/test-position
 *
 * The test API's work (`POST /api/test/position`, test servers only): a tester
 * describes a position, and it becomes the saved game that they and the named
 * opponent continue the next time they play each other.
 */

import { buildPosition, parsePosition } from '@meccg/shared';
import { isPlayerInGame, replaceSave } from '../lobby/lobby.js';
import { lobbyLog } from '../lobby-log.js';
import { findPlayer } from '../players/store.js';

/** Opponents that aren't accounts, by the name testers use. */
const SERVER_OPPONENTS: Readonly<Record<string, { readonly name: string; readonly start: string }>> = {
  'pseudo-ai': { name: 'AI-Pseudo', start: 'Pick any deck of yours and any stock AI deck (not Random) in the lobby, then press "Play vs Pseudo-AI" and Continue: you play both sides.' },
  'heuristic-ai': { name: 'AI-Heuristic', start: 'Pick any deck of yours in the lobby, then press "Play vs Heuristic-AI" and Continue.' },
};

/** Store the position in `raw` for `player`. Returns the HTTP status and reply. */
export function prepareTestPosition(player: string, raw: unknown): { readonly status: number; readonly body: object } {
  const { against = 'pseudo-ai', ...position } = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const server = typeof against === 'string' && Object.hasOwn(SERVER_OPPONENTS, against) ? SERVER_OPPONENTS[against] : undefined;
  const account = typeof against === 'string' && !server ? findPlayer(against) : null;
  const opponent = server?.name ?? account?.name;
  if (!opponent || opponent.toLowerCase() === player.toLowerCase()) {
    return { status: 400, body: { error: `against: must be ${Object.keys(SERVER_OPPONENTS).join(', ')} or another player's name` } };
  }
  const parsed = parsePosition(position);
  if ('problems' in parsed) return { status: 400, body: { error: 'The position is not usable', problems: parsed.problems } };
  // A running game writes its save as it ends, over this one.
  if (isPlayerInGame(player) || (account && isPlayerInGame(account.name))) {
    return { status: 409, body: { error: 'Stop the running game first' } };
  }
  replaceSave(player, opponent, buildPosition(parsed.position, [player, opponent]));
  lobbyLog.log('test-position', { player, opponent });
  return { status: 200, body: { opponent, next: server?.start ?? `Pick any deck for both players in the lobby, challenge ${opponent} and accept it there.` } };
}
