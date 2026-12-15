/**
 * @module sites.test
 *
 * A sealed deck has all sites of its side and none of the other's.
 */

import { describe, test, expect } from 'vitest';
import { loadCardPool, sealedSites } from '../../index.js';

const pool = loadCardPool();

describe.each([['hero', 'tw-421', 'le-390'], ['minion', 'le-390', 'tw-421']] as const)('%s sites', (alignment, own, other) => {
  const sites = sealedSites(alignment, pool);

  test('are all there, each once', () => {
    const all = Object.values(pool).filter(def => def.cardType === `${alignment}-site` && !def.id.endsWith('-site'));
    expect(sites.map(e => e.card).sort()).toEqual(all.map(def => def.id).sort());
  });

  test('have four copies of a haven and none of the other side', () => {
    expect(sites.find(e => e.card === own)?.qty).toBe(4);
    expect(sites.some(e => e.card === other)).toBe(false);
  });
});
