# Handling a certification request

This is a **card certification request**: a player wants a card that is in the
game's data to work fully. It is handled as a feature: make the card **fully
playable**, then certify it. The text gives the card's name and id; the set is
the id's prefix (`tw-`, `le-`, `as-`, `wh-`, `ba-`, …).

Fully means that every sentence of the card's printed text is implemented in the
engine and exercised by the card's test. There is no partial certification.

- **What the engine lacks is implemented**, as part of this work. When a
  mechanic is shared by many cards, build it as a reusable effect of the card
  language. "It is a lot of work" is no reason to stop.
- **Never certify falsely**: no stubs, no `test.todo()`, no rule left for later.
- Ask only when a person must decide: a truly ambiguous rule, or card text that
  contradicts the data. Name the exact question.
- If the card is certified already and its text is really covered, there is
  nothing to change.

## What to work out

1. **The effects.** Write the card's complete `effects` from its `text`, with
   `docs/card-effects-dsl.md` as the reference, and compare them with what the
   data file has.
2. **A hazard creature's keying.** The base cost is `attributes.playable` in
   `data/cards.json` (ids there are uppercase), not the text. Lowercase tokens
   are region types: `{w}` wilderness, `{s}` shadow-land, `{d}` dark-domain,
   `{b}` border-land, `{f}` free-domain, `{c}` coastal sea. Their count matters:
   `{w}{w}` needs `wilderness` twice in `regionTypes`. Uppercase tokens are site
   types: `{R}` ruins and lairs, `{S}` shadow-hold, `{D}` dark-hold, `{B}`
   border-hold, `{F}` free-hold, `{H}` haven. What the text adds ("may also be
   played keyed to…") are further entries in `keyedTo`, usually with a `when`;
   the base cost always keeps its own entry. Named regions and sites go to
   `regionNames` or a site lookup.
3. **Engine support.** Look up each effect in
   `docs/certification-engine-support.md`. One that is not implemented, only
   partly, or missing there is work to do. Check that every `when` uses
   operators of `packages/shared/src/effects/condition-matcher.ts` and context
   the resolver fills in, and that value expressions use variables
   `packages/shared/src/engine/effects/resolver.ts` provides.
4. **A site** also needs a valid `siteType`, `automaticAttacks` (creature type,
   strikes, prowess), `playableResources`, and resource and hazard draws of 1 to
   3. A haven has `havenPaths` and no `sitePath` or `nearestHaven`; any other
   site has a `sitePath` and a `nearestHaven` that is in the card pool. Each
   special rule in its text must be an effect or be handled by the engine.
5. A card without special text is playable as it is, once its data is right.

## What the change contains

- The effects in the card's data file, and the engine support they need.
- The card's test, `packages/shared/src/tests/cards/<card id>.test.ts`, covering
  every rule in the text: it builds a game state, drives the reducer or the legal
  actions, and checks what comes out. Never a test that compares the card's JSON
  with itself. Helpers go in `test-helpers.ts`.
- New or extended effects described in `docs/card-effects-dsl.md` and, briefly,
  in `docs/certification-engine-support.md`.
- Last, once all of that is done, the card's `certified` field: that day's date
  (`"YYYY-MM-DD"`). When the work is split into several specs, only the last one
  sets it.
