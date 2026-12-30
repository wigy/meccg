# Handling a bug report

A player filed this from the game or the lobby. A report from a game starts
with its `Game ID` and `Sequence number` (the state the player was looking at),
and the files of that game are attached.

## The attached game files

- `actions.txt`: every step of the game, one per line: sequence number, turn,
  phase and step, the active player, the reason and the action.
- `state-<sequence>.json`: the complete game state at the reported moment, the
  steps before it and the one after it. A card is shown as
  `instance definition name`, e.g. `p1-8 tw-156 Gandalf`; one with more fields
  has that in `cardIs`. On a test server these files load as they are
  (`POST /api/test/state`, see `test.guide` in `shipwerk.yml`).
- `cards.json`: the card of each instance, and the card definitions the game
  was played with.

If the report names a game but there are no files, its log is gone: say so
rather than guess what happened.

## Find out what happened

1. Find the reported state and check that the cards, players, phase and
   actions in the report are really there. Verify by name; don't take the
   report's framing on faith.
2. Compare the definitions of the cards involved with the current ones in
   `packages/shared/src/data/`. The game may have been played with older data,
   and the problem may be fixed already.
3. Walk backwards through the states and `actions.txt` to the transition that
   introduced the problem.
4. Find the code that did it: the phase handlers in
   `packages/shared/src/engine/legal-actions/`, the reducers
   (`packages/shared/src/engine/reducer*.ts`) or the handler of a card effect
   (`docs/card-effects-dsl.md`). A display problem is in
   `packages/lobby-server/src/browser/`.

## Check it twice before fixing

Fix a rules bug only when both hold:

- **The game shows it.** The reported sequence exists, and the states show what
  the report says. Otherwise there is nothing to change: say what the game
  shows instead.
- **The rules say it is wrong.** Read the section of `docs/coe-rules.md` for the
  phase or mechanic, and `docs/crf-22.md` for rulings on the cards involved: it
  often overrides the plain card text. If the engine did what the rules say,
  there is nothing to change: cite the rule or ruling.

A report from the lobby, or about the display, has no rule to check: confirm
it from the code.

## The fix

- One minimal fix of the root cause, with the rule it follows quoted.
- A regression test that sets up the reported situation and fails without the
  fix, in the existing file for the rule
  (`packages/shared/src/tests/rules/`) or the card
  (`packages/shared/src/tests/cards/<card id>.test.ts`) when there is one; a
  matching `test.todo()` is turned into it. Helpers go in `test-helpers.ts`.
- Whoever builds the fix and whoever tests it have the game's files too, but the
  regression test must not use them, nor name the players. Write down the exact
  situation the test needs: cards by name and id, where they are, the phase and
  step, the action, and what should happen instead.
- Always use card names, never bare ids.
- Manual testing: load a named `state-<sequence>.json` from before the bug, say
  whose seat to take, repeat the step from `actions.txt`, and say what should
  happen now.
