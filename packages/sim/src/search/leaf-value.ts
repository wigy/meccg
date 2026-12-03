/**
 * @module search/leaf-value
 *
 * Value truncation (item C3 of specs/2026-12-01-ai-player-improvement-plan.md).
 * A playout that stops short of the end of the game is scored by the
 * tournament-score differential it reached. This module blends that score
 * with the apprentice's value head:
 *
 *     leaf = λ · tsdOf(V) + (1 − λ) · tsd
 *
 * `V` is the net's predicted outcome for the searcher, in [-1, 1]. It is a
 * win estimate, not a score, so it is mapped to TSD units first: `tsdOf(V)`
 * is the differential at which the fitted win-probability model `W(tsd, turn)`
 * (`ai/h2/core/winprob`) gives the same chance of winning. The mapping keeps
 * λ = 0 exactly the plain search, and keeps the blend in the unit the
 * search already averages.
 *
 * The net reads the searcher's projected view of the sampled world, the
 * same kind of input it was trained on. The plan suggests a privileged
 * full-state value head; this one is not, because the apprentice only
 * learned from views.
 */

import type { CardDefinition, GameState, PlayerId, PlayerView } from '@meccg/shared';
import { projectPlayerView } from '@meccg/game-server';
import { buildCardVocab, featurizeState } from '../features/index.js';
import type { CardVocab } from '../features/index.js';
import { loadApprenticeModel, apprenticeForward } from '../agents/apprentice-agent.js';
import type { ApprenticeModel } from '../agents/apprentice-agent.js';
import { loadWinProbModel, turnFraction } from '../ai/h2/core/winprob.js';
import type { WinProbModel } from '../ai/h2/core/winprob.js';
import { WIN_TSD } from './rollout.js';

/** What to blend into a truncated playout's score. Plain data, so it can cross to workers. */
export interface LeafValueSpec {
  /** Apprentice weights file whose value head scores the leaf. */
  readonly weightsPath: string;
  /** Weight of the value head, in [0, 1]; 0 is the plain search. */
  readonly lambda: number;
}

/** Scores a truncated playout: the leaf state, whose side, and the TSD it reached. */
export type LeafValue = (state: GameState, searcher: PlayerId, tsd: number) => number;

/** How close to certainty a value may get before the logit is taken. */
const P_EPSILON = 1e-4;

/**
 * The TSD at which `W(tsd, turn)` equals the win probability `(1 + value) / 2`,
 * clamped to ±{@link WIN_TSD} (a decided game's score).
 */
export function valueToTsd(model: Pick<WinProbModel, 'tsd' | 'tsdTurn' | 'turnScale'>, value: number, turn: number): number {
  const p = Math.min(Math.max((1 + value) / 2, P_EPSILON), 1 - P_EPSILON);
  const logit = Math.log(p / (1 - p));
  const slope = model.tsd + model.tsdTurn * turnFraction(model, turn);
  const tsd = slope > 0 ? logit / slope : value * WIN_TSD;
  return Math.min(Math.max(tsd, -WIN_TSD), WIN_TSD);
}

interface LoadedNet {
  readonly model: ApprenticeModel;
  readonly vocab: CardVocab;
}

/** One loaded net per weights file and card pool, shared by every agent in the process. */
const nets = new Map<string, { pool: Readonly<Record<string, CardDefinition>>; net: LoadedNet }>();

function loadNet(path: string, cardPool: Readonly<Record<string, CardDefinition>>): LoadedNet {
  const hit = nets.get(path);
  if (hit && hit.pool === cardPool) return hit.net;
  const net = { model: loadApprenticeModel(path, cardPool), vocab: buildCardVocab(cardPool) };
  nets.set(path, { pool: cardPool, net });
  return net;
}

/** The value head's outcome estimate for the view's own seat, in [-1, 1]. */
export function viewNetValue(
  path: string,
  cardPool: Readonly<Record<string, CardDefinition>>,
  view: PlayerView,
): number {
  const net = loadNet(path, cardPool);
  return apprenticeForward(net.model, featurizeState(view, cardPool, net.vocab), { candidates: [] }).value;
}

/** The value head's outcome estimate for `searcher` in `state`, in [-1, 1]. */
export function leafNetValue(
  path: string,
  cardPool: Readonly<Record<string, CardDefinition>>,
  state: GameState,
  searcher: PlayerId,
): number {
  // The legal actions are not featurized; skip computing them.
  return viewNetValue(path, cardPool, projectPlayerView(state, searcher, []));
}

/** Builds the leaf scorer, or undefined when λ = 0 (the plain search pays nothing). */
export function createLeafValue(
  spec: LeafValueSpec | undefined,
  cardPool: Readonly<Record<string, CardDefinition>>,
): LeafValue | undefined {
  if (spec === undefined || !(spec.lambda > 0)) return undefined;
  const lambda = Math.min(spec.lambda, 1);
  const winProb = loadWinProbModel();
  loadNet(spec.weightsPath, cardPool);
  return (state, searcher, tsd) => {
    const value = leafNetValue(spec.weightsPath, cardPool, state, searcher);
    return lambda * valueToTsd(winProb, value, state.turnNumber) + (1 - lambda) * tsd;
  };
}
