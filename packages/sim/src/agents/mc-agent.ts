/**
 * @module agents/mc-agent
 *
 * Flat Monte-Carlo agent: no tree, no network, no deck lists.
 *
 * For each decision it widens its own view into a playable state with
 * `search/determinize-null` (hidden cards stay hidden and may only be
 * placed face-down on-guard), plays every candidate action forward through
 * the real engine under a random policy for a few turns, and keeps the
 * candidate whose playouts end with the best average tournament-score
 * differential.
 *
 * Two choices depart from the textbook rollout algorithm, both to spend a
 * small budget better rather than to change what is being estimated:
 *
 * - **Even or halving allocation.** By default every candidate gets the same
 *   number of rounds (`allocation: 'round-robin'`). With `'halving'` the
 *   same total budget — `rollouts × candidates` playouts — is spent by
 *   Sequential Halving: ⌈log₂ K⌉ phases, each with an equal share of the
 *   budget split over the surviving candidates, keeping the better half by
 *   mean after each. That is simple-regret-optimal root allocation
 *   (Karnin et al. 2013; the root rule of Gumbel AlphaZero): the budget
 *   moves to the candidates still in contention instead of re-measuring
 *   ones that are already clearly behind.
 * - **Common random numbers.** Round *r* uses one determinized world and
 *   one playout seed for *every* candidate, so candidates are compared on
 *   matched futures. The between-candidate noise that paired sampling
 *   removes is far larger than the differences being measured, so this is
 *   worth more than doubling the rollout count.
 *
 * Views the null determinizer does not support — mid-chain, in combat, or
 * with pending effects — are delegated to a fallback agent, as
 * `search/determinize` documents for the same reason. Since combat and
 * chain responses are a large share of all decisions, the fallback choice
 * materially shapes how this agent plays.
 */

import { reduce } from '@meccg/shared';
import { forwardActions } from '../ai/regress.js';
import type { GameAction, PlayerId } from '@meccg/shared';
import type { Agent, AgentContext, AgentDecision, ConsideredAction } from '../types.js';
import { determinizeNull } from '../search/determinize-null.js';
import { isDeterminizableView } from '../search/determinize.js';
import { rollout } from '../search/rollout.js';
import { createRandomStream } from '../random-stream.js';
import { createHeuristicAgent } from './heuristic-agent.js';
import { McPool } from './mc-pool.js';
import { halvingSchedule } from './mc-halving.js';
import { decomposedSearch } from './mc-decomposed.js';
import { createRolloutPolicy, rolloutPolicyLabel } from '../search/rollout-policy.js';
import { createLeafValue } from '../search/leaf-value.js';
import type { LeafValueSpec, LeafValue } from '../search/leaf-value.js';
import type { RolloutPolicySpec } from '../search/rollout-policy.js';

export { halvingSchedule } from './mc-halving.js';
export type { HalvingPhase } from './mc-halving.js';

/** Tuning for {@link createMcAgent}. */
export interface McAgentOptions {
  /** Playouts per candidate action (default 8). */
  readonly rollouts?: number;
  /**
   * Most candidates to search at one decision (default 8); the rest are
   * dropped after ranking. This is the cost control that makes the agent
   * usable at all — work is `candidates × rollouts × playout length`, and
   * the branching factor here reaches 640, so an uncapped decision can cost
   * a minute on its own. Candidates are ranked by the fallback agent's
   * weights, and its own pick is always kept, so the cap narrows the search
   * to the moves a competent policy already likes rather than to an
   * arbitrary prefix.
   */
  readonly maxCandidates?: number;
  /** Game turns simulated per playout (default 2). */
  readonly horizonTurns?: number;
  /**
   * Decision cap inside one playout (default 120 per horizon turn). A
   * backstop against a line that never reaches the turn boundary.
   */
  readonly maxDecisions?: number;
  /**
   * Optional wall-clock budget per decision, in milliseconds. Rounds stop
   * once it is exceeded, so a decision cannot stall an interactive game.
   * **Leaving this unset keeps the agent reproducible**; with it set, the
   * same seed can pick different actions on a differently loaded machine.
   */
  readonly timeMs?: number;
  /** Agent used where the determinizer does not apply (default heuristic). */
  readonly fallback?: Agent;
  /**
   * Agent whose `considered` weights choose the root shortlist (default: the
   * fallback). Item C2 of the improvement plan puts the expert-iteration
   * apprentice here as a root pruner; the fallback still decides the views
   * the search cannot handle. A given ranker also orders a short list that
   * needs no cutting, and since tied means keep the earlier candidate, it
   * breaks every tie.
   */
  readonly ranker?: Agent;
  /** Hidden-site policy passed through to the determinizer (default sample). */
  readonly unknownSites?: 'sample' | 'inert';
  /**
   * Worker threads searching in parallel (default 1 = serial, so no
   * existing benchmark changes its own timing). Rounds are distributed
   * whole (`round % jobs`), and for a fixed `rollouts` budget the decisions
   * are bit-identical to the serial agent's — see
   * specs/2026-07-28-parallel-monte-carlo.md. With a `timeMs` budget and no
   * explicit `rollouts`, the round cap rises to {@link TIME_MODE_ROUND_CAP}
   * so extra workers buy more rounds inside the same wall-clock.
   */
  readonly jobs?: number;
  /**
   * How the playout budget is spread over the candidates (default
   * `'round-robin'`): evenly, or by Sequential Halving at the same total
   * budget. `'decomposed'` searches every forward action in levels —
   * action type → card → action — with Sequential Halving at each level and
   * the same `rollouts × candidates` playouts (see `agents/mc-decomposed`);
   * `candidates` then caps the groups per level instead of the action list,
   * and the search runs serially even when `jobs` is set. Both need a known
   * budget, so a `timeMs` decision always allocates round-robin.
   */
  readonly allocation?: 'round-robin' | 'halving' | 'decomposed';
  /**
   * Playout policy (default uniform). Heuristic playouts cost a view
   * projection per step, so compare them at equal wall-clock (`ms`).
   */
  readonly rolloutPolicy?: RolloutPolicySpec;
  /**
   * Value truncation (item C3): blend the apprentice's value head into the
   * score of every playout that stops before the game ends. See
   * `search/leaf-value`. Unset or λ = 0 is the plain search.
   */
  readonly leafValue?: LeafValueSpec;
  /** Name reported in replays and statistics. */
  readonly name?: string;
}

/**
 * Round ceiling in time-budget mode when `rollouts` is not explicitly set:
 * high enough that the budget, not the cap, ends the search (the serial
 * agent completes its 8-round default long before a 2 s budget expires).
 */
export const TIME_MODE_ROUND_CAP = 4096;

/** Per-candidate playout statistics. */
interface Tally {
  sum: number;
  count: number;
}

/**
 * Narrows the candidate list to at most `limit` actions, ranked by the
 * fallback agent's own weights.
 *
 * Searching every candidate is what makes an uncapped decision unaffordable,
 * but truncating an arbitrary prefix would throw away good moves for no
 * reason. Asking the fallback to weigh them first turns the cap into a
 * prior: the search refines a competent policy's shortlist instead of
 * replacing it. The fallback's own pick is always included, so the agent can
 * never do worse than "the fallback's move was not even considered".
 * `alwaysRank` orders even a list short enough to keep whole, so the
 * ranker's order breaks ties downstream.
 */
export function shortlist(
  context: AgentContext,
  fallback: Agent,
  limit: number,
  alwaysRank = false,
): readonly GameAction[] {
  // The engine has already marked the candidates that undo this phase's
  // progress. Searching them wastes rollouts on moves that cannot improve the
  // position and lets the agent oscillate — see `ai/regress`.
  const actions = forwardActions(context.legalActions);
  if (actions.length <= limit && !alwaysRank) return actions;

  const decision = fallback.chooseAction(context);
  const weights = new Map<GameAction, number>();
  for (const candidate of decision.considered ?? []) weights.set(candidate.action, candidate.weight);

  const ranked = [...actions].sort((a, b) => (weights.get(b) ?? 0) - (weights.get(a) ?? 0));
  const kept = ranked.slice(0, limit);
  if (!kept.includes(decision.action)) kept[kept.length - 1] = decision.action;
  return kept;
}

/** Mean playout value, or `-Infinity` for a candidate with no valid playout. */
function meanOf(tally: Tally): number {
  return tally.count === 0 ? -Infinity : tally.sum / tally.count;
}

/**
 * Builds the transcript's candidate list. Weights are shifted to be
 * non-negative so downstream consumers that treat them as sampling weights
 * stay well-defined; the ordering, which is what the decision rests on, is
 * unchanged.
 */
function buildConsidered(actions: readonly GameAction[], tallies: readonly Tally[]): ConsideredAction[] {
  const means = tallies.map(meanOf);
  const finite = means.filter(value => Number.isFinite(value));
  const floor = finite.length > 0 ? Math.min(...finite) : 0;
  return actions.map((action, i) => ({
    action,
    weight: Number.isFinite(means[i]) ? means[i] - floor + 0.001 : 0,
  }));
}

/**
 * Creates the flat Monte-Carlo agent. Needs no deck lists and no trained
 * weights, so it runs against any opponent in any deck.
 */
export function createMcAgent(options: McAgentOptions = {}): Agent {
  const rounds = Math.max(1, options.rollouts ?? 8);
  const maxCandidates = Math.max(2, options.maxCandidates ?? 8);
  const horizonTurns = Math.max(1, options.horizonTurns ?? 2);
  const maxDecisions = Math.max(1, options.maxDecisions ?? horizonTurns * 120);
  const fallback = options.fallback ?? createHeuristicAgent();
  const ranker = options.ranker ?? fallback;
  const timeMs = options.timeMs;
  const jobs = Math.max(1, options.jobs ?? 1);
  // In time-budget mode with no explicit rollouts, let the budget end the
  // search rather than the serial-tuned 8-round default — this is where
  // extra workers turn into extra rounds (§6 of the plan).
  const roundCap = timeMs !== undefined && options.rollouts === undefined && jobs > 1
    ? TIME_MODE_ROUND_CAP
    : rounds;
  // One pool per agent instance, lazily spawned inside McPool on the first
  // searched decision and reused for the whole game.
  const pool = jobs > 1 ? new McPool(jobs) : null;
  const halving = options.allocation === 'halving';
  const decomposed = options.allocation === 'decomposed';
  const policySpec = options.rolloutPolicy?.kind === 'uniform' ? undefined : options.rolloutPolicy;
  // Built lazily: the card pool arrives with the first decision.
  let rolloutPolicy: ReturnType<typeof createRolloutPolicy>;
  let rolloutPolicyBuilt = false;
  const leafSpec = options.leafValue !== undefined && options.leafValue.lambda > 0 ? options.leafValue : undefined;
  let leaf: LeafValue | undefined;

  return {
    name: options.name ?? `mc:${rounds}@${horizonTurns}t${halving ? 'sh' : decomposed ? 'dc' : ''}${policySpec ? `-${rolloutPolicyLabel(policySpec)}` : ''}${leafSpec ? `-v${leafSpec.lambda}` : ''}${jobs > 1 ? `x${jobs}` : ''}`,

    // The same test `chooseAction` uses below to decide whether to search at
    // all. Publishing it lets a composing agent tell "the rollouts looked at
    // this" apart from "the rollouts handed it to Heuristics 1", which are
    // very different answers wearing the same name.
    canDecide(context: AgentContext): boolean {
      return isDeterminizableView(context.view);
    },

    // The fallback carries per-game state (Heuristics 1's cycle guard). Not
    // resetting it let one game's positions narrow the next game's
    // shortlists, so a game played after others differed from the same seed
    // played alone, and a failing seed could not be replayed on its own.
    startGame(): void {
      fallback.startGame?.();
      if (ranker !== fallback) ranker.startGame?.();
    },

    chooseAction(context: AgentContext): AgentDecision {
      if (context.legalActions.length === 1) return { action: context.legalActions[0], note: 'forced' };
      if (!isDeterminizableView(context.view)) return fallback.chooseAction(context);

      // The decomposed search takes every forward action and does its own
      // pruning per level; the flat ones search a prior-ranked shortlist.
      const searchDecomposed = decomposed && timeMs === undefined;
      const actions = searchDecomposed
        ? forwardActions(context.legalActions)
        : shortlist(context, ranker, maxCandidates, options.ranker !== undefined);
      const view = context.view;
      const searcher: PlayerId = view.self.id;
      const playerIds: [PlayerId, PlayerId] = view.selfIndex === 0
        ? [searcher, view.opponent.id]
        : [view.opponent.id, searcher];
      const cardPool = context.cardPool;
      if (!rolloutPolicyBuilt) {
        rolloutPolicy = createRolloutPolicy(policySpec, cardPool);
        leaf = createLeafValue(leafSpec, cardPool);
        rolloutPolicyBuilt = true;
      }

      // One base seed per decision, drawn from the agent's own stream so a
      // whole game stays reproducible from (seed, decks, agents).
      const baseSeed = Math.floor(context.random() * 0x7fffffff);
      const tallies: Tally[] = actions.map(() => ({ sum: 0, count: 0 }));
      const startedAt = timeMs === undefined ? 0 : Date.now();
      let played = 0;

      /**
       * Plays rounds `firstRound .. firstRound + count - 1` over the given
       * candidates. Round *r* is one determinized world and one playout seed
       * shared by every candidate in it (common random numbers), and its
       * seed depends only on *r*, so a halving phase is a contiguous block
       * of the same global round sequence the round-robin agent plays.
       */
      /** Plays one serial CRN round over the given candidates. */
      function playSerialRound(indices: readonly number[], round: number): void {
        // Common random numbers: one world and one playout seed shared by
        // every candidate this round.
        const roundSeed = (baseSeed + round * 0x9e3779b9) | 0;
        const world = determinizeNull({
          view,
          seed: roundSeed,
          cardPool,
          unknownSites: options.unknownSites,
        });

        for (const i of indices) {
          // A hypothetical world can differ from the true one in ways that
          // make a legal action inapplicable; that candidate loses this
          // round's sample rather than the whole decision.
          const applied = reduce(world.state, actions[i]);
          if (applied.error) continue;
          const result = rollout(applied.state, {
            playerIds,
            searcher,
            unknownInstances: world.unknownInstances,
            horizonTurns,
            maxDecisions,
            random: createRandomStream(roundSeed ^ 0x2545f491),
            policy: rolloutPolicy,
            leaf,
          });
          tallies[i].sum += result.tsd;
          tallies[i].count += 1;
          played++;
        }
      }

      const playRounds = (indices: readonly number[], firstRound: number, count: number, budgetMs: number | undefined): void => {
        if (pool !== null) {
          // Parallel path: workers fill a round-major matrix; accumulating it
          // in ascending (round, candidate) order reproduces the serial
          // loop's float-addition order exactly, so a fixed `rollouts` budget
          // yields bit-identical decisions to jobs=1. The worker derives
          // round r's seed as baseSeed + r·φ, so shifting the base by
          // firstRound·φ makes its round 0 our round firstRound.
          const matrix = pool.runRounds({
            view,
            actions: indices.map(i => actions[i]),
            baseSeed: (baseSeed + firstRound * 0x9e3779b9) | 0,
            roundCap: count,
            horizonTurns,
            maxDecisions,
            unknownSites: options.unknownSites,
            playerIds,
            searcher,
            timeMs: budgetMs,
            rolloutPolicy: policySpec,
            leafValue: leafSpec,
          });
          for (let round = 0; round < count; round++) {
            for (let k = 0; k < indices.length; k++) {
              const value = matrix[round * indices.length + k];
              if (Number.isNaN(value)) continue;
              tallies[indices[k]].sum += value;
              tallies[indices[k]].count += 1;
              played++;
            }
          }
          return;
        }
        for (let round = firstRound; round < firstRound + count; round++) {
          if (budgetMs !== undefined && round > 0 && Date.now() - startedAt >= budgetMs) break;
          playSerialRound(indices, round);
        }
      };

      const everyone = actions.map((_, i) => i);
      let finalists: readonly number[] = everyone;
      let decomposedNote = '';
      if (searchDecomposed && actions.length > 1) {
        // Prior: the fallback's own weights, with its pick on top so its
        // group survives every per-level cap.
        const priorDecision = fallback.chooseAction(context);
        const weights = new Map<GameAction, number>();
        for (const candidate of priorDecision.considered ?? []) weights.set(candidate.action, candidate.weight);
        const prior = actions.map(action =>
          action === priorDecision.action ? Infinity : (weights.get(action) ?? -Infinity));
        const result = decomposedSearch({
          actions,
          prior,
          // The flat agent's budget on the same decision, so the two compare
          // at equal playouts.
          budget: rounds * Math.min(maxCandidates, actions.length),
          groupCap: maxCandidates,
          tallies,
          playRound: (indices, round) => playSerialRound(indices, round),
        });
        finalists = [result.best];
        decomposedNote = ` (decomposed ${result.widths.join('→')})`;
      } else if (halving && timeMs === undefined && actions.length > 2) {
        let survivors: number[] = everyone;
        let nextRound = 0;
        for (const phase of halvingSchedule(actions.length, rounds * actions.length)) {
          playRounds(survivors, nextRound, phase.rounds, undefined);
          nextRound += phase.rounds;
          // Keep the better half by mean; ties keep the earlier (shortlist)
          // order, which is the fallback's own ranking.
          const keep = Math.ceil(survivors.length / 2);
          survivors = [...survivors]
            .sort((a, b) => meanOf(tallies[b]) - meanOf(tallies[a]) || a - b)
            .slice(0, keep);
        }
        finalists = survivors;
      } else {
        playRounds(everyone, 0, pool !== null ? roundCap : rounds, timeMs);
      }

      // No candidate applied in any sampled world — defer rather than guess.
      if (played === 0) return fallback.chooseAction(context);

      // Under halving only the finalists may win: an eliminated candidate's
      // mean rests on fewer playouts and was already judged worse.
      let best = finalists[0];
      let bestMean = -Infinity;
      for (const i of [...finalists].sort((a, b) => a - b)) {
        const value = meanOf(tallies[i]);
        if (value > bestMean) {
          bestMean = value;
          best = i;
        }
      }

      return {
        action: actions[best],
        considered: buildConsidered(actions, tallies),
        // These weights are a *quantity*, not a sampling distribution: shifted
        // mean playout TSD, so differences between them are differences of
        // expected score. Only the searched path may claim it — the delegated
        // returns above hand back the fallback's weights in the fallback's
        // units, and mislabelling those would let a consumer subtract H1's
        // weight soup as though it were score.
        weightUnit: 'tsd',
        search: {
          unit: 'tsd',
          actions,
          means: tallies.map(meanOf),
          counts: tallies.map(t => t.count),
        },
        // The reported weights are TSD *above the worst candidate* (see
        // buildConsidered), not absolute TSD — say so, or a watcher reads
        // the ranking as a score differential it is not.
        note: `mc ${played} playouts over ${actions.length}/${context.legalActions.length} candidates`
          + `${decomposedNote || (finalists.length < actions.length ? ` (halved to ${finalists.length})` : '')}, `
          + `${horizonTurns}t horizon, best mean TSD ${bestMean.toFixed(2)} (w = TSD above worst)`,
      };
    },
  };
}
