import { describe, it, expect } from 'vitest';
import type { GameAction, PlayerId, CardInstanceId } from '@meccg/shared';
import { combatButtonLabel, isCombatActionButton } from './combat-button-label.js';

/**
 * Regression tests for resolve-strike button labels.
 *
 * Bug report (game mqxur28y-to5dzj, seq 78): a wounded character (Layos, le-19)
 * facing a strike showed the button "Tapping", and an untapped character's
 * (Balin, tw-123) -3 option showed "Not tapping". Per the CoE rules a wounded
 * character cannot tap (3.iv.6) — its only option is to face the strike without
 * tapping ("Not tapping") — and the -3 option keeps an untapped character
 * untapped after the strike (3.iv.3), so it must read "Untapped".
 *
 * The label key is whether the engine offered the "stay untapped" (-3) option:
 * it is only ever present for an untapped character.
 */
describe('combatButtonLabel for resolve-strike', () => {
  const PLAYER = 'p1' as PlayerId;

  const tapAction = (): GameAction => ({
    type: 'resolve-strike',
    player: PLAYER,
    tapToFight: true,
    need: 9,
    explanation: 'Tapped: need 9+ (prowess 1 vs 9)',
  });

  const stayUntappedAction = (): GameAction => ({
    type: 'resolve-strike',
    player: PLAYER,
    tapToFight: false,
    need: 12,
    explanation: 'Untapped: need 12+ (prowess -2 vs 9)',
  });

  it('labels the tap-to-fight option "Tapping" when the character is untapped (stay-untapped option present)', () => {
    expect(combatButtonLabel(tapAction(), true)).toBe('Tapping');
  });

  it('labels the -3 option "Untapped" (keeps an untapped character untapped, CoE 3.iv.3)', () => {
    expect(combatButtonLabel(stayUntappedAction(), true)).toBe('Untapped');
  });

  it('labels the sole option "Not tapping" for a wounded/tapped character (no stay-untapped option, CoE 3.iv.6)', () => {
    // A wounded character cannot tap, so the engine offers only tapToFight:true
    // and no -3 "stay untapped" sibling. The button must read "Not tapping".
    expect(combatButtonLabel(tapAction(), false)).toBe('Not tapping');
  });
});

/**
 * Regression test for bug report 73deca14307b4922 (game msd5rpsh-fhc6rm,
 * seq ~1363): "Swift Strokes always triggers character tapping when used ->
 * no choice to stay untapped". The engine correctly offers both `tapToFight`
 * variants for reroll-mode strike-modifier cards (le-238.test.ts), but
 * `combatButtonLabel` only recognized `resolve-strike`, so a disambiguation
 * menu built from `play-strike-event` actions had no way to label the two
 * choices distinctly.
 */
describe('combatButtonLabel for play-strike-event (reroll mode, e.g. Swift Strokes)', () => {
  const PLAYER = 'p1' as PlayerId;

  const rerollTapAction = (): GameAction => ({
    type: 'play-strike-event',
    player: PLAYER,
    cardInstanceId: 'p1-31' as never,
    tapToFight: true,
    need: 5,
    explanation: 'Reroll (tapped): need 5+ (prowess 6 vs 10, better of two rolls, +1)',
  });

  const rerollStayUntappedAction = (): GameAction => ({
    type: 'play-strike-event',
    player: PLAYER,
    cardInstanceId: 'p1-31' as never,
    tapToFight: false,
    need: 8,
    explanation: 'Reroll (stay untapped): need 8+ (prowess 3 vs 10, better of two rolls, +1)',
  });

  it('labels the tap-to-fight reroll variant "Tapping" when the stay-untapped sibling is present', () => {
    expect(combatButtonLabel(rerollTapAction(), true)).toBe('Tapping');
  });

  it('labels the stay-untapped reroll variant "Untapped"', () => {
    expect(combatButtonLabel(rerollStayUntappedAction(), true)).toBe('Untapped');
  });
});

/**
 * Regression test for bug report d7ecb98f2ae44a45 (game mtukrmxa-asilf1, seq
 * 880): "Je ne vois pas comment je peux annuler la seconde attaque" ("I don't
 * see how I can cancel the second attack"). Fifteen Birds in Five Firtrees
 * (dm-129) grants a `free-attack-cancel` constraint that the engine correctly
 * offers as a `cancel-attack` action with `mode: 'free-later-cancel'` against
 * the next non-unique hazard-creature attack — but that action's
 * `cardInstanceId` names the already-discarded granting card (kept only for
 * logging) and it has no `scoutInstanceId`/`targetCharacterId`, so neither the
 * hand-card click routing nor the old button-type allowlist ever surfaced it.
 * `isCombatActionButton` must route it into the generic button stack, and
 * `combatButtonLabel` must give it a clear label.
 */
describe('free-later-cancel cancel-attack (Fifteen Birds in Five Firtrees dm-129, Darkness Wielded ba-55)', () => {
  const PLAYER = 'p1' as PlayerId;

  const freeLaterCancelAction = (): GameAction => ({
    type: 'cancel-attack',
    player: PLAYER,
    cardInstanceId: 'p1-4' as CardInstanceId,
    mode: 'free-later-cancel',
  });

  it('is routed into the generic combat-action button stack', () => {
    expect(isCombatActionButton(freeLaterCancelAction())).toBe(true);
  });

  it('is labeled clearly as a free attack cancellation', () => {
    expect(combatButtonLabel(freeLaterCancelAction(), false)).toBe('Cancel Attack (Free)');
  });

  it('does not route an ordinary hand-played cancel-attack (no mode) into the button stack', () => {
    const handPlayed: GameAction = {
      type: 'cancel-attack',
      player: PLAYER,
      cardInstanceId: 'p1-9' as CardInstanceId,
    };
    expect(isCombatActionButton(handPlayed)).toBe(false);
  });
});

/**
 * Regression test for bug report 3f1059ba4479ce55 (game mv74l794-dn391b,
 * seq 1611): "Cant seem to bind the creatures with the rope." The engine
 * entered `creature-storage-offer` and offered `store-creature-in-item` for
 * the bearer's Elven Rope (ba-34) after Orc-watch and Orc-lieutenant were
 * defeated, but the visual combat view had no button or click target for the
 * action, so the only option the defender could pick was Pass.
 */
describe('store-creature-in-item button (Elven Rope)', () => {
  const storeAction = (): GameAction => ({
    type: 'store-creature-in-item',
    player: 'p1' as PlayerId,
    itemInstanceId: 'p1-111' as CardInstanceId,
    creatureInstanceId: 'p2-39' as CardInstanceId,
  });

  it('is rendered as a combat button', () => {
    expect(isCombatActionButton(storeAction())).toBe(true);
  });

  it('is labelled "Store Creature"', () => {
    expect(combatButtonLabel(storeAction(), false)).toBe('Store Creature');
  });
});

/**
 * Regression test for bug report 4c221ab41bb93fa4 (game mwkct44x-yl1o5d,
 * seq 769): "Trying to take attack with alatar, cant seem to see any options."
 * Ûvatha the Horseman attacked another company while Alatar (tw-117) sat at a
 * Haven; the engine offered `haven-join-attack` in the assign-strikes
 * cancel-window, but the visual combat view had no button or click target for
 * it (Alatar is not in the attacked company), so only Pass was clickable.
 */
describe('haven-join-attack button (Alatar)', () => {
  const joinAction = (): GameAction => ({
    type: 'haven-join-attack',
    player: 'p1' as PlayerId,
    characterId: 'p1-137' as CardInstanceId,
  });

  it('is rendered as a combat button', () => {
    expect(isCombatActionButton(joinAction())).toBe(true);
  });

  it('is labelled "Join Attack"', () => {
    expect(combatButtonLabel(joinAction(), false)).toBe('Join Attack');
  });
});

/**
 * Regression test for bug report e72e948a12f69a93 (game mxh3ox3i-jw32pt,
 * seq 183): with Ungoliant's Progeny (ba-27) in play, the engine offered
 * `apply-attacker-attack-option` to make Lesser Spiders +1 prowess and
 * detainment, but the visual combat view had no button or click target for it
 * (the permanent-event is hidden behind the combat arena), so the hazard
 * player could only Pass.
 */
describe("apply-attacker-attack-option button (Ungoliant's Progeny)", () => {
  const optionAction = (): GameAction => ({
    type: 'apply-attacker-attack-option',
    player: 'p1' as PlayerId,
    cardInstanceId: 'p1-50' as CardInstanceId,
  });

  it('is rendered as a combat button', () => {
    expect(isCombatActionButton(optionAction())).toBe(true);
  });

  it('is labelled "+1 Prowess & Detainment"', () => {
    expect(combatButtonLabel(optionAction(), false)).toBe('+1 Prowess & Detainment');
  });
});
