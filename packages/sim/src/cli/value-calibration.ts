/**
 * @module cli/value-calibration
 *
 * Does the apprentice's value head predict real outcomes better than a
 * playout? The first check of value truncation (item C3 of
 * specs/2026-12-01-ai-player-improvement-plan.md; see `value-calibration`).
 *
 * Plays games of `--agent` against itself over the deck rotation. At a
 * `--sample` fraction of the positions a search could handle (at most
 * `--max-positions` per game), it records, for the acting seat:
 *
 * - the value head on the seat's own view, and `W(tsd, turn)` of the score;
 * - `--leaves` one-turn playouts from independently sampled worlds, under
 *   the champion's playout policy, each scored at its leaf by score and by
 *   the value head (on the seat's projected view of the leaf).
 *
 * Once the game ends, every position gets the real outcome. Draws and
 * unfinished games are dropped. The report scores each predictor by
 * log-loss, Brier and sign accuracy: the position's own estimates, one
 * playout, and the mean of all playouts, at several value weights λ.
 *
 * Usage:
 *   npm run value-calibration -w @meccg/sim -- --weights apprentice.json
 *     [--agent 'mc:rollouts=2/candidates=4/turns=1/policy=sample/eps=0.25']
 *     [--games 100] [--seed 40000] [--sample 0.1] [--max-positions 8]
 *     [--leaves 4] [--deck-pool train] [--jobs N] [--rows out.jsonl]
 */

import * as fs from 'fs';
import { loadCardPool, computeTournamentScore } from '@meccg/shared';
import type { PlayerId } from '@meccg/shared';
import { playGame } from '../runner.js';
import type { Agent, AgentContext, AgentDecision } from '../types.js';
import { isDeterminizableView } from '../search/determinize.js';
import { determinizeNull } from '../search/determinize-null.js';
import { rollout } from '../search/rollout.js';
import { createRolloutPolicy } from '../search/rollout-policy.js';
import { leafNetValue, viewNetValue } from '../search/leaf-value.js';
import { forwardActions } from '../ai/regress.js';
import { loadWinProbModel, winProbability } from '../ai/h2/core/winprob.js';
import { loadDeck, listApprovedDecks } from '../decks.js';
import type { LoadedDeck } from '../decks.js';
import { rotationPairs, deckPairForSeed } from '../deck-rotation.js';
import { createRandomStream } from '../random-stream.js';
import { parseCliArgs, numberFlag, stringFlag, resolveAgent } from './common.js';
import { sliceGames, runChildren } from './jobs.js';
import { calibrate, meanLeafProbability } from '../value-calibration.js';
import type { CalibrationLeaf, CalibrationPosition } from '../value-calibration.js';

const args = parseCliArgs(process.argv.slice(2));
const weights = stringFlag(args, 'weights');
if (weights === undefined) throw new Error('value-calibration needs --weights <apprentice weights>.json');
const agentSpec = stringFlag(args, 'agent') ?? 'mc:rollouts=2/candidates=4/turns=1/policy=sample/eps=0.25';
const games = numberFlag(args, 'games', 100);
const baseSeed = numberFlag(args, 'seed', 40000);
const sample = numberFlag(args, 'sample', 0.1);
const maxPositions = numberFlag(args, 'max-positions', 8);
const leafCount = Math.max(1, numberFlag(args, 'leaves', 4));
const jobs = numberFlag(args, 'jobs', 1);
const firstGame = numberFlag(args, 'first-game', 0);
const rowsPath = stringFlag(args, 'rows');
const poolFlag = stringFlag(args, 'deck-pool') ?? 'train';
const pool = poolFlag === 'train' || poolFlag === 'held-out'
  ? poolFlag
  : poolFlag.split(',').map(id => id.trim()).filter(id => id.length > 0);
const deckPairs = rotationPairs(pool, listApprovedDecks().map(d => d.id));

/** The champion's playout policy. */
const POLICY = { kind: 'sample', epsilon: 0.25 } as const;
const HORIZON_TURNS = 1;
const LAMBDAS = [0, 0.25, 0.5, 0.75, 1];

/** Child / serial mode: play, then print one JSON line of positions. */
function runSerial(): void {
  const cardPool = loadCardPool();
  const policy = createRolloutPolicy(POLICY, cardPool);
  const rows: CalibrationPosition[] = [];
  const deckCache = new Map<string, LoadedDeck>();
  const deck = (id: string): LoadedDeck => {
    let loaded = deckCache.get(id);
    if (!loaded) {
      loaded = loadDeck(id);
      deckCache.set(id, loaded);
    }
    return loaded;
  };

  for (let g = 0; g < games; g++) {
    const seed = baseSeed + firstGame + g;
    const pair = deckPairForSeed(deckPairs, baseSeed, seed);
    const coin = createRandomStream(seed ^ 0x2545f491);
    const pending: { seat: number; row: Omit<CalibrationPosition, 'won'> }[] = [];

    const seatAgent = (seat: number): Agent => {
      const inner = resolveAgent(agentSpec);
      return {
        name: `calibrate:${seat}`,
        startGame(): void { inner.startGame?.(); },
        chooseAction(context: AgentContext): AgentDecision {
          const view = context.view;
          if (pending.length < maxPositions
            && isDeterminizableView(view)
            && forwardActions(context.legalActions).length >= 2
            && coin() < sample) {
            const searcher: PlayerId = view.self.id;
            const playerIds: [PlayerId, PlayerId] = view.selfIndex === 0
              ? [searcher, view.opponent.id]
              : [view.opponent.id, searcher];
            const leaves: CalibrationLeaf[] = [];
            for (let l = 0; l < leafCount; l++) {
              const leafSeed = (seed * 7919 + pending.length * 131 + l) ^ 0x68e31da4;
              const world = determinizeNull({ view, seed: leafSeed, cardPool: context.cardPool });
              let value: number | null = null;
              let turn = view.turnNumber;
              const result = rollout(world.state, {
                playerIds,
                searcher,
                unknownInstances: world.unknownInstances,
                horizonTurns: HORIZON_TURNS,
                maxDecisions: HORIZON_TURNS * 120,
                random: createRandomStream(leafSeed ^ 0x2545f491),
                policy,
                // Called only when the playout stops short of the end.
                leaf: (state, who, tsd) => {
                  value = leafNetValue(weights!, context.cardPool, state, who);
                  turn = state.turnNumber;
                  return tsd;
                },
              });
              leaves.push({ tsd: result.tsd, turn, value });
            }
            const tsd = computeTournamentScore(view.self.marshallingPoints, view.opponent.marshallingPoints)
              - computeTournamentScore(view.opponent.marshallingPoints, view.self.marshallingPoints);
            pending.push({
              seat: view.selfIndex,
              row: {
                turn: view.turnNumber,
                tsd,
                value: viewNetValue(weights!, context.cardPool, view),
                leaves,
              },
            });
          }
          return inner.chooseAction(context);
        },
      };
    };

    const result = playGame({
      agents: [seatAgent(0), seatAgent(1)],
      decks: [deck(pair[0]), deck(pair[1])],
      seed,
      maxDecisions: 25000,
      cardPool,
    });
    const winner = result.result.outcome === 'completed' ? result.winnerIndex : null;
    if (winner !== null) for (const p of pending) rows.push({ ...p.row, won: p.seat === winner ? 1 : 0 });
    console.error(`  game ${firstGame + g + 1} (seed ${seed}): ${pending.length} positions, ${winner === null ? 'dropped' : `seat ${winner} won`}`);
  }
  console.log(`ROWS ${JSON.stringify(rows)}`);
  if (jobs <= 1) report(rows);
}

function fmt(x: number): string {
  return Number.isFinite(x) ? x.toFixed(3) : '—';
}

function report(rows: readonly CalibrationPosition[]): void {
  if (rowsPath) fs.writeFileSync(rowsPath, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  const model = loadWinProbModel();
  const won = rows.map(r => r.won);
  const lines: [string, number[]][] = [
    ['W(score) at the position', rows.map(r => winProbability(model, r.tsd, r.turn))],
    ['value head at the position', rows.map(r => (1 + r.value) / 2)],
  ];
  for (const lambda of LAMBDAS) {
    lines.push([`1 playout, λ = ${lambda}`, rows.map(r => meanLeafProbability(model, r, lambda, 1))]);
  }
  for (const lambda of LAMBDAS) {
    lines.push([`${leafCount} playouts, λ = ${lambda}`, rows.map(r => meanLeafProbability(model, r, lambda, leafCount))]);
  }
  console.log(`\n${rows.length} positions from completed games; base rate ${fmt(won.reduce<number>((a, b) => a + b, 0) / Math.max(1, rows.length))}\n`);
  console.log('| predictor | log-loss | Brier | sign |');
  console.log('|---|---|---|---|');
  for (const [name, p] of lines) {
    const s = calibrate(p, won);
    console.log(`| ${name} | ${fmt(s.logLoss)} | ${fmt(s.brier)} | ${(100 * s.sign).toFixed(1)}% |`);
  }
}

async function runParent(): Promise<void> {
  const slices = sliceGames(games, jobs);
  const outputs = await runChildren(process.argv[1], slices.map(slice => [
    '--weights', weights!,
    '--agent', agentSpec,
    '--games', String(slice.games),
    '--first-game', String(slice.firstGame),
    '--seed', String(baseSeed),
    '--sample', String(sample),
    '--max-positions', String(maxPositions),
    '--leaves', String(leafCount),
    '--deck-pool', poolFlag,
    '--jobs', '1',
  ]));
  const rows: CalibrationPosition[] = [];
  for (const output of outputs) {
    const line = output.split('\n').find(l => l.startsWith('ROWS '));
    if (line) rows.push(...(JSON.parse(line.slice('ROWS '.length)) as CalibrationPosition[]));
  }
  report(rows);
}

if (require.main === module) {
  if (jobs > 1) {
    runParent().catch(err => {
      console.error(err instanceof Error ? err.stack ?? err.message : String(err));
      process.exitCode = 1;
    });
  } else {
    runSerial();
    process.exit(0);
  }
}
