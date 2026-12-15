/**
 * @module sealed/ai-deck
 *
 * The AI's sealed deck of the week, as stored in `~/.meccg/sealed-ai.json`.
 * A week is named by the date of the Friday (UTC) it starts on. Earlier weeks
 * stay in the file, so that a game started last week can be rejoined.
 */

import * as os from 'os';
import * as path from 'path';
import type { CardDefinitionId, DeckList, ProductId, SealedModeId } from '@meccg/shared';
import { readJson } from '../json-store.js';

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
