/**
 * @module http/route-names.test
 *
 * Every pattern route carries an OpenTelemetry route template that matches
 * its own regex: `{name}` placeholders, one per capture group.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, test, expect } from 'vitest';

process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-route-names-'));
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

/** Segments tried for a placeholder: plain text, digits, hex, and the alternatives used by enum groups. */
const SAMPLES = ['x1', '12', 'a1', 'ai', 'log', 'approve'];

/** Replace each placeholder with a sample segment so that `re` matches, or null if none works. */
function sampleFor(route: string, re: RegExp): string | null {
  const parts = route.split(/\{[^}]+\}/);
  const pick = (i: number, acc: string): string | null => {
    if (i === parts.length - 1) return re.test(acc + parts[i]) ? acc + parts[i] : null;
    for (const sample of SAMPLES) {
      const found = pick(i + 1, acc + parts[i] + sample);
      if (found) return found;
    }
    return null;
  };
  return pick(0, '');
}

describe('pattern route names', () => {
  test('every route is a template matched by its own regex', async () => {
    const { API_PATTERN_ROUTES, SYSTEM_PATTERN_ROUTES } = await import('./routes.js');
    const all = [...API_PATTERN_ROUTES, ...SYSTEM_PATTERN_ROUTES];
    expect(all.length).toBeGreaterThan(0);
    for (const r of all) {
      expect(r.route.startsWith('/api/'), r.route).toBe(true);
      const placeholders = r.route.match(/\{[^}]+\}/g) ?? [];
      const groups = new RegExp(`${r.re.source}|`).exec('')!.length - 1;
      expect(placeholders, r.route).toHaveLength(groups);
      expect(sampleFor(r.route, r.re), r.route).not.toBeNull();
    }
  });
});
