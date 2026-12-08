/**
 * @module nn-runtime.test
 *
 * The shared neural-net runtime: the feature columns it derives by name are
 * exactly the integer literals the Python trainers hard-code (a serialization
 * contract with every weights file on disk), the argmax readout honours
 * viability and the extra filter, and the vocabulary guard refuses a pool
 * the weights were not trained on. An action type newer than a model's
 * type-embedding table maps to the reserved unknown row instead of reading
 * past the table (which crashed the apprentice).
 */

import { describe, test, expect } from 'vitest';
import { loadCardPool } from '@meccg/shared';
import type { EvaluatedAction } from '@meccg/shared';
import { buildCardVocab } from './features/index.js';
import {
  ENTITY_ZONE_COL,
  ENTITY_CARD_COL,
  ENTITY_BEARER_COL,
  ENTITY_NUMERIC_COLS,
  CAND_TYPE_COL,
  CAND_REF_COLS,
  CAND_NUMERIC_COLS,
  argmaxViable,
  createVocabGuard,
  safeTypeIndex,
} from './agents/nn-runtime.js';

describe('nn-runtime feature columns', () => {
  test('equal the literals train_bc.py and train_exit.py hard-code', () => {
    expect(ENTITY_ZONE_COL).toBe(0);
    expect(ENTITY_CARD_COL).toBe(2);
    expect(ENTITY_BEARER_COL).toBe(5);
    expect(ENTITY_NUMERIC_COLS).toEqual([1, 3, 4, 6, 7, 8, 9, 10, 11, 12]);
    expect(CAND_TYPE_COL).toBe(0);
    expect(CAND_REF_COLS).toEqual([3, 4, 5, 6]);
    expect(CAND_NUMERIC_COLS).toEqual([1, 2, 7, 8]);
  });
});

describe('argmaxViable', () => {
  const legal = [{ viable: true }, { viable: false }, { viable: true }, { viable: true }] as unknown as EvaluatedAction[];

  test('picks the most probable viable candidate, earliest on a tie', () => {
    expect(argmaxViable([0.1, 0.9, 0.4, 0.4], legal)).toBe(2);
  });

  test('applies the extra filter on top of viability', () => {
    expect(argmaxViable([0.1, 0.9, 0.4, 0.4], legal, i => i !== 2)).toBe(3);
  });

  test('returns -1 when nothing qualifies', () => {
    expect(argmaxViable([0.1, 0.9, 0.4, 0.4], legal, () => false)).toBe(-1);
  });
});

describe('createVocabGuard', () => {
  const pool = loadCardPool();

  test('returns the vocabulary for a matching pool', () => {
    const vocab = buildCardVocab(pool);
    expect(createVocabGuard(vocab.hash)(pool).hash).toBe(vocab.hash);
  });

  test('refuses a pool with a different vocabulary', () => {
    expect(() => createVocabGuard('not-the-hash')(pool)).toThrow('card vocabulary mismatch');
  });
});

describe('safeTypeIndex', () => {
  test('keeps an index the table has a row for', () => {
    expect(safeTypeIndex(0, 40)).toBe(0);
    expect(safeTypeIndex(39, 40)).toBe(39);
  });

  test('sends an action type added after training to the unknown row', () => {
    expect(safeTypeIndex(40, 40)).toBe(0);
    expect(safeTypeIndex(1000, 40)).toBe(0);
  });

  test('sends a negative index to the unknown row', () => {
    expect(safeTypeIndex(-1, 40)).toBe(0);
  });
});
