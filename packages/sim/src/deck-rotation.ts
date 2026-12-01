/**
 * @module deck-rotation
 *
 * Deck schedules for duplicate-pair gates.
 *
 * A gate that plays every pair on the same two decks measures the agents on
 * one matchup and calls it strength. Rotating the deck pair through the
 * approved pool spreads the sample over every matchup, while each pair still
 * plays one seed and one deck pair twice with the agents swapped across
 * seats and decks, so the matchup's imbalance cancels inside the pair.
 *
 * A few approved decks are **held out**: they never appear in the default
 * rotation, so a change tuned against the rotation can be confirmed on
 * matchups it was never measured on (`--deck-pool held-out`). The held-out
 * pool is every pair that includes at least one held-out deck.
 *
 * The schedule is a pure function of the seed, so parallel workers and
 * reruns agree on which decks every seed plays.
 */

/** Approved decks kept out of the default rotation, for final confirmation only. */
export const HELD_OUT_DECKS: readonly string[] = ['challenge-deck-d'];

/** An ordered deck pair: deck for seat 0, deck for seat 1. */
export type DeckPair = readonly [string, string];

/** Every unordered pair of distinct decks in `pool`, in a stable order. */
export function allDeckPairs(pool: readonly string[]): DeckPair[] {
  const unique = [...new Set(pool)];
  const pairs: DeckPair[] = [];
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) pairs.push([unique[i], unique[j]]);
  }
  return pairs;
}

/**
 * The deck pairs a rotation cycles through.
 *
 * - `train`: pairs of approved decks, held-out decks excluded.
 * - `held-out`: pairs with at least one held-out deck in them.
 * - an explicit list of deck ids: every pair of those decks.
 */
export function rotationPairs(
  pool: 'train' | 'held-out' | readonly string[],
  approved: readonly string[],
  heldOut: readonly string[] = HELD_OUT_DECKS,
): DeckPair[] {
  let pairs: DeckPair[];
  if (pool === 'train') {
    pairs = allDeckPairs(approved.filter(id => !heldOut.includes(id)));
  } else if (pool === 'held-out') {
    pairs = allDeckPairs(approved).filter(([a, b]) => heldOut.includes(a) || heldOut.includes(b));
  } else {
    pairs = allDeckPairs(pool);
  }
  if (pairs.length === 0) {
    throw new Error(`deck pool ${typeof pool === 'string' ? `"${pool}"` : pool.join(',')} has no deck pairs`);
  }
  return pairs;
}

/**
 * The deck pair a seed plays. Consecutive seeds walk the pairs in order, so
 * any window of `pairs.length` consecutive seeds covers every matchup once.
 */
export function deckPairForSeed(pairs: readonly DeckPair[], baseSeed: number, seed: number): DeckPair {
  const n = pairs.length;
  const index = (((seed - baseSeed) % n) + n) % n;
  return pairs[index];
}
