/**
 * @module scenarios/reported-state
 *
 * Game states as bug reports carry them. {@link nameCards} makes a recorded
 * state readable: each card becomes `instance definition name`. The change is
 * reversible, so a tester can load the same file and play on from the reported
 * moment ({@link buildReportedGame}).
 */

import type { PlayerId } from '../types/common.js';
import type { GameState } from '../types/state.js';
import { Phase } from '../types/index.js';
import { computeLegalActions } from '../engine/legal-actions/index.js';
import { recomputeDerived } from '../engine/recompute-derived.js';
import { cardPool } from './build.js';
import type { TestPositionSave } from './position.js';

/**
 * Holds the label of a card that has more fields than its ids. Not `card`,
 * which states use themselves (a chain entry has its card there).
 */
const LABEL_KEY = 'cardIs';

/** `p1-8 tw-156 Gandalf`; the name is missing for a card nobody knows. */
const LABEL = /^(p\d+-\d+) ([a-z]+-\d+\w*)( .*)?$/;

/** Replace card references in a state by `instance definition name`. */
export function nameCards(value: unknown, name: (definitionId: string) => string): unknown {
  if (Array.isArray(value)) return value.map(v => nameCards(v, name));
  if (value === null || typeof value !== 'object') return value;
  const { instanceId, definitionId, ...rest } = value as Record<string, unknown>;
  if (typeof instanceId === 'string' && typeof definitionId === 'string') {
    const label = `${instanceId} ${definitionId} ${name(definitionId)}`.trimEnd();
    // An id of another form could not be read back: keep the card as it is.
    if (LABEL.test(label)) {
      if (Object.keys(rest).length === 0) return label;
      return { [LABEL_KEY]: label, ...(nameCards(rest, name) as object) };
    }
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, nameCards(v, name)]));
}

/** The state that {@link nameCards} made `value` from. */
export function unnameCards(value: unknown): unknown {
  if (typeof value === 'string') {
    const m = LABEL.exec(value);
    return m ? { instanceId: m[1], definitionId: m[2] } : value;
  }
  if (Array.isArray(value)) return value.map(unnameCards);
  if (value === null || typeof value !== 'object') return value;
  const { [LABEL_KEY]: label, ...rest } = value as Record<string, unknown>;
  const card = typeof label === 'string' ? unnameCards(label) as object : {};
  return { ...card, ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, unnameCards(v)])) };
}

/** Every definition id of the cards in a state. */
function definitionIds(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach(v => definitionIds(v, into));
  else if (value !== null && typeof value === 'object') {
    const { instanceId, definitionId } = value as Record<string, unknown>;
    if (typeof instanceId === 'string' && typeof definitionId === 'string') into.add(definitionId);
    Object.values(value).forEach(v => definitionIds(v, into));
  }
  return into;
}

/**
 * Build a save from the state in a bug report, for two players by name; the
 * first one takes the seat `as`. Reports a problem when this version of the
 * game can't go on from the state, for instance because it was recorded by an
 * older one.
 */
export function buildReportedGame(
  raw: unknown, as: PlayerId, names: readonly [string, string],
): { readonly save: TestPositionSave } | { readonly problem: string } {
  const read = unnameCards(raw) as Partial<GameState> | null;
  if (typeof read !== 'object' || read === null || !Array.isArray(read.players) || read.players.length !== 2 || !read.phaseState) {
    return { problem: 'not a game state: send a state-<sequence>.json file as it is' };
  }
  const seat = read.players.findIndex(p => p?.id === as);
  if (seat < 0) return { problem: `as: must be one of ${read.players.map(p => String(p?.id)).join(', ')}` };
  if (read.phaseState.phase === Phase.GameOver) return { problem: 'the game is over in this state: use an earlier one' };
  if (read.phaseState.phase === Phase.Setup && read.stateSeq === 0) return { problem: 'the game has not begun in this state: use a later one' };
  const pool = cardPool();
  const unknown = [...definitionIds(read)].filter(id => !Object.hasOwn(pool, id));
  if (unknown.length > 0) return { problem: `this version of the game has no card ${unknown.slice(0, 5).join(', ')}` };

  const seatNames = seat === 0 ? names : [names[1], names[0]];
  const gameId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const state = recomputeDerived({
      ...read as GameState,
      gameId,
      cheated: true,
      players: [{ ...read.players[0], name: seatNames[0] }, { ...read.players[1], name: seatNames[1] }],
      cardPool: pool,
    });
    for (const p of state.players) computeLegalActions(state, p.id);
    const { cardPool: _pool, ...saved } = state;
    return { save: { state: saved, nameToPlayerId: Object.fromEntries(state.players.map(p => [p.name.toLowerCase(), p.id as string])) } };
  } catch (err) {
    // expected-input: a state from another version of the game; the tester is told.
    return { problem: `this version of the game can't go on from the state: ${err instanceof Error ? err.message : String(err)}` };
  }
}
