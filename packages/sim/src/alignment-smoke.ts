/**
 * @module alignment-smoke
 *
 * Does a game in each alignment run to completion? Plays one seeded mirror
 * match per alignment (hero, minion, fallen-wizard, balrog) and reports, per
 * alignment and seed, whether it finished. A crash in one alignment is
 * recorded in its row and never stops the others. Nothing is trained or tuned.
 */

import { createRequire } from 'module';
import { playGame } from './runner.js';
import { listApprovedDecks, listDecks, loadDeck } from './decks.js';
import type { LoadedDeck } from './decks.js';
import type { Agent } from './types.js';

/** The alignment labels checked, in report order. */
export const SMOKE_ALIGNMENTS = ['hero', 'minion', 'fallen-wizard', 'balrog'] as const;

/** One smoke game's result. */
export interface AlignmentSmokeRow {
  readonly alignment: string;
  readonly deckId: string;
  readonly seed: number;
  /** The game ended with a winner or a normal end, and was not cut off by `maxDecisions`. */
  readonly finished: boolean;
  /** Message of the exception or engine error, when there was one. */
  readonly error?: string;
  /** Decisions played, when the game ran at all. */
  readonly decisions?: number;
}

/** Options for {@link smokeAlignments}. */
export interface AlignmentSmokeOptions {
  readonly agents: [Agent, Agent];
  readonly seeds: readonly number[];
  /** Decision cap per game (default 25000, as in `playGame`). */
  readonly maxDecisions?: number;
  /** Deck id per alignment label, overriding the catalog default. */
  readonly deckIds?: Record<string, string>;
  /** Alignments to check (default all four). */
  readonly alignments?: readonly string[];
}

/** The first approved catalog deck of an alignment, else the first deck of it at all. */
function defaultDeckId(alignment: string, load: (id: string) => LoadedDeck): string {
  const approved = listApprovedDecks().map(d => load(d.id)).find(d => d.alignmentLabel === alignment);
  if (approved) return approved.id;
  const any = listDecks().map(d => load(d.id)).find(d => d.alignmentLabel === alignment);
  if (!any) throw new Error(`no catalog deck for alignment ${alignment}`);
  return any.id;
}

/**
 * Report a caught exception through OpenTelemetry when the API is installed;
 * a no-op otherwise. Never throws and never changes the result.
 */
function reportException(error: unknown, functionName: string): void {
  try {
    const api = createRequire(__filename)('@opentelemetry/api') as {
      trace: { getActiveSpan(): { recordException(e: Error): void; setAttribute(k: string, v: string): void; setStatus(s: { code: number }): void } | undefined };
    };
    const span = api.trace.getActiveSpan();
    if (!span) return;
    span.recordException(error instanceof Error ? error : new Error(String(error)));
    span.setAttribute('code.function.name', functionName);
    span.setStatus({ code: 2 });
  } catch {
    // OpenTelemetry is not installed or failed: reporting is best-effort.
  }
}

/** Play one mirror match per alignment and seed. Never throws on a game failure. */
export function smokeAlignments(opts: AlignmentSmokeOptions): AlignmentSmokeRow[] {
  const rows: AlignmentSmokeRow[] = [];
  const load = cachedLoader();
  for (const alignment of opts.alignments ?? SMOKE_ALIGNMENTS) {
    let deckId = opts.deckIds?.[alignment] ?? alignment;
    let deck: LoadedDeck | undefined;
    let loadError: unknown;
    try {
      deckId = opts.deckIds?.[alignment] ?? defaultDeckId(alignment, load);
      deck = load(deckId);
    } catch (error) {
      reportException(error, 'smokeAlignments');
      loadError = error;
    }
    for (const seed of opts.seeds) {
      if (!deck) {
        rows.push({ alignment, deckId, seed, finished: false, error: errorMessage(loadError) });
        continue;
      }
      try {
        const run = playGame({
          agents: opts.agents,
          decks: [deck, deck],
          seed,
          maxDecisions: opts.maxDecisions,
        });
        const { outcome, decisions, error } = run.result;
        // The runner returns engine failures as values; report them here.
        if (outcome !== 'completed' && outcome !== 'decision-limit') {
          reportException(new Error(error ?? `game ended with ${outcome}`), 'smokeAlignments');
        }
        rows.push({
          alignment, deckId, seed, decisions,
          finished: outcome === 'completed',
          ...(error !== undefined && outcome !== 'decision-limit' ? { error } : {}),
        });
      } catch (error) {
        reportException(error, 'smokeAlignments');
        rows.push({ alignment, deckId, seed, finished: false, error: errorMessage(error) });
      }
    }
  }
  return rows;
}

/** Loads each deck from disk at most once per call. */
function cachedLoader(): (id: string) => LoadedDeck {
  const cache = new Map<string, LoadedDeck>();
  return id => {
    let d = cache.get(id);
    if (!d) { d = loadDeck(id); cache.set(id, d); }
    return d;
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
