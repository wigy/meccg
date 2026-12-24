/**
 * @module agents/apprentice-agent
 *
 * The expert-iteration apprentice (item C1 of
 * specs/2026-12-01-ai-player-improvement-plan.md): pure-TypeScript inference
 * for the action-in Q network trained by `train/train_exit.py`, and an agent
 * that plays its argmax.
 *
 * The network scores every legal candidate with shared weights: the view is
 * encoded once, each candidate is encoded from its action type, the cards it
 * references and its numeric parameters, and one head maps each
 * (state, candidate) pair to Q in [-1, 1] (mean playout TSD / `qScale`).
 * Cards enter through their printed-content vectors
 * (`features/card-content`), never a per-id embedding.
 *
 * Like the BC agent, every weights file carries a self-test block (real
 * inputs and the trainer's outputs); loading replays it and refuses a file
 * the TS forward pass disagrees with, so silent drift between the two
 * runtimes cannot pass for a weak apprentice. The block carries the content
 * rows the trainer read for the cards it references, so editing a card the
 * net was trained on changes what the agent sees (as it should — the net
 * generalizes over printed content) without being mistaken for drift.
 * The vocabulary hash and content version still refuse a file whose card
 * *layout* no longer matches the pool.
 *
 * The raw apprentice is C2's "cheap gate" opponent and later its rollout
 * policy and root pruner; on its own it is not expected to beat the search
 * that taught it.
 */

import * as fs from 'fs';
import type { CardDefinition, GameAction } from '@meccg/shared';
import type { Agent, AgentContext, AgentDecision } from '../types.js';
import {
  buildCardVocab,
  buildCardContentTable,
  featurizeState,
  featurizeActions,
  FEATURE_SPEC_VERSION,
  CARD_CONTENT_VERSION,
  CARD_CONTENT_WIDTH,
} from '../features/index.js';
import type { CardVocab, StateFeatures, ActionFeatures } from '../features/index.js';
import { forwardActions } from '../ai/regress.js';
import { isDeterminizableView } from '../search/determinize.js';
import { shortlist } from './mc-agent.js';
import { createHeuristicAgent } from './heuristic-agent.js';
import { heuristicPrior, PRIOR_VERSION, PRIOR_WIDTH } from '../exit-data.js';
import { createCycleGuard } from '../cycle-guard.js';
import { viewSignature } from '../state-signature.js';
import {
  ENTITY_ZONE_COL,
  ENTITY_CARD_COL,
  ENTITY_BEARER_COL,
  ENTITY_NUMERIC_COLS,
  CAND_TYPE_COL,
  CAND_REF_COLS,
  CAND_NUMERIC_COLS,
  EXIT_SELF_TEST_TOLERANCE,
  assertSelfTest,
  linear,
  relu,
  safeTypeIndex,
} from './nn-runtime.js';
import type { TensorJson } from './nn-runtime.js';

/** One self-test case: real inputs and the trainer's outputs. */
interface SelfTestCase {
  readonly global: readonly number[];
  readonly entities: readonly (readonly number[])[];
  readonly candidates: readonly (readonly number[])[];
  readonly prior?: readonly (readonly number[])[];
  readonly q: readonly number[];
  readonly value: number;
  readonly aux: readonly number[];
}

/** The weights file written by `train/train_exit.py`. */
export interface ApprenticeWeightsFile {
  readonly kind: 'meccg-exit-weights';
  readonly formatVersion: 1;
  readonly featureSpecVersion: number;
  readonly cardContentVersion: number;
  readonly vocabSize: number;
  readonly vocabHash: string;
  readonly globalWidth: number;
  readonly contentWidth: number;
  /**
   * How card vectors are built: a linear map of the printed-content row
   * (absent = `content`), a learned vector per card id, or their sum.
   */
  readonly cardEncoding?: 'content' | 'id' | 'both';
  /** Columns of Heuristics 1's prior per candidate; absent or 0 = not read. */
  readonly priorWidth?: number;
  readonly priorVersion?: number;
  readonly qScale: number;
  readonly weights: Readonly<Record<string, TensorJson>>;
  readonly selfTest: readonly SelfTestCase[];
  /**
   * The content rows the trainer saw, by vocabulary index, for the cards the
   * self-test's samples reference — the inputs half of the recorded
   * (inputs, outputs) pairs. The self-test replays against these rows, so it
   * keeps asking the one question it can answer ("does this forward pass
   * reproduce the trainer?") when an ordinary card-data edit rewrites the
   * printed content of a card a sample happens to touch. Absent in files the
   * trainer wrote before this field, and in `id`-encoded files, which never
   * read a content row: those replay against today's pool.
   */
  readonly selfTestContent?: Readonly<Record<string, readonly number[]>>;
}

/** A dense layer: `out = W·x + b`, W stored row-major [out, in]. */
interface Linear {
  readonly weight: TensorJson;
  readonly bias: TensorJson;
}

/** A loaded apprentice network, ready to run. */
export interface ApprenticeModel {
  readonly file: ApprenticeWeightsFile;
  readonly content: readonly (readonly number[])[];
  /** Content map; null when cards are encoded by id alone. */
  readonly cardLin: Linear | null;
  /** Learned vector per vocabulary index; null when cards are encoded by content alone. */
  readonly cardId: readonly Float64Array[] | null;
  readonly embType: readonly Float64Array[];
  readonly embZone: readonly Float64Array[];
  readonly entLin: Linear;
  readonly globLin: Linear;
  readonly torso: Linear;
  readonly candLin: Linear;
  readonly q1: Linear;
  readonly q2: Linear;
  readonly value1: Linear;
  readonly value2: Linear;
  readonly aux: Linear;
  /** Card vectors by vocabulary index, computed on first use. */
  readonly cardCache: Map<number, Float64Array>;
}

/** Network outputs for one decision. */
export interface ApprenticeOutput {
  /** Q per candidate of `view.legalActions`, in [-1, 1]. */
  readonly q: readonly number[];
  /** Predicted outcome for the acting seat, in [-1, 1]. */
  readonly value: number;
  /** Auxiliary predictions (MP by category per seat, game length), scaled. */
  readonly aux: readonly number[];
}

function rows(tensor: TensorJson | undefined, name: string): Float64Array[] {
  if (!tensor || tensor.shape.length !== 2) throw new Error(`apprentice weights: ${name} missing or not 2-D`);
  const [r, c] = tensor.shape;
  return Array.from({ length: r }, (_, i) => Float64Array.from(tensor.data.slice(i * c, (i + 1) * c)));
}

function layer(weights: Readonly<Record<string, TensorJson>>, name: string): Linear {
  const weight = weights[`${name}.weight`];
  const bias = weights[`${name}.bias`];
  if (!weight || weight.shape.length !== 2) throw new Error(`apprentice weights: ${name}.weight missing or not 2-D`);
  if (!bias) throw new Error(`apprentice weights: ${name}.bias missing`);
  return { weight, bias };
}

function apply(dense: Linear, x: ArrayLike<number>): Float64Array {
  return linear(dense.weight, dense.bias, x);
}

function concat(...parts: ArrayLike<number>[]): Float64Array {
  const out = new Float64Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Builds a model from a parsed weights file and the live card pool. */
export function buildApprenticeModel(
  file: ApprenticeWeightsFile,
  cardPool: Readonly<Record<string, CardDefinition>>,
  vocab: CardVocab = buildCardVocab(cardPool),
): ApprenticeModel {
  if (file.kind !== 'meccg-exit-weights') throw new Error('not an apprentice weights file');
  if (file.featureSpecVersion !== FEATURE_SPEC_VERSION) {
    throw new Error(`apprentice: feature spec v${file.featureSpecVersion}, runtime v${FEATURE_SPEC_VERSION}`);
  }
  if (file.cardContentVersion !== CARD_CONTENT_VERSION || file.contentWidth !== CARD_CONTENT_WIDTH) {
    throw new Error(`apprentice: card content v${file.cardContentVersion} (${file.contentWidth} wide), runtime v${CARD_CONTENT_VERSION} (${CARD_CONTENT_WIDTH})`);
  }
  if (file.vocabHash !== vocab.hash) {
    throw new Error(`apprentice: card vocabulary mismatch (weights ${file.vocabHash}, pool ${vocab.hash})`);
  }
  const priorWidth = file.priorWidth ?? 0;
  if (priorWidth !== 0 && (priorWidth !== PRIOR_WIDTH || file.priorVersion !== PRIOR_VERSION)) {
    throw new Error(`apprentice: prior v${file.priorVersion} (${priorWidth} wide), runtime v${PRIOR_VERSION} (${PRIOR_WIDTH})`);
  }
  const w = file.weights;
  const encoding = file.cardEncoding ?? 'content';
  const cardId = encoding === 'content' ? null : rows(w['card_id.weight'], 'card_id.weight');
  if (cardId !== null && cardId.length !== vocab.size + 1) {
    throw new Error(`apprentice: ${cardId.length} card-id rows, vocabulary has ${vocab.size + 1}`);
  }
  return {
    file,
    content: buildCardContentTable(cardPool, vocab),
    cardLin: encoding === 'id' ? null : layer(w, 'card_lin'),
    cardId,
    embType: rows(w['emb_type.weight'], 'emb_type.weight'),
    embZone: rows(w['emb_zone.weight'], 'emb_zone.weight'),
    entLin: layer(w, 'ent_lin'),
    globLin: layer(w, 'glob_lin'),
    torso: layer(w, 'torso'),
    candLin: layer(w, 'cand_lin'),
    q1: layer(w, 'q1'),
    q2: layer(w, 'q2'),
    value1: layer(w, 'value1'),
    value2: layer(w, 'value2'),
    aux: layer(w, 'aux'),
    cardCache: new Map(),
  };
}

function cardVector(model: ApprenticeModel, index: number): Float64Array {
  let vector = model.cardCache.get(index);
  if (!vector) {
    const parts: Float64Array[] = [];
    if (model.cardLin !== null) parts.push(apply(model.cardLin, model.content[index] ?? model.content[0]));
    if (model.cardId !== null) parts.push(model.cardId[index] ?? model.cardId[0]);
    const sum = new Float64Array(parts[0].length);
    for (const part of parts) for (let i = 0; i < sum.length; i++) sum[i] += part[i];
    vector = relu(sum);
    model.cardCache.set(index, vector);
  }
  return vector;
}

/** The forward pass, mirroring `ExitNet.forward` in train_exit.py. */
export function apprenticeForward(
  model: ApprenticeModel,
  state: Pick<StateFeatures, 'global' | 'entities'>,
  actions: Pick<ActionFeatures, 'candidates'>,
  prior: readonly (readonly number[])[] = [],
): ApprenticeOutput {
  const priorWidth = model.file.priorWidth ?? 0;
  const dEnt = model.entLin.bias.data.length;
  const pooled = new Float64Array(dEnt);
  for (const row of state.entities) {
    const encoded = relu(apply(model.entLin, concat(
      model.embZone[row[ENTITY_ZONE_COL]],
      cardVector(model, row[ENTITY_CARD_COL]),
      cardVector(model, row[ENTITY_BEARER_COL]),
      ENTITY_NUMERIC_COLS.map(c => row[c]),
    )));
    for (let i = 0; i < dEnt; i++) pooled[i] += encoded[i];
  }
  if (state.entities.length > 0) for (let i = 0; i < dEnt; i++) pooled[i] /= state.entities.length;
  const g = relu(apply(model.globLin, state.global));
  const torso = relu(apply(model.torso, concat(g, pooled)));

  const q = actions.candidates.map((candidate, index) => {
    const refs = new Float64Array(model.embZone.length > 0 ? cardVector(model, 0).length : 0);
    for (const c of CAND_REF_COLS) {
      const v = cardVector(model, candidate[c]);
      for (let i = 0; i < refs.length; i++) refs[i] += v[i] / CAND_REF_COLS.length;
    }
    const cand = relu(apply(model.candLin, concat(
      // An action type added after training has no row: read it as unknown.
      model.embType[safeTypeIndex(candidate[CAND_TYPE_COL], model.embType.length)],
      refs,
      CAND_NUMERIC_COLS.map(c => candidate[c]),
      priorWidth === 0 ? [] : prior[index] ?? new Array<number>(priorWidth).fill(0),
    )));
    const hidden = relu(apply(model.q1, concat(torso, cand)));
    return Math.tanh(apply(model.q2, hidden)[0]);
  });
  const headIn = concat(torso, state.global);
  const value = Math.tanh(apply(model.value2, relu(apply(model.value1, headIn)))[0]);
  return { q, value, aux: Array.from(apply(model.aux, headIn)) };
}

/**
 * The model the self-test replays on: `model` with the trainer's own content
 * rows put back for the cards its samples reference (and a cache of its own,
 * since {@link cardVector} memoizes by vocabulary index). Without the file's
 * `selfTestContent` the samples replay on today's rows, which is right for
 * the runtimes but makes any card-data edit touching a sampled card look
 * like forward-pass drift.
 */
function selfTestModel(model: ApprenticeModel): ApprenticeModel {
  const pinned = model.file.selfTestContent;
  if (pinned === undefined) return model;
  const content = [...model.content];
  for (const [key, row] of Object.entries(pinned)) {
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= content.length) {
      throw new Error(`apprentice self-test: content row ${key} is outside the card vocabulary`);
    }
    if (row.length !== CARD_CONTENT_WIDTH) {
      throw new Error(`apprentice self-test: content row ${key} is ${row.length} wide, runtime ${CARD_CONTENT_WIDTH}`);
    }
    content[index] = row;
  }
  return { ...model, content, cardCache: new Map() };
}

/**
 * Replays the file's self-test; returns the largest absolute deviation
 * between this forward pass and the trainer's recorded outputs.
 */
export function runApprenticeSelfTest(model: ApprenticeModel): number {
  const replay = selfTestModel(model);
  let worst = 0;
  for (const test of replay.file.selfTest) {
    const out = apprenticeForward(replay, test, test, test.prior);
    out.q.forEach((q, i) => { worst = Math.max(worst, Math.abs(q - test.q[i])); });
    worst = Math.max(worst, Math.abs(out.value - test.value));
    out.aux.forEach((a, i) => { worst = Math.max(worst, Math.abs(a - test.aux[i])); });
  }
  return worst;
}

/** Loads a weights file, builds the model and checks the self-test. */
export function loadApprenticeModel(
  path: string,
  cardPool: Readonly<Record<string, CardDefinition>>,
): ApprenticeModel {
  const file = JSON.parse(fs.readFileSync(path, 'utf-8')) as ApprenticeWeightsFile;
  const model = buildApprenticeModel(file, cardPool);
  assertSelfTest(`apprentice ${path}`, runApprenticeSelfTest(model), EXIT_SELF_TEST_TOLERANCE);
  return model;
}

/** Options of {@link createApprenticeAgent}. */
export interface ApprenticeAgentOptions {
  /**
   * Rank only Heuristics 1's top `maxCandidates` forward moves, the
   * shortlist the exporting search scored (its `candidates`). Unset ranks
   * every forward move, most of which the net has never seen a target for.
   */
  readonly maxCandidates?: number;
}

/**
 * Creates the raw apprentice agent: the legal, forward-moving candidate with
 * the highest Q. Views the exporting search delegated (mid-chain, combat,
 * pending effects) go to Heuristics 1 the same way, since the net has no
 * targets for them. A per-game cycle guard redirects it off a costless loop
 * the way it does for Heuristics 1.
 */
export function createApprenticeAgent(weightsPath: string, options: ApprenticeAgentOptions = {}): Agent {
  let model: ApprenticeModel | null = null;
  let modelPool: Readonly<Record<string, CardDefinition>> | null = null;
  let vocab: CardVocab | null = null;
  const cycleGuard = createCycleGuard();
  const fallback = createHeuristicAgent();
  const maxCandidates = options.maxCandidates;

  return {
    name: 'apprentice',
    startGame(): void {
      cycleGuard.reset();
      fallback.startGame?.();
    },
    chooseAction(context: AgentContext): AgentDecision {
      if (context.legalActions.length === 1) return { action: context.legalActions[0], note: 'forced' };
      // The search that produced the targets hands these views to
      // Heuristics 1, so the net has never seen a target for them.
      if (!isDeterminizableView(context.view)) return fallback.chooseAction(context);
      if (model === null || modelPool !== context.cardPool) {
        model = loadApprenticeModel(weightsPath, context.cardPool);
        modelPool = context.cardPool;
        vocab = buildCardVocab(context.cardPool);
      }
      const state = featurizeState(context.view, context.cardPool, vocab!);
      const actions = featurizeActions(context.view, context.cardPool, vocab!);
      const prior = (model.file.priorWidth ?? 0) > 0 ? heuristicPrior(context) : [];
      const out = apprenticeForward(model, state, actions, prior);

      const qOf = new Map<GameAction, number>(context.view.legalActions.map((e, i) => [e.action, out.q[i]]));
      const forward = maxCandidates === undefined
        ? forwardActions(context.legalActions)
        : shortlist(context, fallback, maxCandidates);
      const signature = viewSignature(context.view);
      const pool = cycleGuard.allow(signature, forward.length > 0 ? forward : context.legalActions);
      let best = pool[0];
      for (const action of pool) if ((qOf.get(action) ?? -Infinity) > (qOf.get(best) ?? -Infinity)) best = action;
      cycleGuard.taken(signature, best);
      return {
        action: best,
        // Only the candidates it ranked: with a shortlist cap the net has no
        // business vouching for moves outside it (it was never trained on
        // them), and a search that ranks by these weights must not see them.
        considered: pool.map(action => ({ action, weight: ((qOf.get(action) ?? -1) + 1) / 2 })),
        note: `apprentice Q ${((qOf.get(best) ?? 0) * model.file.qScale).toFixed(2)} TSD, value ${out.value.toFixed(3)}`,
      };
    },
  };
}
