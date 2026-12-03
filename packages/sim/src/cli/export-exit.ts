/**
 * @module cli/export-exit
 *
 * Expert-iteration data exporter (item C1 of
 * specs/2026-12-01-ai-player-improvement-plan.md). Plays the champion search
 * agent against itself and writes, for the decisions it searched in full,
 * the featurized view, the featurized candidates, and the search's root
 * statistics: each searched candidate's mean playout value and playout
 * count. These are the apprentice's soft Q targets. The move the search
 * chose is never written, so nothing here can be cloned as a choice; the
 * targets are playout outcomes (see the AI training policy in CLAUDE.md).
 *
 * **Playout cap randomization** (KataGo): each decision runs the full search
 * (`--full`) with probability `--full-fraction` and the cheap one
 * (`--cheap`) otherwise. Only full searches become training samples; cheap
 * ones move the game along at a fraction of the cost. The coin comes from
 * the exporter's own stream, so the agents' streams are untouched.
 *
 * **Value-only samples** (`--value-fraction f`): a cheap decision is written,
 * with probability f, as a state with no candidates and no Q targets. It
 * teaches only the value and auxiliary heads, from the game's outcome.
 * Outcomes need no full search, so `--full-fraction 0 --value-fraction f`
 * plays fast cheap games for them alone: the value head overfits when
 * outcomes are scarce, and outcome games are cheap to add. The coin is a
 * separate stream, so the games themselves are the same with or without it.
 *
 * Every game also writes a result line with the auxiliary targets: the
 * winner, the game length, and each seat's final marshalling points by
 * category.
 *
 * Each sample also carries Heuristics 1's weight, tie flag and rank for every
 * candidate (`prior`), which the apprentice reads as an input feature.
 *
 * Output is JSONL: a header line (`k: 'h'`, with the card-content table),
 * decision lines (`k: 'd'`), and result lines (`k: 'r'`). `--jobs N` fans the
 * batch over N children and merges their shards in seed order, so the
 * merged file does not depend on N.
 *
 * Usage:
 *   npm run export-exit -w @meccg/sim -- [--games 20] [--seed 1] [--deck-pool train]
 *     [--full 'mc:rollouts=16/candidates=8/turns=1'] [--cheap 'mc:rollouts=2/candidates=4/turns=1']
 *     [--full-fraction 0.25] [--value-fraction 0] [--generation 0] [--max-decisions 25000] [--jobs N]
 *     [--out exit.jsonl]
 */

import * as fs from 'fs';
import { loadCardPool } from '@meccg/shared';
import { playGame } from '../runner.js';
import type { Agent, AgentContext, AgentDecision } from '../types.js';
import {
  FEATURE_SPEC_VERSION,
  ACTION_TYPES,
  buildCardVocab,
  buildCardContentTable,
  featurizeState,
  featurizeActions,
  GLOBAL_FEATURE_WIDTH,
  ENTITY_FEATURE_WIDTH,
  ACTION_FEATURE_WIDTH,
  CARD_CONTENT_NAMES,
  CARD_CONTENT_VERSION,
} from '../features/index.js';
import type { CardVocab } from '../features/index.js';
import { loadDeck, listApprovedDecks } from '../decks.js';
import type { LoadedDeck } from '../decks.js';
import { rotationPairs, deckPairForSeed } from '../deck-rotation.js';
import { createRandomStream } from '../random-stream.js';
import { parseCliArgs, numberFlag, stringFlag, resolveAgent } from './common.js';
import { sliceGames, runChildren } from './jobs.js';
import { rootTargets, heuristicPrior, PRIOR_WIDTH, PRIOR_VERSION } from '../exit-data.js';

const args = parseCliArgs(process.argv.slice(2));
const games = numberFlag(args, 'games', 20);
const baseSeed = numberFlag(args, 'seed', 1);
const fullSpec = stringFlag(args, 'full') ?? 'mc:rollouts=16/candidates=8/turns=1';
const cheapSpec = stringFlag(args, 'cheap') ?? 'mc:rollouts=2/candidates=4/turns=1';
const fullFraction = numberFlag(args, 'full-fraction', 0.25);
const valueFraction = numberFlag(args, 'value-fraction', 0);
const generation = numberFlag(args, 'generation', 0);
const maxDecisions = numberFlag(args, 'max-decisions', 25000);
const outFile = stringFlag(args, 'out') ?? 'exit.jsonl';
const jobs = numberFlag(args, 'jobs', 1);
const firstGame = numberFlag(args, 'first-game', 0);
const noHeader = args.flags['no-header'] === true;
const poolFlag = stringFlag(args, 'deck-pool') ?? 'train';
const pool = poolFlag === 'train' || poolFlag === 'held-out'
  ? poolFlag
  : poolFlag.split(',').map(id => id.trim()).filter(id => id.length > 0);
const deckPairs = rotationPairs(pool, listApprovedDecks().map(d => d.id));

/** MP categories written per seat, in this order. */
const MP_CATEGORIES = ['character', 'item', 'faction', 'ally', 'kill', 'misc'] as const;

/** The export header (identical in serial and parallel runs). */
function headerRecord(vocab: CardVocab): Record<string, unknown> {
  return {
    k: 'h',
    kind: 'meccg-exit-data',
    formatVersion: 2,
    featureSpecVersion: FEATURE_SPEC_VERSION,
    cardContentVersion: CARD_CONTENT_VERSION,
    vocabSize: vocab.size,
    vocabHash: vocab.hash,
    actionTypeCount: ACTION_TYPES.length,
    globalWidth: GLOBAL_FEATURE_WIDTH,
    entityWidth: ENTITY_FEATURE_WIDTH,
    actionWidth: ACTION_FEATURE_WIDTH,
    // Heuristics 1's opinion of each candidate, an input (see heuristicPrior).
    priorWidth: PRIOR_WIDTH,
    priorVersion: PRIOR_VERSION,
    cardContentNames: CARD_CONTENT_NAMES,
    cardContent: buildCardContentTable(loadCardPool(), vocab),
    // Targets are mean playout TSD (CoE 10.3 tournament-score differential;
    // a decided game scores ±WIN_TSD), from the acting seat's side.
    targetUnit: 'tsd',
    full: fullSpec,
    cheap: cheapSpec,
    fullFraction,
    valueFraction,
    generation,
    deckPool: poolFlag,
    games,
    baseSeed,
    maxDecisions,
    createdAt: new Date().toISOString(),
  };
}

/** Child / serial mode: play `games` games from `firstGame`, write lines. */
function runSerial(): void {
  const cardPool = loadCardPool();
  const vocab = buildCardVocab(cardPool);
  const out = fs.openSync(outFile, 'w');
  if (!noHeader) fs.writeSync(out, JSON.stringify(headerRecord(vocab)) + '\n');

  const deckCache = new Map<string, LoadedDeck>();
  const deck = (id: string): LoadedDeck => {
    let loaded = deckCache.get(id);
    if (!loaded) {
      loaded = loadDeck(id);
      deckCache.set(id, loaded);
    }
    return loaded;
  };

  let samples = 0;
  let valueSamples = 0;
  const startedAt = Date.now();
  for (let g = 0; g < games; g++) {
    const gameIndex = firstGame + g;
    const seed = baseSeed + gameIndex;
    const pair = deckPairForSeed(deckPairs, baseSeed, seed);

    /**
     * One seat's player: full search on a `fullFraction` coin, cheap search
     * otherwise; full searches are written as samples. Fresh agents per game
     * keep games independent of each other.
     */
    const seatAgent = (seat: number): Agent => {
      const full = resolveAgent(fullSpec);
      const cheap = resolveAgent(cheapSpec);
      const coin = createRandomStream((seed * 2 + seat) ^ 0x3c6ef372);
      // A separate stream, so asking for value samples leaves the
      // full/cheap coin, and with it the games, unchanged.
      const valueCoin = createRandomStream((seed * 2 + seat) ^ 0x1b873593);
      return {
        name: `exit:${seat}`,
        chooseAction(context: AgentContext): AgentDecision {
          if (context.legalActions.length === 1) return { action: context.legalActions[0], note: 'forced' };
          if (coin() >= fullFraction) {
            if (valueFraction > 0 && valueCoin() < valueFraction) {
              const state = featurizeState(context.view, context.cardPool, vocab);
              fs.writeSync(out, JSON.stringify({
                k: 'd',
                game: gameIndex,
                seat,
                turn: context.view.turnNumber,
                global: state.global,
                entities: state.entities,
                q: [],
              }) + '\n');
              valueSamples++;
            }
            return cheap.chooseAction(context);
          }
          const decision = full.chooseAction(context);
          const targets = rootTargets(context, decision);
          if (targets.length >= 2) {
            const state = featurizeState(context.view, context.cardPool, vocab);
            const actions = featurizeActions(context.view, context.cardPool, vocab);
            fs.writeSync(out, JSON.stringify({
              k: 'd',
              game: gameIndex,
              seat,
              turn: context.view.turnNumber,
              global: state.global,
              entities: state.entities,
              candidates: actions.candidates,
              mask: actions.mask,
              prior: heuristicPrior(context),
              q: targets,
            }) + '\n');
            samples++;
          }
          return decision;
        },
      };
    };

    const run = playGame({
      agents: [seatAgent(0), seatAgent(1)],
      decks: [deck(pair[0]), deck(pair[1])],
      seed,
      maxDecisions,
      cardPool,
    });
    const players = run.finalState.players;
    fs.writeSync(out, JSON.stringify({
      k: 'r',
      game: gameIndex,
      seed,
      decks: pair,
      outcome: run.result.outcome,
      winnerIndex: run.winnerIndex,
      turns: run.result.turns,
      decisions: run.result.decisions,
      mp: [0, 1].map(i => MP_CATEGORIES.map(c => players[i].marshallingPoints[c])),
    }) + '\n');
    console.log(`  game ${gameIndex + 1} (seed ${seed}, ${pair.join(' vs ')}): ${run.result.outcome}, ${run.result.turns} turns, ${samples} samples so far, ${((Date.now() - startedAt) / 1000).toFixed(0)}s`);
  }
  fs.closeSync(out);
  console.log(`Wrote ${samples} samples (+${valueSamples} value-only) from ${games} games to ${outFile}`);
}

/** Parent mode: fan out over children, then merge shards in game order. */
async function runParent(): Promise<void> {
  const slices = sliceGames(games, jobs);
  console.log(`Export (ExIt gen ${generation}): ${games} games over ${slices.length} jobs, full ${fullSpec} on ${(fullFraction * 100).toFixed(0)}% of decisions, cheap ${cheapSpec}, decks ${poolFlag}`);
  const shardPaths = slices.map(slice => `${outFile}.shard${slice.index}`);
  const outputs = await runChildren(process.argv[1], slices.map((slice, i) => [
    '--games', String(slice.games),
    '--first-game', String(slice.firstGame),
    '--seed', String(baseSeed),
    '--deck-pool', poolFlag,
    '--full', fullSpec,
    '--cheap', cheapSpec,
    '--full-fraction', String(fullFraction),
    '--value-fraction', String(valueFraction),
    '--generation', String(generation),
    '--max-decisions', String(maxDecisions),
    '--out', shardPaths[i],
    '--no-header',
    '--jobs', '1',
  ]));
  const vocab = buildCardVocab(loadCardPool());
  const out = fs.openSync(outFile, 'w');
  fs.writeSync(out, JSON.stringify(headerRecord(vocab)) + '\n');
  for (const shard of shardPaths) {
    fs.writeSync(out, fs.readFileSync(shard));
    fs.unlinkSync(shard);
  }
  fs.closeSync(out);
  const total = outputs.reduce((sum, o) => sum + Number(/Wrote (\d+) samples/.exec(o)?.[1] ?? 0), 0);
  const valueTotal = outputs.reduce((sum, o) => sum + Number(/\(\+(\d+) value-only\)/.exec(o)?.[1] ?? 0), 0);
  console.log(`Wrote ${total} samples (+${valueTotal} value-only) from ${games} games to ${outFile}`);
}

if (require.main === module) {
  if (jobs > 1) {
    runParent().catch(err => {
      console.error(err instanceof Error ? err.stack ?? err.message : String(err));
      process.exitCode = 1;
    });
  } else {
    runSerial();
    // Search agents may hold worker pools that keep the event loop alive.
    process.exit(0);
  }
}
