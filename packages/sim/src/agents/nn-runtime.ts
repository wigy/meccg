/**
 * @module agents/nn-runtime
 *
 * The pieces of pure-TypeScript neural-net inference that the bc, search and
 * apprentice agents share: the exported tensor format, the feature-spec v1
 * column layout both trainers read, the dense-layer math, the self-test
 * tolerance, the card-vocabulary guard and the argmax readout.
 *
 * Everything here is part of a contract with weights files already on disk,
 * so it must stay numerically bit-identical: `linear` accumulates bias first
 * and then the inputs in column order, exactly as before it was shared.
 */

import type { CardDefinition, EvaluatedAction } from '@meccg/shared';
import { buildCardVocab, ENTITY_FEATURE_NAMES, ACTION_FEATURE_NAMES } from '../features/index.js';
import type { CardVocab } from '../features/index.js';

/** One exported tensor: shape plus flat row-major data. */
export interface TensorJson {
  readonly shape: readonly number[];
  readonly data: readonly number[];
}

/** Index of a named column in `names`; throws if the feature spec lost it. */
function column(names: readonly string[], name: string): number {
  const index = names.indexOf(name);
  if (index < 0) throw new Error(`nn-runtime: feature column "${name}" missing from the feature spec`);
  return index;
}

// Feature-spec v1 column layout, as `train/train_bc.py` and
// `train/train_exit.py` read it. The trainers hard-code these as integer
// literals, so the columns are looked up by name (never "everything else"):
// a feature appended to the spec must not silently join a numeric block.

/** Entity row: zone id, embedded. */
export const ENTITY_ZONE_COL = column(ENTITY_FEATURE_NAMES, 'zone');
/** Entity row: the card's vocabulary index, embedded. */
export const ENTITY_CARD_COL = column(ENTITY_FEATURE_NAMES, 'card');
/** Entity row: the bearer's vocabulary index, embedded. */
export const ENTITY_BEARER_COL = column(ENTITY_FEATURE_NAMES, 'bearer-card');
/** Entity row: columns fed to the net as raw numbers, in order. */
export const ENTITY_NUMERIC_COLS: readonly number[] = [
  'owner', 'status', 'company', 'prowess', 'body', 'mind', 'influence', 'mp', 'corruption', 'flag',
].map(name => column(ENTITY_FEATURE_NAMES, name));
/** Candidate row: the ACTION_TYPES index, embedded. */
export const CAND_TYPE_COL = column(ACTION_FEATURE_NAMES, 'action-type');
/** Candidate row: referenced cards' vocabulary indices, mean-embedded. */
export const CAND_REF_COLS: readonly number[] = ['ref-card-1', 'ref-card-2', 'ref-card-3', 'ref-card-4']
  .map(name => column(ACTION_FEATURE_NAMES, name));
/** Candidate row: columns fed to the net as raw numbers, in order. */
export const CAND_NUMERIC_COLS: readonly number[] = ['viable', 'ref-count', 'num-1', 'num-2']
  .map(name => column(ACTION_FEATURE_NAMES, name));

/** Self-test tolerance for bc-format weights (float32 vs float64 rounding). */
export const SELF_TEST_TOLERANCE = 2e-4;

/**
 * Self-test tolerance for apprentice (`train_exit.py`) weights, looser
 * because that trainer rounds weights to 7 and outputs to 6 decimals.
 */
export const EXIT_SELF_TEST_TOLERANCE = 1e-3;

/**
 * Throws unless a self-test deviation is within `tolerance`. The comparison
 * is negated so a NaN deviation fails instead of slipping through.
 */
export function assertSelfTest(label: string, deviation: number, tolerance = SELF_TEST_TOLERANCE): void {
  if (!(deviation <= tolerance)) {
    throw new Error(`${label} self-test failed: max deviation ${deviation} > ${tolerance}`);
  }
}

/** y = W·x + b for a torch Linear (`weight` shape [out, in], row-major). */
export function linear(weight: TensorJson, bias: TensorJson, x: ArrayLike<number>): Float64Array {
  const [rows, cols] = [weight.shape[0], weight.shape[1]];
  const out = new Float64Array(rows);
  for (let r = 0; r < rows; r++) {
    let sum = bias.data[r];
    const base = r * cols;
    for (let c = 0; c < cols; c++) sum += weight.data[base + c] * x[c];
    out[r] = sum;
  }
  return out;
}

/** In-place ReLU; returns its argument. */
export function relu<T extends { length: number; [index: number]: number }>(x: T): T {
  for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0;
  return x;
}

/**
 * The embedding row for an action-type index. Certifying a card can add an
 * action type, which grows the type vocabulary under models trained before
 * it. Row 0 is the reserved "unknown type" row, so anything outside this
 * model's table goes there: clamping would silently encode the new type as
 * whichever type happens to sit last, which reads as a confident wrong
 * answer, and an unguarded lookup reads past the table.
 */
export function safeTypeIndex(typeIndex: number, tableRows: number): number {
  return typeIndex >= 0 && typeIndex < tableRows ? typeIndex : 0;
}

/**
 * Returns a per-pool card-vocabulary cache that refuses any pool whose
 * vocabulary hash differs from the one the weights were trained on.
 */
export function createVocabGuard(hash: string): (cardPool: Readonly<Record<string, CardDefinition>>) => CardVocab {
  let vocab: CardVocab | null = null;
  let cachedPool: Readonly<Record<string, CardDefinition>> | null = null;
  return cardPool => {
    if (vocab === null || cachedPool !== cardPool) {
      vocab = buildCardVocab(cardPool);
      cachedPool = cardPool;
      if (vocab.hash !== hash) {
        throw new Error(`card vocabulary mismatch: weights ${hash}, pool ${vocab.hash}`);
      }
    }
    return vocab;
  };
}

/**
 * Index of the highest-probability viable candidate that `allowed` also
 * accepts (ties go to the earliest), or -1 when there is none.
 */
export function argmaxViable(
  probs: readonly number[],
  legal: readonly EvaluatedAction[],
  allowed?: (index: number) => boolean,
): number {
  let best = -1;
  probs.forEach((prob, i) => {
    if (legal[i].viable && (allowed?.(i) ?? true) && (best === -1 || prob > probs[best])) best = i;
  });
  return best;
}
