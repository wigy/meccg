/**
 * @module games/test-position
 *
 * The test API's work (`POST /api/test/position` and `POST /api/test/state`,
 * test servers only): a tester describes a position, or sends the state from a
 * bug report, and it becomes the saved game that they and the named opponent
 * continue the next time they play each other.
 */

import { buildPosition, buildReportedGame, parsePosition, type PlayerId } from '@meccg/shared';
import { isPlayerInGame, replaceSave } from '../lobby/lobby.js';
import { lobbyLog } from '../lobby-log.js';
import { findPlayer } from '../players/store.js';

/** Opponents that aren't accounts, by the name testers use. */
const SERVER_OPPONENTS: Readonly<Record<string, { readonly name: string; readonly start: string }>> = {
  'pseudo-ai': { name: 'AI-Pseudo', start: 'Pick any deck of yours and any stock AI deck (not Random) in the lobby, then press "Play vs Pseudo-AI" and Continue: you play both sides.' },
  'heuristic-ai': { name: 'AI-Heuristic', start: 'Pick any deck of yours in the lobby, then press "Play vs Heuristic-AI" and Continue.' },
};

interface Reply { readonly status: number; readonly body: object }

/**
 * Store the save `build` makes as the next game of `player` against `against`.
 * `build` gets both names and returns the save, or the refusal's body.
 */
function store(
  player: string, against: unknown,
  build: (names: readonly [string, string]) => { readonly save: object } | { readonly refusal: object },
): Reply {
  const server = typeof against === 'string' && Object.hasOwn(SERVER_OPPONENTS, against) ? SERVER_OPPONENTS[against] : undefined;
  const account = typeof against === 'string' && !server ? findPlayer(against) : null;
  const opponent = server?.name ?? account?.name;
  if (!opponent || opponent.toLowerCase() === player.toLowerCase()) {
    return { status: 400, body: { error: `against: must be ${Object.keys(SERVER_OPPONENTS).join(', ')} or another player's name` } };
  }
  const built = build([player, opponent]);
  if ('refusal' in built) return { status: 400, body: built.refusal };
  // A running game writes its save as it ends, over this one.
  if (isPlayerInGame(player) || (account && isPlayerInGame(account.name))) {
    return { status: 409, body: { error: 'Stop the running game first' } };
  }
  replaceSave(player, opponent, built.save);
  lobbyLog.log('test-position', { player, opponent });
  return { status: 200, body: { opponent, next: server?.start ?? `Pick any deck for both players in the lobby, challenge ${opponent} and accept it there.` } };
}

/** Store the position in `raw` for `player`. Returns the HTTP status and reply. */
export function prepareTestPosition(player: string, raw: unknown): Reply {
  const { against = 'pseudo-ai', ...position } = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return store(player, against, (names) => {
    const parsed = parsePosition(position);
    if ('problems' in parsed) return { refusal: { error: 'The position is not usable', problems: parsed.problems } };
    return { save: buildPosition(parsed.position, names) };
  });
}

/**
 * Store the state of a bug report (a `state-<sequence>.json` file) for
 * `player`, who takes the seat `as`.
 */
export function prepareReportedState(player: string, against: string, as: string, raw: unknown): Reply {
  return store(player, against, (names) => {
    const built = buildReportedGame(raw, as as PlayerId, names);
    return 'problem' in built ? { refusal: { error: built.problem } } : built;
  });
}
