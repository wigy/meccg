/**
 * @module render-game-over.test
 *
 * Regression test for bug report e266e75aeb194e54 (game msp2hpsg-r85hrs, seq
 * 1165): a player stored The Arkenstone [M] (le-418), Vile Fumes (wh-54) and
 * Blasting Fire (wh-51) at a site during Organization. The marshalling-point
 * totals were correct (16 item MP, including the 5 from these three stored
 * items), but the Game Over view's card-thumbnail row for the "item" category
 * did not display them.
 *
 * Root cause: `collectMPCards`'s killPile loop only attributed a card to a
 * category when it had an explicit `storable-at` effect or a
 * `killMarshallingPoints` field (defeated creatures). Regular items — storable
 * at any Haven without a `storable-at` effect, per CoE rule 2.II.4 — fell
 * through both branches and were silently dropped from the display, even
 * though `recompute-derived.ts`'s `addItemMP` fallback already counted their
 * MP toward the authoritative total.
 *
 * Also covers a second display bug (game my8w17q8-9b1rvm, seq 1123): a
 * character eliminated in company-vs-company combat (Orc Captain le-31,
 * Gildor Inglorion tw-158) lands in the killer's MP pile and, per CoE 3.v,
 * counts as kill MP — `recompute-derived.ts` already scored it. But the
 * killPile loop only recognised `killMarshallingPoints`, so characters (which
 * carry `marshallingPoints`) and allies placed there by Come at Need (as-25)
 * were dropped from the Kill row's card images.
 */

import { describe, test, expect } from 'vitest';
import type { CardDefinition, CardDefinitionId, CharacterInPlay } from '@meccg/shared';
import { collectMPCards } from './render-game-over.js';

const ARKENSTONE_M = 'le-418' as CardDefinitionId;
const VILE_FUMES = 'wh-54' as CardDefinitionId;
const BLASTING_FIRE = 'wh-51' as CardDefinitionId;

const cardPool = {
  [ARKENSTONE_M]: {
    id: ARKENSTONE_M,
    name: 'The Arkenstone',
    cardType: 'minion-resource-item',
    marshallingPoints: 3,
    marshallingCategory: 'item',
  },
  [VILE_FUMES]: {
    id: VILE_FUMES,
    name: 'Vile Fumes',
    cardType: 'minion-resource-item',
    marshallingPoints: 1,
    marshallingCategory: 'item',
  },
  [BLASTING_FIRE]: {
    id: BLASTING_FIRE,
    name: 'Blasting Fire',
    cardType: 'minion-resource-item',
    marshallingPoints: 1,
    marshallingCategory: 'item',
  },
} as unknown as Readonly<Record<string, CardDefinition>>;

describe('collectMPCards includes regular stored items without a storable-at effect', () => {
  test('stored items with no storable-at effect appear in the item category', () => {
    const killPile = [
      { instanceId: 'p1-28', definitionId: ARKENSTONE_M, storedAtSite: 'le-367' as CardDefinitionId },
      { instanceId: 'p1-30', definitionId: VILE_FUMES, storedAtSite: 'le-367' as CardDefinitionId },
      { instanceId: 'p1-11', definitionId: BLASTING_FIRE, storedAtSite: 'le-367' as CardDefinitionId },
    ];

    const result = collectMPCards({} as Readonly<Record<string, CharacterInPlay>>, [], killPile, cardPool);

    expect(result.item).toEqual([
      { defId: ARKENSTONE_M, mp: 3 },
      { defId: VILE_FUMES, mp: 1 },
      { defId: BLASTING_FIRE, mp: 1 },
    ]);
  });
});

const SLAYER = 'le-90' as CardDefinitionId;
const ORC_CAPTAIN = 'le-31' as CardDefinitionId;
const GILDOR = 'tw-158' as CardDefinitionId;
const MY_PRECIOUS = 'dm-29' as CardDefinitionId;
const ZERO_MP_CHAR = 'tw-999' as CardDefinitionId;
const ALLY = 'tw-998' as CardDefinitionId;

const cvccPool = {
  [SLAYER]: {
    id: SLAYER,
    name: 'Slayer',
    cardType: 'hazard-creature',
    killMarshallingPoints: 2,
  },
  [ORC_CAPTAIN]: {
    id: ORC_CAPTAIN,
    name: 'Orc Captain',
    cardType: 'minion-character',
    marshallingPoints: 2,
  },
  [GILDOR]: {
    id: GILDOR,
    name: 'Gildor Inglorion',
    cardType: 'hero-character',
    marshallingPoints: 1,
  },
  [MY_PRECIOUS]: {
    id: MY_PRECIOUS,
    name: 'My Precious',
    cardType: 'hero-character',
    marshallingPoints: 0,
    killMarshallingPoints: -1,
  },
  [ZERO_MP_CHAR]: {
    id: ZERO_MP_CHAR,
    name: 'Zero MP Character',
    cardType: 'hero-character',
    marshallingPoints: 0,
  },
  [ALLY]: {
    id: ALLY,
    name: 'Some Ally',
    cardType: 'hero-resource-ally',
    marshallingPoints: 2,
    marshallingCategory: 'ally',
  },
} as unknown as Readonly<Record<string, CardDefinition>>;

const noChars = {} as Readonly<Record<string, CharacterInPlay>>;

describe('collectMPCards includes characters eliminated in company-vs-company combat', () => {
  test('reported situation: defeated creature and eliminated minion character both shown under kill', () => {
    const killPile = [
      { instanceId: 'p1-50', definitionId: SLAYER },
      { instanceId: 'p2-3', definitionId: ORC_CAPTAIN },
    ];
    const result = collectMPCards(noChars, [], killPile, cvccPool);
    expect(result.kill).toEqual([
      { defId: SLAYER, mp: 2 },
      { defId: ORC_CAPTAIN, mp: 2 },
    ]);
    expect(result.character).toEqual([]);
  });

  test('eliminated hero character is shown under kill with its MP', () => {
    const result = collectMPCards(noChars, [], [{ definitionId: GILDOR }], cvccPool);
    expect(result.kill).toEqual([{ defId: GILDOR, mp: 1 }]);
  });

  test('printed negative kill MP of a character is shown', () => {
    const result = collectMPCards(noChars, [], [{ definitionId: MY_PRECIOUS }], cvccPool);
    expect(result.kill).toEqual([{ defId: MY_PRECIOUS, mp: -1 }]);
  });

  test('character with 0 MP and no kill MP is not listed', () => {
    const result = collectMPCards(noChars, [], [{ definitionId: ZERO_MP_CHAR }], cvccPool);
    expect(result.kill).toEqual([]);
    expect(result.character).toEqual([]);
  });

  test('ally placed in the pile (Come at Need) is listed under kill, not ally', () => {
    const result = collectMPCards(noChars, [], [{ definitionId: ALLY }], cvccPool);
    expect(result.kill).toEqual([{ defId: ALLY, mp: 2 }]);
    expect(result.ally).toEqual([]);
  });
});
