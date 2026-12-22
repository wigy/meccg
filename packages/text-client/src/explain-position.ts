/**
 * @module explain-position
 *
 * One-shot explain process for the replay viewer's Ask AI control
 * (follow-up of `specs/2026-08-17-ask-ai-observer.md`). The lobby spawns this
 * per question so the agent never runs inside the lobby process.
 *
 * Usage: `--game <id> --seq <n> --seat <id> --agent <spec>`. Prints one JSON
 * line, `{ ok: true, agent, lines, elapsedMs }` or `{ ok: false, message }`,
 * and exits 1 on failure. The explanation uses the seat's own projected view.
 */

import * as path from 'path';
import { loadCardPool, setEngineConsoleLog } from '@meccg/shared';
import type { PlayerId } from '@meccg/shared';
import { explainDecision, findGameLogRecord, resolveAgent } from '@meccg/sim';

/** Parsed command line. */
export interface ExplainArgs {
  readonly game: string;
  readonly seq: number;
  readonly seat: string;
  readonly agent: string;
}

/** The one line printed on stdout. */
export type ExplainOutcome =
  | { readonly ok: true; readonly agent: string; readonly lines: readonly string[]; readonly elapsedMs: number }
  | { readonly ok: false; readonly message: string };

/** Parse `--flag value` arguments; throws a plain message when one is missing or malformed. */
export function parseExplainArgs(argv: readonly string[]): ExplainArgs {
  const value = (name: string): string | undefined => {
    const at = argv.indexOf(`--${name}`);
    const v = at >= 0 ? argv[at + 1] : undefined;
    return v !== undefined && !v.startsWith('--') ? v : undefined;
  };
  const game = value('game');
  const seqText = value('seq');
  const seat = value('seat');
  const agent = value('agent');
  if (!game) throw new Error('--game <id> is required');
  if (seqText === undefined || !/^\d+$/.test(seqText)) throw new Error('--seq <n> must be a non-negative integer');
  if (!seat) throw new Error('--seat <id> is required');
  if (!agent) throw new Error('--agent <spec> is required');
  return { game, seq: parseInt(seqText, 10), seat, agent };
}

/** Explain one recorded position for one seat. Never throws: failures become `ok: false`. */
export function explainPosition(argv: readonly string[]): ExplainOutcome {
  try {
    const args = parseExplainArgs(argv);
    setEngineConsoleLog(false);
    const cardPool = loadCardPool();
    const agent = resolveAgent(args.agent);
    const record = findGameLogRecord(args.game, args.seq);
    if (!record.state.players.some(p => (p.id as string) === args.seat)) {
      return { ok: false, message: `no seat "${args.seat}" in this game` };
    }
    const started = Date.now();
    const explanation = explainDecision({
      agent,
      agentSpec: args.agent,
      state: record.state,
      playerId: args.seat as PlayerId,
      title: `game ${args.game}#${args.seq}`,
      cardPool,
      source: { gameId: args.game, stateSeq: args.seq },
    });
    return { ok: true, agent: args.agent, lines: explanation.lines, elapsedMs: Date.now() - started };
  } catch (err) {
    // The child has no telemetry; the lobby reports the error exit. The message
    // is kept free of file paths.
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, message: message.replace(/\/\S+\.jsonl/g, '<game log>') };
  }
}

// Run only as an entry point, not when a test imports the functions above.
if (process.argv[1] && path.basename(process.argv[1]).startsWith('explain-position.')
  && !process.env.VITEST) {
  const outcome = explainPosition(process.argv.slice(2));
  process.stdout.write(JSON.stringify(outcome) + '\n', () => process.exit(outcome.ok ? 0 : 1));
}
