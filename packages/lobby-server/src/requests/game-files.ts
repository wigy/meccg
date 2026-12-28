/**
 * @module requests/game-files
 *
 * The parts of a recorded game that go with a bug report: whoever looks into
 * it can't reach the server's game logs, and a whole log is tens of megabytes
 * with one enormous line per state.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { CardDefinition, ReplayFrameMeta } from '@meccg/shared';
import { gameLogDir, loadRecordedFrames, loadRecordedState } from '../games/replay.js';
import { neutralError, reportError } from '../telemetry.js';

/** A named text file sent along with a request. */
export interface Attachment {
  readonly name: string;
  readonly content: string;
}

/** The instance and card tables the game server writes next to a game's log. */
interface CardsFile {
  readonly instances?: Readonly<Record<string, string>>;
  readonly cards?: Readonly<Record<string, CardDefinition>>;
}

/** States sent before the reported one, and after it. */
const STATES_BEFORE = 5;
const STATES_AFTER = 1;

/** Steps listed in `actions.txt`, the latest ones of a very long game. */
const MAX_ACTIONS = 5000;

/** Upper bound of all files together; Shipwerk takes 6 MB. */
const MAX_BYTES = 5_000_000;

/** One step of the game as a line of `actions.txt`. */
function actionLine(f: ReplayFrameMeta): string {
  const where = [f.phase, f.step].filter(Boolean).join('/');
  return `${f.seq} turn ${f.turn ?? '-'} ${where} active=${f.activePlayer ?? '-'} ${f.reason ?? ''} ${f.action ? JSON.stringify(f.action) : ''}`.trimEnd();
}

/** Replace card references in a state by `instance definition name`. */
function nameCards(value: unknown, name: (definitionId: string) => string): unknown {
  if (Array.isArray(value)) return value.map(v => nameCards(v, name));
  if (value === null || typeof value !== 'object') return value;
  const card = value as Record<string, unknown>;
  const { instanceId, definitionId, ...rest } = card;
  if (typeof instanceId === 'string' && typeof definitionId === 'string') {
    const label = `${instanceId} ${definitionId} ${name(definitionId)}`.trimEnd();
    if (Object.keys(rest).length === 0) return label;
    return { card: label, ...(nameCards(rest, name) as object) };
  }
  return Object.fromEntries(Object.entries(card).map(([k, v]) => [k, nameCards(v, name)]));
}

/**
 * The files of a game around state `seq` (the last state without one). Empty
 * when the game has no log.
 */
export function gameFiles(gameId: string, seq: number | null): Attachment[] {
  const frames = loadRecordedFrames(gameId);
  if (!frames || frames.length === 0) return [];
  // Sequence numbers repeat after an undo: the latest is what the player saw.
  const reported = seq === null ? frames.length - 1 : frames.map(f => f.seq).lastIndexOf(seq);

  let table: CardsFile = {};
  try {
    table = JSON.parse(fs.readFileSync(path.join(gameLogDir(), `${gameId}-cards.json`), 'utf-8')) as CardsFile;
  } catch (err) {
    // expected: old or cut-off games have no cards file; any other error is reported.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') reportError(neutralError(err), 'game-files-cards');
    // An old or cut-off game: the states still tell the definition ids.
  }
  const cards = table.cards ?? {};
  const name = (definitionId: string): string => cards[definitionId]?.name ?? '';

  const files: Attachment[] = [{ name: 'actions.txt', content: frames.slice(-MAX_ACTIONS).map(actionLine).join('\n') + '\n' }];
  if (Object.keys(table).length > 0) {
    const instances = Object.fromEntries(Object.entries(table.instances ?? {}).map(([id, def]) => [id, `${def} ${name(def)}`.trimEnd()]));
    files.push({ name: 'cards.json', content: JSON.stringify({ instances, cards }, null, 1) });
  }
  if (reported >= 0) {
    // The reported state first, so that the size limit drops the farthest.
    const order = [reported];
    for (let i = 1; i <= STATES_AFTER; i++) order.push(reported + i);
    for (let i = 1; i <= STATES_BEFORE; i++) order.push(reported - i);
    let bytes = files.reduce((sum, f) => sum + Buffer.byteLength(f.content), 0);
    const names = new Set<string>();
    for (const index of order) {
      const file = `state-${frames[index]?.seq}.json`;
      const state = index in frames && !names.has(file) ? loadRecordedState(gameId, index) : null;
      if (!state) continue;
      const content = JSON.stringify(nameCards(state, name), null, 1);
      bytes += Buffer.byteLength(content);
      if (bytes > MAX_BYTES) break;
      names.add(file);
      files.push({ name: file, content });
    }
  }
  return files;
}
