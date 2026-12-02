/**
 * @module agents/mc-halving
 *
 * Sequential Halving schedules for the Monte-Carlo root (item B1 of
 * specs/2026-12-01-ai-player-improvement-plan.md), shared by the flat and
 * the decomposed allocations.
 */

/** One Sequential Halving phase: how many rounds the survivors get. */
export interface HalvingPhase {
  /** Candidates searched in this phase. */
  readonly survivors: number;
  /** CRN rounds played over all of them. */
  readonly rounds: number;
}

/**
 * The Sequential Halving schedule for `candidates` actions and a budget of
 * `budget` playouts. Each of ⌈log₂ K⌉ phases gets an equal share of the
 * budget (the last phase also takes what rounding left over), spread evenly
 * over the phase's survivors as whole rounds; survivors halve (rounding up)
 * between phases. Every phase plays at least one round, so the schedule can
 * overspend a budget too small to give each phase one.
 */
export function halvingSchedule(candidates: number, budget: number): HalvingPhase[] {
  if (candidates <= 1) return [{ survivors: Math.max(candidates, 1), rounds: Math.max(1, budget) }];
  const phaseCount = Math.ceil(Math.log2(candidates));
  const perPhase = Math.floor(budget / phaseCount);
  const phases: HalvingPhase[] = [];
  let survivors = candidates;
  let spent = 0;
  for (let phase = 0; phase < phaseCount; phase++) {
    const share = phase === phaseCount - 1 ? budget - spent : perPhase;
    const rounds = Math.max(1, Math.floor(share / survivors));
    phases.push({ survivors, rounds });
    spent += rounds * survivors;
    survivors = Math.ceil(survivors / 2);
  }
  return phases;
}
