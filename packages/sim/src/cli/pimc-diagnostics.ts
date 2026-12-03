/**
 * @module cli/pimc-diagnostics
 *
 * Measures MECCG's leaf correlation, bias and disambiguation (item B4 of
 * specs/2026-12-01-ai-player-improvement-plan.md; definitions and reading in
 * `pimc-diagnostics`). An analysis, not a match.
 *
 * Plays `--games` self-play games with `--agents`, rotating the deck pair
 * through `--deck-pool` (default the training rotation). Every decision's
 * full state feeds the disambiguation tally. For leaf correlation, each
 * finished game contributes up to `--positions` positions per
 * distance-from-end bucket, sampled from decisions with at least two
 * forward actions. At each one, up to `--siblings` candidate actions are
 * played to the end of the game on the true state, `--seeds` times, each
 * seed shared by all siblings. The playout policy is Heuristics 1 sampled
 * from its weights with ε-uniform moves (`--policy-eps`, default 0.25): a
 * uniform policy rarely finishes a game, and a deterministic one would make
 * every seed the same.
 *
 * Usage:
 *   npm run pimc-diagnostics -w @meccg/sim -- [--games 12] [--agents heuristic,heuristic]
 *     [--deck-pool train|held-out|d1,d2,…] [--positions 2] [--siblings 6] [--seeds 3]
 *     [--policy-eps 0.25] [--max-playout 4000] [--seed S] [--out file.json] [--allow-dirty]
 */

import * as fs from 'fs';
import { forwardActions } from '../ai/regress.js';
import { computeLegalActions, reduce } from '@meccg/shared';
import type { GameState, PlayerId, GameAction } from '@meccg/shared';
import { playGame } from '../runner.js';
import { loadDeck, listApprovedDecks } from '../decks.js';
import type { LoadedDeck } from '../decks.js';
import { rotationPairs, deckPairForSeed } from '../deck-rotation.js';
import { rollout } from '../search/rollout.js';
import { createRolloutPolicy } from '../search/rollout-policy.js';
import { createRandomStream } from '../random-stream.js';
import { loadCardPool } from '@meccg/shared';
import {
  DISTANCE_BUCKETS, bucketOf, leafStats, addDisambiguation, disambiguation, newDisambiguationTally,
} from '../pimc-diagnostics.js';
import type { InfoSnapshot, SiblingOutcomes } from '../pimc-diagnostics.js';
import { parseCliArgs, numberFlag, stringFlag, resolvePair, resolveAgent } from './common.js';
import { verifyTree, describeTree } from './tree-check.js';

const args = parseCliArgs(process.argv.slice(2));
const games = numberFlag(args, 'games', 12);
const positionsPerBucket = numberFlag(args, 'positions', 2);
const siblingCap = numberFlag(args, 'siblings', 6);
const seedsPerPosition = numberFlag(args, 'seeds', 3);
const policyEps = numberFlag(args, 'policy-eps', 0.25);
const maxPlayout = numberFlag(args, 'max-playout', 4000);
const baseSeed = numberFlag(args, 'seed', 1);
const agentSpecs = resolvePair(args, 'agents', ['heuristic', 'heuristic']);
const outFile = stringFlag(args, 'out');
const tree = verifyTree({ moduleDir: __dirname, allowDirty: args.flags['allow-dirty'] === true });

const poolFlag = stringFlag(args, 'deck-pool') ?? 'train';
const pool = poolFlag === 'train' || poolFlag === 'held-out'
  ? poolFlag
  : poolFlag.split(',').map(id => id.trim()).filter(id => id.length > 0);
const deckPairs = rotationPairs(pool, listApprovedDecks().map(d => d.id));
const deckCache = new Map<string, LoadedDeck>();
const deck = (id: string): LoadedDeck => {
  let loaded = deckCache.get(id);
  if (!loaded) {
    loaded = loadDeck(id);
    deckCache.set(id, loaded);
  }
  return loaded;
};

const cardPool = loadCardPool();
const policy = createRolloutPolicy({ kind: 'sample', epsilon: policyEps }, cardPool);

/** A decision position kept for the leaf measurement. */
interface Candidate {
  readonly state: GameState;
  readonly actor: PlayerId;
  readonly turn: number;
}

/** Snapshot of hidden-hand information at one decision. */
function infoSnapshot(state: GameState, actor: PlayerId): InfoSnapshot {
  return {
    turn: state.turnNumber,
    actorIndex: state.players.findIndex(p => p.id === actor),
    hands: [
      state.players[0].hand.map(c => c.instanceId as string),
      state.players[1].hand.map(c => c.instanceId as string),
    ],
    revealed: new Set(Object.keys(state.revealedInstances)),
  };
}

/**
 * Plays `action` from `state` to the end of the game; returns the actor's
 * outcome (1 / 0.5 / 0), or null if the playout stopped first.
 */
function playToEnd(state: GameState, action: GameAction, actor: PlayerId, seed: number): number | null {
  const applied = reduce(state, action);
  if (applied.error) return null;
  const playerIds: [PlayerId, PlayerId] = [state.players[0].id, state.players[1].id];
  const result = rollout(applied.state, {
    playerIds,
    searcher: actor,
    unknownInstances: new Set(),
    horizonTurns: 10_000,
    maxDecisions: maxPlayout,
    // The guard is a horizon as much as a guard; a full-game playout needs room.
    cycleLimit: 200,
    random: createRandomStream(seed),
    policy,
  });
  if (result.end !== 'game-over') return null;
  return result.tsd > 0 ? 1 : result.tsd < 0 ? 0 : 0.5;
}

/** Picks `count` items from `items` without replacement, reproducibly. */
function pick<T>(items: readonly T[], count: number, random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

function percent(value: number): string {
  return Number.isNaN(value) ? '   —' : `${(value * 100).toFixed(0).padStart(3)}%`;
}

function main(): void {
  console.log(`PIMC diagnostics: ${games} game(s) of ${agentSpecs.join(' vs ')}, decks ${poolFlag} (${deckPairs.length} pairs)`);
  console.log(`  ${describeTree(tree)}`);
  console.log(`  leaves: ≤${positionsPerBucket} position(s)/bucket/game × ≤${siblingCap} siblings × ${seedsPerPosition} seed(s), playouts to game end under sampled H1 (ε=${policyEps})`);

  const samplesByBucket: SiblingOutcomes[][] = DISTANCE_BUCKETS.map(() => []);
  const tally = newDisambiguationTally();
  const random = createRandomStream(baseSeed ^ 0x5bd1e995);
  let completedGames = 0;
  const startedAt = Date.now();

  for (let g = 0; g < games; g++) {
    const seed = baseSeed + g;
    const pair = deckPairForSeed(deckPairs, baseSeed, seed);
    const snapshots: InfoSnapshot[] = [];
    const candidates: Candidate[] = [];
    const run = playGame({
      agents: [resolveAgent(agentSpecs[0]), resolveAgent(agentSpecs[1])],
      decks: [deck(pair[0]), deck(pair[1])],
      seed,
      observers: [{
        onStateSnapshot(state, _seq, actor) {
          snapshots.push(infoSnapshot(state, actor));
          candidates.push({ state, actor, turn: state.turnNumber });
        },
      }],
    });
    addDisambiguation(tally, snapshots);
    if (run.result.outcome !== 'completed') {
      console.log(`  game ${g} (seed ${seed}): ${run.result.outcome} — leaves skipped`);
      continue;
    }
    completedGames++;
    const lastTurn = run.finalState.turnNumber;

    // Positions with a real choice, grouped by distance from the end.
    const byBucket: Candidate[][] = DISTANCE_BUCKETS.map(() => []);
    for (const candidate of candidates) {
      const bucket = bucketOf(lastTurn - candidate.turn);
      if (bucket < 0) continue;
      const viable = computeLegalActions(candidate.state, candidate.actor).filter(e => e.viable).map(e => e.action);
      if (forwardActions(viable).length >= 2) byBucket[bucket].push(candidate);
    }

    for (let b = 0; b < DISTANCE_BUCKETS.length; b++) {
      for (const position of pick(byBucket[b], positionsPerBucket, random)) {
        const viable = computeLegalActions(position.state, position.actor).filter(e => e.viable).map(e => e.action);
        const siblings = pick(forwardActions(viable), siblingCap, random);
        for (let s = 0; s < seedsPerPosition; s++) {
          const playoutSeed = Math.floor(random() * 0x7fffffff);
          samplesByBucket[b].push(siblings.map(action => playToEnd(position.state, action, position.actor, playoutSeed)));
        }
      }
    }
    console.log(`  game ${g + 1}/${games} (${pair.join(' vs ')}): ${lastTurn} turns, ${((Date.now() - startedAt) / 1000).toFixed(0)}s`);
  }

  console.log('');
  console.log('── Leaf correlation by distance from the end (turns) ──');
  console.log('turns   samples    lc   pairs  bias  actor-win  unresolved');
  const bucketResults = DISTANCE_BUCKETS.map((bucket, b) => {
    const stats = leafStats(samplesByBucket[b]);
    console.log(`${bucket.label.padEnd(6)} ${String(stats.samples).padStart(8)}  ${percent(stats.leafCorrelation)}  ${percent(stats.pairAgreement)}  ${percent(stats.bias)}     ${percent(stats.actorWinRate)}       ${percent(stats.unresolved)}`);
    return { bucket: bucket.label, ...stats };
  });

  const info = disambiguation(tally);
  console.log('');
  console.log('── Disambiguation (each seat about the other\'s hand) ──');
  console.log(`per opponent move: ${percent(info.perMove)} reveal ≥1 hidden hand card (${info.moves} moves)`);
  console.log(`per turn:          ${percent(info.perTurn)} of the hidden hand at a turn's start is known by the next (${info.turns} turns)`);
  console.log(`hidden hand:       ${info.meanHiddenHand.toFixed(1)} cards on average`);
  console.log('');
  console.log(`completed games: ${completedGames}/${games}; wall ${((Date.now() - startedAt) / 1000).toFixed(0)}s`);
  console.log('Reference (Long et al. 2010): Skat/Hearts lc ≈ 0.8–1.0, df ≈ 0.6 — the region where PIMC is near equilibrium.');

  if (outFile) {
    fs.writeFileSync(outFile, JSON.stringify({
      tree: describeTree(tree), games, completedGames, agents: agentSpecs, decks: poolFlag,
      positionsPerBucket, siblingCap, seedsPerPosition, policyEps, leaves: bucketResults, disambiguation: info,
    }, null, 2) + '\n', 'utf-8');
    console.log(`Results written to ${outFile}`);
  }
}

main();
