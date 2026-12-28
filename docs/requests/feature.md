# Handling a feature or improvement request

A player wishes for something: a new feature, or an improvement of how the game
looks or plays. It is not a bug report, even when it came through the same form.

- Work out what the player is after, which may be simpler than what they
  propose, and check that it isn't there already.
- The rules of the game are not up for change. A wish that goes against
  `docs/coe-rules.md` or `docs/crf-22.md` can only be an aid or a display
  option, never different rules. If nothing is left of it then, there is
  nothing to change: cite the rule.
- Hidden information stays hidden: nothing may show a player what their
  opponent's hand, deck or face-down cards are.
- Reuse what is there. The lobby and the game screen are in
  `packages/lobby-server/src/browser/`, the server in
  `packages/lobby-server/src/`, the rules engine in `packages/shared/src/engine/`.
- Choices that change how the game feels for everyone are for the maintainer to
  make: ask, with a suggestion.
- When it came from a game, the attached files show the situation: `actions.txt`
  has every step, `state-<sequence>.json` the states around the moment, and
  `cards.json` the cards.
- Everything testable gets a test; helpers go in `test-helpers.ts`.
- Update `docs/player-guide.md` when players need to know about it.
