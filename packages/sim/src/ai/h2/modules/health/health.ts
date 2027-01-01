/**
 * @module ai/h2/modules/health/health
 *
 * The `health` module — moving items between characters, and banking them.
 *
 * Two actions with very different shapes share this module because they share
 * a subject: who is carrying what.
 *
 * **Storing** an item at a haven is a real marshalling-point decision and the
 * one place H1 already had the arithmetic right — `storeItemMpGain` in
 * `evaluators/common.ts` computes the difference between what an item scores
 * carried and what it scores in the out-of-play pile, which is *negative* for
 * an ordinary item (stored items score nothing unless they carry a
 * `storable-at` override). What H1 could not do is price that difference: it
 * is worth what a point in the item source is worth in this standing, which
 * may be double, or nothing at all.
 *
 * **Transferring** an item between characters moves no points, so no
 * marshalling-point preference is invented for it here — the reasons to
 * transfer — spreading corruption, moving a weapon to the character who will
 * face the strike, freeing a bearer to be stored — are real, but each belongs
 * to a module that owns that concern. What *is* priced, for both actions, is
 * the corruption check CoE 2.II.4.1 and 2.II.5 enqueue unconditionally on the
 * bearer giving up the item — a real, unavoidable risk of losing the
 * character, not a reason to prefer one destination over another. A transfer
 * nothing needs therefore prices at zero or below, never above — and the
 * agent's tie-break takes `pass` over any action no module needs, so an
 * unneeded transfer is never played. When a module one day *wants* an item
 * moved (corruption relief, arming the character who will face a strike), it
 * will say so with a positive utility of its own.
 *
 * The module also prices pulling an item of a character returned to hand
 * (Call of Home, Pilfer Anything Unwatched) back from the discard pile onto a
 * company-mate: that keeps the item, so it is priced like a salvage.
 */

import { CardStatus } from '@meccg/shared';
import type { CardDefinition, CardInstanceId, GameAction } from '@meccg/shared';
import type { Evaluation, H2Module, ModuleContext, Outcome, Rationale } from '../../core/types.js';
import type { MpSource } from '../../core/tsd.js';
import { netTsdDelta } from '../../core/tsd.js';
import { leaf, node } from '../../core/rationale.js';
import { scoredEvaluation } from '../../core/evaluation.js';
import { storeItemMpGain } from '../../../evaluators/common.js';
import { computeCharacterValue } from '../../services/character-value.js';

/** Action types this module scores. */
const OWNED_ACTION_TYPES = [
  'store-item', 'transfer-item', 'salvage-item', 'restore-character-by-effect', 'transfer-returned-item',
] as const;

/** The item an action names, wherever it is attached. */
function itemOf(
  context: ModuleContext,
  instanceId: CardInstanceId | undefined,
): { name: string; definitionId: string; source: MpSource } | null {
  if (!instanceId) return null;
  for (const character of Object.values(context.view.self.characters)) {
    const item = character.items.find(i => i.instanceId === instanceId);
    if (!item) continue;
    const def: CardDefinition | undefined = context.cardPool[item.definitionId];
    const fields = def as unknown as { name?: string; marshallingCategory?: string } | undefined;
    return {
      name: fields?.name ?? (instanceId as string),
      definitionId: item.definitionId,
      source: (fields?.marshallingCategory ?? 'item') as MpSource,
    };
  }
  return null;
}

/** Assumptions every health evaluation rests on. */
const ASSUMPTIONS: readonly string[] = [
  'a transfer moves no marshalling points, which it is — the reasons to transfer '
  + '(spreading corruption, arming the character who will face a strike, freeing a bearer) belong '
  + 'to the modules that own those concerns and are not invented here',
  'storing is priced by the marshalling points it moves and the card it takes out of use; the trip to the haven that made it '
  + 'possible is `travel`\'s cost, not counted twice here',
  'both actions enqueue an unconditional corruption check on the bearer giving up the item '
  + '(CoE 2.II.4.1, 2.II.5), priced at the odds of failing it as the bearer stands right now — '
  + 'not a preference between destinations, but the real cost of acting at all',
];

/**
 * Salvaging an item from a character just eliminated (CoE 3.I.2): each item
 * may go to one unwounded company-mate, and `pass` discards every item still
 * left. So salvaging keeps the item — its marshalling points and the card
 * itself — at the price of the corruption it hands the recipient.
 *
 * It had no owner, so `pass` won on the baseline's zero and the AI threw away
 * every item a dead character carried. In recorded game mu6un0sq-qitwwa the
 * human salvaged a Dagger of Westernesse and a Cram off the fallen.
 */
function evaluateSalvage(action: GameAction, context: ModuleContext): Evaluation | null {
  const record = action as unknown as { itemInstanceId?: CardInstanceId; recipientCharacterId?: CardInstanceId };
  const item = context.view.combat?.salvageItems?.find(i => i.instanceId === record.itemInstanceId);
  if (!item || !record.recipientCharacterId) return null;
  const { standing, tunables } = context;
  const fields = context.cardPool[item.definitionId] as unknown as {
    name?: string; marshallingPoints?: number; marshallingCategory?: string; corruptionPoints?: number;
  } | undefined;
  const name = fields?.name ?? (item.definitionId as string);
  const mp = fields?.marshallingPoints ?? 0;
  const source = (fields?.marshallingCategory ?? 'item') as MpSource;
  const points = mp > 0 ? standing.tsdAfter({ [source]: mp }) - standing.tsd : 0;
  const corruption = fields?.corruptionPoints ?? 0;
  const risk = corruption > 0
    ? computeCharacterValue(context.view, context.cardPool, standing, tunables)
      .corruptionRisk(record.recipientCharacterId, corruption)
    : { tsd: 0, reason: 'the item carries no corruption' };
  const kept = points + tunables.provisionalCardPrice;
  const dtsd = netTsdDelta({ realized: kept, tempo: risk.tsd }, tunables);
  return scoredEvaluation({
    action,
    module: 'health',
    outcomes: [{ p: 1, label: `salvage ${name} rather than discard it`, dtsd }],
    standing,
    headline: `salvage ${name}`,
    detail: [node('item', dtsd, [
      leaf('marshalling points kept', points, { unit: 'tsd', note: `${mp} ${source} MP, at this standing` }),
      leaf('the card kept', tunables.provisionalCardPrice, { unit: 'tsd', tunable: 'provisionalCardPrice' }),
      leaf('corruption handed to the recipient', risk.tsd, { unit: 'tsd', note: risk.reason }),
    ])],
    assumptions: ['`pass` discards every unsalvaged item, so salvaging is priced against losing it'],
  });
}

/**
 * Pulling an item of a character returned to hand back from the discard pile
 * onto a company-mate (Call of Home tw-18: "Any one item held by the removed
 * character may automatically be transferred to another character in his
 * company"; Pilfer Anything Unwatched as-33; Skin-changer td-152). Declining
 * leaves every such item discarded, so a transfer keeps the item — its points
 * and the card — at the price of the corruption it hands the recipient.
 *
 * It had no owner, so every candidate was uncovered and the agent picked one
 * at random: in game myawte14-an6kjx it declined, and Orcrist stayed in the
 * discard pile. No corruption check is charged to the giving character — he
 * has already left play, and this transfer enqueues none.
 */
function evaluateReturnedItemTransfer(action: GameAction, context: ModuleContext): Evaluation | null {
  const record = action as unknown as { itemInstanceId?: CardInstanceId; targetCharacterId?: CardInstanceId };
  const { standing, tunables } = context;
  const assumptions = ['declining leaves the returned character\'s items discarded, so a transfer is priced against losing them'];
  if (!record.itemInstanceId || !record.targetCharacterId) {
    const label = 'keep the returned character\'s items discarded';
    return scoredEvaluation({
      action,
      module: 'health',
      outcomes: [{ p: 1, label, dtsd: 0 }],
      standing,
      headline: label,
      detail: [leaf('items kept', 0, { unit: 'tsd', note: 'every returned item stays in the discard pile' })],
      assumptions,
    });
  }
  const item = context.view.self.discardPile.find(c => c.instanceId === record.itemInstanceId);
  const target = context.view.self.characters[record.targetCharacterId];
  if (!item || !target) return null;
  const fields = context.cardPool[item.definitionId] as unknown as {
    name?: string; marshallingPoints?: number; marshallingCategory?: string; corruptionPoints?: number;
  } | undefined;
  const name = fields?.name ?? (item.definitionId as string);
  const mateName = context.cardPool[target.definitionId]?.name ?? (record.targetCharacterId as string);
  const mp = fields?.marshallingPoints ?? 0;
  const source = (fields?.marshallingCategory ?? 'item') as MpSource;
  const points = mp > 0 ? standing.tsdAfter({ [source]: mp }) - standing.tsd : 0;
  const corruption = fields?.corruptionPoints ?? 0;
  const risk = corruption > 0
    ? computeCharacterValue(context.view, context.cardPool, standing, tunables)
      .corruptionRisk(record.targetCharacterId, corruption)
    : { tsd: 0, reason: 'the item carries no corruption' };
  const dtsd = netTsdDelta({ realized: points + tunables.provisionalCardPrice, tempo: risk.tsd }, tunables);
  const label = `transfer ${name} to ${mateName}`;
  return scoredEvaluation({
    action,
    module: 'health',
    outcomes: [{ p: 1, label: `${label} rather than leave it discarded`, dtsd }],
    standing,
    headline: label,
    detail: [node('item', dtsd, [
      leaf('marshalling points kept', points, { unit: 'tsd', note: `${mp} ${source} MP, at this standing` }),
      leaf('the card kept', tunables.provisionalCardPrice, { unit: 'tsd', tunable: 'provisionalCardPrice' }),
      leaf('corruption handed to the recipient', risk.tsd, { unit: 'tsd', note: risk.reason }),
    ])],
    assumptions,
  });
}

/**
 * Untapping or healing a character for free (Hall of Fire, dm-134: "may choose
 * for one of its characters to untap or heal (from wounded to tapped)").
 *
 * Nobody owned the decision, so `pass` won it on the baseline's zero every
 * time. The two choices are not worth the same, and the recorded human games
 * split exactly along that line:
 *
 * - **A heal** takes a character from wounded to tapped. The untap phase at a
 *   haven would do only that next turn (`performUntap` heals to tapped, not
 *   untapped), so healing now saves a whole turn of being wounded: the wound's
 *   cost, `woundTempoCost`, less the tap it still leaves.
 * - **An untap** comes after the company's movement/hazard phase at a haven,
 *   where little is left this turn that needs him standing, and the next untap
 *   phase stands him up anyway. Worth nothing, and priced at exactly that, so
 *   `pass` keeps the tie. Humans offered only untaps took one 53 times in 125.
 */
function evaluateRestore(action: GameAction, context: ModuleContext): Evaluation | null {
  const characterId = (action as unknown as { characterInstanceId?: CardInstanceId }).characterInstanceId;
  const character = characterId ? context.view.self.characters[characterId] : undefined;
  if (!character) return null;
  const { standing, tunables } = context;
  const wounded = character.status === CardStatus.Inverted;
  const gain = wounded ? Math.max(0, tunables.woundTempoCost - tunables.tapTempoCost) : 0;
  const name = context.cardPool[character.definitionId]?.name
    ?? (characterId as string);
  const label = wounded ? `heal ${name} to tapped` : `untap ${name}`;
  return scoredEvaluation({
    action,
    module: 'health',
    outcomes: [{ p: 1, label, dtsd: netTsdDelta({ realized: gain }, tunables) }],
    standing,
    headline: label,
    detail: [node('restore', gain, [
      wounded
        ? leaf('a wound shortened by a turn', gain, {
          unit: 'tsd',
          tunable: 'woundTempoCost',
          note: 'the untap phase at a haven heals only to tapped, so this is a turn sooner — less the tap it leaves',
        })
        : leaf('a tap given back', gain, {
          unit: 'tsd',
          note: 'after movement/hazard at a haven nothing needs him standing, and the untap phase stands him up anyway',
        }),
    ], { unit: 'tsd' })],
    assumptions: ['the benefit is free and optional, so it is priced only by the state it improves'],
  });
}

/** The health module. No context gate: its actions are always its own. */
export const healthModule: H2Module = {
  name: 'health',
  ownedActionTypes: OWNED_ACTION_TYPES,

  evaluate(action: GameAction, context: ModuleContext): Evaluation | null {
    if (action.type === 'salvage-item') return evaluateSalvage(action, context);
    if (action.type === 'restore-character-by-effect') return evaluateRestore(action, context);
    if (action.type === 'transfer-returned-item') return evaluateReturnedItemTransfer(action, context);
    const record = action as unknown as {
      itemInstanceId?: CardInstanceId;
      cardInstanceId?: CardInstanceId;
      fromCharacterId?: CardInstanceId;
      characterId?: CardInstanceId;
    };
    const item = itemOf(context, record.itemInstanceId ?? record.cardInstanceId);
    if (!item) return null;
    const { standing, tunables } = context;

    // The character who gives up the item is the one who makes the check —
    // the source for a transfer, the bearer being emptied for a store.
    const bearerId = action.type === 'transfer-item' ? record.fromCharacterId : record.characterId;
    const risk = bearerId
      ? computeCharacterValue(context.view, context.cardPool, standing, tunables).checkRisk(bearerId)
      : { tsd: 0, reason: 'no bearer named to charge the check to' };

    let realized = 0;
    let detail: Rationale[];
    let label: string;

    if (action.type === 'store-item') {
      // `storeItemMpGain` returns the change in printed points: negative for an
      // ordinary item, which scores nothing once stored, and positive only for
      // one whose `storable-at` override pays more than carrying it does.
      const pointsMoved = storeItemMpGain(context.cardPool, item.definitionId);
      const pointsTsd = pointsMoved === 0 ? 0 : standing.tsdAfter({ [item.source]: pointsMoved }) - standing.tsd;
      // A stored card is removed from play for every purpose but its points
      // and uniqueness (CoE glossary "store", 2.II.4.2): the company loses
      // whatever the item did for it. Priced as a card given up, like the
      // card kept by a salvage. Without it a 0-MP item stored at exactly 0,
      // tied with every neutral action, and the AI stored a Horn of Anor and
      // a Cram it still needed for nothing (game mw82m439-1wlkuj, turn 3).
      const cardRetired = -tunables.provisionalCardPrice;
      realized = pointsTsd + cardRetired;
      label = pointsMoved >= 0
        ? `store ${item.name} — ${pointsMoved} ${item.source} MP`
        : `store ${item.name} — gives up ${-pointsMoved} ${item.source} MP`;
      detail = [
        leaf('item', item.name),
        leaf('points moved by storing', pointsMoved, {
          unit: 'mp',
          note: pointsMoved < 0
            ? 'an ordinary item scores nothing in the out-of-play pile'
            : 'a `storable-at` override pays more stored than carried',
        }),
        leaf(`worth of one ${item.source} point here`, standing.marginal[item.source], {
          unit: 'tsd',
          note: 'CoE 10.3, after doubling and the diversity cap',
        }),
        leaf('the card retired from play', cardRetired, {
          unit: 'tsd',
          tunable: 'provisionalCardPrice',
          note: 'a stored item can no longer be used (CoE 2.II.4.2)',
        }),
      ];
    } else {
      label = `transfer ${item.name}`;
      detail = [
        leaf('item', item.name),
        leaf('marshalling points moved', 0, {
          unit: 'mp',
          note: 'a transfer changes who carries the item, not what it scores',
        }),
      ];
    }
    if (risk.tsd > 0) {
      detail.push(leaf('corruption check risked', risk.tsd, { unit: 'tsd', note: risk.reason }));
    }
    const dtsd = netTsdDelta({ realized, tempo: risk.tsd }, tunables);

    const outcomes: Outcome[] = [{ p: 1, label, dtsd }];

    return scoredEvaluation({
      action,
      module: 'health',
      outcomes,
      standing,
      headline: label,
      detail: [node('item', dtsd, detail)],
      assumptions: ASSUMPTIONS,
    });
  },
};
