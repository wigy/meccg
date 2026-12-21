# Sealed Deck Mode

## Goal

A limited format: a player picks a sealed **mode**, opens a starter and a set of
boosters, builds a deck **only from the opened cards** (plus any sites), and plays it
against another player's sealed deck or against the AI's own sealed deck of the week. **Sites are not
limited by the pool**: a deck always has all hero sites or all minion sites, as its starter decides.

### Modes

| Mode id          | Alignment | Products                                    |
|------------------|-----------|---------------------------------------------|
| `tw-4tw`         | hero      | METW starter + 4 × METW booster             |
| `le-4le`         | minion    | MELE starter + 4 × MELE booster             |
| `tw-mixed`       | hero      | METW starter + TW, TD, DM, AS boosters      |
| `le-mixed`       | minion    | MELE starter + 2 × LE, DM, AS boosters      |

Modes are data, not code: adding a fifth mode (e.g. WH or BA) must be a new entry in
the mode table only.

### User-facing flow

1. **Sealed** entry in the lobby navigation → mode picker.
2. Starting a mode creates a *sealed session* holding unopened products. The mode can be
   changed until the first pack is opened. The session lasts **7 days**: until then no
   other pool can be started in any mode (the picker shows the time left), and after that
   the pool and its deck can no longer be played.
   Starting the next session replaces the old pool **and** the old sealed deck (only one
   sealed deck per player), after a confirmation that offers the deck for download.
3. **Opening screen**: products are shown as closed packs; clicking one opens it with a
   card-reveal animation and lists its contents. An "Open all" button skips the
   animation. Opened contents stay browsable on this screen.
4. **Build**: once all products are open, the deck editor opens in *sealed mode* with
   the pool as the card browser.
5. **Play**: the sealed deck becomes the current deck; the player challenges another
   player or starts an AI game.

---

## Current State (relevant pieces)

- **Card data**: every printed card of TW/TD/DM/AS/LE/WH/BA exists in
  `packages/shared/src/data/*.json`; ~90% are certified. Eight TW creatures use
  **zero-padded ids** (`tw-020` for the database's `TW-20`), so matching against
  `data/cards.json` must ignore the padding.
- **Rarity** is on every printed card as `rarity` (type `CardRarity`), copied from the
  authoritative `data/cards.json`. Derived site definitions (`td-171-site`) have none and
  never appear in packs:
  - TW: `CA`/`CA2`/`CB`/`CB2` (general and booster-only common sheet, ×2 = double frequency), `U`, `R`,
    `F1`–`F5` (starter fixed packs, number = how many of the five packs), `P` (promo).
  - LE: `R`, `U`, `CB` (booster common), `CB+CS1`/`CB+CS2` (booster common + starter
    common ×1/×2), `F1`–`F5`, `U+F1`, `CB+F5`, `P`.
  - TD/DM/AS/WH: `C1`–`C4`, `U2`/`U3`, `R1`–`R3` (number = sheet frequency), `P`.
  - BA: fixed-content set (`C1`..`C6`) — not in any mode for now.
- **Decks**: `DeckList` (`packages/shared/src/types/cards-deck.ts`), personal decks in
  `~/.meccg/players/<name>/decks/*.json` via `players/store.ts`; current deck is
  `PlayerRecord.currentDeck`. Validation: `validateDeck` in
  `packages/shared/src/deck-validation.ts` (30-resource minimum, hazard parity, etc.).
- **Deck editor**: `browser/deck-editor.ts` + `browser/deck-browser.ts`, plan in
  `specs/2026-04-26-deck-editor-plan.md`.
- **Games**: challenges use each side's current deck. AI games take a `deckId`
  (`random` = uniform over `approved` catalog decks) resolved by `resolveAiDeckId` in
  `lobby/lobby.ts`.

---

## Design

### 1. Product & rarity model (`@meccg/shared`, `src/sealed/`)

Implemented. `products.ts` holds the typed `PRODUCTS` and `SEALED_MODES` tables. A product
is an optional choice of fixed packs plus slots of "N cards from print sheet X".

**Print sheets** (`print-sheets.ts`) are derived from the cards' `rarity` at runtime, so
nothing generated has to be kept in sync. Cards were printed on sheets of 121 places, and
the codes add up to exactly that for every sheet (Against the Shadow uncommons give 120).
A slot draws *places* without replacement, so a card appears in it at most as often as it
was printed on the sheet. `CA` is TW's general common sheet and `CB` its **booster-only**
one; all TW region cards are `CB`, so they appear only in boosters. Promos (`P`) are on no
sheet.

**Product compositions** (from the fan-maintained card lists on metw.net; no ICE
document found):

| Product           | Cards | Rare | Uncommon | Common | Fixed pack |
|-------------------|-------|------|----------|--------|------------|
| TW starter        | 76    | 3    | 9        | 40     | 24         |
| LE starter        | 76    | 3    | 12       | 37     | 24         |
| TW booster        | 15    | 1    | 3        | 11     | –          |
| TD/DM/LE booster  | 15    | 1    | 4        | 10     | –          |
| AS booster        | 12    | 2    | 4        | 6      | –          |

(WH boosters, for a future mode, match AS: 12 cards, 2/4/6.)

Assumptions where the sources are silent or ambiguous: a TW booster's 11 commons are
drawn from the combined `CA` + `CB` sheet, and all 37 LE starter commons come from the
starter common sheet (the list describes them as "an equivalent of 3 boosters, and 7
extra commons").

**Fixed packs** are explicit card lists, not a weighted sheet: `fixed-packs.ts`
holds the five TW and five LE packs of 24 cards, transcribed from
<https://meccg.es/meta/cards/list/Fixed%20Sets.pdf>. Every pack has 2 avatars,
5 characters and 2 factions with their sites; TW packs have 5 haven cards (2 × Rivendell,
Grey Havens, Lórien, Edhellond) and LE packs all four Darkhavens. That already guarantees
a playable base. The `F#` rarity code is the number of packs a card appears in, so the
transcription is checked by a test: each card's pack count equals its `F#` (the four TW
havens are coded `CB` and are the exception).

### 2. Pack generation (`src/sealed/open-product.ts`, pure)

`openProduct(productId, seed) → CardDefinitionId[]`, implemented. Pure and seeded: the
server draws a **random 32-bit** seed per product (never a counter, whose first draws are
uneven) when the session is created and stores it, so a pool is reproducible and auditable
(bug reports can regenerate it). Contents are generated **server-side at open time** from
the stored seed and never sent before the click, so the browser cannot peek at unopened
packs.

### 3. Sealed session storage (lobby-server)

Implemented in `sealed/store.ts`. One file per player: `~/.meccg/players/<name>/sealed.json`

```typescript
interface SealedSession {
  modeId: string;
  createdAt: string;
  expiresAt: string;             // createdAt + 7 days (SEALED_SESSION_DAYS)
  products: { productId: string; seed: number; opened: string[] | null }[];
}
```

The sealed deck is a normal personal deck with the fixed id `<player>-sealed` and a new
`DeckList.sealed?: { modeId: string; createdAt: string }` marker.

**Lifetime**: `expiresAt` is set once, when the session is created; opening packs or
editing the deck does not extend it. All checks use the server clock.

- *Untouched* (active, no pack opened yet): the player may still change mode. This
  replaces the session with a new one: new seeds and a new 7-day clock. No card has been
  revealed, so it cannot be used to reroll. Opening the first pack locks the mode.
- *Active* (before `expiresAt`, at least one pack opened): no new session can be started,
  in any mode.
- *Expired*: the pool and deck stay stored and viewable, and the deck can be downloaded or
  copied to a normal deck, but packs cannot be opened, the deck cannot be edited, and no
  game can be started with it. Nothing is deleted until the player starts a new session.
- Expiry is checked when a game **starts**. A game already running, including one that is
  saved and resumed later, can be finished after expiry.

Starting a new session (only when there is none, it is untouched, or it has expired;
confirmation is needed only for an expired one):

1. delete `sealed.json` and the `<player>-sealed` deck,
2. if the deleted deck was `currentDeck`, clear `currentDeck`,
3. write the new session.

Endpoints (`http/routes.ts`):

| Method | Path                        | Purpose                                         |
|--------|-----------------------------|-------------------------------------------------|
| GET    | `/api/sealed`               | current session (opened contents only) or 404   |
| POST   | `/api/sealed`               | `{ modeId }` → start session (wipes expired pool + deck); 409 with `expiresAt` if an active one has an opened pack |
| POST   | `/api/sealed/open/:index`   | open one product, return its cards; 409 if expired |
| PUT    | `/api/sealed/deck`          | save the sealed deck; 409 if expired or a product is unopened, 400 if it holds unopened cards |

Every successful answer is the whole session as `SealedSessionView` (opened contents and the
saved deck, never seeds). The mode picker needs no endpoint: `SEALED_MODES` is in shared.

Saving accepts an **unfinished** deck, since the editor saves after every change, and
refuses only cards that were not opened. The server sets the id, name, alignment and game
length itself. Whether the deck is legal to play is checked when a game starts.

Normal `/api/my-decks` POST/DELETE refuse the `-sealed` id in every spelling that maps to
the same file, so the pool constraint cannot be bypassed by the regular editor. Any other
deck saved there loses its `sealed` marker and game length. Copying
the sealed deck to a normal deck is allowed (drops the marker), as is downloading it as a
file, both during the session and after it expires. The copy is an ordinary deck: it must
meet the constructed rules and cannot be used in sealed games.

### 4. Sealed validation (`deck-validation.ts`)

Implemented: `validateDeck(deck, cardPool, { sealedPool })`, where `sealedPool` lists every
opened card, checks the deck by a *sealed profile*. The deck must declare
`gameLength: 'sealed'`, and a deck declaring it is illegal without its pool.

- **Pool constraint**: every non-site card's quantity ≤ its quantity in the pool
  (starting pool + play deck + sideboard combined).
- **Sites**: not picked and not checked against the pool. The server gives every deck all
  sites of the mode's side (`sealedSites`): one copy of each unique site, four of each haven.
  Opened site cards give no advantage.
- **Sealed minimums** replace the constructed ones: **≥ 25 resources, ≥ 25 hazards,
  ≥ 10 creatures** (constructed: 30/30/12). Creature counting and the
  resources-equal-hazards rule are unchanged.
- **Shortage exception** (Council of Lórien policy): if the pool holds fewer than 25
  playable resources or hazards, the player uses all of them plus exactly 25 of the other
  kind. The same "use all you have" applies to a pool with fewer than 10 creatures. Cards
  left in the sideboard still count as available, so a shortage cannot be made up.
- **Sideboard**: any unused pool cards, no maximum. The normal copy limits (1 of a unique
  card, 3 of others) still apply to the whole deck, so surplus copies stay out.
- The numbers are in `PLAY_DECK_MINIMUMS` (`constants.ts`), next to the constructed ones.
- Everything else (uniqueness of the avatar, alignment legality, agent mind limit,
  starting company rules) is unchanged.
- As in constructed play, items of the other side are legal resources (minion items in a
  hero deck and vice versa).
- Other opened cards of the wrong alignment (hero resources in a minion pool from DM/AS) are
  simply unusable — they stay visible in the pool, greyed out with a tooltip.

`game-server` deck-legality announcement and the lobby join check both receive the pool
for sealed decks, so a hand-edited JSON cannot smuggle cards in.

### 5. Opening screen (implemented, `browser/sealed-page.ts`)

- "Sealed" in the lobby navigation opens the page. Without a pool it shows the mode picker,
  each mode with its packs; the mode can be changed until the first pack is opened.
- Grid of closed packs, drawn in CSS in the colours of their set; starters are larger.
- Click → `POST /api/sealed/open/:i` → the cards lie face down and flip one by one, rares
  last and highlighted. A click or Escape shows all of them, the next one closes the reveal.
  With reduced motion preferred they are shown at once.
- An opened product becomes a collapsible panel with its cards grouped as rares, uncommons,
  commons and fixed pack, which replaces a rarity badge per card. Hovering or focusing a card
  shows the existing preview. Uncertified cards carry a warning badge.
- "Open all" opens the remaining products without animation.
- Above the panels: time left and the number of characters, resources, hazards, sites, regions
  and cards of the other side.
- Reloading the page restores the state from `GET /api/sealed`.
- An expired pool stays readable below the mode picker; replacing it asks for confirmation.
- Once all products are open, "Build a deck" leads to the editor. An expired pool offers to
  view or download its deck, and replacing the pool offers the download once more.

### 6. Deck editor sealed mode (implemented, `browser/sealed-deck.ts`)

`deck-editor.ts` opens the sealed deck in a sealed mode:

- The card browser shows **only the pool**, each card with its "used / opened" count. A card
  without a copy left, or of no use in that section, is dimmed and cannot be added.
- "Add All" adds every copy left of the listed cards. Adding a card to the play deck takes it
  from the sideboard when no other copy is left.
- The sites are shown but cannot be changed.
- The name is fixed ("Sealed — <mode name>"): no rename or delete. The time left is shown;
  once expired the deck is read-only and can be downloaded.
- Errors are those of the sealed profile. There is no anti-Fallen-wizard sideboard.
- Saving goes through `PUT /api/sealed/deck`.
- The sealed deck is also listed under "Decks"; editing it there opens the same editor.
- "Auto-build" helper: see phase 6d, section 8.2.

### 7. Playing

- **Game length** (implemented): sealed games are one-deck games with a lower threshold, the
  `sealed` entry of `GameLength` and `GAME_LENGTH_RULES` (`packages/shared/src/constants.ts`):
  `{ mpThreshold: 18, callExhaustions: 0, autoEndExhaustions: 1 }`. This is the existing
  `starter` rule with 18 MP instead of 20. Sealed decks are saved with
  `gameLength: 'sealed'`.
- **Expiry and legality** (implemented, `sealed/play.ts`): the lobby refuses to start a game (challenge, accept or AI game) with an
  expired sealed deck, or with one that breaks the deck rules. A saved game may always be
  continued, also after the pool has expired.
- **Sealed only vs. sealed**: a game is either sealed on both sides or constructed on both
  sides; any two sealed modes may meet. The lobby checks this when a challenge is sent and
  again when it is accepted, since either player may have changed deck in between, and
  explains a refusal. The lobby starts the game server with the cards both players opened;
  it refuses a mixed pair, and any deck holding a card that was not opened.
- **Length reconciliation**: both decks in a sealed game declare `sealed`, so
  `reconcileGameLength` (`game-session.ts`) returns it unchanged (implemented).
- **vs AI**: always against the AI's current sealed deck (section 8). When the player's
  current deck is sealed there is no AI deck picker, and the server rejects any
  other `deckId`. Conversely, the AI's sealed deck is not offered to constructed decks. If
  no AI sealed deck exists yet, the AI game is refused with a message.
- **vs human**: a regular challenge between two players whose current decks are both sealed.
  The online-players list shows a "sealed" badge for such players, so opponents are easy
  to find.
- **Separate scoreboard**: sealed games are recorded with `format: 'sealed'` (absent =
  `constructed`) in the game record and get their **own scoreboard and Elo**, fully
  separate from the constructed one:
  - `games/ratings.ts` keeps one rating store per format (sealed ratings in their own
    file, `rating-sealed.json` beside each player's `rating.json`); a sealed game never moves a constructed rating
    and vice versa.
  - `aggregateScoreboard` / `loadScoreboard` / `loadPlayerGames` in
    `games/scoreboard.ts` take a `format` filter.
  - `GET /api/scoreboard?format=sealed` and
    `GET /api/scoreboard/players/:name?format=sealed`; default stays constructed.
  - `browser/scoreboard-page.ts` gets a Constructed / Sealed tab; the per-player page
    shows the format of each game.
  - Sealed rows can additionally show the mode (`tw-4tw`, …) per game.
- **AI training**: sealed games against humans are still human games; the
  `export-human` path keeps them (human seats only, per CLAUDE.md policy). Tag them with
  the format so training can filter if needed.

### 8. The AI's weekly sealed deck

Every **Friday 00:00 UTC** the lobby opens a new sealed pool for the AI in a randomly
chosen mode, builds a deck from it, and uses that deck as the AI's sealed deck until the
next Friday. It is generated by rules and statistics, with no model call.

#### 8.1 Card popularity statistics (implemented, `sealed/popularity.ts` in shared and lobby)

`~/.meccg/card-popularity.json` holds how often humans put each card in their decks.

- **Sources**: human players' stored decks, plus the decks humans actually played. The
  completed-game record keeps the human seats' deck list, because edited and deleted decks
  would otherwise be lost. Records from before this feature have none. Starting pool and
  play deck are counted, the sideboard is not.
- **Excluded**: AI and system accounts, unmodified copies of catalog decks, sealed
  decks (their contents reflect the pool, not a free choice), and unfinished decks with
  fewer than 25 resources or 25 hazards.
- **One player, one vote**: for each player, the share of their decks containing the card;
  popularity is the average over players. A few regulars account for most games and would
  otherwise dominate. The same deck seen both stored and played counts once.
- **Grouping**: characters and resources per alignment; hazards over all alignments, as
  they are shared. Reprints are merged by name and card type.
- **Rare data**: scores are smoothed towards the average of the card's type, so a card seen
  in one deck does not outrank a staple and an unseen card is still usable.
- **Maintenance**: rebuilt from the sources each Friday just before the deck is built, and
  on demand with `bin/card-popularity.ts`. A full rebuild needs no incremental bookkeeping. The file holds
  aggregates only, no player names.

Baseline on the local data directory, 2026-12-15: 145 stored decks from 51 players
(78 hero, 33 minion, 22 fallen-wizard, 12 balrog). Only 41 of them count, as most are
unmodified catalog decks. They come from 13 hero players, 2 minion, 6 fallen-wizard and
1 balrog; 17 players count for hazards. **Minion data is very thin**: most minion cards
have no votes yet. It fills up as games are played, since records now keep the deck.

These are deck-building statistics from human decks only, not imitation data from AI play,
so they are consistent with the AI training policy.

#### 8.2 Deck builder (implemented, `sealed/build-deck.ts`)

`buildSealedDeck(opened, alignment, popularity, cardPool)`, pure and deterministic, in
`packages/shared/src/sealed/`. It uses **as many characters as possible** and otherwise
builds a **minimum-size deck**, always taking the most popular legal card next:

1. **Candidates**: certified cards usable by the mode's alignment. Uncertified cards are
   used only when a minimum cannot be reached otherwise.
2. **Avatars**: all allowed copies from the pool.
3. **Characters**: as many as the rules and pool allow. The starting company gets the most
   characters that fit its limits (5 characters, 20 mind), ties broken by popularity; then
   the 10-character starting pool and the 10 character slots of the play deck are filled.
   Starting minor items are the most popular legal ones.
4. **Hazards**: exactly 25. The 10 most popular creatures first, then by popularity
   regardless of type.
5. **Resources**: exactly the 25 most popular. The shortage exception (section 4) applies to
   resources and hazards alike.
6. **Sites**: all sites of the side, as in every sealed deck.
7. **Sideboard**: all remaining usable certified cards.

Cards with equal scores are ordered by their popularity over all alignments together,
which decides much of a minion deck while there are few human minion decks. The characters
picked for the starting company are marked as favourites.

The result must pass the sealed profile of `validateDeck`; a failure is logged as an error
and last week's deck stays in use. The "Auto-build" button in the editor uses the same
function.

Popularity ignores combinations: a card that needs another card missing from the pool can
still be picked. Accepted for the first version. Quality is judged by win rate:
`npm run sealed-decks -w @meccg/sim` plays the built deck against one built from the same
pool with random preferences.

Result on 2026-12-15, heuristic agent in both seats, 195 pools per mode and two games each,
draws not counted, with the popularity of the 172 human decks on the live server:

| Mode | Popular wins | Random wins | Share |
|------|--------------|-------------|-------|
| The Wizards | 213 | 157 | 58 % |
| The Wizards Mixed | 217 | 157 | 58 % |
| The Lidless Eye | 192 | 142 | 57 % |
| The Lidless Eye Mixed | 188 | 151 | 55 % |
| All | 810 | 607 | 57 % |

So popularity helps in every mode (overall 57.2 % ± 2.6). With only the 41 decks of a
development machine it was 54 %.

Two engine errors came up (`--mode le-mixed --seed 6009` and `--mode tw-4tw --seed 6016`,
both with `--pools 1`). Both are fixed in the generic engine: My Precious's forced ring
discard now takes the rings from the defender's cards although the attacker chooses
(`force-discard-card` `ownerPlayerId`), and granted fetches that an in-play
`cancel-deck-search` card cancels are no longer offered.

#### 8.3 Schedule and storage (implemented, `sealed/ai-deck.ts`)

- `~/.meccg/sealed-ai.json` holds the current week (its Friday date), mode, product seeds,
  pool and deck. Previous weeks are kept in the same file as history.
- A timer targets the next Friday 00:00 UTC. At startup the lobby also generates the deck
  if the current week has none, so downtime at midnight does not skip a week. Generation is
  idempotent per week.
- Games already running keep the deck they started with.
- Players see the week's mode, but not the AI's pool or deck. Past weeks' decks need not be
  secret, but the UI does not show them yet.
- Player pools keep their own rolling 7-day clock and are not tied to Friday.

---

## Phases

| # | Phase | Deliverable |
|---|-------|-------------|
| 0 | Research | Compositions and rarity codes: **done**, see section 1. All cards exist in our data and carry their rarity. |
| 1 | Shared model | **Done**: products, modes, print sheets, fixed packs, `openProduct`; tests for sheet sizes, fixed packs vs. `F#` codes, contents, determinism and distribution. |
| 2 | Sealed validation | **Done**: sealed profile in `validateDeck`, `sealed` game length (18 MP); tests for pool overflow, free sites, minimums, shortage exception and real pools of every mode. |
| 3 | Lobby storage + API | **Done**: `sealed.json`, endpoints, 7-day lifetime, guards on `/api/my-decks`; tests for the lifetime, secrecy of unopened products, and protection of the sealed deck. |
| 4 | Opening screen | **Done**: mode picker, time left, wipe confirmation, pack opening with animation and "open all"; tests for grouping, pool summary, time left and reveal order. |
| 5 | Deck editor sealed mode | **Done**: pool-restricted browser, counts, sealed save path, read-only once expired, download offer; tests for copy limits, the sideboard giving up copies, and agreement with deck validation. |
| 6 | Play integration | **Done**: sealed-vs-sealed, expiry and legality checks in the lobby, opened cards checked by the game server, sealed badge, `format` and `sealedMode` in the game record; tests for each refusal. |
| 6b | Sealed scoreboard | **Done**: rating file per format (`rating-sealed.json`), `format` filter in scoreboard aggregation + API, Constructed/Sealed tabs, `bin/ratings` handles both; tests that neither format moves the other's Elo. |
| 6c | Card popularity | **Done**: human deck lists in the game record, `bin/card-popularity.ts` + `card-popularity.json`; tests for one-vote-per-player, exclusions, reprint merging, smoothing. |
| 6d | AI weekly sealed deck | **Done**: `buildSealedDeck`, Friday 00:00 UTC job with startup catch-up, sealed-vs-AI always uses it, editor "Auto-build"; tests over 100 pools of every mode that the deck is legal; win-rate tool in sim. |
| 7 | Docs | **Done**: sealed play in `docs/player-guide.md`, terms in `docs/glossary.md`. The changelog entry is written at release. |

Phases 1–2 are pure shared code and can land independently; 3 depends on 1–2; 4 and 5
can proceed in parallel after 3.

---

## Decided

- **Sites** (2026-12-15): always all hero sites or all minion sites, by the starter; players
  do not pick them. They are not limited to those in the pool. Official
  policy limits players to the pool; "use all sites" is a common, announced house rule.
- **Deck minimums** (2026-12-15): lower than constructed: 25 resources / 25 hazards
  (Council of Lórien Tournament Policy v3), 10 creatures (Lure of Middle-earth rules).
- **Council threshold** (2026-12-15): 18 MP, one-deck game (Lure of Middle-earth rules).
- **Uncertified cards** (2026-12-15): included in packs, keeping the distribution
  faithful; a badge warns that the card is uncertified.
- **Wrong-alignment cards** (2026-12-15): accepted as dead cards in the pool. The
  alignment is fixed by the mode, before opening.
- **Rerolls and expiry** (2026-12-15): free, but at most one opened pool per 7 days;
  the mode can be changed until the first pack is opened. After 7 days
  the sealed deck is unusable and must be recreated; it can still be downloaded.
- **AI opponent** (2026-12-15): a new AI sealed deck each Friday 00:00 UTC in a random
  mode, with as many characters as possible and otherwise minimum size (25/25), using
  certified cards by their popularity in human decks.
  Sealed games against the AI are always against this deck, never a catalog deck.
- **Opponents** (2026-12-15): sealed decks play only against sealed decks, human or AI.

Rules sources: <https://meccg.es/en/rules/tournament-policy/> and
<https://lureofmiddleearth.com/wp-content/uploads/2016/03/meccg-rulesbook_en.pdf>.
Official policy hands out a starter and 3 boosters; our modes use 4.
