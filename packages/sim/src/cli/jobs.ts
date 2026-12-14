/**
 * @module cli/jobs
 *
 * Child-process fan-out for the sim CLIs. Games are independent and fully
 * seeded, so a batch of N games splits into J contiguous seed slices run
 * by J child processes with bit-identical results to a serial run — the
 * merge just preserves seed order. Children are fresh `tsx` processes
 * running the same CLI scripts (worker_threads would need loader
 * gymnastics under tsx; a ~2s process startup amortizes over minutes of
 * simulation).
 */

import { spawn } from 'child_process';
import * as fs from 'fs';

/**
 * CLI entry point shared by the fan-out scripts: with `jobs > 1` run the
 * parent (reporting a failure on stderr with exit code 1), otherwise run
 * the serial body in-process. `exitAfterSerial` forces the exit afterwards,
 * since search agents may hold worker pools that keep the event loop alive.
 */
export function runJobsEntry(
  jobs: number,
  runParent: () => Promise<void>,
  runSerial: () => void,
  exitAfterSerial = true,
): void {
  if (jobs > 1) {
    runParent().catch(err => {
      console.error(err instanceof Error ? err.stack ?? err.message : String(err));
      process.exitCode = 1;
    });
  } else {
    runSerial();
    if (exitAfterSerial) process.exit(0);
  }
}

/**
 * Writes `outFile` as the JSON header line followed by every shard in
 * order, streaming each shard in and deleting it once appended.
 */
export async function mergeShards(outFile: string, header: unknown, shardPaths: readonly string[]): Promise<void> {
  const out = fs.createWriteStream(outFile, { encoding: 'utf-8' });
  out.write(JSON.stringify(header) + '\n');
  for (const shardPath of shardPaths) {
    await new Promise<void>((resolve, reject) => {
      const source = fs.createReadStream(shardPath);
      source.on('error', reject);
      source.on('end', resolve);
      source.pipe(out, { end: false });
    });
    fs.unlinkSync(shardPath);
  }
  await new Promise<void>((resolve, reject) => out.end((err?: Error | null) => (err ? reject(err) : resolve())));
}

/** Sums the first capture group of `pattern` over the children's outputs (0 where it does not match). */
export function sumChildCounts(outputs: readonly string[], pattern: RegExp): number {
  return outputs.reduce((sum, output) => sum + Number(pattern.exec(output)?.[1] ?? 0), 0);
}

/** Parses the JSON after `prefix` on a child's first output line starting with it, or undefined if none. */
export function prefixedJson<T>(output: string, prefix: string): T | undefined {
  const line = output.split('\n').find(l => l.startsWith(prefix));
  return line === undefined ? undefined : JSON.parse(line.slice(prefix.length)) as T;
}

/** One contiguous slice of a game batch. */
export interface GameSlice {
  /** Slice index in [0, jobs). */
  readonly index: number;
  /** First game index (0-based within the batch) of this slice. */
  readonly firstGame: number;
  /** Number of games in this slice. */
  readonly games: number;
}

/** Splits `games` into at most `jobs` contiguous, seed-ordered slices. */
export function sliceGames(games: number, jobs: number): GameSlice[] {
  const sliceCount = Math.max(1, Math.min(jobs, games));
  const slices: GameSlice[] = [];
  let assigned = 0;
  for (let i = 0; i < sliceCount; i++) {
    const size = Math.floor(games / sliceCount) + (i < games % sliceCount ? 1 : 0);
    slices.push({ index: i, firstGame: assigned, games: size });
    assigned += size;
  }
  return slices;
}

/**
 * Runs a CLI script once per argument list, all concurrently, and resolves
 * with each child's captured stdout. Rejects if any child exits non-zero
 * (with its stderr tail in the message). Children inherit the parent's
 * working directory and environment.
 */
export function runChildren(scriptPath: string, argLists: readonly (readonly string[])[]): Promise<string[]> {
  return Promise.all(argLists.map(argList => new Promise<string>((resolve, reject) => {
    const child = spawn('npx', ['tsx', scriptPath, ...argList], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`child ${scriptPath} exited ${code}: ${stderr.slice(-2000)}`));
    });
  })));
}

/** A running child process that can be stopped early. */
export interface ChildHandle {
  /** Resolves with the exit code once the child exits (null when killed). */
  readonly exited: Promise<number | null>;
  /** Captured stderr so far (tail), for error reports. */
  stderrTail(): string;
  /** Stops the child and everything it spawned. Safe to call more than once. */
  kill(): void;
}

/**
 * Starts one CLI script as a child that can be killed mid-run — the
 * sequential gate stops its workers as soon as the test decides. The child
 * leads its own process group, so `kill` reaches the `node` process that
 * `npx tsx` starts and any worker threads or processes it owns.
 */
export function startChild(scriptPath: string, argList: readonly string[]): ChildHandle {
  const child = spawn('npx', ['tsx', scriptPath, ...argList], {
    stdio: ['ignore', 'ignore', 'pipe'],
    detached: true,
  });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-4000);
  });
  let done = false;
  const exited = new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => {
      done = true;
      resolve(code);
    });
  });
  return {
    exited,
    stderrTail: () => stderr,
    kill: () => {
      if (done || child.pid === undefined) return;
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        // Already gone.
      }
    },
  };
}
