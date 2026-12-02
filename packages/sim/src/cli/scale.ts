/**
 * @module cli/scale
 *
 * Prices a budget doubling (item A3 of
 * `specs/2026-12-01-ai-player-improvement-plan.md`). An agent spec with a
 * `{n}` placeholder is played at `multiple × base` against itself at `base`,
 * one fixed-length duplicate-pair match per multiple (the same pair workers
 * as `gate --sprt`, never stopped early). The Elo of each level is then fitted
 * against log₂(multiple) to give **Elo per doubling** — the exchange rate
 * that turns an engine speed-up into Elo, and the bar a slower-but-smarter
 * change has to clear at equal wall-clock.
 *
 * Results are written to `--out` (JSON) after every level, so a long run that
 * is interrupted keeps the levels it finished.
 *
 * Usage:
 *   npm run scale -w @meccg/sim -- --agent 'mc:rollouts={n}/candidates=4/turns=1'
 *     --base 4 [--multiples 2,4] [--pairs 400] [--jobs N]
 *     [--deck-pool train|held-out|d1,d2,…] [--decks d1,d2] [--seed S]
 *     [--max-decisions N] [--out scale.json] [--allow-dirty]
 */

import * as fs from 'fs';
import { parseCliArgs, numberFlag, stringFlag, resolveDecks, resolveList } from './common.js';
import { verifyTree, describeTree } from './tree-check.js';
import { runSequentialTest, printSequentialResult } from './gate-sprt.js';
import type { SequentialTestConfig } from './gate-sprt.js';
import { rotationPairs } from '../deck-rotation.js';
import type { DeckPair } from '../deck-rotation.js';
import { listApprovedDecks } from '../decks.js';
import { GAINER_BOUNDS } from '../sprt.js';
import type { Pentanomial } from '../sprt.js';
import { fitEloPerDoubling } from '../scaling.js';
import type { ScalingPoint } from '../scaling.js';

const args = parseCliArgs(process.argv.slice(2));
const template = stringFlag(args, 'agent');
if (template === undefined || !template.includes('{n}')) {
  throw new Error("scale: --agent '<spec with {n}>' is required, e.g. 'mc:rollouts={n}/candidates=4/turns=1'");
}
const agentTemplate: string = template;
const base = numberFlag(args, 'base', 4);
const multiples = resolveList(args, 'multiples', ['2', '4']).map(Number);
if (multiples.some(m => !Number.isFinite(m) || m <= 0)) throw new Error('scale: --multiples must be positive numbers');
const pairs = numberFlag(args, 'pairs', 400);
const jobs = numberFlag(args, 'jobs', Number(process.env.SIM_JOBS ?? 1) || 1);
const baseSeed = numberFlag(args, 'seed', 1);
const maxDecisions = numberFlag(args, 'max-decisions', 25000);
const outFile = stringFlag(args, 'out');
const tree = verifyTree({ moduleDir: __dirname, allowDirty: args.flags['allow-dirty'] === true });

const specAt = (budget: number): string => agentTemplate.split('{n}').join(String(Math.round(budget)));

function deckPairs(): { pairs: DeckPair[]; description: string } {
  const poolFlag = stringFlag(args, 'deck-pool');
  if (poolFlag === undefined) {
    const decks = resolveDecks(args);
    return { pairs: [[decks[0].id, decks[1].id]], description: `fixed ${decks[0].id}/${decks[1].id}` };
  }
  const pool = poolFlag === 'train' || poolFlag === 'held-out'
    ? poolFlag
    : poolFlag.split(',').map(id => id.trim()).filter(id => id.length > 0);
  const rotation = rotationPairs(pool, listApprovedDecks().map(d => d.id));
  return { pairs: rotation, description: `rotating ${rotation.length} pairs (${poolFlag})` };
}

const signed = (value: number): string => `${value >= 0 ? '+' : ''}${value.toFixed(0)}`;

async function main(): Promise<void> {
  const { pairs: rotation, description } = deckPairs();
  console.log(`Scaling: ${specAt(base)} at ×${multiples.join(', ×')} against itself at ×1`);
  console.log(`  ${describeTree(tree)}`);
  console.log(`  ${pairs} duplicate pairs per level (fixed length); ${jobs} job(s); decks: ${description}; seeds from ${baseSeed}`);

  const points: ScalingPoint[] = [];
  const levels: { multiple: number; spec: string; pentanomial: Pentanomial; failures: number; wallMs: number }[] = [];
  for (const multiple of multiples) {
    const config: SequentialTestConfig = {
      challenger: specAt(base * multiple),
      opponent: specAt(base),
      // Reported for reference only; the match plays all its pairs.
      bounds: GAINER_BOUNDS,
      baseSeed,
      maxPairs: pairs,
      jobs,
      deckPairs: rotation,
      maxDecisions,
      stopEarly: false,
    };
    const result = await runSequentialTest(config);
    printSequentialResult(`×${multiple}`, config, result);
    points.push({ multiple, pentanomial: result.status.pentanomial });
    levels.push({
      multiple,
      spec: config.challenger,
      pentanomial: result.status.pentanomial,
      failures: result.failures,
      wallMs: result.wallMs,
    });
    if (outFile) {
      fs.writeFileSync(outFile, JSON.stringify({
        tree: describeTree(tree), agent: agentTemplate, base, pairsPerLevel: pairs, baseSeed, decks: description, levels,
      }, null, 2) + '\n', 'utf-8');
    }
  }

  const fit = fitEloPerDoubling(points);
  console.log('');
  console.log('── Elo against log₂(budget) ──');
  console.log('budget     doublings   pairs   score    Elo ± se');
  for (const p of fit.points) {
    console.log(`×${String(p.multiple).padEnd(9)} ${p.doublings.toFixed(2).padStart(9)} ${String(p.pairs).padStart(7)} ${(p.score * 100).toFixed(1).padStart(6)}%  ${signed(p.elo).padStart(5)} ± ${p.se.toFixed(0)}`);
  }
  console.log('');
  console.log(`Elo per doubling: ${signed(fit.eloPerDoubling)} ± ${fit.se.toFixed(0)} (95%: ${signed(fit.low)} to ${signed(fit.high)})`);
  const failures = levels.reduce((sum, l) => sum + l.failures, 0);
  if (failures > 0) {
    console.log(`WARNING: ${failures} pair(s) had a non-completed game and were left out`);
    process.exitCode = 1;
  }
  if (outFile) {
    const saved = JSON.parse(fs.readFileSync(outFile, 'utf-8')) as Record<string, unknown>;
    saved['fit'] = fit;
    fs.writeFileSync(outFile, JSON.stringify(saved, null, 2) + '\n', 'utf-8');
    console.log(`Results written to ${outFile}`);
  }
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
