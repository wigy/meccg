/**
 * @module pimc-diagnostics
 *
 * MECCG measurements of the three game properties that Long, Sturtevant,
 * Buro & Furtak (AAAI 2010) found predict how much Perfect-Information Monte
 * Carlo loses to strategy fusion and non-locality (item B4 of
 * specs/2026-12-01-ai-player-improvement-plan.md). The answer decides whether
 * tree search (D1) is worth building early.
 *
 * Long et al. define the properties on synthetic trees. These are MECCG
 * proxies for them, chosen to be measurable from self-play and to keep
 * each property's meaning:
 *
 * - **Leaf correlation (lc)**, "the probability that all sibling terminal
 *   nodes have the same payoff". At a position some turns before a game
 *   ended, every candidate action is played to the end of the game on the
 *   true (perfect-information) state with the same playout seed, so only the
 *   action differs. lc is the fraction of (position, seed) samples whose
 *   resolved siblings all produced the same winner. It is reported per
 *   distance from the end, because a long game's early leaves are far from
 *   its terminals.
 * - **Bias (b)**, how strongly outcomes favour one player. Per sample, p is
 *   the actor's win rate across the siblings; b is the mean of |2p − 1|.
 * - **Disambiguation factor (df)**, how fast information sets shrink. From
 *   each player's side about the opponent's hand: the fraction of opponent
 *   moves that reveal at least one hidden hand card (per move), and the
 *   fraction of the opponent's unrevealed hand at one turn's start that is
 *   known by the next turn's start (per turn).
 *
 * Reading them (Long et al.): Skat and Hearts have lc ≈ 0.8–1.0 and df ≈ 0.6,
 * where PIMC is near equilibrium play. Low lc with low df is the region
 * where fusion costs real games; high df rescues PIMC even at low lc.
 */

/** Distance-from-end buckets, in game turns. */
export const DISTANCE_BUCKETS: readonly { readonly label: string; readonly min: number; readonly max: number }[] = [
  { label: '0', min: 0, max: 0 },
  { label: '1', min: 1, max: 1 },
  { label: '2', min: 2, max: 2 },
  { label: '3-4', min: 3, max: 4 },
  { label: '5-8', min: 5, max: 8 },
  { label: '9-16', min: 9, max: 16 },
];

/** Bucket index for a distance from the end, or -1 past the last bucket. */
export function bucketOf(turnsToEnd: number): number {
  return DISTANCE_BUCKETS.findIndex(b => turnsToEnd >= b.min && turnsToEnd <= b.max);
}

/**
 * One sample: the actor's outcome per sibling action under one playout seed
 * (1 = actor won, 0 = lost, 0.5 = draw, null = the playout did not reach the
 * end of the game).
 */
export type SiblingOutcomes = readonly (number | null)[];

/** Leaf statistics over a set of samples. */
export interface LeafStats {
  /** Samples with at least two resolved siblings (the ones that count). */
  readonly samples: number;
  /** Fraction of samples whose resolved siblings all share one outcome. */
  readonly leafCorrelation: number;
  /** Fraction of resolved sibling pairs that share an outcome. */
  readonly pairAgreement: number;
  /** Mean |2p − 1|, p = actor's win rate over a sample's siblings. */
  readonly bias: number;
  /** Mean actor win rate over all resolved leaves. */
  readonly actorWinRate: number;
  /** Fraction of all playouts that did not reach the end of the game. */
  readonly unresolved: number;
}

/** Aggregates leaf statistics over samples. */
export function leafStats(samples: readonly SiblingOutcomes[]): LeafStats {
  let counted = 0;
  let allSame = 0;
  let pairs = 0;
  let agreeing = 0;
  let biasSum = 0;
  let wins = 0;
  let leaves = 0;
  let playouts = 0;
  let unresolved = 0;
  for (const sample of samples) {
    playouts += sample.length;
    const resolved = sample.filter((o): o is number => o !== null);
    unresolved += sample.length - resolved.length;
    for (const o of resolved) wins += o;
    leaves += resolved.length;
    if (resolved.length < 2) continue;
    counted++;
    if (resolved.every(o => o === resolved[0])) allSame++;
    for (let i = 0; i < resolved.length; i++) {
      for (let j = i + 1; j < resolved.length; j++) {
        pairs++;
        if (resolved[i] === resolved[j]) agreeing++;
      }
    }
    const p = resolved.reduce((sum, o) => sum + o, 0) / resolved.length;
    biasSum += Math.abs(2 * p - 1);
  }
  return {
    samples: counted,
    leafCorrelation: counted === 0 ? NaN : allSame / counted,
    pairAgreement: pairs === 0 ? NaN : agreeing / pairs,
    bias: counted === 0 ? NaN : biasSum / counted,
    actorWinRate: leaves === 0 ? NaN : wins / leaves,
    unresolved: playouts === 0 ? NaN : unresolved / playouts,
  };
}

/**
 * What one decision point shows about hidden hands: the turn, who acts,
 * each seat's hand, and every instance whose identity has been public.
 */
export interface InfoSnapshot {
  readonly turn: number;
  readonly actorIndex: number;
  readonly hands: readonly [readonly string[], readonly string[]];
  readonly revealed: ReadonlySet<string>;
}

/** Disambiguation measurements over one or more games. */
export interface Disambiguation {
  /** Opponent decisions observed while their hand held hidden cards. */
  readonly moves: number;
  /** Fraction of opponent decisions that revealed ≥ 1 hidden hand card. */
  readonly perMove: number;
  /** Turn transitions observed (with a non-empty hidden hand). */
  readonly turns: number;
  /** Mean fraction of a hidden hand that is known by the next turn's start. */
  readonly perTurn: number;
  /** Mean number of unrevealed cards in the opponent's hand, per decision. */
  readonly meanHiddenHand: number;
}

/** Running totals, so many games can be folded into one result. */
export interface DisambiguationTally {
  moves: number;
  revealingMoves: number;
  turns: number;
  turnFractionSum: number;
  hiddenSum: number;
  hiddenCount: number;
}

/** A fresh tally. */
export function newDisambiguationTally(): DisambiguationTally {
  return { moves: 0, revealingMoves: 0, turns: 0, turnFractionSum: 0, hiddenSum: 0, hiddenCount: 0 };
}

/**
 * Folds one game's snapshots (in decision order) into the tally, from both
 * seats' points of view about the other's hand.
 */
export function addDisambiguation(tally: DisambiguationTally, snapshots: readonly InfoSnapshot[]): void {
  for (const opponent of [0, 1]) {
    const hidden = (s: InfoSnapshot): string[] => s.hands[opponent].filter(id => !s.revealed.has(id));

    for (let k = 0; k < snapshots.length; k++) {
      const now = snapshots[k];
      const hiddenNow = hidden(now);
      tally.hiddenSum += hiddenNow.length;
      tally.hiddenCount++;
      // Only moves made while something is still hidden can disambiguate.
      if (now.actorIndex !== opponent || k + 1 >= snapshots.length || hiddenNow.length === 0) continue;
      const next = snapshots[k + 1];
      tally.moves++;
      if (hiddenNow.some(id => next.revealed.has(id))) tally.revealingMoves++;
    }

    // Per turn: the hidden hand at each turn's first decision, against what
    // is revealed at the next turn's first decision.
    const turnStarts: InfoSnapshot[] = [];
    for (const s of snapshots) {
      if (turnStarts.length === 0 || turnStarts[turnStarts.length - 1].turn !== s.turn) turnStarts.push(s);
    }
    for (let t = 0; t + 1 < turnStarts.length; t++) {
      const start = hidden(turnStarts[t]);
      if (start.length === 0) continue;
      const known = start.filter(id => turnStarts[t + 1].revealed.has(id)).length;
      tally.turns++;
      tally.turnFractionSum += known / start.length;
    }
  }
}

/** The tally's measurements. */
export function disambiguation(tally: DisambiguationTally): Disambiguation {
  return {
    moves: tally.moves,
    perMove: tally.moves === 0 ? NaN : tally.revealingMoves / tally.moves,
    turns: tally.turns,
    perTurn: tally.turns === 0 ? NaN : tally.turnFractionSum / tally.turns,
    meanHiddenHand: tally.hiddenCount === 0 ? NaN : tally.hiddenSum / tally.hiddenCount,
  };
}
