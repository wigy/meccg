/**
 * @module catch-coverage.test
 *
 * Guard: every catch clause and error callback in the lobby and game server
 * reports the exception (`reportError`), so no caught exception stays invisible
 * to Shipwerk. A catch that only probes for an expected condition carries an
 * `expected:` comment next to a conditional `reportError`; one that only sees
 * invalid user input carries an `expected-input:` comment.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, test, expect } from 'vitest';

const ROOTS = [__dirname, path.join(__dirname, '../../game-server/src')];
const WINDOW = 6;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'browser' || entry.name === 'testing' || entry.name === 'node_modules') continue;
      out.push(...sourceFiles(full));
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.d.ts') && entry.name !== 'telemetry.ts') {
      out.push(full);
    }
  }
  return out;
}

const CLAUSE = /\bcatch\s*(\(|\{)|\.catch\(|\.on\('error'/;

/** Lines (1-based) of clauses that neither report nor carry an expected-case marker. */
export function unreportedClauses(source: string): number[] {
  const lines = source.split('\n');
  const bad: number[] = [];
  lines.forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
    if (!CLAUSE.test(code)) return;
    const win = lines.slice(i, i + WINDOW + 1).join('\n');
    if (/\breport(?:Parse)?Error\(/.test(win)) return;
    if (/expected-input:/.test(win)) return;
    bad.push(i + 1);
  });
  return bad;
}

describe('catch clauses report their exception', () => {
  test('the checker flags a silent catch and accepts the allowed forms', () => {
    expect(unreportedClauses('try { a(); } catch {\n  return null;\n}')).toEqual([1]);
    expect(unreportedClauses('x.catch(() => 1);')).toEqual([1]);
    expect(unreportedClauses("s.on('error', () => {});")).toEqual([1]);
    expect(unreportedClauses('try {} catch (err) {\n  reportError(err, "x");\n}')).toEqual([]);
    expect(unreportedClauses('try {} catch {\n  // expected-input: bad body.\n}')).toEqual([]);
  });

  test('every catch, .catch and error callback in the servers reports', () => {
    const failures: string[] = [];
    for (const root of ROOTS) {
      for (const file of sourceFiles(root)) {
        for (const line of unreportedClauses(fs.readFileSync(file, 'utf-8'))) {
          failures.push(`${path.relative(path.join(__dirname, '../..'), file)}:${line}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });
});
