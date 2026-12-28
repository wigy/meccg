/**
 * @module sealed/ai-deck
 *
 * The AI's sealed deck of the week, in `~/.meccg/sealed-ai.json`. Each Friday at
 * 00:00 UTC the lobby opens a pool in a random mode and builds a new deck from
 * it. A week is named by the date of that Friday. Earlier weeks stay in the file,
 * so that a game started last week can be rejoined.
 */

import { randomInt } from 'crypto';
import * as os from 'os';
import * as path from 'path';
import { SEALED_MODES, buildSealedDeck, loadCardPool, openProduct, validateDeck } from '@meccg/shared';
import type { CardDefinitionId, DeckList, ProductId, SealedModeId } from '@meccg/shared';
import { readJson, writeJson } from '../json-store.js';
import { lobbyLog } from '../lobby-log.js';
import { rebuildCardPopularity } from './popularity.js';
import { reportError } from '../telemetry.js';

/** One week's pool and the deck built from it. */
export interface AiSealedWeek {
  /** The Friday the week starts on, `YYYY-MM-DD`. */
  readonly week: string;
  readonly modeId: SealedModeId;
  readonly createdAt: string;
  readonly products: readonly {
    readonly productId: ProductId;
    readonly seed: number;
    readonly opened: readonly CardDefinitionId[];
  }[];
  readonly deck: DeckList;
}

/** Contents of the file: newest week first. */
export interface AiSealedFile {
  readonly weeks: readonly AiSealedWeek[];
}

/** Where the weeks are stored. Read on every call, so that tests can redirect it. */
export function aiSealedPath(): string {
  return process.env.SEALED_AI_PATH ?? path.join(os.homedir(), '.meccg', 'sealed-ai.json');
}

/** All stored weeks, newest first. */
export function loadAiSealedWeeks(): readonly AiSealedWeek[] {
  return readJson<AiSealedFile>(aiSealedPath())?.weeks ?? [];
}

/** The deck the AI plays now: the newest one, even if this week's could not be built. */
export function currentAiSealedWeek(): AiSealedWeek | null {
  return loadAiSealedWeeks()[0] ?? null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const FRIDAY = 5;

/** The last Friday 00:00 UTC, which is when the week of `now` started. */
export function weekStart(now: Date): Date {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(midnight - ((now.getUTCDay() - FRIDAY + 7) % 7) * DAY_MS);
}

/**
 * Make sure that the AI has a deck for the week of `now`, and refresh the card
 * popularity it is built from. Does nothing when the week has a deck already.
 * Returns true if a deck was built. If the new deck is not legal, the error is
 * logged and the AI keeps its last one.
 */
export function ensureAiSealedWeek(now = new Date()): boolean {
  const start = weekStart(now);
  const week = start.toISOString().slice(0, 10);
  const weeks = loadAiSealedWeeks();
  if (weeks.some(w => w.week === week)) return false;

  const modeIds = Object.keys(SEALED_MODES) as SealedModeId[];
  const modeId = modeIds[randomInt(modeIds.length)];
  const mode = SEALED_MODES[modeId];
  const products = mode.products.map(productId => {
    const seed = randomInt(2 ** 32);
    return { productId, seed, opened: openProduct(productId, seed) };
  });
  const sealedPool = products.flatMap(p => p.opened);
  const cardPool = loadCardPool();
  const createdAt = now.toISOString();
  const deck: DeckList = {
    id: `ai-sealed-${week}`,
    name: `AI Sealed — ${mode.name}`,
    alignment: mode.alignment,
    gameLength: 'sealed',
    sealed: { modeId, createdAt },
    ...buildSealedDeck(sealedPool, mode.alignment, rebuildCardPopularity(now), cardPool),
  };
  const errors = validateDeck(deck, cardPool, { sealedPool });
  if (errors.length > 0) {
    lobbyLog.log('error', { context: 'sealed-ai-deck', week, modeId, products: products.map(p => p.seed), errors: errors.map(e => e.message) });
    return false;
  }
  const file: AiSealedFile = { weeks: [{ week, modeId, createdAt, products, deck }, ...weeks] };
  writeJson(aiSealedPath(), file);
  lobbyLog.log('sealed-ai-deck', { week, modeId });
  return true;
}

/**
 * Build the AI's deck now if the week has none, for example because the lobby was
 * down at midnight, and then every Friday at 00:00 UTC.
 */
export function scheduleAiSealedWeeks(): void {
  try {
    ensureAiSealedWeek();
  } catch (err) {
    reportError(err, 'scheduleAiSealedWeeks');
    // The lobby must come up without a sealed AI deck too.
    lobbyLog.log('error', { context: 'sealed-ai-deck', error: String(err) });
  }
  const next = weekStart(new Date()).getTime() + 7 * DAY_MS;
  // A timer can fire slightly early, which would find the old week still running.
  setTimeout(scheduleAiSealedWeeks, next - Date.now() + 1000).unref();
}
