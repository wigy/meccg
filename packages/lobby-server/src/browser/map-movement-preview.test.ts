/**
 * @module map-movement-preview.test
 *
 * Tests for the full map's "Possible moves" layer data: the server-provided
 * movement preview is placed at site coordinates (or the region centroid as
 * a fallback), unknown sites are dropped, and a destination is linked to a
 * `plan-movement` action only when a viable one exists for exactly that
 * company and site instance — in any other phase the markers are
 * informational only.
 */

import './test-dom-bootstrap.js'; // must precede the render imports (load-time window access)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, test, expect, beforeAll } from 'vitest';
import { loadCardPool } from '@meccg/shared';
import type { CardDefinitionId, CardInstanceId, EvaluatedAction, MovementPreviewEntry, PlayerView } from '@meccg/shared';
// Load the map modules through the usual entry chain first: map-mode and the
// company views import each other, and entering the cycle at map-mode fails.
import './render-piles.js';
import { loadCoordinates } from './map-coordinates.js';
import { movementPreviewLabel, placePreviewDestinations } from './map-movement-preview.js';

const pool = loadCardPool();

const BREE = 'tw-378' as CardDefinitionId; // border-hold with own coordinates
const HERMITS_HILL = 'dm-32' as CardDefinitionId; // no own coordinates — region centroid
const NO_SUCH_SITE = 'zz-404' as CardDefinitionId;
const COMPANY = 'company-p1-0';

const ENTRIES: MovementPreviewEntry[] = [
  { siteDefinitionId: BREE, instanceId: 'p1-s1' as CardInstanceId, movementType: 'starter', source: 'site-deck' },
  { siteDefinitionId: HERMITS_HILL, instanceId: 'p1-s2' as CardInstanceId, movementType: 'region', regionDistance: 3, source: 'site-deck' },
  { siteDefinitionId: NO_SUCH_SITE, instanceId: 'p1-s3' as CardInstanceId, movementType: 'region', regionDistance: 2, source: 'site-deck' },
];

const PLAN_BREE: EvaluatedAction = {
  action: { type: 'plan-movement', player: 'p1', companyId: COMPANY, destinationSite: 'p1-s1' },
  viable: true,
} as unknown as EvaluatedAction;

const VIEW_WITHOUT_ACTIONS = {
  self: { movementPreview: { [COMPANY]: { destinations: ENTRIES } } },
  legalActions: [],
} as unknown as PlayerView;

const VIEW_WITH_ACTION = {
  self: { movementPreview: { [COMPANY]: { destinations: ENTRIES } } },
  legalActions: [PLAN_BREE],
} as unknown as PlayerView;

beforeAll(async () => {
  const json = readFileSync(resolve(__dirname, '../../public/data/site-coordinates.json'), 'utf8');
  (globalThis as unknown as { fetch: unknown }).fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(json) as unknown) });
  await loadCoordinates();
});

describe('Possible moves layer data', () => {
  test('places sites at their own coordinates, else the region centroid, and drops unknown sites', () => {
    const placed = placePreviewDestinations(VIEW_WITHOUT_ACTIONS, COMPANY, pool);
    expect(placed.map(p => p.entry.instanceId)).toEqual(['p1-s1', 'p1-s2']);
    expect(placed[0].approximate).toBe(false);
    expect(placed[1].approximate).toBe(true);
  });

  test('outside Organization no marker carries an action (informational only)', () => {
    const placed = placePreviewDestinations(VIEW_WITHOUT_ACTIONS, COMPANY, pool);
    expect(placed.every(p => p.action === null)).toBe(true);
  });

  test('a destination links to the viable plan-movement for the same company and site', () => {
    const placed = placePreviewDestinations(VIEW_WITH_ACTION, COMPANY, pool);
    expect(placed[0].action).toBe(PLAN_BREE.action);
    expect(placed[1].action).toBeNull();
  });

  test('another company, or a view without a preview, yields nothing', () => {
    expect(placePreviewDestinations(VIEW_WITH_ACTION, 'company-p1-9', pool)).toEqual([]);
    expect(placePreviewDestinations({ self: {}, legalActions: [] } as unknown as PlayerView, COMPANY, pool)).toEqual([]);
  });

  test('labels describe how the destination is reached', () => {
    expect(movementPreviewLabel(ENTRIES[0])).toBe('starter movement');
    expect(movementPreviewLabel(ENTRIES[1])).toBe('region movement, 3 regions');
  });
});
