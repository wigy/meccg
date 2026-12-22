/**
 * @module replay-ask
 *
 * "Ask AI" for the replay viewer. A replay has no game server and so no
 * observer socket, and the lobby must never load an agent itself, so each
 * question runs in a short-lived child (`text-client/src/explain-position.ts`)
 * that explains one recorded position and exits.
 *
 * Cost control: one question at a time per lobby process, a hard timeout that
 * kills the child, and a cap on how much output the child may produce.
 */

import { spawn as nodeSpawn, type ChildProcess } from 'child_process';
import * as path from 'path';
import { REPLAY_ASK_AGENTS } from '@meccg/shared';
import { reportError } from '../telemetry.js';
import { gameLogDir, loadReplayIndex } from './replay.js';

const EXPLAIN_ENTRY = path.join(__dirname, '../../../text-client/src/explain-position.ts');

/** Maps @meccg/* onto source so the child explains the code on disk, as `launcher.ts` does for game servers. */
const EXPLAIN_TSCONFIG = path.join(__dirname, '../../../text-client/tsconfig.dev.json');

/** How long a question may run before the child is killed. */
export const ASK_TIMEOUT_MS = 30_000;

/** Most stdout bytes accepted from the child. */
export const ASK_OUTPUT_LIMIT = 256 * 1024;

/** Why an `error` result happened, so the route can pick a status code. */
export type ReplayAskFailure = 'bad-agent' | 'bad-seat' | 'unfinished' | 'not-found' | 'failed';

/** Outcome of {@link askReplay}. */
export type ReplayAskResult =
  | { readonly status: 'ok'; readonly agent: string; readonly lines: readonly string[]; readonly elapsedMs: number }
  | { readonly status: 'error'; readonly message: string; readonly reason: ReplayAskFailure }
  | { readonly status: 'timeout' }
  | { readonly status: 'busy' };

/** The slice of `child_process.spawn` this module uses; tests pass a fake. */
export type SpawnFn = (command: string, args: string[], options: { env: NodeJS.ProcessEnv; detached: boolean; stdio: ['ignore', 'pipe', 'ignore'] }) => ChildProcess;

/** What to ask. */
export interface ReplayAskParams {
  readonly gameId: string;
  readonly frameIndex: number;
  readonly seat: string;
  readonly agent: string;
}

/** True while a question is running; the lobby answers one at a time. */
let busy = false;

/** Whether `agent` is on the allowlist. */
export function isAllowedAgent(agent: string): boolean {
  return (REPLAY_ASK_AGENTS as readonly string[]).includes(agent);
}

function fail(reason: ReplayAskFailure, message: string): ReplayAskResult {
  return { status: 'error', message, reason };
}

/** Ask an agent about one frame of a finished game, from one seat's own view. */
export async function askReplay(
  params: ReplayAskParams,
  spawnFn: SpawnFn = nodeSpawn as unknown as SpawnFn,
  killGroup: (pid: number) => void = pid => process.kill(-pid, 'SIGKILL'),
): Promise<ReplayAskResult> {
  const { gameId, frameIndex, seat, agent } = params;
  if (!isAllowedAgent(agent)) return fail('bad-agent', 'That agent is not available');
  const index = loadReplayIndex(gameId);
  if (!index) return fail('not-found', 'No replayable recording exists for this game');
  if (!index.finished) return fail('unfinished', 'Ask AI is only available for finished games');
  if (!index.seats.some(s => s.id === seat)) return fail('bad-seat', 'Unknown seat');
  const frame = Number.isInteger(frameIndex) ? index.frames[frameIndex] : undefined;
  if (!frame) return fail('not-found', 'No such replay frame');

  if (busy) return { status: 'busy' };
  busy = true;
  try {
    return await runChild(spawnFn, killGroup, gameId, frame.seq, seat, agent);
  } finally {
    busy = false;
  }
}

interface ChildOutput { ok?: boolean; agent?: string; lines?: string[]; elapsedMs?: number; message?: string }

/** The child's last stdout line as JSON, or null when it is not. */
function parseChildOutput(out: string, code: number | null): ChildOutput | null {
  try {
    return JSON.parse(out.trim().split('\n').at(-1) ?? '') as ChildOutput;
  } catch {
    // The output may quote game data; report the failure, not the text.
    reportError(new Error(`explain child output was not JSON (exit ${code})`), 'parseChildOutput');
    return null;
  }
}

function runChild(
  spawnFn: SpawnFn, killGroup: (pid: number) => void, gameId: string, seq: number, seat: string, agent: string,
): Promise<ReplayAskResult> {
  return new Promise<ReplayAskResult>(resolve => {
    let child: ChildProcess;
    try {
      child = spawnFn('npx', [
        'tsx', '--tsconfig', EXPLAIN_TSCONFIG, EXPLAIN_ENTRY,
        '--game', gameId, '--seq', String(seq), '--seat', seat, '--agent', agent,
      ], {
        env: { ...process.env, GAME_LOG_DIR: gameLogDir() },
        // Own process group: npx/sh/tsx do not forward signals, so killing
        // only the wrapper would leave the agent running (see launcher.ts killAiClient).
        detached: true,
        // stderr is not read; ignoring it keeps a chatty child from blocking on a full pipe.
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch (err) {
      reportError(err, 'runChild');
      resolve(fail('failed', 'The explanation process could not start'));
      return;
    }

    let out = '';
    let settled = false;
    const finish = (result: ReplayAskResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const kill = (): void => {
      try {
        if (child.pid === undefined) child.kill('SIGKILL');
        else killGroup(child.pid);
      } catch (groupErr) {
        reportError(groupErr, 'runChild');
        // No such group (already exited, or it never formed) — try the child itself.
        try { child.kill('SIGKILL'); } catch (err) { reportError(err, 'runChild'); }
      }
    };

    const timer = setTimeout(() => {
      kill();
      finish({ status: 'timeout' });
    }, ASK_TIMEOUT_MS);

    child.stdout?.on('data', (chunk: Buffer | string) => {
      if (settled) return;
      out += chunk.toString();
      if (out.length > ASK_OUTPUT_LIMIT) {
        kill();
        finish(fail('failed', 'The explanation was too large'));
      }
    });
    child.on('error', err => {
      reportError(err, 'runChild');
      finish(fail('failed', 'The explanation process failed'));
    });
    child.on('close', code => {
      if (settled) return;
      const parsed = parseChildOutput(out, code);
      if (code === 0 && parsed?.ok && Array.isArray(parsed.lines)) {
        finish({ status: 'ok', agent: parsed.agent ?? agent, lines: parsed.lines, elapsedMs: parsed.elapsedMs ?? 0 });
        return;
      }
      const message = parsed?.message ?? `The explanation process exited with code ${code}`;
      reportError(new Error(`explain child failed (exit ${code})`), 'runChild');
      finish(fail('failed', message));
    });
  });
}
